/**
 * SSS Key Manager routes
 * Provider-agnostic routes for managing SSS shares
 */

import { environment } from '@environment';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import admin from 'firebase-admin';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import type { TenantBranding } from '@learncard/email-templates';

import { t, openRoute, didRoute, didAndChallengeRoute, type Context } from '@routes';
import { getDeliveryService, getFrom } from '../services/delivery';
import { getEscrowBlobStaleReason, notifyEscrowHoldEvent } from '../services/escrow-enclave';
import { cancelHoldInEnclave } from '../services/escrow-enclave/cancellation';
import {
    verifyAuthToken,
    getContactMethodFromUser,
    AuthProviderType,
    type VerifyTokenOptions,
} from '@helpers/auth.helpers';
import { encryptAuthShare, decryptAuthShare } from '@helpers/shareEncryption.helpers';
import { maskEmail } from '@helpers/maskEmail';
import { isSyntheticEmail } from '@helpers/syntheticEmail.helpers';
import {
    finishServerDeletion,
    resumePendingDeletion,
    markFirebaseDeletionGeneration,
    withAccountLifecycleLock,
} from '@helpers/accountDeletion.helpers';
import { pinClassLinkIdentitiesToAccount } from '@helpers/classlinkContext.helpers';
import {
    demoteUnlinkedPrimaryEmails,
    getSchoolNoticeRecipients,
} from '@helpers/classlinkPrimaryEmail.helpers';
import cache from '@cache';
import { setValidChallengeForDid } from '@cache/challenges';
import { checkRateLimit, clearRateLimit } from '@helpers/rateLimit.helpers';
import {
    isLegacyKeyArchiveEnabled,
    releaseArchivedKey,
    markArchivedKeyExhausted,
    markArchivedKeyReleased,
} from '@helpers/legacyKeyArchive.helpers';
import {
    MAX_RECOVERY_OTP_ATTEMPTS,
    claimRecoveryOtpSendWindow,
    consumeRecoverySession,
    createRecoverySession,
    peekRecoverySession,
    storeRecoveryOtp,
    verifyRecoveryOtp,
    type RecoverySessionRecord,
} from '@cache/recoverySessions';
import {
    findUserKeyByAuthProvider,
    findUserKeyByDid,
    findUniqueUserKeyByVerifiedRecoveryEmail,
    findAuthShareByVersion,
    upsertUserKeyByAuthProvider,
    addRecoveryMethodToUserKeyByAuthProvider,
    confirmRecoveryMethodByAuthProvider,
    incrementRecoveryConfirmationAttemptsByAuthProvider,
    removeRecoveryMethodFromUserKeyByAuthProvider,
    setRecoveryEmailByAuthProvider,
    markUserKeyMigrationProvisionalByAuthProvider,
    activateUserKeyByAuthProvider,
    isWeb3AuthLogin,
    purgeExpiredProvisionalMigrationByAuthProvider,
    getSssActivationState,
    hasActivatableRecoveryMethod,
    isRecoveryMethodConfirmed,
    upgradeContactMethodByAuthProvider,
    claimDeletionReceipt,
    hasPendingAccountDeletion,
    deletionReceiptId,
    readDeletionReceipt,
    recordLegacyDeletion,
    type PendingAccountDeletion,
    type DeletionOutcome,
    completeIdentityRebind,
    getSecurityEpoch,
    linkAuthProviderKeepingShares,
    revokeOtherDeviceShares,
    findPendingEscrowHoldByAuthProvider,
    cancelEscrowHold,
    ServerEncryptedShareValidator,
    EscrowPinStatusValidator,
    getEscrowPinStatus,
    EncryptedShareValidator,
    UserKeyVersionConflictError,
    type ContactMethod,
    type AuthProviderMapping,
    type MongoUserKeyType,
} from '@models';

const RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS =
    environment.POSTMARK_RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS ?? '';

const RECOVERY_EMAIL_CODE_PREFIX = 'recovery_email_code:';
const RECOVERY_EMAIL_CODE_TTL_SECS = 15 * 60; // 15 minutes
const RECOVERY_METHOD_CONFIRMATION_TTL_MS = 15 * 60 * 1000;
const MAX_RECOVERY_METHOD_CONFIRMATION_ATTEMPTS = 5;
const EMAIL_RELAY_ALGORITHM = 'P-256-HKDF-SHA256-AES-256-GCM' as const;
const EMAIL_RELAY_V2_ALGORITHM = 'X-Wing-HKDF-SHA256-AES-256-GCM' as const;
const ESCROW_RELAY_TIMEOUT_MS = 15_000;

// Rate limiting for recovery email verification (brute-force protection)
const RECOVERY_VERIFY_MAX_ATTEMPTS = 5; // max failed attempts per auth provider identity

const generate6DigitCode = (): string => randomInt(100000, 1000000).toString();

const hashRecoveryConfirmationCode = (code: string): string => {
    const seed = environment.SEED;

    if (!seed) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Server misconfiguration: SEED is required for recovery confirmation',
        });
    }

    return createHmac('sha256', seed).update(code).digest('hex');
};

const confirmationCodeMatches = (code: string, expectedHash: string): boolean => {
    const actual = Buffer.from(hashRecoveryConfirmationCode(code), 'hex');
    const expected = Buffer.from(expectedHash, 'hex');

    return actual.length === expected.length && timingSafeEqual(actual, expected);
};

export const AuthProviderTypeValidator = z.enum(['firebase', 'supertokens', 'keycloak', 'oidc']);

export const AuthInputValidator = z.object({
    authToken: z.string(),
    providerType: AuthProviderTypeValidator,
});

const RecoveryMethodTypeValidator = z.enum(['passkey', 'backup', 'phrase', 'email', 'escrow']);
export const RecoverySessionTokenValidator = z.string().regex(/^[0-9a-f]{64}$/);

const RecoveryMethodResponseValidator = z.object({
    type: RecoveryMethodTypeValidator,
    createdAt: z.string(),
    credentialId: z.string().optional(),
    shareVersion: z.number().optional(),
});

const EmailRelayEnvelopeV1Validator = z
    .object({
        version: z.literal(1),
        algorithm: z.literal(EMAIL_RELAY_ALGORITHM),
        keyId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
        ephemeralPublicKey: z.string().min(1).max(256),
        salt: z.string().min(1).max(128),
        iv: z.string().min(1).max(64),
        ciphertext: z.string().min(1).max(16_384),
    })
    .strict();

const EmailRelayEnvelopeV2Validator = z
    .object({
        version: z.literal(2),
        algorithm: z.literal(EMAIL_RELAY_V2_ALGORITHM),
        keyId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
        kemCiphertext: z.string().min(1).max(2_048),
        salt: z.string().min(1).max(128),
        iv: z.string().min(1).max(64),
        ciphertext: z.string().min(1).max(16_384),
    })
    .strict();

const EmailRelayEnvelopeValidator = z.discriminatedUnion('version', [
    EmailRelayEnvelopeV1Validator,
    EmailRelayEnvelopeV2Validator,
]);

type EmailRelayEnvelope = z.infer<typeof EmailRelayEnvelopeValidator>;

