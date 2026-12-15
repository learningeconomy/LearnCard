/**
 * Per-DID, per-device memory that onboarding finished with no way back in (no escrow, no
 * recovery method). The app then opens recovery setup once (`autoOpened` records that),
 * and the dashboard recovery reminder shows even before the account holds any credential.
 */
const storageKey = (did: string): string => `lc:recovery-protect-offered:${did}`;
/**
 * Which condition setup was opened for: `no-way-back-in` (onboarding left the account
 * without escrow or a method) or `shared-contact` (the sealed school address became
 * shared later). Each opens once on its own, so an earlier prompt never hides the later one.
 */
export type RecoverySetupAutoOpenReason = 'no-way-back-in' | 'shared-contact';

const autoOpenedKey = (did: string, reason: RecoverySetupAutoOpenReason): string =>
    reason === 'shared-contact'
        ? `lc:recovery-shared-contact-auto-opened:${did}`
        : `lc:recovery-protect-auto-opened:${did}`;

export const markRecoverySetupAutoOpened = (
    did: string,
    reason: RecoverySetupAutoOpenReason
): void => {
    try {
        localStorage.setItem(autoOpenedKey(did, reason), '1');
    } catch {
        // Storage unavailable: setup may open again next visit, which is safe.
    }
};

export const wasRecoverySetupAutoOpened = (
    did: string,
    reason: RecoverySetupAutoOpenReason
): boolean => {
    try {
        return localStorage.getItem(autoOpenedKey(did, reason)) === '1';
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
