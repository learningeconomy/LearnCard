import type { Collection, Filter, UpdateFilter } from 'mongodb';
import mongodb from '@mongo';
import type { SealedStateStudentId } from '@helpers/classlinkPii.helpers';

export const CLASSLINK_IDENTITIES_COLLECTION = 'classlinkidentities';

export interface MongoClassLinkIdentityType {
    identityKey: string;
    tenantId: string;
    sub: string;
    role: string;
    /**
     * The real school email from the id_token, when ClassLink sent one. Never a synthetic
     * `@users.classlink.invalid` address (see syntheticEmail.helpers.ts).
     */
    email?: string;
    /**
     * Every school email this identity has had (lowercased), the current one included. Lets a
     * backup sealed to an earlier address be checked after the district changes it (LC-2485):
     * if another identity now has that old address, its reset codes are refused. Written by
     * `upsertClassLinkIdentity` only; removed with the identity.
     */
    pastSchoolEmails?: string[];
    /** Legacy plaintext field. Never written; removed on every write and by cleanup. */
    stateStudentId?: string | null;
    /** AES-256-GCM payload from sealStateStudentId, kept only until stateStudentIdExpiresAt. */
    stateStudentIdEnc?: string;
    stateStudentIdExpiresAt?: Date;
    state: string;
    firebaseUid: string;
    subject: string;
    /**
     * The wallet DID of the account this identity belongs to, recorded whenever the
     * identity is resolved for an authenticated DID and on School Connect. Keeps the link
     * when the account's Firebase provider is replaced (recovery rebind, Keycloak cutover).
     */
    primaryDid?: string;
    lastAuthTime: Date;
    /** Last trusted ClassLink assertion of the exact school email address. */
    verifiedSchoolEmail?: { address: string; at: Date };
    /**
     * The latest fresh sign-in to a Firebase login (`uid`) other than ClassLink's (LC-2409): an
     * email-code sign-in with that login's own email (`firebase.verifyLoginCode`), or a
     * client-side one (email link, Google, Apple, phone) reported with its ID token
     * (`classlink.recordRecentSignIn`, its `auth_time`). Counts as a recent sign-in
     * (`hasRecentSignIn`) only while `uid` is still `firebaseUid`.
     */
    lastFirebaseSignIn?: { uid: string; at: Date };
    isMinorHint?: boolean;
    /**
     * Whether `isMinorHint` rests on a recognized role (LC-2409): true when a sign-in found a
     * student (sticky with the hint) or its verified id_token carried a recognized role
     * (`classifyClassLinkRole`); false when the latest one carried none, so `isMinorHint: false`
     * only means "not known to be a student". Absent on identities written before this field;
     * those still have `role` (recorded since ClassLink SSO). Account continuity
     * (`getContinuityStudentStatus`) counts a non-student as confirmed only when `role` is a
     * known non-student role and this is not false; the student privacy lock still reads only
     * `isMinorHint`.
     */
    studentStatusKnown?: boolean;
    personalEmail?: string;
    personalEmailVerifiedAt?: Date;
    /**
     * The personal email promoted to the account's sign-in email (LC-2409). `pending` is
     * written before any Firebase write and `active` is the completion marker; demote, remove
     * and the continuity reconcile act on both. Demote restores `prevContactMethod` exactly and
     * puts T on its synthetic address (never `prevFirebaseEmail`).
     */
    primaryEmail?: ClassLinkPrimaryEmail;
    /** A demote that could not run (busy lock or failure); the continuity reconcile retries it. */
    demotePending?: { reason: string; at: Date };
    /**
     * The last completed demote (LC-2409): the uid it restored, the promoted addresses it took
     * off that uid and the recorded previous Firebase email. With no `primaryEmail`, a uid that
     * holds one of `emails` again (a promote write that outlived the lock) is drift, repaired by
     * the continuity reconcile back to the synthetic address (`restoredSignInEmail`).
     * `prevFirebaseEmail` is kept for the record only; it is never restored.
     */
    demotedPrimaryEmail?: {
        uid: string;
        emails: string[];
        prevFirebaseEmail: string | null;
        at: Date;
    };
    createdAt: Date;
    updatedAt: Date;
}

export interface ClassLinkPrimaryEmail {
    /** The personal address, lowercased. */
    email: string;
    /** The Firebase uid that holds it (`identity.firebaseUid` at promotion, called T). */
    uid: string;
    /**
     * T's Firebase email before the promotion (null: none). Told when the sign-in email
     * changes; never restored (a demote puts T on its synthetic address).
     */
    prevFirebaseEmail: string | null;
    /** The account's contact method before the promotion. */
    prevContactMethod?: { type: 'email' | 'phone'; value: string };
    /**
     * While `pending`: an earlier promoted address this change replaces, which T's Firebase
     * email and the contact may still hold if the change stopped before its Firebase write.
     * Treated like `email` by plan and demote; dropped once the change is `active`.
     */
    replacedEmail?: string;
    /**
     * While `pending`: the token of the `email:<email>` AuthSubject reservation the verify that
     * wrote this record inserted (or took over). Demote and the reconcile release that
     * reservation with the record; dropped once `active`.
     */
    reservedBy?: string;
    state: 'pending' | 'active';
    at: Date;
}

