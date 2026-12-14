/**
 * Per-DID, per-device memory that onboarding finished with no way back in (no escrow, no
 * recovery method). The dashboard then opens recovery setup once (`autoOpened` records
 * that), and its recovery reminder shows even before the account holds any credential.
 */
const storageKey = (did: string): string => `lc:recovery-protect-offered:${did}`;
const autoOpenedKey = (did: string): string => `lc:recovery-protect-auto-opened:${did}`;

export const markRecoverySetupAutoOpened = (did: string): void => {
    try {
        localStorage.setItem(autoOpenedKey(did), '1');
    } catch {
        // Storage unavailable: setup may open again next visit, which is safe.
    }
};

export const wasRecoverySetupAutoOpened = (did: string): boolean => {
    try {
        return localStorage.getItem(autoOpenedKey(did)) === '1';
    } catch {
        return true;
    }
};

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
