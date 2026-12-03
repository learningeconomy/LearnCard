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

export interface AccountDeletionDeps {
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

/** A partial deletion keeps this device's signer available until cleanup succeeds. */
export const finishClassLinkCleanup = async (
    deps: Pick<AccountDeletionDeps, 'deleteMyClassLinkData' | 'log'>
): Promise<AccountDeletionResult> => {
    try {
        await deps.deleteMyClassLinkData();
        return { success: true, message: null };
    } catch (error) {
        deps.log.error('classlink.cleanup.failed', error);
        return { success: false, message: null, cleanupPending: true };
    }
};

/** Client-side deletion, for an account lca-api has no key record for. */
const deleteWithoutKeyRecord = async (
    deps: AccountDeletionDeps
): Promise<AccountDeletionResult> => {
    const deleted = await deps.deleteFirebaseUser();
    if (!deleted.success) return deleted;
    // Only after Firebase deletion succeeds: on requires-recent-login the account must keep
    // its ClassLink link. Idempotent and DID-authenticated, so it still works now.
    return finishClassLinkCleanup(deps);
};

/**
 * Delete the signed-in account everywhere lca-api and Firebase hold it. Never throws; on
 * a partial deletion, cleanupPending keeps the signer available. The caller clears the wallet and this device's key
 * share (`forgetDevice`).
 */
export const deleteAccount = async (deps: AccountDeletionDeps): Promise<AccountDeletionResult> => {
    const providerType = deps.authProvider?.getProviderType();
    if (!deps.authProvider || !providerType || !isProviderType(providerType))
        return deleteWithoutKeyRecord(deps);

    let result: {
        success: boolean;
        firebaseUserDeleted?: boolean;
        classLinkCleanupPending?: boolean;
    };
    try {
        const authToken = await deps.authProvider.getIdToken();
        result = await deps.deleteServerAccount({ authToken, providerType });
    } catch (error) {
        const code = trpcCode(error);
        if (code === 'NOT_FOUND') return deleteWithoutKeyRecord(deps);
        if (code === 'PRECONDITION_FAILED') return { success: false, message: RECENT_LOGIN };
        deps.log.error('account.deletion.failed', error);
        return {
            success: false,
            message: error instanceof Error ? error.message : String(error ?? ''),
        };
    }
    if (!result.success) return { success: false, message: null };

    // The key record is gone, so the account is deleted whatever happens next: a Firebase
    // user left behind only signs in to a new, empty account.
    if (providerType === 'firebase' && !result.firebaseUserDeleted) {
        const deleted = await deps.deleteFirebaseUser();
        if (!deleted.success)
            deps.log.error('account.deletion.firebase_user_kept', deleted.message);
    }
    if (result.classLinkCleanupPending) return finishClassLinkCleanup(deps);
    return { success: true, message: null };
};