const sendRecoveryKeyToEscrowRelay = async (
    payload: EmailRelayEnvelope,
    expectedRecipient: string
): Promise<void> => {
    const relayUrl = environment.ESCROW_RELAY_URL?.replace(/\/$/, '');
    const relayAuthToken = environment.ESCROW_RELAY_AUTH_TOKEN;

    if (!relayUrl || !relayAuthToken) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Recovery email delivery is not configured.',
        });
    }

    let response: Response;

    try {
        response = await fetch(`${relayUrl}/email-backup`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${relayAuthToken}`,
            },
            body: JSON.stringify({ payload, expectedRecipient }),
            signal: AbortSignal.timeout(ESCROW_RELAY_TIMEOUT_MS),
        });
    } catch {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Failed to send the recovery key. Please try again.',
        });
    }

    const result: unknown = await response.json().catch(() => null);
    const accepted =
        typeof result === 'object' &&
        result !== null &&
        'accepted' in result &&
        result.accepted === true &&
        'messageId' in result &&
        typeof result.messageId === 'string' &&
        result.messageId.length > 0;

    if (!response.ok || !accepted) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Failed to send the recovery key. Please try again.',
        });
    }
};

export async function verifyAndGetContactMethod(
    input: {
        authToken: string;
        providerType: AuthProviderType;
    },
    options: VerifyTokenOptions = {}
): Promise<{
    user: { id: string; email?: string; phone?: string; providerType: string };
    contactMethod: ContactMethod;
    authProvider: AuthProviderMapping;
}> {
    const user = await verifyAuthToken(input.authToken, input.providerType, options);

    const contactMethod = getContactMethodFromUser(user);
    if (!contactMethod) {
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'User must have an email or phone number',
        });
    }

    return {
        user,
        contactMethod,
        authProvider: { type: input.providerType, id: user.id },
    };
}

/** A deletion needs a sign-in this recent, like Firebase's own `requires-recent-login`. */
export const ACCOUNT_DELETION_MAX_AUTH_AGE_SECONDS = 5 * 60;

/** `PRECONDITION_FAILED` message the app maps to "sign in again to delete your account". */
export const ACCOUNT_DELETION_RECENT_LOGIN_MESSAGE = 'requires-recent-login';

/**
 * Account deletion is destructive and now runs with Admin rights, so it keeps the guard the
 * client-side Firebase delete had: the Firebase sign-in must be recent. Firebase tokens
 * always carry `auth_time`; E2E tokens may omit it.
 */
const assertRecentSignInForDeletion = (user: { providerType: string; authTime?: number }) => {
    if (user.providerType !== 'firebase') return;
    if (user.authTime === undefined) {
        if (environment.IS_E2E_TEST || environment.IS_OFFLINE) return;
    } else if (Date.now() / 1000 - user.authTime <= ACCOUNT_DELETION_MAX_AUTH_AGE_SECONDS) return;
    throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: ACCOUNT_DELETION_RECENT_LOGIN_MESSAGE,
    });
};

export const requireUserKey = async (
    authProvider: AuthProviderMapping,
    message = 'User key not found. Set up SSS first.'
): Promise<MongoUserKeyType> => {
    const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);

    if (!userKey) throw new TRPCError({ code: 'NOT_FOUND', message });

    return userKey;
};

export const assertDidOwner = (userKey: MongoUserKeyType, authenticatedDid: string): void => {
    if (!userKey.primaryDid || userKey.primaryDid !== authenticatedDid) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'The authenticated DID does not own this key record.',
        });
    }
};

const serializeConfirmedRecoveryMethods = (userKey: MongoUserKeyType) =>
    (userKey.recoveryMethods ?? [])
        .filter(method => isRecoveryMethodConfirmed(userKey, method))
        .map(method => ({
            type: method.type,
            createdAt:
                method.createdAt instanceof Date
                    ? method.createdAt.toISOString()
                    : String(method.createdAt),
            ...(method.credentialId ? { credentialId: method.credentialId } : {}),
            ...(method.shareVersion != null ? { shareVersion: method.shareVersion } : {}),
        }));

/** Consume a recovery token and return its whole record (origin, released version). */
export const requireRecoverySessionRecord = async (
    token: string,
    scope: 'recover' | 'rebind'
): Promise<RecoverySessionRecord & { authProvider: AuthProviderMapping }> => {
    const session = await consumeRecoverySession(token, scope);

    if (!session || !AuthProviderTypeValidator.safeParse(session.authProvider.type).success) {
        throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'This recovery session is invalid or expired. Start again.',
        });
    }

    return session as RecoverySessionRecord & { authProvider: AuthProviderMapping };
};

/**
 * Refuse a `recover` token earned any way other than the email OTP. Tokens minted before
 * `proof` existed have none and are accepted. Call after consuming the token.
 */
export const assertRecoverProof = (session: Pick<RecoverySessionRecord, 'proof'>): void => {
    if (session.proof !== undefined && session.proof !== 'email-otp') {
        throw new TRPCError({
            code: 'UNAUTHORIZED',
            message: 'This recovery session is invalid or expired. Start again.',
        });
    }
};

export const requireRecoverySession = async (
    token: string,
    scope: 'recover' | 'rebind'
): Promise<AuthProviderMapping> => (await requireRecoverySessionRecord(token, scope)).authProvider;

/** The security epoch a recovery token was minted at (0 for tokens minted before the field). */
export const getRecoverySessionEpoch = (session: Pick<RecoverySessionRecord, 'securityEpoch'>) =>
    session.securityEpoch ?? 0;

export const STALE_RECOVERY_SESSION_MESSAGE =
    'Your account security changed during recovery. Start again.';

/**
 * Reject a recovery token minted before the account's last revoke or wiping rebind.
 * A read-side check for routes that only release material; the routes that write
 * (`/rebind`, `/pin-sign-in`) also enforce the epoch inside the update filter.
 */
export const assertRecoverySessionEpoch = (
    session: Pick<RecoverySessionRecord, 'securityEpoch'>,
    userKey: MongoUserKeyType
): void => {
    if (getRecoverySessionEpoch(session) !== getSecurityEpoch(userKey)) {
        throw new TRPCError({ code: 'CONFLICT', message: STALE_RECOVERY_SESSION_MESSAGE });
    }
};

const notifyIdentityRebind = async (
    userKey: MongoUserKeyType,
    newContactMethod: ContactMethod,
    branding: Partial<TenantBranding> | undefined,
    /** Read before a demote that would end the alias; looked up here when absent. */
    schoolRecipients?: string[]
): Promise<void> => {
    const recipients = new Set<string>();

    if (userKey.contactMethod.type === 'email') recipients.add(userKey.contactMethod.value);
    if (userKey.recoveryEmail) recipients.add(userKey.recoveryEmail);
    if (newContactMethod.type === 'email') recipients.add(newContactMethod.value);
    // LC-2409: the ClassLink school address while its alias is live (best effort).
    for (const school of schoolRecipients ?? (await getSchoolNoticeRecipients(userKey)))
        recipients.add(school);
    // Synthetic ClassLink account addresses are undeliverable; never mail them.
    for (const recipient of recipients) {
        if (isSyntheticEmail(recipient)) recipients.delete(recipient);
    }

    const results = await Promise.allSettled(
        [...recipients].map(to =>
            getDeliveryService().send({
                to,
                templateAlias: 'account-sign-in-changed',
                templateModel: {},
                branding,
                from: getFrom({ mailbox: 'recovery', branding }),
            })
        )
    );

    results.forEach(result => {
        if (result.status === 'rejected') {
            console.error(
                '[notifyIdentityRebind] Failed to send security notification:',
                result.reason
            );
        }
    });
};

/** Delivery budget for the "Secure my account" notice, so a slow provider never stalls the route. */
export const ACCOUNT_SECURED_NOTICE_TIMEOUT_MS = 3_000;

/**
 * The account's established contact address and its verified recovery email,
 * deduped case-insensitively. Read from the record as it was before the revoke: the
 * revoke never changes either, and the owner's login may be the one just unlinked.
 */
const getAccountSecuredRecipients = (userKey: MongoUserKeyType): string[] => {
    const candidates = [
        userKey.contactMethod.type === 'email' ? userKey.contactMethod.value : undefined,
        userKey.recoveryEmail && userKey.recoveryEmailVerifiedAt
            ? userKey.recoveryEmail
            : undefined,
    ];
    const recipients = new Set<string>();

    for (const candidate of candidates) {
        const normalized = candidate?.trim().toLowerCase();
        // Synthetic ClassLink account addresses are undeliverable; never mail them.
        if (normalized && !isSyntheticEmail(normalized)) recipients.add(normalized);
    }

    return [...recipients];
};

/**
 * Tell the owner that "Secure my account" ran. If someone with the owner's login and
 * PIN ran it first, the owner's own login was just unlinked, so this notice is their
 * only signal (the PIN sign-in notice's secure link no longer helps them). Awaited
 * within a bounded budget so it is not lost when the request ends; fail-open, never
 * throws, and never logs addresses.
 */
const notifyAccountSecured = async (
    userKey: MongoUserKeyType,
    branding: Partial<TenantBranding> | undefined,
    securedAt: Date,
    /** LC-2409: the ClassLink school addresses, read before the revoke's demote. */
    schoolRecipients: string[] = []
): Promise<void> => {
    const recipients = getAccountSecuredRecipients(userKey);
    for (const school of schoolRecipients)
        if (!recipients.includes(school)) recipients.push(school);
    if (recipients.length === 0) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = Promise.allSettled(
        recipients.map(to =>
            getDeliveryService().send({
                to,
                templateAlias: 'account-secured',
                templateModel: { securedAt: securedAt.toISOString() },
                branding,
                from: getFrom({ mailbox: 'recovery', branding }),
            })
        )
    ).then(results => {
        const failed = results.filter(result => result.status === 'rejected').length;
        if (failed > 0) {
            console.error('[revokeOtherDevices] Account-secured notice failed', {
                failed,
                total: results.length,
            });
        }
    });

    try {
        await Promise.race([
            send,
            new Promise<void>(resolve => {
                timer = setTimeout(() => {
                    console.error('[revokeOtherDevices] Account-secured notice timed out');
                    resolve();
                }, ACCOUNT_SECURED_NOTICE_TIMEOUT_MS);
            }),
        ]);
    } catch {
        console.error('[revokeOtherDevices] Account-secured notice failed');
    } finally {
        clearTimeout(timer);
    }
};

/** Cancel every pending escrow hold on the account (any linked login, either policy). */
const cancelPendingEscrowHolds = async (
    userKey: MongoUserKeyType,
    tenant: Context['tenant']
): Promise<void> => {
    for (const authProvider of userKey.authProviders ?? []) {
        for (const policy of ['hold', 'pin'] as const) {
            const pending = await findPendingEscrowHoldByAuthProvider(authProvider, policy);
            const cancelled = pending && (await cancelEscrowHold(pending._id, 'did'));
            if (cancelled) {
                await cancelHoldInEnclave(cancelled, userKey);
                await notifyEscrowHoldEvent({
                    kind: 'cancelled',
                    hold: cancelled,
                    userKey,
                    tenant,
                });
            }
        }
    }
};

export const keysRouter = t.router({
    startRecoverySession: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-session/start',
                tags: ['Keys'],
                summary: 'Send a recovery-session verification code',
            },
        })
        .input(z.object({ email: z.string().email() }))
        .output(z.object({ success: z.literal(true) }))
        .mutation(async ({ input, ctx }) => {
            const email = input.email.trim().toLowerCase();
            const canSend = await claimRecoveryOtpSendWindow(email);

            if (!canSend) {
                throw new TRPCError({
                    code: 'TOO_MANY_REQUESTS',
                    message: 'Please wait before requesting another code.',
                });
            }

            const userKey = await findUniqueUserKeyByVerifiedRecoveryEmail(email);
            const hasConfirmedMethod = userKey
                ? serializeConfirmedRecoveryMethods(userKey).length > 0
                : false;

            // Deliberately return the same response when no account matches.
            if (!userKey || !hasConfirmedMethod || !userKey.authProviders[0]) {
                return { success: true as const };
            }

            const code = generate6DigitCode();
            await storeRecoveryOtp(email, {
                codeHash: hashRecoveryConfirmationCode(code),
                authProvider: userKey.authProviders[0],
            });

            try {
                await getDeliveryService().send({
                    to: email,
                    templateAlias: RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS || 'recovery-email-code',
                    templateModel: { verificationCode: code, verificationEmail: email },
                    branding: ctx.tenant?.emailBranding,
                    from: getFrom({ mailbox: 'recovery', branding: ctx.tenant?.emailBranding }),
                });
            } catch (error) {
                console.error('[startRecoverySession] Failed to send verification email:', error);
            }

            return { success: true as const };
        }),

    verifyRecoverySession: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-session/verify',
                tags: ['Keys'],
                summary: 'Verify recovery email and issue a one-use recovery token',
            },
        })
        .input(z.object({ email: z.string().email(), code: z.string().regex(/^\d{6}$/) }))
        .output(
            z.object({
                recoverySessionToken: RecoverySessionTokenValidator,
                recoveryMethods: z.array(RecoveryMethodResponseValidator),
                escrowPin: EscrowPinStatusValidator,
                // Same source as the key-status `primaryDid` (getAuthShare): lets
                // the client bind a no-provider Nitro escrow hold start/restart to
                // the verified account without a signed-in identity proof.
                primaryDid: z.string().nullable(),
            })
        )
        .mutation(async ({ input }) => {
            const email = input.email.trim().toLowerCase();
            const verification = await verifyRecoveryOtp(
                email,
                hashRecoveryConfirmationCode(input.code)
            );

            if (verification.status === 'locked') {
                throw new TRPCError({
                    code: 'TOO_MANY_REQUESTS',
                    message: 'Too many incorrect attempts. Request a new code later.',
                });
            }

            if (verification.status === 'mismatch') {
                throw new TRPCError({
                    code:
                        verification.attempts >= MAX_RECOVERY_OTP_ATTEMPTS
                            ? 'TOO_MANY_REQUESTS'
                            : 'BAD_REQUEST',
                    message:
                        verification.attempts >= MAX_RECOVERY_OTP_ATTEMPTS
                            ? 'Too many incorrect attempts. Request a new code later.'
                            : 'Incorrect or expired code. Please try again.',
                });
            }

            if (verification.status === 'none') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Incorrect or expired code. Please try again.',
                });
            }

            const userKey = await requireUserKey(
                verification.record.authProvider,
                'Recovery account not found.'
            );
            const recoveryMethods = serializeConfirmedRecoveryMethods(userKey);

            if (recoveryMethods.length === 0) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'No recovery method is available.',
                });
            }

            const recoverySessionToken = await createRecoverySession({
                scope: 'recover',
                authProvider: verification.record.authProvider,
                securityEpoch: getSecurityEpoch(userKey),
                proof: 'email-otp',
            });

            return {
                recoverySessionToken,
                recoveryMethods,
                escrowPin: getEscrowPinStatus(userKey),
                primaryDid: userKey.primaryDid ?? null,
            };
        }),

    useRecoverySession: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-session/recover',
                tags: ['Keys'],
                summary: 'Release version-matched recovery material under a recovery session',
            },
        })
        .input(
            z.object({
                recoverySessionToken: RecoverySessionTokenValidator,
                type: RecoveryMethodTypeValidator,
                credentialId: z.string().optional(),
            })
        )
        .output(
            z.object({
                authShare: ServerEncryptedShareValidator,
                encryptedShare: EncryptedShareValidator.optional(),
                primaryDid: z.string(),
                shareVersion: z.number(),
                rebindSessionToken: RecoverySessionTokenValidator,
            })
        )
        .mutation(async ({ input }) => {
            const recoverSession = await requireRecoverySessionRecord(
                input.recoverySessionToken,
                'recover'
            );
            assertRecoverProof(recoverSession);
            const { authProvider } = recoverSession;
            if (input.type === 'escrow') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Use /keys/escrow/recover for automatic recovery.',
                });
            }
            const userKey = await requireUserKey(authProvider, 'Recovery account not found.');
            assertRecoverySessionEpoch(recoverSession, userKey);
            const recoveryMethod = (userKey.recoveryMethods ?? []).find(method => {
                if (method.type !== input.type || !isRecoveryMethodConfirmed(userKey, method)) {
                    return false;
                }

                return input.type !== 'passkey' || method.credentialId === input.credentialId;
            });

            if (!recoveryMethod?.shareVersion) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Recovery method is unavailable.',
                });
            }

            const encryptedAuthShare = findAuthShareByVersion(userKey, recoveryMethod.shareVersion);
            const seed = environment.SEED;

            if (!encryptedAuthShare || !seed) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Recovery method is outdated.',
                });
            }

            const authShare = decryptAuthShare(encryptedAuthShare, seed);
            const rebindSessionToken = await createRecoverySession({
                scope: 'rebind',
                authProvider,
                // Inherit the recovery session's epoch, so a revoke at any point after
                // the OTP still invalidates the whole chain at `/rebind`.
                securityEpoch: getRecoverySessionEpoch(recoverSession),
            });

            return {
                authShare,
                encryptedShare: recoveryMethod.encryptedShare,
                primaryDid: userKey.primaryDid,
                shareVersion: recoveryMethod.shareVersion,
                rebindSessionToken,
            };
        }),

    completeRecoveryRebind: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-session/rebind',
                tags: ['Keys'],
                summary: 'Bind a replacement login and commit recovery rotation',
            },
        })
        .input(
            z.object({
                recoverySessionToken: RecoverySessionTokenValidator,
                newAuthToken: z.string().min(1).optional(),
                providerType: AuthProviderTypeValidator,
                primaryDid: z.string(),
                authShare: ServerEncryptedShareValidator,
            })
        )
        .output(
            z.object({
                success: z.literal(true),
                shareVersion: z.number(),
                recoveryMethodsRequireConfirmation: z.array(RecoveryMethodTypeValidator),
            })
        )
        .mutation(async ({ input, ctx }) => {
            // Inspect the proof before acquiring the lifecycle locks; consume only
            // after the account and replacement login are validated under those locks.
            const peeked = await peekRecoverySession(input.recoverySessionToken, 'rebind');
            if (
                !peeked ||
                !AuthProviderTypeValidator.safeParse(peeked.authProvider?.type).success
            ) {
                // Preserve single-use behavior for a token submitted to the wrong scope.
                await requireRecoverySessionRecord(input.recoverySessionToken, 'rebind');
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'This recovery session is invalid or expired. Start again.',
                });
            }
            const oldAuthProvider = peeked.authProvider;
            if (input.primaryDid !== ctx.user.did)
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Recovered DID does not match.',
                });
            const newToken = input.newAuthToken || ctx.providerToken || '';
            const newUser = await verifyAuthToken(newToken, input.providerType);
            const newAuthProvider: AuthProviderMapping = {
                type: input.providerType,
                id: newUser.id,
            };
            return withAccountLifecycleLock(
                [oldAuthProvider, newAuthProvider],
                ctx.user.did,
                async lock => {
                    const freshUser = await verifyAuthToken(newToken, input.providerType, {
                        checkRevoked: true,
                    });
                    if (freshUser.id !== newAuthProvider.id)
                        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign-in changed' });
                    const newContactMethod = getContactMethodFromUser(freshUser);
                    if (!newContactMethod)
                        throw new TRPCError({
                            code: 'BAD_REQUEST',
                            message: 'New sign-in needs an email or phone.',
                        });
                    if (
                        (await hasPendingAccountDeletion(oldAuthProvider, ctx.user.did)) ||
                        (await hasPendingAccountDeletion(newAuthProvider, ctx.user.did))
                    )
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message: 'Account deletion is in progress',
                        });
                    const oldUserKey = await requireUserKey(
                        oldAuthProvider,
                        'Recovery account not found.'
                    );
                    assertDidOwner(oldUserKey, ctx.user.did);
                    // Fill the existing ClassLink account DID before unlinking its login.
                    // If pinning fails, the caller's recovery proof remains usable.
                    await lock.assertHeld();
                    await pinClassLinkIdentitiesToAccount(oldUserKey);
                    const session = await requireRecoverySessionRecord(
                        input.recoverySessionToken,
                        'rebind'
                    );
                    if (
                        session.authProvider.type !== oldAuthProvider.type ||
                        session.authProvider.id !== oldAuthProvider.id
                    )
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message: 'Recovery session changed.',
                        });
                    const seed = environment.SEED;
                    if (!seed) {
                        throw new TRPCError({
                            code: 'INTERNAL_SERVER_ERROR',
                            message: 'Server configuration error.',
                        });
                    }

                    await lock.assertHeld();
                    const result = await completeIdentityRebind({
                        oldAuthProvider,
                        newAuthProvider,
                        newContactMethod,
                        primaryDid: input.primaryDid,
                        authShare: encryptAuthShare(input.authShare, seed),
                        // A PIN-release token is no longer used up by the PIN sign-in itself (keep
                        // mode never calls this route), so it may still be live here. Pin it to the
                        // version the PIN released: once "Secure my account" (or any rotation)
                        // moves the account on, the token can no longer wipe and rebind.
                        ...(session.origin === 'pin-release'
                            ? { expectedShareVersion: session.shareVersion ?? -1 }
                            : {}),
                        // Every token origin (phrase, passkey, backup, waiting-period hold, PIN)
                        // is bound to the epoch it was minted at, enforced in the update filter:
                        // after a revoke or another wiping rebind, no older token can rebind.
                        expectedSecurityEpoch: getRecoverySessionEpoch(session),
                    });

                    if (!result) {
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message: 'The new sign-in is already linked or recovery state changed.',
                        });
                    }
                    // Fill-only re-pin for a ClassLink identity created on the old uid between the
                    // pin above and the commit. Best effort: the pin before the commit is the guarantee.
                    await pinClassLinkIdentitiesToAccount(oldUserKey).catch(() => undefined);
                    // Read before the demote below ends the school alias, so the school address still
                    // hears about the rebind (LC-2409). Never throws.
                    const schoolRecipients = await getSchoolNoticeRecipients(oldUserKey);
                    // The old login no longer opens the account: demote a personal email promoted on
                    // it (or record demotePending). Never throws.
                    await demoteUnlinkedPrimaryEmails(input.primaryDid, 'rebind');

                    // Notification is intentionally fail-open after the security update commits.
                    void notifyIdentityRebind(
                        oldUserKey,
                        newContactMethod,
                        ctx.tenant?.emailBranding,
                        schoolRecipients
                    ).catch(error =>
                        console.error('[completeRecoveryRebind] Notification failed:', error)
                    );

                    return {
                        success: true as const,
                        shareVersion: result.shareVersion,
                        recoveryMethodsRequireConfirmation: result.methodsRequiringConfirmation,
                    };
                }
            );
        }),

    /**
     * PIN sign-in with a different login (keep mode). Links the new login to the
     * account WITHOUT rotating: shares, history, recovery methods and escrow stay as
     * they are, so other devices and the user's other recovery methods keep working.
     * Only tokens minted by a successful PIN release are accepted; the waiting-period
     * hold and `useRecoverySession` tokens must still use the wiping rebind. The
     * owner was already emailed at the PIN release (`escrow-pin-sign-in`).
     */
    completePinSignIn: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-session/pin-sign-in',
                tags: ['Keys'],
                summary: 'Link a new login after a PIN release without rotating shares',
            },
        })
        .input(
            z.object({
                recoverySessionToken: RecoverySessionTokenValidator,
                newAuthToken: z.string().min(1).optional(),
                providerType: AuthProviderTypeValidator,
                primaryDid: z.string(),
            })
        )
        .output(
            z.object({
                success: z.literal(true),
                shareVersion: z.number(),
                linked: z.boolean(),
            })
        )
        .mutation(async ({ input, ctx }) => {
            // Validate before consuming: a waiting-period or phrase token sent here by
            // mistake must stay usable at `/rebind`, and a DID mismatch must not burn
            // the owner's token. Whatever is consumed is re-checked below.
            const isPinSession = (
                record: RecoverySessionRecord | null
            ): record is RecoverySessionRecord & { primaryDid: string; shareVersion: number } =>
                !!record &&
                record.origin === 'pin-release' &&
                !!record.primaryDid &&
                record.shareVersion !== undefined;
            const peeked = await peekRecoverySession(input.recoverySessionToken, 'rebind');
            if (
                !peeked ||
                !AuthProviderTypeValidator.safeParse(peeked.authProvider?.type).success
            ) {
                await requireRecoverySessionRecord(input.recoverySessionToken, 'rebind');
                throw new TRPCError({
                    code: 'UNAUTHORIZED',
                    message: 'This recovery session is invalid or expired. Start again.',
                });
            }
            if (!isPinSession(peeked)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This recovery session cannot sign in without a reset.',
                });
            }
            if (input.primaryDid !== ctx.user.did || input.primaryDid !== peeked.primaryDid) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Recovered DID does not match.',
                });
            }
            const oldAuthProvider = peeked.authProvider;
            const newToken = input.newAuthToken || ctx.providerToken || '';
            const newUser = await verifyAuthToken(newToken, input.providerType);
            const newAuthProvider: AuthProviderMapping = {
                type: input.providerType,
                id: newUser.id,
            };
            return withAccountLifecycleLock(
                [oldAuthProvider, newAuthProvider],
                ctx.user.did,
                async lock => {
                    const freshUser = await verifyAuthToken(newToken, input.providerType, {
                        checkRevoked: true,
                    });
                    if (freshUser.id !== newAuthProvider.id)
                        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign-in changed' });
                    const newContactMethod = getContactMethodFromUser(freshUser);
                    if (!newContactMethod)
                        throw new TRPCError({
                            code: 'BAD_REQUEST',
                            message: 'New sign-in needs an email or phone.',
                        });
                    if (
                        (await hasPendingAccountDeletion(oldAuthProvider, ctx.user.did)) ||
                        (await hasPendingAccountDeletion(newAuthProvider, ctx.user.did))
                    )
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message: 'Account deletion is in progress',
                        });
                    await lock.assertHeld();
                    const session = await requireRecoverySessionRecord(
                        input.recoverySessionToken,
                        'rebind'
                    );
                    if (
                        !isPinSession(session) ||
                        session.primaryDid !== ctx.user.did ||
                        session.authProvider.type !== oldAuthProvider.type ||
                        session.authProvider.id !== oldAuthProvider.id
                    )
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message: 'Recovery session changed.',
                        });
                    const userKey = await requireUserKey(
                        oldAuthProvider,
                        'Recovery account not found.'
                    );
                    assertDidOwner(userKey, ctx.user.did);
                    const alreadyLinked = (userKey.authProviders ?? []).some(
                        provider =>
                            provider.type === newAuthProvider.type &&
                            provider.id === newAuthProvider.id
                    );

                    if (alreadyLinked) {
                        if (
                            (userKey.shareVersion ?? 1) !== session.shareVersion ||
                            getSecurityEpoch(userKey) !== getRecoverySessionEpoch(session)
                        ) {
                            throw new TRPCError({
                                code: 'CONFLICT',
                                message: 'Your account changed while signing in. Try again.',
                            });
                        }

                        await lock.assertHeld();
                        return {
                            success: true as const,
                            shareVersion: session.shareVersion,
                            linked: false,
                        };
                    }

                    await lock.assertHeld();
                    const result = await linkAuthProviderKeepingShares({
                        oldAuthProvider,
                        newAuthProvider,
                        primaryDid: input.primaryDid,
                        shareVersion: session.shareVersion,
                        securityEpoch: getRecoverySessionEpoch(session),
                    });

                    if (!result) {
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message:
                                'The sign-in is already linked elsewhere or your account changed. Try again.',
                        });
                    }

                    // Notification is intentionally fail-open after the link commits.
                    void notifyIdentityRebind(
                        userKey,
                        newContactMethod,
                        ctx.tenant?.emailBranding
                    ).catch(error =>
                        console.error('[completePinSignIn] Notification failed:', error)
                    );

                    return {
                        success: true as const,
                        shareVersion: result.shareVersion,
                        linked: true,
                    };
                }
            );
        }),

    /**
     * "Secure my account" / "Sign out of all other devices". The signed-in owner
     * commits a fresh split: every older auth share is purged (other devices and the
     * old phrase, backup file, passkey and email key stop working), recovery methods
     * go back to pending, escrow is cleared for the client to re-enroll, and every
     * login except the caller's is unlinked. One atomic CAS on `expectedShareVersion`;
     * a concurrent rotation gets CONFLICT. The private key is unchanged, so a device
     * that already holds it is not evicted (SECURITY.md D19). The security epoch
     * advances, so every recovery token minted before the revoke is dead. After the
     * commit the contact and verified recovery addresses get the `account-secured`
     * notice (fail-open): the caller may not be the owner.
     */
    revokeOtherDevices: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/revoke-other-devices',
                tags: ['Keys'],
                summary: 'Rotate shares, purge older versions and unlink other logins',
            },
        })
        .input(
            z.object({
                /** Login token; falls back to the `X-Auth-Token` header like the rebind route. */
                authToken: z.string().min(1).optional(),
                providerType: AuthProviderTypeValidator,
                primaryDid: z.string(),
                authShare: ServerEncryptedShareValidator,
                expectedShareVersion: z.number().int().positive(),
            })
        )
        .output(
            z.object({
                success: z.literal(true),
                shareVersion: z.number(),
                recoveryMethodsRequireConfirmation: z.array(RecoveryMethodTypeValidator),
            })
        )
        .mutation(async ({ input, ctx }) => {
            const user = await verifyAuthToken(
                input.authToken || ctx.providerToken || '',
                input.providerType
            );
            const authProvider: AuthProviderMapping = { type: input.providerType, id: user.id };
            if (input.primaryDid !== ctx.user.did)
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'The authenticated DID does not match primaryDid.',
                });
            return withAccountLifecycleLock(authProvider, ctx.user.did, async lock => {
                const freshUser = await verifyAuthToken(
                    input.authToken || ctx.providerToken || '',
                    input.providerType,
                    { checkRevoked: true }
                );
                if (freshUser.id !== authProvider.id)
                    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign-in changed' });
                if (await hasPendingAccountDeletion(authProvider, ctx.user.did))
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Account deletion is in progress',
                    });
                const userKey = await requireUserKey(authProvider);

                assertDidOwner(userKey, ctx.user.did);

                const seed = environment.SEED;
                if (!seed) {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message: 'Server configuration error.',
                    });
                }

                // Same as the rebind: pin ClassLink identities before other logins are unlinked
                // (a failure throws and stops the revoke before anything is removed).
                await pinClassLinkIdentitiesToAccount(userKey);
                await lock.assertHeld();
                const result = await revokeOtherDeviceShares({
                    authProvider,
                    primaryDid: input.primaryDid,
                    expectedShareVersion: input.expectedShareVersion,
                    authShare: encryptAuthShare(input.authShare, seed),
                    // Only unlink the logins whose ClassLink identities were just pinned.
                    expectedAuthProviders: userKey.authProviders,
                });

                if (!result) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: `Key material changed; please retry (current version ${userKey.shareVersion ?? 1}).`,
                    });
                }
                // Fill-only re-pin for a ClassLink identity created on a removed uid between the pin
                // above and the commit. Best effort: the pin before the commit is the guarantee.
                await pinClassLinkIdentitiesToAccount(userKey).catch(() => undefined);
                // Read before the demote below can end the school alias, so the school address
                // still gets the account-secured notice (LC-2409). Never throws.
                const schoolRecipients = await getSchoolNoticeRecipients(userKey);
                // Unlinked logins no longer open the account: demote a personal email promoted on
                // one of them (or record demotePending). Never throws.
                await demoteUnlinkedPrimaryEmails(input.primaryDid, 'revoke');

                // Clean-up only: pending holds already cannot release once the commit lands
                // (`/complete` needs a confirmed escrow at the hold's version, and escrow is
                // cleared). Best-effort, so a failure never reports the committed revoke as failed.
                await cancelPendingEscrowHolds(userKey, ctx.tenant).catch(() =>
                    console.error('[revokeOtherDevices] Pending escrow hold clean-up failed')
                );
                // Fail-open after the commit: the owner may not be the one who ran this.
                await notifyAccountSecured(
                    userKey,
                    ctx.tenant?.emailBranding,
                    new Date(),
                    schoolRecipients
                );

                return {
                    success: true as const,
                    shareVersion: result.shareVersion,
                    recoveryMethodsRequireConfirmation: result.methodsRequiringConfirmation,
                };
            });
        }),

    issueDidChallenge: didRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/challenge',
                tags: ['Keys'],
                summary: 'Issue a short-lived DID challenge for a sensitive key write',
            },
        })
        .input(z.object({ did: z.string() }))
        .output(z.object({ challenge: z.string() }))
        .mutation(async ({ ctx, input }) => {
            if (ctx.user.did !== input.did) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'The authenticated DID does not match the requested challenge.',
                });
            }

            const challenge = randomBytes(32).toString('hex');

            await setValidChallengeForDid(ctx.user.did, challenge);

            return { challenge };
        }),

    getAuthShare: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/auth-share',
                tags: ['Keys'],
                summary: 'Get auth share for authenticated user',
            },
        })
        .input(
            AuthInputValidator.extend({
                shareVersion: z.number().optional(),
            })
        )
        .output(
            z
                .object({
                    authShare: ServerEncryptedShareValidator.nullable(),
                    primaryDid: z.string().nullable(),
                    securityLevel: z.enum(['basic', 'enhanced', 'advanced']),
                    recoveryMethods: z.array(
                        z.object({
                            type: RecoveryMethodTypeValidator,
                            createdAt: z.string(),
                            credentialId: z.string().optional(),
                            shareVersion: z.number().optional(),
                            confirmedAt: z.string().optional(),
                        })
                    ),
                    keyProvider: z.enum(['web3auth', 'sss']),
                    shareVersion: z.number(),
                    maskedRecoveryEmail: z.string().nullable(),
                    escrowOptedOut: z.boolean(),
                    escrowPin: EscrowPinStatusValidator,
                    escrowStale: z.enum(['mode-mismatch', 'key-rotated']).optional(),
                    /**
                     * Identity (blob hash) of the escrow copy lca-api holds. Authority-mode
                     * clients compare it with the authority's envelope and repair a
                     * mismatch instead of trusting a stale copy.
                     */
                    escrowBlobIdentity: z
                        .string()
                        .regex(/^[0-9a-f]{64}$/)
                        .optional(),
                    /**
                     * A PIN operation holds the account's lease: lca-api's copy may trail
                     * the authority until it settles, so a mismatch is not yet stale.
                     */
                    escrowUpdating: z.boolean().optional(),
                    /**
                     * The account has an escrow recovery method (any confirmation state)
                     * but none confirmed at the current share version, e.g. `pending`
                     * after an identity-recovery rebind. A hint only; the client still
                     * proves prior enrollment against the signed escrow authority.
                     */
                    priorEscrowEnrollment: z.boolean(),
                    sssActivationState: z.enum(['provisional', 'active']),
                    /**
                     * Web3Auth, signing in through this login, derives this account's
                     * key (see `isWeb3AuthLogin`). Web3Auth-mode clients stop any
                     * existing account where this is false.
                     */
                    isWeb3AuthLogin: z.boolean(),
                })
                .nullable()
        )
        .mutation(async ({ input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            await purgeExpiredProvisionalMigrationByAuthProvider(authProvider);

            const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);

            if (!userKey) {
                return null;
            }

            // If a specific shareVersion is requested, look it up from history
            const requestedVersion = input.shareVersion;
            const rawAuthShare =
                requestedVersion != null
                    ? findAuthShareByVersion(userKey, requestedVersion)
                    : (userKey.authShare ?? null);

            // Decrypt the auth share before returning to client
            let authShare = rawAuthShare;

            if (rawAuthShare) {
                const seed = environment.SEED;

                if (!seed) {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message:
                            'Server misconfiguration: SEED is required for auth share encryption',
                    });
                }

                authShare = decryptAuthShare(rawAuthShare, seed);
            }

            const recoveryMethods = (userKey.recoveryMethods ?? [])
                .filter(
                    rm => rm && rm.type && rm.createdAt && isRecoveryMethodConfirmed(userKey, rm)
                )
                .map(rm => ({
                    type: rm.type,
                    createdAt:
                        rm.createdAt instanceof Date
                            ? rm.createdAt.toISOString()
                            : String(rm.createdAt),
                    ...(rm.credentialId ? { credentialId: rm.credentialId } : {}),
                    ...(rm.shareVersion != null ? { shareVersion: rm.shareVersion } : {}),
                    ...(rm.confirmedAt
                        ? {
                              confirmedAt:
                                  rm.confirmedAt instanceof Date
                                      ? rm.confirmedAt.toISOString()
                                      : String(rm.confirmedAt),
                          }
                        : {}),
                }));
            const currentVersion = userKey.shareVersion ?? 1;
            const escrowMethods = (userKey.recoveryMethods ?? []).filter(
                rm => rm?.type === 'escrow'
            );

            return {
                authShare,
                primaryDid: userKey.primaryDid ?? null,
                securityLevel: userKey.securityLevel ?? 'basic',
                recoveryMethods,
                keyProvider: userKey.keyProvider ?? 'sss',
                // No auth material has observable version 0, just like a missing record.
                shareVersion: userKey.authShare ? (userKey.shareVersion ?? 1) : 0,
                maskedRecoveryEmail: userKey.recoveryEmail
                    ? maskEmail(userKey.recoveryEmail)
                    : null,
                sssActivationState: getSssActivationState(userKey),
                isWeb3AuthLogin: isWeb3AuthLogin(userKey, authProvider),
                escrowOptedOut: Boolean(userKey.escrowOptedOutAt),
                escrowPin: getEscrowPinStatus(userKey),
                escrowStale: userKey.escrowBlob
                    ? await getEscrowBlobStaleReason(userKey.escrowBlob)
                    : undefined,
                ...(userKey.escrowBlob ? { escrowBlobIdentity: userKey.escrowBlob.blobHash } : {}),
                ...(userKey.escrowEnrollmentLease ? { escrowUpdating: true } : {}),
                priorEscrowEnrollment:
                    escrowMethods.length > 0 &&
                    !escrowMethods.some(
                        rm =>
                            rm.shareVersion === currentVersion &&
                            isRecoveryMethodConfirmed(userKey, rm)
                    ),
            };
        }),

    storeAuthShare: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'PUT',
                path: '/keys/auth-share',
                tags: ['Keys'],
                summary: 'Store auth share for authenticated user',
            },
        })
        .input(
            AuthInputValidator.extend({
                authShare: ServerEncryptedShareValidator,
                primaryDid: z.string(),
                securityLevel: z.enum(['basic', 'enhanced', 'advanced']).optional(),
                keyProvider: z.enum(['web3auth', 'sss']).optional(),
                sssActivationState: z.literal('provisional').optional(),
                expectedShareVersion: z.number().int().min(0).optional(),
            })
        )
        .output(
            z.object({
                success: z.boolean(),
                shareVersion: z.number(),
                expectedShareVersionChecked: z.boolean(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const authenticatedDid = ctx.user.did;

            if (input.primaryDid !== authenticatedDid) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'The authenticated DID does not match primaryDid.',
                });
            }

            const { authProvider } = await verifyAndGetContactMethod(input);
            return withAccountLifecycleLock(authProvider, authenticatedDid, async lock => {
                // Verify again inside the lock: the provider session may have been revoked
                // while another request was completing account deletion.
                const verified = await verifyAndGetContactMethod(input, { checkRevoked: true });
                const { contactMethod } = verified;
                if (
                    verified.authProvider.id !== authProvider.id ||
                    verified.authProvider.type !== authProvider.type
                )
                    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign-in changed' });
                const existing = await findUserKeyByAuthProvider(
                    authProvider.type,
                    authProvider.id
                );

                if (existing) assertDidOwner(existing, authenticatedDid);
                if (await hasPendingAccountDeletion(authProvider, authenticatedDid))
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Account deletion is in progress',
                    });

                // Match getAuthShare: null (no record) and authShare-less records mean 0.
                const currentVersion = existing?.authShare ? (existing.shareVersion ?? 1) : 0;
                if (
                    input.expectedShareVersion !== undefined &&
                    input.expectedShareVersion !== currentVersion
                ) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Key material changed; please retry',
                    });
                }

                const isMigration = existing?.keyProvider === 'web3auth';
                const shouldRemainProvisional =
                    !existing || isMigration || existing.sssActivationState === 'provisional';
                const provisionalCreatedAt = shouldRemainProvisional
                    ? (existing?.provisionalCreatedAt ?? new Date())
                    : undefined;

                // Encrypt the auth share at rest using the server SEED
                const seed = environment.SEED;

                if (!seed) {
                    throw new TRPCError({
                        code: 'INTERNAL_SERVER_ERROR',
                        message:
                            'Server misconfiguration: SEED is required for auth share encryption',
                    });
                }

                const authShareToStore = encryptAuthShare(input.authShare, seed);

                let updatedDoc: MongoUserKeyType;

                try {
                    await lock.assertHeld();
                    updatedDoc = await upsertUserKeyByAuthProvider(
                        contactMethod,
                        authProvider,
                        {
                            authShare: authShareToStore,
                            primaryDid: authenticatedDid,
                            securityLevel: input.securityLevel ?? 'basic',
                            keyProvider: isMigration
                                ? 'web3auth'
                                : (existing?.keyProvider ?? 'sss'),
                            sssActivationState: shouldRemainProvisional ? 'provisional' : 'active',
                            ...(provisionalCreatedAt ? { provisionalCreatedAt } : {}),
                        },
                        // Legacy clients keep server-observed CAS; first inserts stay unconditional.
                        input.expectedShareVersion ?? (existing ? currentVersion : undefined)
                    );
                } catch (error) {
                    if (error instanceof UserKeyVersionConflictError) {
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message: 'Key material changed; please retry',
                        });
                    }

                    throw error;
                }

                return {
                    success: true,
                    shareVersion: updatedDoc.shareVersion ?? 1,
                    expectedShareVersionChecked: input.expectedShareVersion !== undefined,
                };
            });
        }),

    addRecoveryMethod: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery',
                tags: ['Keys'],
                summary: 'Add recovery method for authenticated user',
            },
        })
        .input(
            AuthInputValidator.extend({
                type: RecoveryMethodTypeValidator,
                encryptedShare: EncryptedShareValidator.optional(),
                credentialId: z.string().optional(),
                shareVersion: z.number().optional(),
            })
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            if (input.type === 'escrow') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Use the automatic recovery enrollment endpoint.',
                });
            }

            // Confirmation only accepts pending methods at the current version.
            const shareVersion = userKey.shareVersion ?? 1;
            if (input.shareVersion !== undefined && input.shareVersion !== shareVersion) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Key material changed; please retry',
                });
            }

            await addRecoveryMethodToUserKeyByAuthProvider(authProvider, {
                type: input.type,
                createdAt: new Date(),
                confirmationStatus: 'pending',
                credentialId: input.credentialId,
                encryptedShare: input.encryptedShare,
                shareVersion,
            });

            return { success: true };
        }),

    confirmRecoveryMethod: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery/confirm',
                tags: ['Keys'],
                summary: 'Confirm receipt of a pending recovery method',
            },
        })
        .input(
            AuthInputValidator.extend({
                type: RecoveryMethodTypeValidator,
                credentialId: z.string().optional(),
                code: z.string().length(6).optional(),
            })
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            if (input.type === 'escrow') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Use /keys/escrow to manage automatic recovery.',
                });
            }
            const shareVersion = userKey.shareVersion ?? 1;
            const pendingMethod = (userKey.recoveryMethods ?? []).find(method => {
                if (
                    method.type !== input.type ||
                    method.shareVersion !== shareVersion ||
                    method.confirmationStatus !== 'pending'
                ) {
                    return false;
                }

                return input.type !== 'passkey' || method.credentialId === input.credentialId;
            });

            if (!pendingMethod) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'No pending recovery method was found. Please set it up again.',
                });
            }

            let confirmedEmail: string | undefined;

            if (input.type === 'email') {
                if (!input.code || !pendingMethod.confirmationCodeHash) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'Enter the confirmation code from your recovery email.',
                    });
                }

                const attempts = pendingMethod.confirmationAttempts ?? 0;

                if (attempts >= MAX_RECOVERY_METHOD_CONFIRMATION_ATTEMPTS) {
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message:
                            'Too many incorrect attempts. Send a new recovery key to try again.',
                    });
                }

                if (
                    !pendingMethod.confirmationCodeExpiresAt ||
                    pendingMethod.confirmationCodeExpiresAt.getTime() <= Date.now()
                ) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'This confirmation code has expired. Send a new recovery key.',
                    });
                }

                if (!confirmationCodeMatches(input.code, pendingMethod.confirmationCodeHash)) {
                    await incrementRecoveryConfirmationAttemptsByAuthProvider(
                        authProvider,
                        shareVersion
                    );

                    if (attempts + 1 >= MAX_RECOVERY_METHOD_CONFIRMATION_ATTEMPTS) {
                        throw new TRPCError({
                            code: 'TOO_MANY_REQUESTS',
                            message:
                                'Too many incorrect attempts. Send a new recovery key to try again.',
                        });
                    }

                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'Incorrect confirmation code. Please try again.',
                    });
                }

                confirmedEmail = pendingMethod.confirmationEmail;
            }

            const confirmed = await confirmRecoveryMethodByAuthProvider(
                authProvider,
                input.type,
                shareVersion,
                input.credentialId
            );

            if (!confirmed) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Recovery setup changed before it was confirmed. Please try again.',
                });
            }

            if (confirmedEmail) {
                await setRecoveryEmailByAuthProvider(authProvider, confirmedEmail);
            }

            return { success: true };
        }),

    deleteRecoveryMethod: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'DELETE',
                path: '/keys/recovery',
                tags: ['Keys'],
                summary: 'Delete a recovery method for an authenticated user',
            },
        })
        .input(
            AuthInputValidator.extend({
                type: RecoveryMethodTypeValidator,
                credentialId: z.string().optional(),
            })
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);
            if (input.type === 'escrow') {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Use /keys/escrow to manage automatic recovery.',
                });
            }
            await removeRecoveryMethodFromUserKeyByAuthProvider(
                authProvider,
                input.type,
                input.credentialId
            );

            return { success: true };
        }),

    getRecoveryShare: openRoute
        .meta({
            openapi: {
                method: 'GET',
                path: '/keys/recovery',
                tags: ['Keys'],
                summary: 'Get recovery share for authenticated user',
            },
        })
        .input(
            // P0-4: authToken is optional here — this GET route's query
            // string must not carry it (proxy/ALB access logs). Raw-fetch
            // callers (sss-key-manager) send it as an X-Auth-Token header,
            // read from ctx.providerToken below; native tRPC callers that
            // still pass it as input (e.g. lca-api-plugin, whose batch link
            // always POSTs — never a URL leak) keep working unchanged.
            z.object({
                authToken: z.string().optional(),
                providerType: AuthProviderTypeValidator,
                type: RecoveryMethodTypeValidator,
                credentialId: z.string().optional(),
            })
        )
        .output(
            z
                .object({
                    encryptedShare: EncryptedShareValidator.optional(),
                    shareVersion: z.number().optional(),
                })
                .nullable()
        )
        .query(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod({
                authToken: input.authToken || ctx.providerToken || '',
                providerType: input.providerType,
            });

            const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);
            if (!userKey) {
                return null;
            }

            const recoveryMethod = (userKey.recoveryMethods ?? []).find(rm => {
                if (rm.type !== input.type) return false;
                if (!isRecoveryMethodConfirmed(userKey, rm)) return false;
                if (input.type === 'passkey' && input.credentialId) {
                    return rm.credentialId === input.credentialId;
                }
                return true;
            });

            if (!recoveryMethod) return null;
            if (input.type === 'escrow') return { shareVersion: recoveryMethod.shareVersion };

            return {
                encryptedShare: recoveryMethod.encryptedShare ?? undefined,
                shareVersion: recoveryMethod.shareVersion ?? undefined,
            };
        }),

    markMigrated: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/migrate',
                tags: ['Keys'],
                summary: 'Mark user as migrated from Web3Auth to SSS',
            },
        })
        .input(AuthInputValidator)
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            // storeAuthShare creates a provisional SSS record when a legacy user
            // has no prior UserKey. Record migration provenance for that case too.
            if (
                userKey.keyProvider !== 'web3auth' &&
                userKey.sssActivationState !== 'provisional'
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'This key record is not eligible for migration.',
                });
            }

            const marked = await markUserKeyMigrationProvisionalByAuthProvider(
                authProvider,
                userKey.provisionalCreatedAt ?? new Date()
            );
            if (!marked) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'The key record changed before migration. Please try again.',
                });
            }

            return { success: true };
        }),

    getArchivedKey: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/archived-key',
                tags: ['Keys'],
                summary: 'Get archived legacy key for the account upgrade',
            },
        })
        .input(AuthInputValidator)
        .output(
            z.object({
                available: z.boolean(),
                privateKey: z.string().optional(),
                did: z.string().optional(),
                // Set only when storage confirms no archive exists for this login, the one
                // answer that lets a client start fresh setup. Older clients ignore it.
                reason: z.literal('not_archived').optional(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            if (!isLegacyKeyArchiveEnabled()) return { available: false };
            if (input.providerType !== 'firebase') return { available: false };
            // Releases a durable key, so a revoked session or disabled user must not pass.
            const { authProvider } = await verifyAndGetContactMethod(input, { checkRevoked: true });
            const allowed = await Promise.all([
                checkRateLimit(`archived-key:uid:${authProvider.id}`, 20, 3600),
                // Without a resolved IP the per-login limit still applies; never pool callers.
                ctx.clientIp
                    ? checkRateLimit(`archived-key:ip:${ctx.clientIp}`, 200, 3600)
                    : Promise.resolve(true),
            ]);
            if (allowed.some(value => !value)) {
                throw new TRPCError({
                    code: 'TOO_MANY_REQUESTS',
                    message: 'Too many attempts. Please try again later.',
                });
            }
            const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);
            if (
                userKey &&
                userKey.keyProvider != null &&
                userKey.keyProvider !== 'web3auth' &&
                userKey.sssActivationState !== 'provisional'
            ) {
                return { available: false };
            }
            const release = await releaseArchivedKey(authProvider.id, userKey?.primaryDid);
            if (release.status === 'missing') return { available: false, reason: 'not_archived' };
            if (release.status !== 'released') return { available: false };
            const released = { privateKey: release.privateKey, did: release.did };

            // A removed login must not regain an upgraded identity through the no-record fallback.
            const identity = await findUserKeyByDid(released.did);
            if (
                identity &&
                ((identity.keyProvider === 'sss' &&
                    identity.sssActivationState !== 'provisional') ||
                    !identity.authProviders?.some(
                        provider =>
                            provider.type === authProvider.type && provider.id === authProvider.id
                    ))
            ) {
                return { available: false };
            }
            await markArchivedKeyReleased(authProvider.id);
            return { available: true, ...released };
        }),

    activate: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/activate',
                tags: ['Keys'],
                summary: 'Activate provisioned SSS shares after recovery enrollment',
            },
        })
        .input(AuthInputValidator)
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ ctx, input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            if (
                userKey.sssActivationState !== 'provisional' ||
                !hasActivatableRecoveryMethod(userKey)
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'A recovery method for the current key version is required.',
                });
            }

            const activated = await activateUserKeyByAuthProvider(
                authProvider,
                userKey.shareVersion ?? 1,
                userKey.keyProvider === 'web3auth'
            );

            if (!activated) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'The key record changed before activation. Please try again.',
                });
            }

            if (authProvider.type === 'firebase') await markArchivedKeyExhausted(authProvider.id);

            return { success: true };
        }),

    // ── Recovery email verification ─────────────────────────────

    addRecoveryEmail: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-email/add',
                tags: ['Keys'],
                summary: 'Send a 6-digit verification code to a secondary recovery email',
            },
        })
        .input(
            AuthInputValidator.extend({
                email: z.string().email(),
            })
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            // Prevent using the primary login email as the recovery email
            if (
                userKey.contactMethod.type === 'email' &&
                userKey.contactMethod.value.toLowerCase() === input.email.toLowerCase()
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Recovery email must be different from your login email.',
                });
            }

            const code = generate6DigitCode();
            const cacheKey = `${RECOVERY_EMAIL_CODE_PREFIX}${authProvider.type}:${authProvider.id}`;

            // Store: code + target email so verify can confirm both
            await cache.set(
                cacheKey,
                JSON.stringify({ code, email: input.email }),
                RECOVERY_EMAIL_CODE_TTL_SECS
            );

            // Clear the verification attempt counter so user can try the new code
            await clearRateLimit(
                `recovery-verify-attempts:${authProvider.type}:${authProvider.id}`
            );

            try {
                // Always render locally via @learncard/email-templates for
                // tenant-branded output. Falls back to the 'recovery-email-code'
                // sentinel when no Postmark alias is configured — the adapter
                // maps sentinels to the matching local template ID.
                await getDeliveryService().send({
                    to: input.email,
                    templateAlias: RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS || 'recovery-email-code',
                    templateModel: {
                        verificationCode: code,
                        verificationEmail: input.email,
                    },
                    branding: ctx.tenant?.emailBranding,
                    from: getFrom({ mailbox: 'recovery', branding: ctx.tenant?.emailBranding }),
                });
            } catch (emailError) {
                console.error('[addRecoveryEmail] Failed to send verification email:', emailError);
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Failed to send verification email. Please try again.',
                });
            }

            return { success: true };
        }),

    verifyRecoveryEmail: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/recovery-email/verify',
                tags: ['Keys'],
                summary: 'Verify the 6-digit code sent to the recovery email',
            },
        })
        .input(
            AuthInputValidator.extend({
                code: z.string().length(6),
            })
        )
        .output(z.object({ success: z.boolean(), maskedEmail: z.string() }))
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider, 'User key not found.');

            assertDidOwner(userKey, ctx.user.did);

            const cacheKey = `${RECOVERY_EMAIL_CODE_PREFIX}${authProvider.type}:${authProvider.id}`;
            const attemptKey = `recovery-verify-attempts:${authProvider.type}:${authProvider.id}`;

            // Check rate limit (5 failed attempts per auth provider identity within code TTL)
            const allowed = await checkRateLimit(
                attemptKey,
                RECOVERY_VERIFY_MAX_ATTEMPTS,
                RECOVERY_EMAIL_CODE_TTL_SECS
            );

            if (!allowed) {
                // On exceeding limit, delete the pending recovery code
                await cache.delete([cacheKey]);
                throw new TRPCError({
                    code: 'TOO_MANY_REQUESTS',
                    message: 'Too many attempts. Please resend code.',
                });
            }

            const raw = await cache.get(cacheKey);

            if (!raw) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'No pending verification. Please request a new code.',
                });
            }

            const { code: storedCode, email } = JSON.parse(raw) as { code: string; email: string };

            if (input.code !== storedCode) {
                // Failed attempt — rate limit counter already incremented above
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Incorrect code. Please try again.',
                });
            }

            // Code is valid — consume it and store the verified recovery email
            await cache.delete([cacheKey]);
            await clearRateLimit(attemptKey);
            await setRecoveryEmailByAuthProvider(authProvider, email);

            return { success: true, maskedEmail: maskEmail(email) };
        }),

    getRecoveryEmail: openRoute
        .meta({
            openapi: {
                method: 'GET',
                path: '/keys/recovery-email',
                tags: ['Keys'],
                summary: 'Get the verified recovery email (masked) for the authenticated user',
            },
        })
        .input(AuthInputValidator)
        .output(z.object({ recoveryEmail: z.string().nullable() }))
        .query(async ({ input }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);
            if (!userKey) {
                return { recoveryEmail: null };
            }

            return {
                recoveryEmail: userKey.recoveryEmail ? maskEmail(userKey.recoveryEmail) : null,
            };
        }),

    sendEmailBackup: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/email-backup',
                tags: ['Keys'],
                summary: 'Send a recovery key and confirmation code to a recovery email',
            },
        })
        .input(
            AuthInputValidator.extend({
                relayPayload: EmailRelayEnvelopeValidator,
                confirmationCode: z.string().regex(/^\d{6}$/),
                email: z.string().email(),
                shareVersion: z.number().int().positive().optional(),
            }).strict()
        )
        .output(z.object({ success: z.boolean() }))
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);

            assertDidOwner(userKey, ctx.user.did);

            if (!userKey.recoveryEmail || !userKey.recoveryEmailVerifiedAt) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'No verified recovery email on file.',
                });
            }

            const targetEmail = input.email.trim().toLowerCase();

            if (
                userKey.recoveryEmail.toLowerCase() !== targetEmail ||
                (userKey.contactMethod.type === 'email' &&
                    userKey.contactMethod.value.toLowerCase() === targetEmail)
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Use the verified recovery email for this account.',
                });
            }

            const now = new Date();

            // Older clients omit the version; preserve their current-version fallback.
            // Even retained historical versions cannot be confirmed for new recovery setup.
            const shareVersion = userKey.shareVersion ?? 1;
            if (input.shareVersion !== undefined && input.shareVersion !== shareVersion) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Key material changed; please retry',
                });
            }

            // lca-api deliberately cannot decrypt this payload. The isolated
            // relay verifies that its encrypted recipient matches this
            // server-verified address before sending.
            await sendRecoveryKeyToEscrowRelay(input.relayPayload, targetEmail);

            await addRecoveryMethodToUserKeyByAuthProvider(authProvider, {
                type: 'email',
                createdAt: now,
                confirmationStatus: 'pending',
                shareVersion,
                confirmationCodeHash: hashRecoveryConfirmationCode(input.confirmationCode),
                confirmationCodeExpiresAt: new Date(
                    now.getTime() + RECOVERY_METHOD_CONFIRMATION_TTL_MS
                ),
                confirmationAttempts: 0,
                confirmationEmail: targetEmail,
            });

            return { success: true };
        }),

    upgradeContactMethod: openRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/upgrade-contact-method',
                tags: ['Keys'],
                summary:
                    'Verify email OTP, link email to auth account, and upgrade UserKey contact method',
            },
        })
        .input(
            AuthInputValidator.extend({
                previousPhone: z.string().min(1),
                email: z.string().email(),
                code: z.string().length(6),
            })
        )
        .output(
            z.object({
                success: z.boolean(),
                message: z.string().optional(),
                customToken: z.string().optional(),
            })
        )
        .mutation(async ({ input }) => {
            const user = await verifyAuthToken(input.authToken, input.providerType);
            const email = input.email.toLowerCase();

            // 1. Verify the OTP code (same Redis pattern as sendLoginVerificationCode)
            const redisKey = `login-code:${email}:${input.code}`;
            const cached = await cache.get(redisKey);

            if (!cached) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Invalid or expired code. Please try again.',
                });
            }

            // Consume the code to prevent reuse
            await cache.delete([redisKey]);

            // 2. Verify the old UserKey exists
            const oldContactMethod: ContactMethod = { type: 'phone', value: input.previousPhone };
            const authProvider: AuthProviderMapping = {
                type: input.providerType,
                id: user.id,
            };
            const existingKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);

            if (
                !existingKey ||
                existingKey.contactMethod.type !== oldContactMethod.type ||
                existingKey.contactMethod.value !== oldContactMethod.value
            ) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'No account found for the provided phone number.',
                });
            }

            // 4. Link the email to the auth account (passwordless, via Admin SDK)
            //    This invalidates the client's existing session, so we issue a
            //    fresh custom token for the client to re-authenticate with.
            let customToken: string | undefined;

            if (input.providerType === 'firebase') {
                if (environment.IS_E2E_TEST) {
                    // E2E bypass — no Firebase Admin SDK available
                    customToken = `e2e-custom-token-${user.id}`;
                } else {
                    try {
                        await admin.auth().updateUser(user.id, { email });

                        customToken = await admin.auth().createCustomToken(user.id);
                    } catch (err) {
                        const code = (err as { code?: string })?.code ?? '';

                        if (code === 'auth/email-already-exists') {
                            throw new TRPCError({
                                code: 'CONFLICT',
                                message: 'This email is already associated with another account.',
                            });
                        }

                        console.error('Failed to update Firebase user email:', err);

                        throw new TRPCError({
                            code: 'INTERNAL_SERVER_ERROR',
                            message: 'Failed to link email to your account. Please try again.',
                        });
                    }
                }
            }

            // 5. Atomically upgrade the UserKey contact method
            const newContactMethod: ContactMethod = { type: 'email', value: email };
            const upgraded = await upgradeContactMethodByAuthProvider(
                authProvider,
                oldContactMethod,
                newContactMethod
            );

            if (!upgraded) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'This email is already associated with another account.',
                });
            }

            return { success: true, customToken };
        }),

    // Signed by the original device: a completed deletion can invalidate
    // the provider token before its HTTP response reaches the app.
    resumeAccountDeletion: didAndChallengeRoute
        .input(
            z.object({ operationId: z.string().uuid().optional(), challenge: z.string().min(1) })
        )
        .mutation(async ({ ctx, input }): Promise<DeletionOutcome | null> => {
            const id = deletionReceiptId(ctx.tenant?.id, ctx.user.did, input.operationId);
            const receipt = await readDeletionReceipt(id);
            if (!receipt) return null;
            // Distinguish an absent receipt from a terminal conflict. Only the latter
            // permits the client to clear its journal and ask for fresh authorization.
            if (receipt.outcome)
                return receipt.outcome.success
                    ? receipt.outcome
                    : { ...receipt.outcome, requiresReauthorization: true };

            if (!receipt.pending) throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
            return resumePendingDeletion(id, receipt.pending);
        }),

    deleteUserKey: didAndChallengeRoute
        .meta({
            openapi: {
                method: 'POST',
                path: '/keys/delete',
                tags: ['Keys'],
                summary: 'Delete user key and all associated data',
            },
        })
        .input(
            AuthInputValidator.extend({
                challenge: z.string().min(1),
                operationId: z.string().uuid().optional(),
            })
        )
        .output(
            z.object({
                success: z.boolean(),
                /**
                 * Whether the Admin call deleted the Firebase user. A Firebase client
                 * finishes this step after any deferred ClassLink cleanup.
                 */
                firebaseUserDeleted: z.boolean().optional(),
                classLinkCleanupPending: z.boolean().optional(),
                legacyAccount: z.boolean().optional(),
                requiresReauthorization: z.boolean().optional(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const receiptId = deletionReceiptId(ctx.tenant?.id, ctx.user.did, input.operationId);
            const receipt = await readDeletionReceipt(receiptId);
            // Older clients retry the original mutation. The signed challenge authorizes
            // resuming work already approved by this device, even after Firebase is gone.
            const requestDigest = input.operationId
                ? undefined
                : deletionReceiptId(ctx.tenant?.id, ctx.user.did, input.authToken);
            if (receipt?.pending) return resumePendingDeletion(receiptId, receipt.pending);
            if (
                receipt?.outcome?.success &&
                (input.operationId ||
                    requestDigest === receipt.requestDigest ||
                    !(await findUserKeyByDid(ctx.user.did)))
            )
                return receipt.outcome;

            // Starting a deletion always requires current provider proof and a fresh login.
            const { authProvider } = await verifyAndGetContactMethod(input, { checkRevoked: true });
            return withAccountLifecycleLock(authProvider, ctx.user.did, async lock => {
                const verified = await verifyAndGetContactMethod(input, { checkRevoked: true });
                const { user } = verified;
                if (
                    verified.authProvider.id !== authProvider.id ||
                    verified.authProvider.type !== authProvider.type
                )
                    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign-in changed' });
                assertRecentSignInForDeletion(user);
                if (await hasPendingAccountDeletion(authProvider, ctx.user.did))
                    throw new TRPCError({ code: 'CONFLICT', message: 'Deletion already started' });
                const userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);
                if (userKey) {
                    assertDidOwner(userKey, ctx.user.did);
                    await pinClassLinkIdentitiesToAccount(userKey);
                }
                if (!userKey && (await findUserKeyByDid(ctx.user.did)))
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: 'Account does not match this sign-in',
                    });
                if (
                    userKey ||
                    (authProvider.type === 'firebase' &&
                        (input.operationId || receipt?.outcome?.success === false))
                ) {
                    await lock.assertHeld();
                    const pending: PendingAccountDeletion = {
                        startedAt: new Date(),
                        keyId: userKey?._id,
                        provider: authProvider,
                        account: {
                            primaryDid: ctx.user.did,
                            authProviders: userKey?.authProviders ?? [authProvider],
                            linkedDids: userKey?.linkedDids ?? [],
                        },
                        ...(authProvider.type === 'firebase'
                            ? {
                                  firebaseGeneration: await markFirebaseDeletionGeneration(
                                      authProvider.id
                                  ),
                              }
                            : {}),
                    };
                    await lock.assertHeld();
                    if (
                        !(await claimDeletionReceipt(
                            receiptId,
                            pending,
                            requestDigest,
                            receipt?.requestDigest,
                            receipt?.outcome?.success === false
                        ))
                    )
                        throw new TRPCError({
                            code: 'CONFLICT',
                            message: 'Deletion already started',
                        });
                    return finishServerDeletion(receiptId, pending, lock);
                }
                if (input.operationId) {
                    const outcome = await recordLegacyDeletion(
                        receiptId,
                        receipt?.outcome?.success === false
                    );
                    if (outcome) return outcome;
                    throw new TRPCError({ code: 'CONFLICT', message: 'Deletion already started' });
                }
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'User key not found. Set up SSS first.',
                });
            });
        }),
});
