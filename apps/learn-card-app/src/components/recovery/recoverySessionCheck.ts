import { withDeadline } from 'learn-card-base';

/** Longest "Verifying session…" may show before recovery setup asks to sign in again. */
export const RECOVERY_SESSION_CHECK_MS = 10_000;

/**
 * Whether the sign-in session is still usable for recovery setup: a forced refresh, else a
 * plain token read. A check that errors or outlasts `RECOVERY_SESSION_CHECK_MS` counts as
 * expired, so the caller shows its re-sign-in screen (which can be cancelled) instead of a
 * spinner that never ends.
 */
export const checkRecoverySession = async (params: {
    refreshAuthSession: () => Promise<boolean>;
    getIdToken: () => Promise<unknown>;
    ms?: number;
}): Promise<boolean> => {
    const check = async (): Promise<boolean> => {
        if (await params.refreshAuthSession()) return true;
        await params.getIdToken();
        return true;
    };
    try {
        return await withDeadline(check(), {
            ms: params.ms ?? RECOVERY_SESSION_CHECK_MS,
            label: 'recoverySessionCheck',
        });
    } catch {
        return false;
    }
};
