/**
 * LC-2409: account deletion. lca-api deletes the key record, the ClassLink data and the
 * Firebase user in one call (`keys.deleteUserKey`), so the next sign-in with the same login
 * (a ClassLink sign-in always maps to the same Firebase uid) starts a new account instead of
 * finding the deleted one. Firebase accounts without a key use the same resumable operation.
 */

export type AccountDeletionResult = {
    success: boolean;
    cleanupPending?: boolean;
    /** A Firebase-style error code (`auth/requires-recent-login`) or message on failure. */
    message: string | number | null | undefined;
};

type ProviderType = 'firebase' | 'keycloak' | 'supertokens' | 'oidc';

interface ServerRequest {
    providerCreatedAt?: number;
    operationId: string;
    providerType: ProviderType;
    firebaseUid: string | null;
}

interface CleanupSteps {
    providerCreatedAt?: number;
    legacyFirebaseFirst?: boolean;
    classLink: boolean;
    /** Older checkpoints have neither flag: finish both remote steps. */
    credentialsPending?: boolean;
    profilePending?: boolean;
    /** Only the provider user that originally requested deletion can be removed. */
    firebaseUid: string | null;
}

export type PendingDeletion = ServerRequest | CleanupSteps;

interface ServerResult {
    success: boolean;
    firebaseUserDeleted?: boolean;
    classLinkCleanupPending?: boolean;
    legacyAccount?: boolean;
    requiresReauthorization?: boolean;
}

export interface AccountDeletionJournal {
    read: () => Promise<PendingDeletion | null>;
    write: (pending: PendingDeletion) => Promise<void>;
    clear: () => Promise<void>;
}

export interface AccountDeletionDeps {
    getJournal: () => Promise<AccountDeletionJournal>;
    getCurrentUid: () => string | undefined;
    getCurrentUserCreatedAt: () => Date | undefined;
    /** The signed-in provider, or null without a session. */
    authProvider: { getIdToken: () => Promise<string>; getProviderType: () => string } | null;
    deleteServerAccount: (input: {
        authToken: string;
        providerType: ProviderType;
        operationId: string;
    }) => Promise<ServerResult>;
    resumeAccountDeletion: (operationId: string) => Promise<ServerResult | null>;
    /** The client-side Firebase delete (`useFirebase().deleteFirebaseUser`). */
    deleteFirebaseUser: () => Promise<AccountDeletionResult>;
    deleteMyClassLinkData: () => Promise<unknown>;
    removeAllCredentials: () => Promise<boolean>;
    deleteNetworkProfile: () => Promise<boolean>;
    log: { error: (message: string, ...args: unknown[]) => void };
}

const RECENT_LOGIN = 'auth/requires-recent-login';

const trpcCode = (error: unknown): string | undefined =>
    (error as { data?: { code?: string } } | null)?.data?.code;

const isProviderType = (value: string): value is ProviderType =>
    ['firebase', 'keycloak', 'supertokens', 'oidc'].includes(value);

const hasReplacementProviderAccount = (
    deps: AccountDeletionDeps,
    pending: Pick<CleanupSteps, 'firebaseUid' | 'providerCreatedAt'>
): boolean => {
    const createdAt = deps.getCurrentUserCreatedAt()?.getTime();
    return Boolean(
        pending.firebaseUid &&
        pending.firebaseUid === deps.getCurrentUid() &&
        pending.providerCreatedAt !== undefined &&
        createdAt !== undefined &&
        createdAt !== pending.providerCreatedAt
    );
};

