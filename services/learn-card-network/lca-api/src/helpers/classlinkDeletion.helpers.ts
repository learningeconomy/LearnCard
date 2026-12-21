import { randomUUID } from 'node:crypto';
import type { ObjectId, WithId } from 'mongodb';
import {
    getClassLinkSubjectCleanupCollection,
    ensureClassLinkSubjectCleanupIndexes,
    type ClassLinkSubjectCleanup,
} from '../models/ClassLinkSubjectCleanup';
import { getAuthSubjectsCollection, type MongoAuthSubjectType } from '../models/AuthSubject';
import {
    getClassLinkIdentitiesCollection,
    type MongoClassLinkIdentityType,
} from '../models/ClassLinkIdentity';
import { CLASSLINK_PRIVACY_LOCK_SOURCE, clearPrivacyLocks } from '../models/Preferences';
import { deleteTranscriptRequestsForAccount } from '../models/TranscriptRequest';
import {
    findUserKeyByContactMethod,
    findUserKeyByDid,
    type MongoUserKeyType,
} from '../models/UserKey';
import {
    getAccountDids,
    getOwningFirebaseUids,
    matchClassLinkIdentitiesForAccount,
} from './classlinkContext.helpers';
import {
    demotePersonalEmail,
    getEmailChangeLockKey,
    withEmailChangeLockRetry,
} from './classlinkPrimaryEmail.helpers';
import { getAdminAuth } from './firebaseAdminAuth.helpers';

export type ClassLinkDeletionAccount = Pick<
    MongoUserKeyType,
    'authProviders' | 'primaryDid' | 'linkedDids'
> &
    Partial<Pick<MongoUserKeyType, 'contactMethod'>>;

export interface ClassLinkDeletionResult {
    identities: number;
    transcriptRequests: number;
    authSubjects: number;
    /** Preferences records whose ClassLink privacy lock was removed. */
    privacyLocks: number;
    /** Identities whose demotion or dependent cleanup needs another attempt. */
    deferredIdentities?: number;
}

/**
 * Protect current email mappings across account contact, school identity and
 * personal-email ownership. Releasing a personal email excludes only that
 * identity's personal link, never its school email or another identity's link.
 * School alias eligibility and expiry remain the responsibility of sign-in;
 * cleanup conservatively preserves an address still recorded by its subject.
 */
const hasCurrentEmailSubjectOwner = async (
    address: string,
    subject: string,
    releasingIdentityKey?: string
): Promise<boolean> => {
    if (await findUserKeyByContactMethod({ type: 'email', value: address })) return true;
    const otherIdentity = releasingIdentityKey
        ? { identityKey: { $ne: releasingIdentityKey } }
        : {};
    return Boolean(
        await getClassLinkIdentitiesCollection().findOne({
            subject,
            $or: [
                { email: address },
                { ...otherIdentity, personalEmail: address },
                { ...otherIdentity, 'primaryEmail.email': address },
                { ...otherIdentity, 'primaryEmail.replacedEmail': address },
            ],
        })
    );
};

/**
 * Whether `email:<address>` may be removed with the ClassLink data. It is kept when it is
 * (or may be) another sign-in for a live account: the account's own contact email, or any
 * account's contact email. Only a personal email that the personal-email flow linked to
 * this identity's subject, and that nothing else signs in with, is removed. Also used when
 * a student replaces their personal email, to release the old address.
 *
 * `accountDeleted`: the account itself is gone, so its (former) contact no longer signs in
 * and is not checked; any other account's contact still keeps the subject.
 */
type EmailReleaseOptions = { accountDeleted?: boolean; releasingIdentityKey?: string };

const readReleasablePersonalEmailSubject = async (
    address: string,
    subject: string,
    account: ClassLinkDeletionAccount,
    { accountDeleted = false, releasingIdentityKey }: EmailReleaseOptions = {}
): Promise<WithId<MongoAuthSubjectType> | null> => {
    const record = await getAuthSubjectsCollection().findOne({
        identityKey: `email:${address}`,
        subject,
    });
    if (!record) return null;
    const contact = account.contactMethod;
    if (
        !accountDeleted &&
        contact?.type === 'email' &&
        contact.value.trim().toLowerCase() === address
    )
        return null;
    return (await hasCurrentEmailSubjectOwner(address, subject, releasingIdentityKey))
        ? null
        : record;
};

export const canDeletePersonalEmailSubject = async (
    address: string,
    subject: string,
    account: ClassLinkDeletionAccount,
    options: EmailReleaseOptions = {}
): Promise<boolean> =>
    Boolean(await readReleasablePersonalEmailSubject(address, subject, account, options));