type StateStudentIdField = 'stateStudentId' | 'stateStudentIdEnc' | 'stateStudentIdExpiresAt';
const STATE_STUDENT_ID_UNSET = {
    sourcedId: '',
    stateStudentId: '',
    stateStudentIdEnc: '',
    stateStudentIdExpiresAt: '',
} as const;
const LEGACY_STATE_STUDENT_ID_UNSET = { stateStudentId: '', sourcedId: '' } as const;

export type ClassLinkIdentityInput = Omit<
    MongoClassLinkIdentityType,
    'createdAt' | 'updatedAt' | 'pastSchoolEmails' | StateStudentIdField
> & {
    /** The sealed ID from this sign-in. Null clears any ID stored by an earlier sign-in. */
    sealedStateStudentId: SealedStateStudentId | null;
};

export const getClassLinkIdentitiesCollection = (): Collection<MongoClassLinkIdentityType> =>
    mongodb.collection<MongoClassLinkIdentityType>(CLASSLINK_IDENTITIES_COLLECTION);

const MONGO_DUPLICATE_KEY = 11000;
const isDuplicateKeyError = (error: unknown): boolean =>
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === MONGO_DUPLICATE_KEY;

let classLinkIdentityIndexesReady: Promise<void> | undefined;

export const ensureClassLinkIdentityIndexes = (): Promise<void> => {
    if (!classLinkIdentityIndexesReady) {
        classLinkIdentityIndexesReady = Promise.all([
            getClassLinkIdentitiesCollection().createIndex({ identityKey: 1 }, { unique: true }),
            getClassLinkIdentitiesCollection().createIndex({ firebaseUid: 1 }),
            getClassLinkIdentitiesCollection().createIndex({ subject: 1 }),
            getClassLinkIdentitiesCollection().createIndex({ primaryDid: 1 }, { sparse: true }),
            // Login-time lookups: the orphan guard (by promoted uid) and the school-email alias.
            getClassLinkIdentitiesCollection().createIndex(
                { 'primaryEmail.uid': 1 },
                { sparse: true }
            ),
            getClassLinkIdentitiesCollection().createIndex({ email: 1 }, { sparse: true }),
            getClassLinkIdentitiesCollection().createIndex(
                { stateStudentIdExpiresAt: 1 },
                { sparse: true }
            ),
        ])
            .then(() => undefined)
            .catch(error => {
                classLinkIdentityIndexesReady = undefined;
                throw error;
            });
    }
    return classLinkIdentityIndexesReady;
};

export const upsertClassLinkIdentity = async (
    input: ClassLinkIdentityInput
): Promise<MongoClassLinkIdentityType> => {
    await ensureClassLinkIdentityIndexes();
    const now = new Date();
    const { identityKey, sealedStateStudentId, ...rest } = input;
    // Optional fields that are absent keep their stored value rather than becoming null.
    const fields = Object.fromEntries(
        Object.entries(rest).filter(([, value]) => value !== undefined)
    ) as Partial<typeof rest>;
    const schoolEmail = fields.email?.trim().toLowerCase();
    const upsert = () =>
        getClassLinkIdentitiesCollection().findOneAndUpdate(
            { identityKey },
            {
                $setOnInsert: { identityKey, createdAt: now },
                $set: { ...fields, ...sealedStateStudentId, updatedAt: now },
                ...(schoolEmail ? { $addToSet: { pastSchoolEmails: schoolEmail } } : {}),
                $unset: sealedStateStudentId
                    ? LEGACY_STATE_STUDENT_ID_UNSET
                    : STATE_STUDENT_ID_UNSET,
            },
            { upsert: true, returnDocument: 'after' }
        );

    let record: MongoClassLinkIdentityType | null;
    try {
        record = await upsert();
    } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        record = await upsert();
    }
    if (!record) throw new Error('Unable to persist ClassLink identity');
    return record;
};

export const findClassLinkIdentityByFirebaseUid = (
    firebaseUid: string
): Promise<MongoClassLinkIdentityType | null> =>
    getClassLinkIdentitiesCollection().findOne({ firebaseUid });

/** Identities recorded for any of the given wallet DIDs (see `primaryDid`). */
export const findClassLinkIdentitiesByPrimaryDids = (
    dids: string[]
): Promise<MongoClassLinkIdentityType[]> =>
    dids.length
        ? getClassLinkIdentitiesCollection()
              .find({ primaryDid: { $in: dids } })
              .toArray()
        : Promise.resolve([]);

/** Identities whose AuthSubject subject is one of `subjects`. */
export const findClassLinkIdentitiesBySubjects = (
    subjects: string[]
): Promise<MongoClassLinkIdentityType[]> =>
    subjects.length
        ? getClassLinkIdentitiesCollection()
              .find({ subject: { $in: subjects } })
              .toArray()
        : Promise.resolve([]);