/** Finish only the outstanding operations. Keep the signer and the journal on failure. */
const finishDeletion = async (
    deps: AccountDeletionDeps,
    journal: AccountDeletionJournal,
    pending: CleanupSteps
): Promise<AccountDeletionResult> => {
    // ClassLink may recreate a Firebase account under the same UID after deletion.
    if (hasReplacementProviderAccount(deps, pending)) {
        pending = { ...pending, firebaseUid: null };
        await journal.write(pending);
    }
    if (pending.legacyFirebaseFirst && pending.firebaseUid && !deps.getCurrentUid()) {
        // A pre-receipt client may have stopped after Firebase signed it out. The
        // device can finish its own school cleanup, but sign-out alone cannot prove
        // provider deletion. Keep that step pending until the outcome is known.
        pending = { ...pending, legacyFirebaseFirst: false };
        await journal.write(pending);
    }
    if (pending.legacyFirebaseFirst && pending.firebaseUid) {
        if (deps.getCurrentUid() !== pending.firebaseUid)
            return { success: false, message: RECENT_LOGIN };
        const deleted = await deps.deleteFirebaseUser();
        if (!deleted.success && deleted.message !== 'auth/user-not-found') return deleted;
        pending = { ...pending, legacyFirebaseFirst: false, classLink: true, firebaseUid: null };
        await journal.write(pending);
    }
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
        pending = { ...pending, firebaseUid: null };
        await journal.write(pending);
    }
    // Remote cleanup is still outstanding even after the provider and server key
    // are gone. Never discard the local signer while it is needed for these calls.
    if (pending.credentialsPending !== false) {
        if (!(await deps.removeAllCredentials()))
            return { success: false, cleanupPending: true, message: null };
        pending = { ...pending, credentialsPending: false };
        await journal.write(pending);
    }
    if (pending.profilePending !== false) {
        if (!(await deps.deleteNetworkProfile()))
            return { success: false, cleanupPending: true, message: null };
        pending = { ...pending, profilePending: false };
        await journal.write(pending);
    }
    await journal.clear();
    return { success: true, message: null };
};

/** A retry on this device resumes the authorized request before asking for a provider token. */
export const deleteAccount = async (deps: AccountDeletionDeps): Promise<AccountDeletionResult> => {
    const originalUid = deps.getCurrentUid();
    let requestSent = false;
    try {
        const journal = await deps.getJournal();
        const outstanding = await journal.read();
        if (outstanding && !('operationId' in outstanding)) {
            requestSent = true;
            return await finishDeletion(deps, journal, outstanding);
        }

        const providerType = deps.authProvider?.getProviderType();
        if (!outstanding && (!providerType || !isProviderType(providerType))) {
            // Never start an unjournaled provider deletion. A live SDK session (including
            // legacy Firebase) can authorize a server receipt without an SSS coordinator.
            return { success: false, message: RECENT_LOGIN };
        }
        const request = outstanding ?? {
            providerCreatedAt: deps.getCurrentUserCreatedAt()?.getTime(),
            operationId: crypto.randomUUID(),
            providerType: providerType as ProviderType,
            firebaseUid: originalUid ?? null,
        };
        requestSent = Boolean(outstanding);
        let result = outstanding ? await deps.resumeAccountDeletion(request.operationId) : null;
        if (!result) {
            if (
                !deps.authProvider ||
                providerType !== request.providerType ||
                hasReplacementProviderAccount(deps, request) ||
                (providerType === 'firebase' &&
                    (!request.firebaseUid || deps.getCurrentUid() !== request.firebaseUid))
            )
                return { success: false, message: RECENT_LOGIN };
            const authToken = await deps.authProvider.getIdToken();
            if (!outstanding) await journal.write(request);
            requestSent = true;
            try {
                result = await deps.deleteServerAccount({
                    authToken,
                    providerType: request.providerType,
                    operationId: request.operationId,
                });
            } catch (error) {
                const code = trpcCode(error);
                if (code === 'PRECONDITION_FAILED' || code === 'FORBIDDEN') {
                    await journal.clear();
                    return {
                        success: false,
                        message: code === 'PRECONDITION_FAILED' ? RECENT_LOGIN : null,
                    };
                }
                throw error;
            }
        }
        if (!result.success) {
            if (result.requiresReauthorization === true) {
                // A terminal receipt explicitly invalidates this request. Do not
                // turn reconciliation into a new deletion with a different account.
                await journal.clear();
                return { success: false, message: RECENT_LOGIN };
            }
            return { success: false, cleanupPending: true, message: null };
        }
        if (result.legacyAccount && !request.firebaseUid)
            return { success: false, message: RECENT_LOGIN };

        const pending = {
            providerCreatedAt: request.providerCreatedAt,
            classLink: Boolean(result.classLinkCleanupPending),
            firebaseUid:
                !result.firebaseUserDeleted &&
                (request.providerType === 'firebase' || result.legacyAccount)
                    ? request.firebaseUid
                    : null,
            ...(result.legacyAccount && request.providerType !== 'firebase'
                ? { legacyFirebaseFirst: true }
                : {}),
        };
        // Persist the completed server step before running any remote cleanup.
        await journal.write(pending);
        return await finishDeletion(deps, journal, pending);
    } catch (error) {
        deps.log.error('account.deletion.failed', error);
        return {
            success: false,
            ...(requestSent ? { cleanupPending: true } : {}),
            message: error instanceof Error ? error.message : String(error ?? ''),
        };
    }
};