/** Compare the captured generation on the same document as the delete. */
const authSubjectGenerationFilter = (subject: ClassLinkSubjectCleanup['subjects'][number]) => ({
    _id: subject.id,
    subject: subject.subject,
    lastLoginAt: subject.lastLoginAt,
    reservedBy: subject.reservedBy ?? { $exists: false },
    schoolLinkVersion: subject.schoolLinkVersion ?? { $exists: false },
});

/** Release an explicitly removed personal link only if the email mapping is still
 * the same unowned generation observed before checking its current owners. */
export const releaseUnownedPersonalEmailSubject = async (
    address: string,
    subject: string,
    account: ClassLinkDeletionAccount,
    lock: { assertHeld: () => Promise<void> },
    options: EmailReleaseOptions = {}
): Promise<number> => {
    const record = await readReleasablePersonalEmailSubject(address, subject, account, options);
    if (!record) return 0;
    await lock.assertHeld();
    return (
        await getAuthSubjectsCollection().deleteOne({
            ...authSubjectGenerationFilter({
                id: record._id,
                subject: record.subject,
                lastLoginAt: record.lastLoginAt,
                reservedBy: record.reservedBy,
                schoolLinkVersion: record.schoolLinkVersion,
                personalEmail: true,
            }),
            identityKey: record.identityKey,
        })
    ).deletedCount;
};

/** Persist dependent record generations before deleting the identity. If this write
 * fails, the identity remains available for retry. No email address is copied into the
 * checkpoint; the live AuthSubject supplies it when the checkpoint is processed.
 */
export const prepareClassLinkSubjectCleanup = async (
    identity: MongoClassLinkIdentityType & { _id: ObjectId },
    lockKey: string,
    accountDid?: string,
    preserveAddress?: string
): Promise<ClassLinkSubjectCleanup> => {
    await ensureClassLinkSubjectCleanupIndexes();
    const subjects: ClassLinkSubjectCleanup['subjects'] = [];
    const school = await getAuthSubjectsCollection().findOne({
        identityKey: identity.identityKey,
        subject: identity.subject,
    });
    if (school)
        subjects.push({
            id: school._id,
            subject: school.subject,
            lastLoginAt: school.lastLoginAt,
            ...(school.schoolLinkVersion ? { schoolLinkVersion: school.schoolLinkVersion } : {}),
            personalEmail: false,
            ...(school.reservedBy ? { reservedBy: school.reservedBy } : {}),
        });
    const address = identity.personalEmail?.trim().toLowerCase();
    if (address && address !== preserveAddress) {
        const personal = await getAuthSubjectsCollection().findOne({
            identityKey: `email:${address}`,
            subject: identity.subject,
        });
        if (personal)
            subjects.push({
                id: personal._id,
                subject: personal.subject,
                lastLoginAt: personal.lastLoginAt,
                ...(personal.schoolLinkVersion
                    ? { schoolLinkVersion: personal.schoolLinkVersion }
                    : {}),
                personalEmail: true,
                ...(personal.reservedBy ? { reservedBy: personal.reservedBy } : {}),
            });
    }
    const checkpoint: ClassLinkSubjectCleanup = {
        _id: identity._id,
        generation: randomUUID(),
        identityKey: identity.identityKey,
        lockKey,
        ...(accountDid ? { accountDid } : {}),
        nextAttemptAt: new Date(),
        identityUpdatedAt: identity.updatedAt,
        subjects,
    };
    await getClassLinkSubjectCleanupCollection().replaceOne({ _id: checkpoint._id }, checkpoint, {
        upsert: true,
    });
    return checkpoint;
};

/** Complete dependent cleanup only after the original identity is gone. Re-check
 * current sign-in ownership and compare the captured AuthSubject generations. A
 * newly enrolled identity or a subsequently used sign-in never loses its mapping.
 * Database failures propagate and leave the durable checkpoint for a later retry.
 */
