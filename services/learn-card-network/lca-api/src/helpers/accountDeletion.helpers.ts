import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import {
    completeDeletionReceipt,
    renewDeletionReceipt,
    type DeletionOutcome,
    type PendingAccountDeletion,
} from '../models/AccountDeletion';
import {
    deleteUserKeyByAuthProvider,
    findUserKeyByAuthProvider,
    findUserKeyByDid,
    getUserKeysCollection,
    type AuthProviderMapping,
    type MongoUserKeyType,
} from '../models/UserKey';
import { deleteClassLinkDataForAccount } from './classlinkDeletion.helpers';
import {
    withEmailChangeLock,
    withEmailChangeLockRetry,
    type EmailChangeLock,
} from './classlinkPrimaryEmail.helpers';
import { firebaseErrorCode } from './classlinkFirebaseUser.helpers';
import { getAdminAuth } from './firebaseAdminAuth.helpers';

const GENERATION_CLAIM = 'lcDeletionGeneration';

const firebaseAdmin = () => {
    const auth = getAdminAuth();
    if (!auth) throw new Error('Firebase account cleanup is unavailable');
    return auth;
};

// Serialize marker creation and the final read/delete across different operation IDs.
const withProviderLock = async <T>(uid: string, work: () => Promise<T>): Promise<T> => {
    try {
        return await withEmailChangeLockRetry(`deletion-generation:${uid}`, work);
    } catch (error) {
        if (error instanceof TRPCError && error.code === 'PRECONDITION_FAILED')
            throw new TRPCError({ code: 'CONFLICT', message: 'Deletion in progress' });
        throw error;
    }
};

/** Account lifecycle writes share the signing-DID lock and all relevant provider locks.
 * Sort/deduplicate providers so links involving two providers cannot deadlock. */
export const withAccountLifecycleLock = async <T>(
    provider: AuthProviderMapping | AuthProviderMapping[],
    did: string,
    work: (lock: EmailChangeLock) => Promise<T>
): Promise<T> => {
    const providerKeys = [
        ...new Set(
            (Array.isArray(provider) ? provider : [provider]).map(
                mapping =>
                    `account-lifecycle:provider:${JSON.stringify([mapping.type, mapping.id])}`
            )
        ),
    ].sort();
    const keys = [...providerKeys, `account-lifecycle:did:${did}`];
    const acquire = (index: number, held: EmailChangeLock[]): Promise<T> => {
        const key = keys[index];
        if (key === undefined)
            return work({
                assertHeld: async () => {
                    for (const lock of held) await lock.assertHeld();
                },
            });
        return withEmailChangeLock(key, lock => acquire(index + 1, [...held, lock]));
    };
    try {
        return await acquire(0, []);
    } catch (error) {
        if (
            error instanceof TRPCError &&
            error.code === 'PRECONDITION_FAILED' &&
            (error.cause as { reason?: unknown } | undefined)?.reason === 'busy'
        )
            throw new TRPCError({ code: 'CONFLICT', message: 'Account change in progress' });
        throw error;
    }
};

/** A replacement can reuse both the UID and the creation timestamp (second precision).
 * The Admin marker disappears with the original Firebase record. */
export const markFirebaseDeletionGeneration = async (uid: string): Promise<string | null> => {
    return withProviderLock(uid, async () => {
        const auth = firebaseAdmin();
        try {
            const user = await auth.getUser(uid);
            const existing = user.customClaims?.[GENERATION_CLAIM];
            if (typeof existing === 'string') return existing;
            const marker = randomUUID();
            await auth.setCustomUserClaims(uid, {
                ...user.customClaims,
                [GENERATION_CLAIM]: marker,
            });
            return marker;
        } catch (error) {
            if (firebaseErrorCode(error) === 'auth/user-not-found') return null;
            throw error;
        }
    });
};

type FirebaseRecordState = 'original' | 'gone' | 'unconfirmed';
const firebaseRecordState = async (
    pending: PendingAccountDeletion
): Promise<FirebaseRecordState> => {
    if (pending.firebaseGeneration === null) return 'gone';
    try {
        const user = await firebaseAdmin().getUser(pending.provider.id);
        // Earlier receipts have no marker. They require fresh authorization when
        // we cannot identify the original provider record.
        if (pending.firebaseGeneration === undefined) return 'unconfirmed';
        return user.customClaims?.[GENERATION_CLAIM] === pending.firebaseGeneration
            ? 'original'
            : 'gone';
    } catch (error) {
        if (firebaseErrorCode(error) === 'auth/user-not-found') return 'gone';
        throw error;
    }
};

/** The receipt was authorized with the original provider session and device signature.
 * Each step may be repeated after a lost response, including with no provider session. */
