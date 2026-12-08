import { randomUUID } from 'node:crypto';
import type { Collection } from 'mongodb';
import mongodb from '@mongo';

export const AUTH_SUBJECTS_COLLECTION = 'authsubjects';

export interface AuthSubjectAttributes {
    email?: string;
    emailVerified: boolean;
    displayName?: string;
    pictureUrl?: string;
}

export interface MongoAuthSubjectType extends AuthSubjectAttributes {
    subject: string;
    identityKey: string;
    createdAt: Date;
    lastLoginAt: Date;
    /** A fresh generation for each verified school-email association, separate from login time. */
    schoolLinkVersion?: string;
    /**
     * Set only while a ClassLink personal-email verify that inserted this `email:` subject has
     * not finished (LC-2409): its token, so only that call (or the demote of its pending
     * record) can release the reservation. Removed when the verify commits.
     */
    reservedBy?: string;
}

export const getAuthSubjectsCollection = (): Collection<MongoAuthSubjectType> =>
    mongodb.collection<MongoAuthSubjectType>(AUTH_SUBJECTS_COLLECTION);

const MONGO_NAMESPACE_NOT_FOUND = 26;
const MONGO_INDEX_NOT_FOUND = 27;

const mongoErrorCode = (error: unknown): unknown =>
    typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined;

/**
 * `identityKey` is unique: each sign-in method maps to exactly one subject.
 * `subject` is deliberately NOT unique — linked sign-in methods for the same
 * person (email code + native Google/Apple with the same verified email) share
 * one subject, so Keycloak and the wallet see a single account. Databases
 * created before linking existed carry a unique `subject` index; drop it.
 */
export const createAuthSubjectIndexes = async (): Promise<void> => {
    const collection = getAuthSubjectsCollection();

    const existing = await collection.indexes().catch(error => {
        if (mongoErrorCode(error) === MONGO_NAMESPACE_NOT_FOUND) return [];
        throw error;
    });
    const legacyUniqueSubject = existing.find(
        index =>
            index.unique === true && index.key?.subject === 1 && Object.keys(index.key).length === 1
    );
    if (legacyUniqueSubject?.name) {
        await collection.dropIndex(legacyUniqueSubject.name).catch(error => {
            if (mongoErrorCode(error) !== MONGO_INDEX_NOT_FOUND) throw error;
        });
    }

    await collection.createIndex({ subject: 1 });
    await collection.createIndex({ identityKey: 1 }, { unique: true });
};

let authSubjectIndexesReady: Promise<void> | undefined;

/** Create the indexes once per process (startup in Docker, first login in Lambda). */
export const ensureAuthSubjectIndexes = (): Promise<void> => {
    if (!authSubjectIndexesReady) {
        authSubjectIndexesReady = createAuthSubjectIndexes().catch(error => {
            authSubjectIndexesReady = undefined;
            console.error('Unable to create AuthSubject indexes:', error);
            throw error;
        });
    }
    return authSubjectIndexesReady;
};

const MONGO_DUPLICATE_KEY = 11000;

const isDuplicateKeyError = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === MONGO_DUPLICATE_KEY;

/**
 * Shared upsert for both `getOrCreateAuthSubject` and `getOrCreateAuthSubjectLinkedTo`.
 *
 * Two concurrent first logins for the same identity can both miss the lookup
 * and race on the insert; the unique `identityKey` index rejects the loser
 * with E11000. Retrying once then finds the winner's document and only runs
 * the `$set` half of the upsert. `subjectForInsert` only takes effect when this
 * `identityKey` doesn't exist yet (`$setOnInsert`) — an existing record always
 * keeps its own `subject`, regardless of what's passed here.
 */
const upsertAuthSubject = async (
    identityKey: string,
    subjectForInsert: string,
    attrs: AuthSubjectAttributes
): Promise<MongoAuthSubjectType> => {
    await ensureAuthSubjectIndexes();
    const now = new Date();
    const fields: Partial<MongoAuthSubjectType> = {
        lastLoginAt: now,
        emailVerified: attrs.emailVerified,
    };
    if (attrs.email !== undefined) fields.email = attrs.email;
    if (attrs.displayName !== undefined) fields.displayName = attrs.displayName;
    if (attrs.pictureUrl !== undefined) fields.pictureUrl = attrs.pictureUrl;

    const upsert = () =>
        getAuthSubjectsCollection().findOneAndUpdate(
            { identityKey },
            {
                $setOnInsert: { subject: subjectForInsert, identityKey, createdAt: now },
                $set: fields,
            },
            { upsert: true, returnDocument: 'after' }
        );

    let record: MongoAuthSubjectType | null;
    try {
        record = await upsert();
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        record = await upsert();
    }
    if (!record) throw new Error('Unable to persist authentication subject');
    return record;
};

/** Persist a random, permanent subject independently of Firebase and UserKey. */
export const getOrCreateAuthSubject = (
    identityKey: string,
    attrs: AuthSubjectAttributes
): Promise<MongoAuthSubjectType> => upsertAuthSubject(identityKey, randomUUID(), attrs);

/**
 * Same as `getOrCreateAuthSubject`, but a brand-new `identityKey` adopts the given
 * `subject` instead of minting a random one — used to unify a native social sign-in
 * onto an already-existing email-code identity for the same verified email. If
 * `identityKey` already has its own record (e.g. this provider/sub was seen before),
 * that record's existing `subject` is kept untouched; it is never overwritten.
 */
export const getOrCreateAuthSubjectLinkedTo = (
    identityKey: string,
    subject: string,
    attrs: AuthSubjectAttributes
): Promise<MongoAuthSubjectType> => upsertAuthSubject(identityKey, subject, attrs);

/**
 * Publish a verified school-email association without changing the subject or
 * login freshness of an existing record. The generation is atomic with the
 * mapping write, so cleanup of an older captured generation cannot remove it.
 * A conflicting or unverified existing record is deliberately left untouched.
 */
export const claimVerifiedSchoolEmailSubject = async (
    email: string,
    subject: string,
    exactVerified: boolean
): Promise<boolean> => {
    await ensureAuthSubjectIndexes();
    const identityKey = `email:${email}`;
    const now = new Date();
    const filter = { identityKey, subject, emailVerified: true };
    const update = {
        $set: { schoolLinkVersion: randomUUID() },
        $setOnInsert: { email, createdAt: now, lastLoginAt: now },
        // Only an exact verified school assertion makes a tentative personal
        // reservation independently committed; do not widen the trust rule.
        ...(exactVerified ? { $unset: { reservedBy: '' as const } } : {}),
    };
    try {
        return Boolean(
            await getAuthSubjectsCollection().findOneAndUpdate(filter, update, {
                upsert: true,
                returnDocument: 'after',
            })
        );
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        // A concurrent insert may already have committed this same mapping.
        // Retry without upsert; conflicting/unverified subjects stay untouched.
        return Boolean(
            await getAuthSubjectsCollection().findOneAndUpdate(filter, update, {
                returnDocument: 'after',
            })
        );
    }
};

/** Read-only lookup used to find an existing identity to link a new one to. */
export const findAuthSubjectByIdentityKey = (
    identityKey: string
): Promise<MongoAuthSubjectType | null> => getAuthSubjectsCollection().findOne({ identityKey });