/**
 * Record the account DID on an identity. By default it only fills an unset `primaryDid`, so an
 * account that merely matches the identity some other way cannot take it over. Pass `replace`
 * (the DID that is recorded now) to swap it; the update is skipped if the recorded DID changed
 * meanwhile. School Connect reassigns `primaryDid` explicitly through `upsertClassLinkIdentity`.
 * Returns whether the identity changed.
 */
export const setClassLinkIdentityPrimaryDid = async (
    identityKey: string,
    primaryDid: string,
    { replace }: { replace?: string } = {}
): Promise<boolean> =>
    (
        await getClassLinkIdentitiesCollection().updateOne(
            replace
                ? { identityKey, primaryDid: replace }
                : ({
                      identityKey,
                      $or: [{ primaryDid: { $exists: false } }, { primaryDid: null }],
                  } as Filter<MongoClassLinkIdentityType>),
            { $set: { primaryDid, updatedAt: new Date() } }
        )
    ).modifiedCount > 0;

/**
 * Forget a recorded DID, only while it is still `expected` (so a concurrent re-record wins).
 * Used when the recorded account no longer exists and the identity should be recorded again
 * by the next wallet created after a fresh ClassLink sign-in.
 */
export const clearClassLinkIdentityPrimaryDid = async (
    identityKey: string,
    expected: string
): Promise<boolean> =>
    (
        await getClassLinkIdentitiesCollection().updateOne(
            { identityKey, primaryDid: expected },
            { $unset: { primaryDid: '' }, $set: { updatedAt: new Date() } }
        )
    ).modifiedCount > 0;

export const findClassLinkIdentityByIdentityKey = (
    identityKey: string
): Promise<MongoClassLinkIdentityType | null> =>
    getClassLinkIdentitiesCollection().findOne({ identityKey });

/**
 * Set fields on an identity. `expected` adds conditions to the match (a compare-and-set):
 * returns null when the identity is missing or no longer matches them.
 */
export const updateClassLinkIdentity = async (
    identityKey: string,
    partial: Partial<
        Omit<MongoClassLinkIdentityType, 'identityKey' | 'createdAt' | StateStudentIdField>
    >,
    expected: Filter<MongoClassLinkIdentityType> = {}
): Promise<MongoClassLinkIdentityType | null> => {
    const result = await getClassLinkIdentitiesCollection().findOneAndUpdate(
        { ...expected, identityKey },
        {
            $set: { ...partial, updatedAt: new Date() },
            $unset: LEGACY_STATE_STUDENT_ID_UNSET,
        } as UpdateFilter<MongoClassLinkIdentityType>,
        { returnDocument: 'after' }
    );
    return result;
};

/**
 * Remove an expired state ID only if it is still the one that was read, so a lazy clear
 * never removes the ID from a newer sign-in.
 */
export const clearStateStudentIdIfUnchanged = async (
    identity: Pick<
        MongoClassLinkIdentityType,
        'identityKey' | 'stateStudentIdEnc' | 'stateStudentIdExpiresAt'
    >
): Promise<boolean> => {
    const result = await getClassLinkIdentitiesCollection().updateOne(
        {
            identityKey: identity.identityKey,
            stateStudentIdEnc: identity.stateStudentIdEnc ?? { $exists: false },
            stateStudentIdExpiresAt: identity.stateStudentIdExpiresAt ?? { $exists: false },
        } as Filter<MongoClassLinkIdentityType>,
        { $unset: STATE_STUDENT_ID_UNSET }
    );
    return result.modifiedCount > 0;
};

const expiredStateStudentIdFilter = (now: Date): Filter<MongoClassLinkIdentityType> => ({
    $or: [
        { stateStudentId: { $exists: true } },
        { stateStudentIdExpiresAt: { $lte: now } },
        { stateStudentIdEnc: { $exists: true }, stateStudentIdExpiresAt: { $exists: false } },
    ],
});

export const countExpiredStateStudentIds = (now = new Date()): Promise<number> =>
    getClassLinkIdentitiesCollection().countDocuments(expiredStateStudentIdFilter(now));

/** Remove every expired (or legacy plaintext) state ID. Returns the number of records changed. */
export const clearExpiredStateStudentIds = async (now = new Date()): Promise<number> =>
    (
        await getClassLinkIdentitiesCollection().updateMany(expiredStateStudentIdFilter(now), {
            $unset: STATE_STUDENT_ID_UNSET,
        })
    ).modifiedCount;

// This audit field is removed with the account during account deletion.
export const deleteClassLinkIdentitiesByFirebaseUid = async (
    firebaseUid: string
): Promise<number> =>
    (await getClassLinkIdentitiesCollection().deleteMany({ firebaseUid })).deletedCount;

/** Delete identities by identity key. Returns the number deleted. */
export const deleteClassLinkIdentitiesByIdentityKeys = async (
    identityKeys: string[]
): Promise<number> =>
    identityKeys.length
        ? (
              await getClassLinkIdentitiesCollection().deleteMany({
                  identityKey: { $in: identityKeys },
              })
          ).deletedCount
        : 0;
