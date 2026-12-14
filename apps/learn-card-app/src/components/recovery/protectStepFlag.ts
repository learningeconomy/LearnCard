/**
 * Per-DID, per-device memory that onboarding asked this account to protect itself
 * ("Protect your account": no escrow, no recovery method). The dashboard recovery
 * reminder then shows even before the account holds any credential.
 */
const storageKey = (did: string): string => `lc:recovery-protect-offered:${did}`;

export const markProtectStepOffered = (did: string): void => {
    try {
        localStorage.setItem(storageKey(did), '1');
    } catch {
        // Storage unavailable: the reminder waits for the first credential, as before.
    }
};

export const wasProtectStepOffered = (did: string): boolean => {
    try {
        return localStorage.getItem(storageKey(did)) === '1';
    } catch {
        return false;
    }
};
