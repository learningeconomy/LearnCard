import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { completeDeletionReceipt, type PendingAccountDeletion } from '../models/AccountDeletion';
import {
    deleteUserKeyByAuthProvider,
    findUserKeyByAuthProvider,
    findUserKeyByDid,
    getUserKeysCollection,
} from '../models/UserKey';
import { deleteClassLinkDataForAccount } from './classlinkDeletion.helpers';
import { withEmailChangeLockRetry } from './classlinkPrimaryEmail.helpers';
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
        // Earlier receipts have no marker. Only hand off to the live provider when we
        // cannot determine the original record's fate from Firebase.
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
export const finishServerDeletion = async (id: string, pending: PendingAccountDeletion) => {
    const { provider, account, keyId } = pending;
    if (keyId) {
        const original = await getUserKeysCollection().findOne(
            { _id: keyId },
            { projection: { _id: 1, primaryDid: 1 } }
        );
        if (
            original &&
            (original.primaryDid !== account.primaryDid ||
                !(await deleteUserKeyByAuthProvider(provider, keyId, account.primaryDid!)))
        ) {
            throw new TRPCError({ code: 'CONFLICT', message: 'Account changed during deletion' });
        }
    }
    const live = await findUserKeyByAuthProvider(provider.type, provider.id);
    const firebaseState =
        !live && provider.type === 'firebase' ? await firebaseRecordState(pending) : 'gone';
    // After re-enrollment, only the old device's DID may select school records.
    // A live account using that DID retains its records and privacy policy.
    if (account.primaryDid && !(await findUserKeyByDid(account.primaryDid))) {
        const schoolAccount =
            live || (provider.type === 'firebase' && firebaseState !== 'original')
                ? { ...account, authProviders: [] }
                : account;
        const result = await deleteClassLinkDataForAccount(schoolAccount, {
            clearPrivacyLock: true,
            accountDeleted: true,
        });
        if (result.deferredIdentities)
            throw new TRPCError({ code: 'CONFLICT', message: 'School cleanup is still pending' });
    }
    if (firebaseState === 'original') {
        await withProviderLock(provider.id, async () => {
            if (await findUserKeyByAuthProvider(provider.type, provider.id)) return;
            if ((await firebaseRecordState(pending)) !== 'original') return;
            try {
                await firebaseAdmin().deleteUser(provider.id);
            } catch (error) {
                if (firebaseErrorCode(error) !== 'auth/user-not-found') throw error;
            }
        });
    }
    const outcome = {
        success: true,
        firebaseUserDeleted: provider.type === 'firebase' && firebaseState !== 'unconfirmed',
    };
    const completed = await completeDeletionReceipt(id, pending.startedAt, outcome);
    if (!completed.matchedCount)
        throw new TRPCError({ code: 'CONFLICT', message: 'Deletion in progress' });
    return outcome;
};
