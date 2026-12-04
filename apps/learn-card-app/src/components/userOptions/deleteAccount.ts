/**
 * LC-2409: account deletion. lca-api deletes the key record, the ClassLink data and the
 * Firebase user in one call (`keys.deleteUserKey`), so the next sign-in with the same login
 * (a ClassLink sign-in always maps to the same Firebase uid) starts a new account instead of
 * finding the deleted one. Accounts with no key record (legacy) keep the client-side path.
 */

export type AccountDeletionResult = {
    success: boolean;
    cleanupPending?: boolean;
    /** A Firebase-style error code (`auth/requires-recent-login`) or message on failure. */
    message: string | number | null | undefined;
};

type ProviderType = 'firebase' | 'keycloak' | 'supertokens' | 'oidc';

export interface PendingDeletion {
    classLink: boolean;
    /** Only the provider user that originally requested deletion can be removed. */
    firebaseUid: string | null;
}

export interface AccountDeletionJournal {
    read: () => Promise<PendingDeletion | null>;
    write: (pending: PendingDeletion) => Promise<void>;
    clear: () => Promise<void>;
}

export interface AccountDeletionDeps {
    getJournal: () => Promise<AccountDeletionJournal>;
    getCurrentUid: () => string | undefined;
    /** The signed-in provider, or null without a session. */
    authProvider: { getIdToken: () => Promise<string>; getProviderType: () => string } | null;
    deleteServerAccount: (input: { authToken: string; providerType: ProviderType }) => Promise<{
        success: boolean;
        firebaseUserDeleted?: boolean;
        classLinkCleanupPending?: boolean;
    }>;
    /** The client-side Firebase delete (`useFirebase().deleteFirebaseUser`). */
    deleteFirebaseUser: () => Promise<AccountDeletionResult>;
    deleteMyClassLinkData: () => Promise<unknown>;
    log: { error: (message: string, ...args: unknown[]) => void };
}

const RECENT_LOGIN = 'auth/requires-recent-login';

const trpcCode = (error: unknown): string | undefined =>
    (error as { data?: { code?: string } } | null)?.data?.code;

const isProviderType = (value: string): value is ProviderType =>
    ['firebase', 'keycloak', 'supertokens', 'oidc'].includes(value);

/** Finish only the outstanding operations. Keep the signer and the journal on failure. */
const finishDeletion = async (
    deps: AccountDeletionDeps,
    journal: AccountDeletionJournal,
    pending: PendingDeletion
): Promise<AccountDeletionResult> => {
    if (pending.classLink) {
        try {
            await deps.deleteMyClassLinkData();
        } catch (error) {
            deps.log.error('classlink.cleanup.failed', error);
            return { success: false, cleanupPending: true, message: null };
        }
        pending = { ...pending, classLink: false };
        await journal.write(pending);
    }
    if (pending.firebaseUid) {
        if (deps.getCurrentUid() !== pending.firebaseUid) {
            return { success: false, cleanupPending: true, message: RECENT_LOGIN };
        }
        const deleted = await deps.deleteFirebaseUser();
        if (!deleted.success && deleted.message !== 'auth/user-not-found') {
            return { ...deleted, cleanupPending: true };
        }
    }
    await journal.clear();
    return { success: true, message: null };
};

/** Legacy accounts must pass the provider's recent-login check before removing school data. */
const deleteWithoutKeyRecord = async (
    deps: AccountDeletionDeps,
    journal: AccountDeletionJournal,
    originalUid: string | undefined
): Promise<AccountDeletionResult> => {
    if (!originalUid || deps.getCurrentUid() !== originalUid)
        return { success: false, message: RECENT_LOGIN };
    const deleted = await deps.deleteFirebaseUser();
    if (!deleted.success) return deleted;
    const pending = { classLink: true, firebaseUid: null };
    await journal.write(pending);
    return finishDeletion(deps, journal, pending);
};

/** A retry on this device resumes after the last completed deletion step. */
export const deleteAccount = async (deps: AccountDeletionDeps): Promise<AccountDeletionResult> => {
    try {
        const originalUid = deps.getCurrentUid();
        const journal = await deps.getJournal();
        const outstanding = await journal.read();
        if (outstanding) return await finishDeletion(deps, journal, outstanding);

        const providerType = deps.authProvider?.getProviderType();
        if (!deps.authProvider || !providerType || !isProviderType(providerType))
            return await deleteWithoutKeyRecord(deps, journal, originalUid);
        if (providerType === 'firebase' && (!originalUid || deps.getCurrentUid() !== originalUid))
            return { success: false, message: RECENT_LOGIN };

        const authToken = await deps.authProvider.getIdToken();
        let result: Awaited<ReturnType<AccountDeletionDeps['deleteServerAccount']>>;
        try {
            result = await deps.deleteServerAccount({ authToken, providerType });
        } catch (error) {
            if (trpcCode(error) === 'NOT_FOUND')
                return await deleteWithoutKeyRecord(deps, journal, originalUid);
            if (trpcCode(error) === 'PRECONDITION_FAILED')
                return { success: false, message: RECENT_LOGIN };
            throw error;
        }
        if (!result.success) return { success: false, message: null };

        const pending = {
            classLink: Boolean(result.classLinkCleanupPending),
            firebaseUid:
                providerType === 'firebase' && !result.firebaseUserDeleted
                    ? (originalUid ?? null)
                    : null,
        };
        if (!pending.classLink && !pending.firebaseUid) return { success: true, message: null };
        await journal.write(pending);
        return await finishDeletion(deps, journal, pending);
    } catch (error) {
        deps.log.error('account.deletion.failed', error);
        return {
            success: false,
            message: error instanceof Error ? error.message : String(error ?? ''),
        };
    }
};
