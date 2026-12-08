import { findAuthSubjectByIdentityKey, getAuthSubjectsCollection } from '../models/AuthSubject';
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
    /** Identities whose email demotion could not finish and need another cleanup attempt. */
    deferredIdentities?: number;
}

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
export const canDeletePersonalEmailSubject = async (
    address: string,
    subject: string,
    account: ClassLinkDeletionAccount,
    { accountDeleted = false }: { accountDeleted?: boolean } = {}
): Promise<boolean> => {
    const record = await findAuthSubjectByIdentityKey(`email:${address}`);
    if (!record || record.subject !== subject) return false;
    const contact = account.contactMethod;
    if (
        !accountDeleted &&
        contact?.type === 'email' &&
        contact.value.trim().toLowerCase() === address
    )
        return false;
    return !(await findUserKeyByContactMethod({ type: 'email', value: address }));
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
                await lock.assertHeld();
                const removed = await getClassLinkIdentitiesCollection().deleteOne({
                    identityKey: current.identityKey,
                    primaryDid: current.primaryDid ?? { $exists: false },
                    firebaseUid: current.firebaseUid,
                    subject: current.subject,
                    updatedAt: current.updatedAt,
                    primaryEmail: { $exists: false },
                });
                if (!removed.deletedCount) {
                    deferred.add(fresh.identityKey);
                    return;
                }
                identities.push(current);
                // Don't remove a newly created identity's accompanying subject.
                if (
                    await getClassLinkIdentitiesCollection().findOne({
                        identityKey: current.identityKey,
                    })
                )
                    return;
                const live =
                    !accountDeleted && account.primaryDid
                        ? await findUserKeyByDid(account.primaryDid)
                        : null;
                const currentAccount = live
                    ? { ...account, contactMethod: live.contactMethod }
                    : account;
                const address = current.personalEmail?.trim().toLowerCase();
                if (
                    address &&
                    (await canDeletePersonalEmailSubject(address, current.subject, currentAccount, {
                        accountDeleted,
                    }))
                ) {
                    await lock.assertHeld();
                    authSubjects += (
                        await getAuthSubjectsCollection().deleteOne({
                            identityKey: `email:${address}`,
                            subject: current.subject,
                        })
                    ).deletedCount;
                }
                await lock.assertHeld();
                if (
                    await getClassLinkIdentitiesCollection().findOne({
                        identityKey: current.identityKey,
                    })
                )
                    return;
                authSubjects += (
                    await getAuthSubjectsCollection().deleteMany({
                        identityKey: current.identityKey,
                    })
                ).deletedCount;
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