export const finishServerDeletion = async (
    id: string,
    pending: PendingAccountDeletion,
    lock?: EmailChangeLock
): Promise<DeletionOutcome> => {
    const { provider, account, keyId } = pending;
    if (!account.primaryDid)
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Account deletion is missing its signing identity',
        });
    if (!lock)
        return withAccountLifecycleLock(provider, account.primaryDid, held =>
            finishServerDeletion(id, pending, held)
        );
    const checkpoint = async (outcome: DeletionOutcome): Promise<DeletionOutcome> => {
        await lock.assertHeld();
        const completed = await completeDeletionReceipt(id, pending.startedAt, outcome);
        if (!completed.matchedCount)
            throw new TRPCError({ code: 'CONFLICT', message: 'Deletion in progress' });
        return outcome;
    };
    // Ambiguous ownership is terminal for this authorization, not an endless retry.
    // Persist a negative result, release the enrollment barrier, and require fresh
    // authenticated authorization before reopening the same receipt.
    const requireFreshAuthorization = () =>
        checkpoint({ success: false, firebaseUserDeleted: false, requiresReauthorization: true });
    const firebaseState =
        provider.type === 'firebase' ? await firebaseRecordState(pending) : 'gone';
    if (firebaseState === 'unconfirmed') return requireFreshAuthorization();
    const matchesAuthorizedAccount = (
        key: Pick<MongoUserKeyType, 'authProviders' | 'primaryDid' | 'linkedDids'>
    ) =>
        key.primaryDid === account.primaryDid &&
        key.authProviders?.some(
            mapping => mapping.type === provider.type && mapping.id === provider.id
        ) &&
        key.authProviders.every(
            mapping =>
                (mapping.type === provider.type && mapping.id === provider.id) ||
                account.authProviders.some(
                    original => original.type === mapping.type && original.id === mapping.id
                )
        ) &&
        (key.linkedDids ?? []).every(did => (account.linkedDids ?? []).includes(did));

    await lock.assertHeld();
    if (keyId) {
        const original = await getUserKeysCollection().findOne(
            { _id: keyId },
            { projection: { _id: 1, primaryDid: 1, authProviders: 1, linkedDids: 1 } }
        );
        await lock.assertHeld();
        if (
            original &&
            (!matchesAuthorizedAccount(original) ||
                !(await deleteUserKeyByAuthProvider(provider, keyId, account.primaryDid)))
        )
            return requireFreshAuthorization();
    }
    let live = await findUserKeyByAuthProvider(provider.type, provider.id);
    let didHolder = await findUserKeyByDid(account.primaryDid);
    if (live || didHolder) {
        if (firebaseState === 'original') {
            // A confirmed original provider generation and the same signing identity
            // still belong to the authorized deletion. Never remove a different DID,
            // another account's linked DID, or a key with newly linked providers.
            const sameAccount =
                live &&
                didHolder &&
                live._id &&
                didHolder._id &&
                String(live._id) === String(didHolder._id) &&
                matchesAuthorizedAccount(live);
            if (!sameAccount || !live?._id) return requireFreshAuthorization();
            if ((await firebaseRecordState(pending)) !== 'original')
                return requireFreshAuthorization();
            await lock.assertHeld();
            if (!(await deleteUserKeyByAuthProvider(provider, live._id, account.primaryDid)))
                return requireFreshAuthorization();
            live = await findUserKeyByAuthProvider(provider.type, provider.id);
            didHolder = await findUserKeyByDid(account.primaryDid);
            if (live || didHolder) return requireFreshAuthorization();
        } else if (provider.type !== 'firebase') {
            // Non-Firebase providers do not supply a generation marker.
            return requireFreshAuthorization();
        }
    }
    // After re-enrollment, only the old device's DID may select school records.
    // A live account using that DID retains its records and privacy policy.
    if (!didHolder) {
        const schoolAccount =
            live || (provider.type === 'firebase' && firebaseState !== 'original')
                ? { ...account, authProviders: [] }
                : account;
        await lock.assertHeld();
        const result = await deleteClassLinkDataForAccount(schoolAccount, {
            clearPrivacyLock: true,
            accountDeleted: true,
        });
        if (result.deferredIdentities)
            throw new TRPCError({ code: 'CONFLICT', message: 'School cleanup is still pending' });
    }
    if (firebaseState === 'original') {
        const deleted = await withProviderLock(provider.id, async () => {
            await lock.assertHeld();
            if (
                (await findUserKeyByAuthProvider(provider.type, provider.id)) ||
                (await findUserKeyByDid(account.primaryDid!))
            )
                return false;
            const currentState = await firebaseRecordState(pending);
            if (currentState !== 'original') return currentState === 'gone';
            await lock.assertHeld();
            try {
                await firebaseAdmin().deleteUser(provider.id);
            } catch (error) {
                if (firebaseErrorCode(error) !== 'auth/user-not-found') throw error;
            }
            return true;
        });
        if (!deleted) return requireFreshAuthorization();
    }
    return checkpoint({ success: true, firebaseUserDeleted: provider.type === 'firebase' });
};

/** Keep the original authorization and acquire the same lifecycle locks as the API. */
export const ACCOUNT_DELETION_LEASE_MS = 60_000;
export const resumePendingDeletion = async (
    id: string,
    pending: PendingAccountDeletion
): Promise<DeletionOutcome> => {
    const did = pending.account.primaryDid;
    if (!did || Date.now() - pending.startedAt.getTime() < ACCOUNT_DELETION_LEASE_MS)
        throw new TRPCError({ code: 'CONFLICT', message: 'Deletion in progress' });
    return withAccountLifecycleLock(pending.provider, did, async lock => {
        const startedAt = new Date();
        await lock.assertHeld();
        if (!(await renewDeletionReceipt(id, pending.startedAt, startedAt)))
            throw new TRPCError({ code: 'CONFLICT', message: 'Deletion in progress' });
        return finishServerDeletion(id, { ...pending, startedAt }, lock);
    });
};