export const finishClassLinkSubjectCleanup = async (
    checkpoint: ClassLinkSubjectCleanup,
    lock: { assertHeld: () => Promise<void> }
): Promise<number> => {
    const stillExists = () =>
        getClassLinkIdentitiesCollection().findOne({ identityKey: checkpoint.identityKey });
    const checkpointFilter = { _id: checkpoint._id, generation: checkpoint.generation };
    if (!(await getClassLinkSubjectCleanupCollection().findOne(checkpointFilter))) return 0;
    const existing = await stillExists();
    // A preparatory checkpoint may be visible before the identity CAS completes.
    // Leave it in place while that original identity still exists.
    if (existing?._id.equals(checkpoint._id)) {
        await lock.assertHeld();
        // A successful ClassLink sign-in upserts updatedAt; refreshing the
        // original row invalidates its old CAS. While unchanged, retain the
        // checkpoint for the authorized cascade rather than inferring permission
        // for the dependent-cleanup worker to delete a live identity.
        if (existing.updatedAt.getTime() !== checkpoint.identityUpdatedAt.getTime()) {
            await discardClassLinkSubjectCleanup(checkpoint);
        } else {
            await postponeClassLinkSubjectCleanup(checkpoint);
        }
        return 0;
    }
    // A replacement school identity can own the school sign-in without owning
    // every dependent personal-email record. Evaluate each captured record
    // independently rather than retiring the entire checkpoint.
    let count = 0;
    for (const subject of checkpoint.subjects) {
        const filter = authSubjectGenerationFilter(subject);
        const current = await getAuthSubjectsCollection().findOne(filter);
        if (!current) continue;
        if (subject.personalEmail) {
            if (!current.identityKey.startsWith('email:')) continue;
            const address = current.identityKey.slice('email:'.length);
            if (await hasCurrentEmailSubjectOwner(address, subject.subject)) continue;
        } else if (current.identityKey !== checkpoint.identityKey) continue;
        await lock.assertHeld();
        // Any current school identity keeps its school sign-in. The separate,
        // ownership-checked personal email cleanup still runs.
        if (!subject.personalEmail && (await stillExists())) continue;
        count += (
            await getAuthSubjectsCollection().deleteOne({
                ...filter,
                identityKey: current.identityKey,
            })
        ).deletedCount;
    }
    await lock.assertHeld();
    await getClassLinkSubjectCleanupCollection().deleteOne(checkpointFilter);
    return count;
};

/** Remove only this exact preparation when the conditional identity delete misses. */
export const discardClassLinkSubjectCleanup = async (
    checkpoint: ClassLinkSubjectCleanup
): Promise<void> => {
    await getClassLinkSubjectCleanupCollection().deleteOne({
        _id: checkpoint._id,
        generation: checkpoint.generation,
    });
};

/** Delay a failed or unfinished checkpoint so one blocked item cannot starve the sweep. */
export const postponeClassLinkSubjectCleanup = async (
    checkpoint: ClassLinkSubjectCleanup
): Promise<void> => {
    await getClassLinkSubjectCleanupCollection().updateOne(
        { _id: checkpoint._id, generation: checkpoint.generation },
        { $set: { nextAttemptAt: new Date(Date.now() + 15 * 60_000) } }
    );
};

/**
 * Server-side cascade for deleting an account's ClassLink data. Removes every ClassLink
 * identity the account owns (by Firebase uid, Keycloak subject or recorded DID; never one whose
 * recorded DID belongs to another live account, see `findClassLinkIdentitiesForAccount`), the
 * `classlink:` AuthSubjects for those identities, the `email:` AuthSubject the
 * personal-email flow created (only when no account signs in with that address), the
 * account's transcript requests, and (with `clearPrivacyLock`, only when the account itself
 * has been deleted) the ClassLink-sourced privacy lock on the account's preferences. The
 * minor preference values are left as they are, so nothing is silently re-enabled.
 *
 * Deliberately kept: school-email `email:` subjects, which may be the user's existing
 * email-code sign-in, and Google/Apple subjects. Idempotent: a second call deletes nothing.
 *
 * LC-2409: a promoted personal email is demoted first (`demotePersonalEmail`, reason
 * `account_deleted` or `data_deleted`). An identity whose demote fails is kept for a retry.
 * On a live account the demote revokes T's sessions (its email changes back). `accountDeleted`
 * (the account's key is already gone) lets the personal `email:` subject go even though the
 * deleted account's contact was that address.
 */
