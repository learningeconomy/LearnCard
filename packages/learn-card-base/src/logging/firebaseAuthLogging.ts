import type { Logger } from './logger';

const expectedCodes: Record<string, true> = {
    'auth/cancelled-popup-request': true,
    'auth/code-expired': true,
    'auth/expired-action-code': true,
    'auth/invalid-action-code': true,
    'auth/invalid-email': true,
    'auth/invalid-credential': true,
    'auth/wrong-password': true,
    'auth/user-not-found': true,
    'auth/email-already-in-use': true,
    'auth/network-request-failed': true,
    'auth/invalid-phone-number': true,
    'auth/invalid-verification-code': true,
    'auth/missing-phone-number': true,
    'auth/missing-verification-code': true,
    'auth/popup-blocked': true,
    'auth/popup-closed-by-user': true,
    'auth/session-expired': true,
    'auth/too-many-requests': true,
    phone_verification_cancelled: true,
};

// Native callbacks sometimes only expose a human-readable message.
const nativeOutcomes: Partial<Record<string, string>> = {
    'phone verification cancelled': 'phone_verification_cancelled',
    'the sms code has expired. please re-send the verification code to try again.':
        'auth/code-expired',
    'the sms verification code used to create the phone auth credential is invalid.':
        'auth/invalid-verification-code',
    'we have blocked all requests from this device due to unusual activity. try again later.':
        'auth/too-many-requests',
};

/** Only return allowlisted codes, never raw provider messages or metadata. */
export const getExpectedFirebaseAuthCode = (error: unknown): string | undefined => {
    const details = typeof error === 'object' && error !== null ? error : undefined;
    let code =
        details && 'code' in details && typeof details.code === 'string' ? details.code : undefined;
    // Prefer a structured Firebase code to any text in the message, so an unexpected
    // provider error isn't reclassified just because its message mentions a known code.
    if (!code?.startsWith('auth/')) {
        const text =
            typeof error === 'string' ? error : details && 'message' in details && details.message;
        if (typeof text === 'string') {
            const lowerText = text.toLowerCase();
            code = Object.hasOwn(nativeOutcomes, lowerText)
                ? nativeOutcomes[lowerText]
                : text.replace(/^Firebase: [^\n]+? \((auth\/[a-z-]+)\)\.?$/, '$1');
        }
    }

    return code && Object.hasOwn(expectedCodes, code) ? code : undefined;
};

/** Report unrecognized failures; keep normal user outcomes as code-only breadcrumbs. */
export const logFirebaseAuthFailure = (log: Logger, message: string, error: unknown): void => {
    const code = getExpectedFirebaseAuthCode(error);
    if (code) {
        log.warn(message, { code });
    } else {
        log.error(message, error);
    }
};