export const deleteClassLinkDataForAccount = async (
    account: ClassLinkDeletionAccount,
    options: { clearPrivacyLock?: boolean; accountDeleted?: boolean } = {}
): Promise<ClassLinkDeletionResult> => {
    const matched = await matchClassLinkIdentitiesForAccount(account);
    // Orphaned matches (their recorded account was deleted and its cascade did not finish)
    // are removed too: no live account loses anything, and leaving them would keep a deleted
    // account's school data with nobody able to delete it.
    const candidates = [...matched.identities, ...matched.orphaned];
    const accountDeleted = options.accountDeleted ?? false;
    const deferred = new Set<string>();
    const identities: MongoClassLinkIdentityType[] = [];
    let authSubjects = 0;
    await ensureClassLinkSubjectCleanupIndexes();
    const pending = getClassLinkSubjectCleanupCollection().find({
        accountDid: { $in: getAccountDids(account) },
    });
    for await (const checkpoint of pending) {
        try {
            authSubjects += await withEmailChangeLockRetry(checkpoint.lockKey, lock =>
                finishClassLinkSubjectCleanup(checkpoint, lock)
            );
        } catch {
            deferred.add(checkpoint.identityKey);
            await postponeClassLinkSubjectCleanup(checkpoint).catch(() => undefined);
        }
    }
    for (const candidate of candidates) {
        const reason = accountDeleted ? 'account_deleted' : 'data_deleted';
        // Even an identity without a promotion must hold the account email lock
        // through its fresh read, demotion, deletion and subject cleanup.
        const lockDid = candidate.primaryDid || account.primaryDid;
        const lockKey = lockDid ? await getEmailChangeLockKey(lockDid) : candidate.identityKey;
        let failedPromotion = candidate.primaryEmail;
        try {
            await withEmailChangeLockRetry(lockKey, async lock => {
                const freshMatches = await matchClassLinkIdentitiesForAccount(account);
                const fresh = [...freshMatches.identities, ...freshMatches.orphaned].find(
                    identity => identity.identityKey === candidate.identityKey
                );
                if (!fresh) return;
                if (fresh.primaryDid !== candidate.primaryDid) {
                    deferred.add(fresh.identityKey);
                    return;
                }
                failedPromotion = fresh.primaryEmail;
                if (fresh.primaryEmail)
                    await demotePersonalEmail({
                        auth: getAdminAuth(),
                        identity: fresh,
                        reason,
                        lock,
                    });
                const current = await getClassLinkIdentitiesCollection().findOne({
                    identityKey: fresh.identityKey,
                });
                if (!current) return;
                if (
                    current.primaryEmail ||
                    current.primaryDid !== fresh.primaryDid ||
                    current.firebaseUid !== fresh.firebaseUid ||
                    current.subject !== fresh.subject
                ) {
                    deferred.add(fresh.identityKey);
                    return;
                }
                const live =
                    !accountDeleted && account.primaryDid
                        ? await findUserKeyByDid(account.primaryDid)
                        : null;
                const contact = accountDeleted ? undefined : (live ?? account).contactMethod;
                const preserveAddress =
                    contact?.type === 'email' ? contact.value.trim().toLowerCase() : undefined;
                await lock.assertHeld();
                const checkpoint = await prepareClassLinkSubjectCleanup(
                    current,
                    lockKey,
                    account.primaryDid || current.primaryDid,
                    preserveAddress
                );
                await lock.assertHeld();
                const removed = await getClassLinkIdentitiesCollection().deleteOne({
                    _id: current._id,
                    identityKey: current.identityKey,
                    primaryDid: current.primaryDid ?? { $exists: false },
                    firebaseUid: current.firebaseUid,
                    subject: current.subject,
                    updatedAt: current.updatedAt,
                    primaryEmail: { $exists: false },
                });
                if (!removed.deletedCount) {
                    await discardClassLinkSubjectCleanup(checkpoint);
                    deferred.add(fresh.identityKey);
                    return;
                }
                identities.push(current);
                authSubjects += await finishClassLinkSubjectCleanup(checkpoint, lock);
            });
        } catch {
            deferred.add(candidate.identityKey);
            console.warn('classlink.primary_email.demote_deferred', { reason });
            if (failedPromotion)
                await getClassLinkIdentitiesCollection()
                    .updateOne(
                        {
                            identityKey: candidate.identityKey,
                            'primaryEmail.uid': failedPromotion.uid,
                            'primaryEmail.at': failedPromotion.at,
                        },
                        {
                            $set: {
                                demotePending: { reason, at: new Date() },
                                updatedAt: new Date(),
                            },
                        }
                    )
                    .catch(() => undefined);
        }
    }

    // Includes the identities' uids unless another live account owns their history; never
    // re-add them here, or a stale-uid wallet could delete the owner's transcript rows.
    const firebaseUids = await getOwningFirebaseUids(account, matched);
    const dids = [
        ...getAccountDids(account),
        ...identities.map(identity => identity.primaryDid ?? ''),
    ];
    const transcriptRequests = await deleteTranscriptRequestsForAccount({ firebaseUids, dids });
    // Only lift the lock once the account itself is gone. A live student calling
    // deleteMyData must not be able to unlock minor preferences with one API call.
    const privacyLocks = options.clearPrivacyLock
        ? await clearPrivacyLocks(dids, CLASSLINK_PRIVACY_LOCK_SOURCE)
        : 0;
    return {
        identities: identities.length,
        transcriptRequests,
        authSubjects,
        privacyLocks,
        ...(deferred.size ? { deferredIdentities: deferred.size } : {}),
    };
};
