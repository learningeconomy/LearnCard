import { timingSafeEqual, randomUUID, randomBytes } from 'crypto';
import { logEscrowFailure } from '../services/escrow-enclave/logFailure';
import {
    AuthorityCommitValidator,
    AuthorityHoldReceiptValidator,
    AuthorityStateResponseValidator,
    SignedEnrollmentIntentValidator,
    type AuthorityMutationResult,
    type AuthorityStateResponse,
} from '../services/escrow-enclave/authorityContract';
import {
    escrowBlobIdentity,
    type EscrowEnvelopeFields,
} from '../services/escrow-enclave/blobIdentity';
import {
    isDefiniteAuthorityRefusal,
    settleEscrowEnrollmentLease,
} from '../services/escrow-enclave/enrollmentLease';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { ESCROW_PIN_MAX_ATTEMPTS } from '@learncard/sss-key-manager';
import { ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE } from '@learncard/types';
import {
    ESCROW_PIN_LOCKED_MESSAGE,
    ESCROW_PIN_UNAVAILABLE_MESSAGE,
    escrowPinMismatchMessage,
} from '@learncard/types';
import cache from '@cache';
import { environment, isEscrowReleaseKillSwitchEnabled } from '@environment';
import { t, openRoute, didAndChallengeRoute, type Context } from '@routes';
import { createRecoverySession } from '@cache/recoverySessions';
import { decryptAuthShare } from '@helpers/shareEncryption.helpers';
import { contactDigest } from '@helpers/escrowContactDigest';
import {
    ESCROW_CONFIRM_HOURLY_LIMIT,
    ESCROW_CONFIRM_LIFETIME_LIMIT,
    ESCROW_CONFIRM_MAX_UNCOMMITTED_VERSIONS,
    ESCROW_CONFIRM_TTL_SECONDS,
    escrowConfirmKeys,
} from '@helpers/escrowConfirmLimits';
import {
    getSchoolNoticeRecipients,
    isSealedSchoolContactShared,
} from '@helpers/classlinkPrimaryEmail.helpers';
import { getDeliveryService, getFrom } from '../services/delivery';
import {
    generateEscrowCancelToken,
    hashEscrowCancelToken,
    escrowCancelTokenMatches,
} from '@helpers/escrowCancelToken';
import {
    EscrowEnvelopeValidator,
    EscrowBlobValidator,
    EscrowPinSaltValidator,
    reserveEscrowPinAttempt,
    releaseEscrowPinCompare,
    refundEscrowPinAttempt,
    claimEscrowEnrollmentLease,
    commitEscrowEnrollmentLease,
    releaseEscrowEnrollmentLease,
    ESCROW_ENROLLMENT_LEASE_TTL_MS,
    type EscrowEnrollmentLease,
    recordEscrowPinFailure,
    disableEscrowPin,
    markClaimedEscrowHoldFailed,
    retryClaimedEscrowHold,
    ServerEncryptedShareValidator,
    findUserKeyByAuthProvider,
    findAuthShareByVersion,
    isRecoveryMethodConfirmed,
    setEscrowBlobByAuthProvider,
    clearEscrowByAuthProvider,
    setEscrowOptInByAuthProvider,
    createEscrowHold,
    ensureEscrowHoldsIndexes,
    findPendingEscrowHoldByAuthProvider,
    findEscrowHoldById,
    cancelEscrowHold,
    hasUnconfirmedEscrowCancellation,
    cancelEscrowHoldByCancelToken,
    completeEscrowHold,
    recordEscrowHoldConfirmation,
    recordEscrowReleaseReceipt,
    hasCompletedEscrowHoldForVersion,
    expireStaleEscrowHolds,
    hashEscrowResumeToken,
    generateEscrowResumeToken,
    computeEffectiveReleaseAfter,
    ESCROW_RELEASE_TIME_MARGIN_MS,
    EscrowHoldRecordValidator,
    type EscrowHold,
    type MongoUserKeyType,
    type AuthProviderMapping,
    getSecurityEpoch,
} from '@models';
import {
    AuthInputValidator,
    AuthProviderTypeValidator,
    RecoverySessionTokenValidator,
    verifyAndGetContactMethod,
    requireUserKey,
    assertDidOwner,
    requireRecoverySessionRecord,
    assertRecoverProof,
    getRecoverySessionEpoch,
} from './keys';
import {
    getEscrowEnclave,
    getEscrowHoldDurationMs,
    getEscrowHoldRestartMinAgeMs,
    isEscrowRemoteMode,
    getEscrowAuthorityTenant,
    activeEscrowClientMode,
    getEnclaveAttestationIdentity,
    notifyEscrowHoldEvent,
    EscrowPolicyError,
    EscrowCodeError,
    EscrowBlobError,
    EscrowUnavailableError,
    EscrowPinMismatchError,
} from '../services/escrow-enclave';

import { cancelHoldInEnclave } from '../services/escrow-enclave/cancellation';
/** Shown when a waiting-period reset is refused for a shared school address (LC-2485). */
export const SHARED_SCHOOL_CONTACT_MESSAGE = ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE;

const unavailableMessage = 'Automatic recovery is not available for this account.';
const killSwitchMessage = 'Automatic recovery is temporarily unavailable. Please try again later.';
const invalidMessage = 'This recovery request is no longer valid.';
const staleEscrowMessage = 'Automatic recovery needs to be set up again on a signed-in device.';
// Keep throttling distinct: clients reserve the locked message for lifetime PIN exhaustion.
const pinThrottledMessage = 'Please wait before trying again.';
// A PIN-operation lease is held (TOO_MANY_REQUESTS: clients treat it as "try again").
const escrowBusyMessage = 'Automatic recovery is being updated. Please try again in a moment.';
const escrowChangedMessage = 'Automatic recovery changed; please refresh.';

// Follow qr-login's Redis INCR/EXPIRE per-IP limiter. keys.ts has only OTP-specific limits.
const limitPinCompletion = async (
    clientIp: string | undefined,
    operation: 'start' | 'complete' = 'complete'
): Promise<void> => {
    const redis = cache.redis ?? cache.node;
    const key = `escrow:pin-${operation}:${clientIp ?? 'unknown'}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    if (count > 20)
        throw new TRPCError({
            code: 'TOO_MANY_REQUESTS',
            message: pinThrottledMessage,
        });
};

// Same Redis INCR/EXPIRE per-IP shape as limitPinCompletion, scoped under its
// own key so cancel-link attempts never share (or exhaust) the PIN budget.
const limitCancelLinkAttempts = async (clientIp: string | undefined): Promise<void> => {
    const redis = cache.redis ?? cache.node;
    const key = `escrow:cancel-link:${clientIp ?? 'unknown'}`;
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, 60);
    if (count > 20)
        throw new TRPCError({
            code: 'TOO_MANY_REQUESTS',
            message: pinThrottledMessage,
        });
};

/**
 * LC-2409 confirm-current-PIN re-seal (`replace` + `pinAction:'keep'`, no `pinSalt`, on an
 * account with a PIN; limits in `@helpers/escrowConfirmLimits`). The enclave enforces the PIN match (`same_pin`) but does not charge
 * its attempt budget for it, so lca-api bounds the guesses: 5 per hour, 10 failed or
 * unresolved per PIN generation (then a new PIN is required), and at most 2 share versions
 * spent on uncommitted confirms since the last commit (keeps passkey and phrase methods
 * inside MAX_PREVIOUS_AUTH_SHARES). A successful confirm, or a new PIN generation, resets the
 * hourly and per-version counters (a successful confirm also refunds its own lifetime charge);
 * an automatic carry rotation does not. The caps are checked here, after the client already
 * rotated its auth share; `getAccountContinuity` (`pinChangeRequired`) reports them earlier so
 * the client does not rotate for a confirm that would be refused. Bounded by lca-api only (no
 * enclave change).
 */
export {
    ESCROW_CONFIRM_HOURLY_LIMIT,
    ESCROW_CONFIRM_LIFETIME_LIMIT,
    ESCROW_CONFIRM_MAX_UNCOMMITTED_VERSIONS,
};
/** Clients match this message (cause `reason: 'pin_change_required'`): offer "choose a new PIN". */
export const ESCROW_PIN_CHANGE_REQUIRED_MESSAGE = 'Choose a new PIN to continue.';
/**
 * Mapped from the authority's policy refusal of a confirm that passed
 * `assertConfirmMatchesAuthority` (a wrong PIN, or a target the client sealed wrongly).
 */
export const ESCROW_CONFIRM_WRONG_PIN_MESSAGE = 'Incorrect PIN.';

const pinChangeRequired = (): TRPCError =>
    new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: ESCROW_PIN_CHANGE_REQUIRED_MESSAGE,
        cause: { reason: 'pin_change_required' },
    });

/** `escrowBlobIdentity`, or null for a missing or malformed envelope. */
const identityOrNull = (envelope: EscrowEnvelopeFields | null | undefined): string | null => {
    if (!envelope) return null;
    try {
        return escrowBlobIdentity(envelope);
    } catch {
        return null;
    }
};

/**
 * A confirm's checks that lca-api can make itself, run before the confirm is charged.
 *
 * The authority answers every refusal of `apply_enrollment_intent` with the same `policy`
 * code (services/escrow-enclave-app/src/policy/authority.rs): a wrong PIN (`same_pin`) looks
 * exactly like a stale source copy, a target that does not match the intent, or a wrong epoch
 * or share version. So every refusal lca-api can predict from the authority state it just read
 * is answered here, uncharged (no PIN comparison was made), and only the refusals it cannot
 * see (the PIN, and the sealed fields of the client's own target: DID, share version, contact,
 * attempts floor; and the intent signature) reach the authority. Those still count as a wrong
 * PIN: lca-api cannot tell them apart, and not counting them would leave PIN guesses
 * unbounded. A precise count needs the enclave to report `pinMismatch` for `same_pin`.
 */
const assertConfirmMatchesAuthority = (
    intent: z.infer<typeof SignedEnrollmentIntentValidator>['intent'],
    state: AuthorityStateResponse['state'],
    sourceEnvelope: EscrowEnvelopeFields | null,
    targetEnvelope: EscrowEnvelopeFields
): void => {
    if (identityOrNull(targetEnvelope) !== intent.targetBlobIdentity)
        throw new TRPCError({ code: 'BAD_REQUEST', message: invalidMessage });
    const current = identityOrNull(state.envelope);
    if (
        state.status !== 'active' ||
        current === null ||
        current !== intent.sourceBlobIdentity ||
        identityOrNull(sourceEnvelope) !== current ||
        intent.enrollmentEpoch !== state.enrollmentEpoch + 1 ||
        state.shareVersion === null ||
        intent.shareVersion < state.shareVersion
    )
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Automatic recovery changed; please refresh.',
        });
};

/** Charge one confirm attempt before the authority is called; throws when over a limit. */
const reserveEscrowConfirm = async (
    did: string,
    pinGeneration: number,
    shareVersion: number
): Promise<void> => {
    const redis = cache.redis ?? cache.node;
    const keys = escrowConfirmKeys(did, pinGeneration);
    // Remembered per account so `getAccountContinuity` reports it before the next rotation.
    const refuse = async (): Promise<never> => {
        await redis.set(keys.blocked, '1', 'EX', ESCROW_CONFIRM_TTL_SECONDS).catch(() => null);
        throw pinChangeRequired();
    };
    if (Number((await redis.get(keys.lifetime)) ?? 0) >= ESCROW_CONFIRM_LIFETIME_LIMIT)
        return refuse();
    const versionSpent = (await redis.sismember(keys.versions, String(shareVersion))) === 1;
    if (
        !versionSpent &&
        (await redis.scard(keys.versions)) >= ESCROW_CONFIRM_MAX_UNCOMMITTED_VERSIONS
    )
        return refuse();
    const hourly = await redis.incr(keys.hourly);
    if (hourly === 1) await redis.expire(keys.hourly, 60 * 60);
    if (hourly > ESCROW_CONFIRM_HOURLY_LIMIT)
        throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: pinThrottledMessage });
    const lifetime = await redis.incr(keys.lifetime);
    await redis.expire(keys.lifetime, ESCROW_CONFIRM_TTL_SECONDS);
    if (lifetime > ESCROW_CONFIRM_LIFETIME_LIMIT) {
        await redis.decr(keys.lifetime);
        return refuse();
    }
    await redis.sadd(keys.versions, String(shareVersion));
    await redis.expire(keys.versions, ESCROW_CONFIRM_TTL_SECONDS);
};

/**
 * Settle a confirm's charge. Success refunds its lifetime charge and resets the hourly and
 * per-version counters. A wrong PIN (the authority's policy refusal) keeps it. Any other
 * failure is refunded too: it never reached a PIN comparison the caller could learn from.
 */
const settleEscrowConfirm = async (
    did: string,
    pinGeneration: number,
    outcome: 'committed' | 'wrong-pin' | 'other'
): Promise<void> => {
    const redis = cache.redis ?? cache.node;
    const keys = escrowConfirmKeys(did, pinGeneration);
    if (outcome === 'wrong-pin') {
        // The last allowed guess on this PIN: report it before the client rotates again.
        if (Number((await redis.get(keys.lifetime)) ?? 0) >= ESCROW_CONFIRM_LIFETIME_LIMIT)
            await redis.set(keys.blocked, '1', 'EX', ESCROW_CONFIRM_TTL_SECONDS);
        return;
    }
    await redis.decr(keys.lifetime);
    if (outcome === 'committed') await redis.del(keys.hourly, keys.versions);
};

/**
 * A committed PIN set, change or clear (a new PIN generation) resets the confirm budget's
 * hourly and per-version counters. An automatic `carry` (or any other `keep`) commit does not:
 * it needs no PIN knowledge, so resetting there would let a stolen session lift the hourly
 * limit and the version cap at will. The lifetime count is per PIN generation.
 */
const resetEscrowConfirmCounters = async (did: string): Promise<void> => {
    const redis = cache.redis ?? cache.node;
    const keys = escrowConfirmKeys(did, 0);
    await redis.del(keys.hourly, keys.versions, keys.blocked);
};

/** Delivery budget for the school-address reset notice. */
const SCHOOL_NOTICE_TIMEOUT_MS = 3_000;

/**
 * LC-2409: when a PIN reset (waiting-period hold) starts, tell the account's ClassLink school
 * address while its alias is live. The reset codes go to the sealed contact (the personal
 * email once re-sealed); the school address can still sign in, so it hears about it too. No
 * cancel link (a recycled school inbox must not cancel the owner's reset). Best effort and
 * bounded: never throws, never logs addresses, and does not help against a compromised lca-api.
 */
const notifySchoolResetStarted = async (
    hold: EscrowHold,
    userKey: MongoUserKeyType,
    tenant: Context['tenant']
): Promise<void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = (async () => {
        const recipients = await getSchoolNoticeRecipients(userKey);
        if (!recipients.length) return;
        const branding = tenant?.emailBranding;
        const results = await Promise.allSettled(
            recipients.map(to =>
                getDeliveryService().send({
                    to,
                    templateAlias: 'escrow-reset-started',
                    templateModel: {
                        requestedAt: hold.requestedAt.toISOString(),
                        releaseAfter: hold.releaseAfter.toISOString(),
                    },
                    branding,
                    from: getFrom({ mailbox: 'recovery', branding }),
                })
            )
        );
        const failed = results.filter(result => result.status === 'rejected').length;
        if (failed)
            console.error('[escrow] school reset notice failed', { holdId: hold._id, failed });
    })().catch(() => console.error('[escrow] school reset notice failed', { holdId: hold._id }));
    try {
        await Promise.race([
            send,
            new Promise<void>(resolve => {
                timer = setTimeout(resolve, SCHOOL_NOTICE_TIMEOUT_MS);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
};

const lockPin = async (
    hold: EscrowHold,
    userKey: MongoUserKeyType,
    tenant: Context['tenant']
): Promise<void> => {
    const disabled = await disableEscrowPin(
        hold.authProvider,
        hold.shareVersion,
        userKey.escrowBlob?.envelope.ciphertext
    );
    // Always burn this request, but never disable/cancel a replacement enrollment.
    const cancelled = await cancelEscrowHold(hold._id, 'system', 'pin-locked');
    if (cancelled) {
        await cancelHoldInEnclave(cancelled, userKey);
        await notifyEscrowHoldEvent({ kind: 'cancelled', hold: cancelled, userKey, tenant });
    }
    if (!disabled) return;
    // The pin-locked notice's cancel link must point at the account's still-open
    // waiting-period hold (if any) — `hold` itself is already terminal by this
    // point, so a link rooted there could never authorize a cancel.
    let activeHold: EscrowHold | undefined;
    for (const provider of userKey.authProviders) {
        activeHold = (await findPendingEscrowHoldByAuthProvider(provider, 'hold')) ?? undefined;
        if (activeHold) break;
    }
    // One lockout notice per lock event, not per cancelled hold below — the PIN
    // capability is account-wide, not per-hold.
    await notifyEscrowHoldEvent({ kind: 'pin-locked', hold, userKey, tenant, activeHold });
    for (const provider of userKey.authProviders) {
        const pending = await findPendingEscrowHoldByAuthProvider(provider, 'pin');
        if (pending?.releasePolicy === 'pin' && pending.shareVersion === hold.shareVersion) {
            const cancelled = await cancelEscrowHold(pending._id, 'system', 'pin-locked');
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
const ensureHoldIndexes = async (): Promise<void> => {
    try {
        await ensureEscrowHoldsIndexes();
    } catch (cause) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Recovery could not be started.',
            cause,
        });
    }
};
const successValidator = z.object({ success: z.literal(true) });
const cancelByLinkInput = z
    .object({
        holdId: z.string().uuid(),
        token: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .strict();
const resumeInput = z
    .object({
        holdId: z.string().uuid(),
        resumeToken: z.string().min(1).max(512),
    })
    .strict();
const holdStatusValidator = z.object({
    holdId: z.string(),
    status: z.enum(['pending', 'cancelled', 'completed', 'expired']),
    requestedAt: z.string(),
    releaseAfter: z.string(),
    releasePolicy: z.enum(['hold', 'pin']),
    cancelledAt: z.string().optional(),
    completedAt: z.string().optional(),
    // P9.1 (attack C): lets the client decide whether to show the
    // code-entry step; `confirmed` only ever appears once `requiresConfirmation` does.
    requiresConfirmation: z.boolean().optional(),
    confirmed: z.boolean().optional(),
    // [D] Opaque enclave-signed SignedHoldRecord (authority/nitro mode only).
    // The client independently verifies this (verifyEscrowHoldRecord) before
    // trusting any field inside it — see escrow-authority.ts.
    holdRecord: EscrowHoldRecordValidator.optional(),
});

const serializeHold = (hold: EscrowHold): z.infer<typeof holdStatusValidator> => ({
    holdId: hold._id,
    status: hold.status,
    requestedAt: hold.requestedAt.toISOString(),
    releaseAfter: hold.releaseAfter.toISOString(),
    releasePolicy: hold.releasePolicy ?? 'hold',
    ...(hold.cancelledAt ? { cancelledAt: hold.cancelledAt.toISOString() } : {}),
    ...(hold.completedAt ? { completedAt: hold.completedAt.toISOString() } : {}),
    ...(hold.requiresConfirmation
        ? { requiresConfirmation: true, confirmed: Boolean(hold.confirmedAt) }
        : {}),
    ...(hold.holdRecord ? { holdRecord: hold.holdRecord } : {}),
});

const resumeTokenMatches = (hold: EscrowHold, token: string): boolean => {
    const actual = Buffer.from(hashEscrowResumeToken(token), 'hex');
    const expected = Buffer.from(hold.resumeTokenHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
};

const hasConfirmedEscrow = (userKey: MongoUserKeyType, version: number): boolean =>
    userKey.recoveryMethods.some(
        method =>
            method.type === 'escrow' &&
            method.shareVersion === version &&
            isRecoveryMethodConfirmed(userKey, method)
    );

/** Never propagate enclave internals (or cryptographic payloads) into tRPC errors. */
const enclaveOperation = async <T>(
    operation: () => Promise<T>,
    enrolling = false,
    policyMessage = invalidMessage
): Promise<T> => {
    try {
        return await operation();
    } catch (error) {
        logEscrowFailure(error);
        if (error instanceof EscrowCodeError) {
            throw new TRPCError({ code: 'FORBIDDEN', message: error.reason });
        }
        if (error instanceof EscrowUnavailableError) {
            throw new TRPCError({
                code: 'PRECONDITION_FAILED',
                message: 'Escrow recovery is not available.',
            });
        }
        if (error instanceof EscrowPolicyError) {
            throw new TRPCError({ code: 'FORBIDDEN', message: policyMessage });
        }
        if (enrolling && error instanceof EscrowBlobError) {
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: 'Invalid automatic recovery material.',
            });
        }
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Recovery material could not be released.',
        });
    }
};

// A stored blob is stale when it was sealed for a different enclave backend
// (P6 software<->nitro migration/rollback) or a since-rotated enclave key
// (measurement rotation). Never forward a stale blob to createHold/releaseEscrow
// UNLESS the blob's keyId is a recognised previous key (P9.1/P9.2): the enclave
// can still decrypt/release it, so only an UNKNOWN keyId blocks the operation.
const assertFreshEscrowBlob = (blob: {
    enclaveMode: 'software' | 'nitro';
    enclaveKeyId: string;
}): Promise<void> =>
    enclaveOperation(
        async () => {
            if (blob.enclaveMode !== activeEscrowClientMode()) throw new EscrowPolicyError();
            // Fail-closed identity lookup: uses a warm cache when available,
            // otherwise makes a real (normally-timed-out) enclave call and lets
            // failure propagate — never treats an unreachable enclave as fresh.
            const identity = await getEnclaveAttestationIdentity();
            if (
                blob.enclaveKeyId !== identity.keyId &&
                !identity.previousKeyIds.includes(blob.enclaveKeyId)
            ) {
                throw new EscrowPolicyError();
            }
        },
        false,
        staleEscrowMessage
    );

// Strict objects with exclusive proof fields also remain compatible with OpenAPI's
// object-only parameter generation (unlike a top-level Zod union).
const startInput = z
    .object({
        clientEphemeralPublicKey: z.string().min(1).max(512),
        releasePolicy: z.enum(['hold', 'pin']).default('hold'),
        restart: z.boolean().optional(),
        authToken: z.string().optional(),
        providerType: AuthProviderTypeValidator.optional(),
        recoverySessionToken: RecoverySessionTokenValidator.optional(),
    })
    .strict()
    .refine(
        input =>
            input.recoverySessionToken !== undefined
                ? input.authToken === undefined && input.providerType === undefined
                : input.authToken !== undefined && input.providerType !== undefined,
        { message: 'Provide exactly one identity proof.' }
    );

// P0-4: this is a GET route, so neither the resume token nor the provider
// token may travel in the query string (proxy/ALB access logs). Raw-fetch
// callers send whichever secret applies as the X-Auth-Token header
// (ctx.providerToken); the optional input fields exist only for native tRPC
// callers whose batch link always POSTs.
const statusInput = z
    .object({
        holdId: z.string().uuid().optional(),
        resumeToken: z.string().min(1).max(512).optional(),
        authToken: z.string().optional(),
        providerType: AuthProviderTypeValidator.optional(),
    })
    .strict()
    .refine(
        input =>
            input.holdId !== undefined
                ? input.authToken === undefined && input.providerType === undefined
                : input.resumeToken === undefined && input.providerType !== undefined,
        { message: 'Provide exactly one identity proof.' }
    );

const removalInput = AuthInputValidator.extend({
    optOut: z.boolean(),
    signedIntent: SignedEnrollmentIntentValidator.optional(),
    sourceEnvelope: EscrowEnvelopeValidator.optional(),
}).strict();
const removalOutput = successValidator.extend({ receipt: AuthorityCommitValidator.optional() });

/**
 * Settle a lease left behind by a crashed or lost request before the account is used
 * again (the "next request touching the account" leg of the reconciliation). A live
 * lease is returned untouched for the caller to refuse.
 */
const settleExpiredEscrowLease = async (
    authProvider: AuthProviderMapping,
    userKey: MongoUserKeyType
): Promise<MongoUserKeyType> => {
    const lease = userKey.escrowEnrollmentLease;
    if (!lease || lease.expiresAt > new Date()) return userKey;
    await enclaveOperation(() =>
        settleEscrowEnrollmentLease(authProvider, userKey.primaryDid, lease, {
            releaseIfUncommitted: true,
        })
    );
    return (await findUserKeyByAuthProvider(authProvider.type, authProvider.id)) ?? userKey;
};

/** Refuse, before the authority is called, while another PIN operation holds the lease. */
const assertNoLiveEscrowLease = (userKey: MongoUserKeyType): void => {
    if (userKey.escrowEnrollmentLease)
        throw new TRPCError({ code: 'CONFLICT', message: escrowBusyMessage });
};

/**
 * Send an owner-signed intent to the authority under the account's PIN-operation
 * lease and persist its result. The lease is claimed first (atomically conditioned on
 * the blob and PIN the caller validated and on no PIN compare in flight), so no
 * compare can advance the authority's operation revision while the intent is
 * evaluated. The final write is conditioned on the lease, not on PIN charges. Any
 * failure after the authority may have committed is reconciled against its state.
 */
const applyEnrollmentIntentUnderLease = async (input: {
    authProvider: AuthProviderMapping;
    userKey: MongoUserKeyType;
    lease: Omit<EscrowEnrollmentLease, 'id' | 'expiresAt' | 'sourceBlobHash'>;
    requireOptedIn: boolean;
    apply: () => Promise<AuthorityMutationResult>;
    /** Message for a definite authority policy refusal (default: `invalidMessage`). */
    policyMessage?: string;
}): Promise<AuthorityMutationResult> => {
    const { authProvider, userKey } = input;
    const lease: EscrowEnrollmentLease = {
        ...input.lease,
        id: randomUUID(),
        expiresAt: new Date(Date.now() + ESCROW_ENROLLMENT_LEASE_TTL_MS),
        sourceBlobHash: userKey.escrowBlob?.blobHash ?? null,
    };
    const claimed = await claimEscrowEnrollmentLease(authProvider, {
        lease,
        expectedBlob: userKey.escrowBlob,
        expectedPin: userKey.escrowPin,
        requireOptedIn: input.requireOptedIn,
    });
    // A guess reserved or resolved since the read, a compare still in flight, or
    // another lease: nothing has been sent to the authority.
    if (!claimed) throw new TRPCError({ code: 'CONFLICT', message: escrowChangedMessage });
    const result = await enclaveOperation(
        async () => {
            try {
                return await input.apply();
            } catch (error) {
                // A definite refusal never committed. Anything else (timeout, lost or
                // malformed response) may have: adopt a visible commit, else keep the
                // lease until it expires so a late commit is still settled. Even when the
                // commit is adopted the request still fails: without the authority's
                // receipt (it refuses a replayed request id) the client cannot verify it,
                // and re-reads the authority's state instead.
                if (isDefiniteAuthorityRefusal(error))
                    await releaseEscrowEnrollmentLease(authProvider, lease.id);
                else
                    await settleEscrowEnrollmentLease(authProvider, userKey.primaryDid, lease, {
                        releaseIfUncommitted: false,
                    }).catch(() => undefined);
                throw error;
            }
        },
        false,
        input.policyMessage
    );
    const committed = await commitEscrowEnrollmentLease(authProvider, lease, {
        envelope: result.envelope,
        authorityGeneration: result.authorityGeneration,
        enrollmentVersion: result.enrollmentVersion,
        enrollmentEpoch: result.enrollmentEpoch,
        receipt: result.receipt,
    }).catch(() => null);
    if (committed) return result;
    // The authority committed but the lease's write missed (lost lease, transient
    // Mongo failure): converge to the authority rather than leave the old blob.
    const settled = await settleEscrowEnrollmentLease(authProvider, userKey.primaryDid, lease, {
        received: result,
        releaseIfUncommitted: false,
    }).catch(() => 'kept' as const);
    if (settled === 'adopted') return result;
    throw new TRPCError({
        code: 'CONFLICT',
        message: 'Automatic recovery changed; refresh its authoritative state.',
    });
};

const removeEscrow = async (
    input: z.infer<typeof removalInput>,
    did: string,
    tenant: Context['tenant']
): Promise<z.infer<typeof removalOutput>> => {
    const { authProvider } = await verifyAndGetContactMethod(input);
    let userKey = await requireUserKey(authProvider);
    assertDidOwner(userKey, did);
    if (isEscrowRemoteMode()) {
        userKey = await settleExpiredEscrowLease(authProvider, userKey);
        assertNoLiveEscrowLease(userKey);
    }
    if (
        input.optOut &&
        !userKey.recoveryMethods.some(
            method =>
                method.type !== 'escrow' &&
                method.shareVersion === userKey.shareVersion &&
                isRecoveryMethodConfirmed(userKey, method)
        )
    ) {
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'Set up another recovery method before turning off automatic recovery.',
        });
    }
    let receipt;
    if (isEscrowRemoteMode()) {
        const enclave = getEscrowEnclave();
        const signed = input.signedIntent;
        if (
            !signed ||
            !enclave.applyEnrollmentIntent ||
            signed.intent.action !== 'disable' ||
            signed.intent.did !== did ||
            signed.intent.tenant !== getEscrowAuthorityTenant()
        )
            throw new TRPCError({
                code: 'BAD_REQUEST',
                message: 'Signed disable intent is required.',
            });
        const sourceEnvelope = input.sourceEnvelope ?? userKey.escrowBlob?.envelope ?? null;
        // Same PIN-operation lease as enroll: a compare cannot land between the intent
        // and the Mongo clear, and a lost result is reconciled from the authority.
        const result = await applyEnrollmentIntentUnderLease({
            authProvider,
            userKey,
            lease: {
                action: 'disable',
                pinAction: signed.intent.pinAction,
                pin: 'clear',
                optOut: input.optOut,
                shareVersion: userKey.shareVersion,
                authorityGeneration: signed.intent.authorityGeneration,
                expectedEnrollmentVersion: signed.intent.expectedEnrollmentVersion,
                enrollmentEpoch: signed.intent.enrollmentEpoch,
                measurements: userKey.escrowBlob?.measurements ?? {},
            },
            requireOptedIn: false,
            apply: () =>
                enclave.applyEnrollmentIntent!({
                    signedIntent: signed,
                    sourceEnvelope,
                    targetEnvelope: null,
                }),
        });
        receipt = result.receipt;
    } else if (input.signedIntent)
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'Signed authority operations require remote mode.',
        });
    else {
        const cleared = await clearEscrowByAuthProvider(authProvider, { optOut: input.optOut });
        if (!cleared) throw new TRPCError({ code: 'CONFLICT', message: escrowChangedMessage });
    }
    for (const policy of ['hold', 'pin'] as const) {
        const pending = await findPendingEscrowHoldByAuthProvider(authProvider, policy);
        const cancelled = pending && (await cancelEscrowHold(pending._id, 'did'));
        if (cancelled) {
            await cancelHoldInEnclave(cancelled, userKey);
            await notifyEscrowHoldEvent({ kind: 'cancelled', hold: cancelled, userKey, tenant });
        }
    }
    return { success: true, ...(receipt ? { receipt } : {}) };
};

/**
 * Validate a same-PIN refresh's `expectedPinCharges` (E) against the current PIN and
 * convert it to the stored counters for the write's compare-and-set. Rejected with
 * CONFLICT when a wrong entry or another reservation has landed since the client's
 * check, so the refresh never wipes a recorded or in-flight guess.
 *
 * `wrongAttempts` may be non-zero (own-typos rule, approved 2026-11-03): the client
 * sends it only when every recorded wrong entry is one it submitted itself in the same
 * sign-in flow. lca-api cannot tell whose entries they are; it only guarantees that
 * nothing changed since the client's check, so a foreign entry still blocks the write.
 */
const resolveExpectedPinCharges = (
    input: {
        pinSalt?: string | undefined;
        clearPin?: boolean | undefined;
        expectedPinCharges?: { attemptsRemaining: number; wrongAttempts: number } | undefined;
    },
    userKey: MongoUserKeyType
): { failedAttempts: number; verifiedFailedAttempts: number } | undefined => {
    const expected = input.expectedPinCharges;
    if (!expected) return undefined;
    if (!input.pinSalt || input.clearPin)
        throw new TRPCError({
            code: 'BAD_REQUEST',
            message: 'Invalid automatic recovery material.',
        });
    const pin = userKey.escrowPin;
    const failedAttempts = ESCROW_PIN_MAX_ATTEMPTS - expected.attemptsRemaining;
    if (
        failedAttempts < 0 ||
        expected.wrongAttempts > failedAttempts ||
        !pin ||
        pin.disabledAt ||
        pin.failedAttempts !== failedAttempts ||
        pin.verifiedFailedAttempts !== expected.wrongAttempts
    )
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Recovery PIN attempts changed; please retry.',
        });
    return { failedAttempts, verifiedFailedAttempts: expected.wrongAttempts };
};

/**
 * LC-2485: a waiting-period hold mails codes to the sealed contact, and the address can turn
 * shared (or be moved off the account) after the hold started. Checked again on resend,
 * confirm and complete, so such a hold can neither send another code nor finish with the
 * first one. Fails closed when the account record is gone (that hold could never complete).
 * PIN holds send no code and are not affected.
 */
const assertHoldContactStillSafe = async (
    hold: Pick<EscrowHold, 'releasePolicy'>,
    userKey: Parameters<typeof isSealedSchoolContactShared>[0] | null | undefined,
    step: 'resend' | 'confirm' | 'complete'
): Promise<void> => {
    if (hold.releasePolicy === 'pin') return;
    if (!userKey) throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
    if (await isSealedSchoolContactShared(userKey)) {
        console.warn(`escrow.${step}.shared_school_contact`);
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: SHARED_SCHOOL_CONTACT_MESSAGE,
        });
    }
};

export const escrowRouter = t.router({
    getAttestation: openRoute
        .meta({ openapi: { method: 'GET', path: '/keys/escrow/attestation', tags: ['Keys'] } })
        .input(
            z
                .object({
                    nonce: z
                        .string()
                        .regex(/^[0-9a-f]{64}$/i)
                        .optional(),
                })
                .strict()
        )
        .output(
            z.object({
                attestation: z.object({
                    mode: z.enum(['software', 'nitro']),
                    keyId: z.string(),
                    previousKeyIds: z.array(z.string()).optional(),
                    publicKey: z.string(),
                    measurements: EscrowBlobValidator.shape.measurements,
                    document: z.string(),
                    issuedAt: z.string(),
                }),
                holdDurationMs: z.number(),
            })
        )
        .query(async ({ input }) => {
            // Nitro attestation is only meaningful bound to a fresh client nonce
            // (sss-key-manager always sends one: GET .../attestation?nonce=<64 hex>);
            // the software backend has no freshness story and never required one.
            if (isEscrowRemoteMode() && !input.nonce) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'A nonce is required for attestation.',
                });
            }
            const nonce = input.nonce
                ? Uint8Array.from(Buffer.from(input.nonce, 'hex'))
                : undefined;
            return {
                attestation: await enclaveOperation(() => getEscrowEnclave().getAttestation(nonce)),
                holdDurationMs: getEscrowHoldDurationMs(),
            };
        }),

    getAuthorityState: didAndChallengeRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/authority-state', tags: ['Keys'] } })
        .input(AuthInputValidator.extend({ nonce: z.string().regex(/^[0-9a-f]{64}$/) }).strict())
        .output(AuthorityStateResponseValidator)
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);
            assertDidOwner(userKey, ctx.user.did);
            const enclave = getEscrowEnclave();
            if (!isEscrowRemoteMode() || !enclave.getEnrollmentState)
                throw new TRPCError({ code: 'PRECONDITION_FAILED', message: unavailableMessage });
            // Clients compare this state with Mongo's blob; settle a crashed lease first so
            // they see the converged copy. Best effort: the state read below still decides.
            await settleExpiredEscrowLease(authProvider, userKey).catch(() => undefined);
            const result = await enclaveOperation(() =>
                enclave.getEnrollmentState!({ expectedDid: ctx.user.did, nonce: input.nonce })
            );
            if (
                result.state.did !== ctx.user.did ||
                result.state.tenant !== getEscrowAuthorityTenant()
            )
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            return result;
        }),

    enroll: didAndChallengeRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow', tags: ['Keys'] } })
        .input(
            AuthInputValidator.extend({
                envelope: EscrowEnvelopeValidator,
                shareVersion: z.number().int().positive(),
                enclaveKeyId: EscrowBlobValidator.shape.enclaveKeyId,
                pinSalt: EscrowPinSaltValidator.optional(),
                clearPin: z.boolean().optional(),
                signedIntent: SignedEnrollmentIntentValidator.optional(),
                sourceEnvelope: EscrowEnvelopeValidator.nullable().optional(),
                /**
                 * Same-PIN budget refresh after a PIN sign-in (E): the PIN status the
                 * client saw right after its release. The new PIN is written only while
                 * the current PIN still shows exactly these charges (no wrong entry and
                 * no other reservation since), otherwise CONFLICT.
                 */
                expectedPinCharges: z
                    .object({
                        attemptsRemaining: z.number().int().nonnegative(),
                        wrongAttempts: z.number().int().nonnegative(),
                    })
                    .strict()
                    .optional(),
            }).strict()
        )
        .output(
            successValidator.extend({
                shareVersion: z.number(),
                envelope: EscrowEnvelopeValidator.optional(),
                receipt: AuthorityCommitValidator.optional(),
            })
        )
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            let userKey = await requireUserKey(authProvider);
            assertDidOwner(userKey, ctx.user.did);
            if (isEscrowRemoteMode()) {
                userKey = await settleExpiredEscrowLease(authProvider, userKey);
                assertNoLiveEscrowLease(userKey);
            }
            if (userKey.escrowOptedOutAt) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Automatic recovery is turned off for this account.',
                });
            }
            if (input.shareVersion !== userKey.shareVersion) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Key material changed; please retry.',
                });
            }
            const expectedPinCharges = resolveExpectedPinCharges(input, userKey);
            if (isEscrowRemoteMode()) {
                const enclave = getEscrowEnclave();
                const signed = input.signedIntent;
                if (!signed || !enclave.applyEnrollmentIntent || !enclave.getEnrollmentState)
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message: 'Signed enrollment intent is required.',
                    });
                const intent = signed.intent;
                if (
                    intent.did !== ctx.user.did ||
                    intent.tenant !== getEscrowAuthorityTenant() ||
                    intent.action === 'disable' ||
                    intent.shareVersion !== input.shareVersion ||
                    !!input.pinSalt !==
                        (intent.pinAction === 'set' || intent.pinAction === 'change') ||
                    !!input.clearPin !== (intent.pinAction === 'clear')
                )
                    throw new TRPCError({ code: 'BAD_REQUEST', message: invalidMessage });
                const current = await enclaveOperation(() =>
                    enclave.getEnrollmentState!({
                        expectedDid: ctx.user.did,
                        nonce: randomBytes(32).toString('hex'),
                    })
                );
                // The enclave signs its own (measured) tenant; a different one means this
                // lca-api's ESCROW_AUTHORITY_TENANT does not match the enclave it talks to.
                if (current.state.tenant !== intent.tenant)
                    throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
                if (
                    current.state.enrollmentVersion !== intent.expectedEnrollmentVersion ||
                    current.state.authorityGeneration !== intent.authorityGeneration
                )
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Automatic recovery changed; please refresh.',
                    });
                const preservePin = intent.pinAction === 'keep' && current.state.hasPin;
                const oldBlob = userKey.escrowBlob;
                const oldPin = userKey.escrowPin;
                if (
                    preservePin &&
                    (!oldBlob || !oldPin || oldBlob.blobHash !== intent.sourceBlobIdentity)
                )
                    throw new TRPCError({
                        code: 'PRECONDITION_FAILED',
                        message: 'Set or clear your recovery PIN before continuing.',
                    });
                const attestation = await enclaveOperation(() => enclave.getAttestation());
                if (
                    attestation.mode !== 'nitro' ||
                    input.envelope.keyId !== attestation.keyId ||
                    input.enclaveKeyId !== attestation.keyId
                )
                    throw new TRPCError({ code: 'BAD_REQUEST', message: invalidMessage });
                // LC-2409 confirm-current-PIN re-seal: bounded here, after the version and
                // generation checks above, because the enclave does not charge it.
                const confirm = intent.action === 'replace' && preservePin && !input.pinSalt;
                const confirmDid = userKey.primaryDid;
                const sourceEnvelope =
                    input.sourceEnvelope === undefined
                        ? current.state.envelope
                        : input.sourceEnvelope;
                // Refusals lca-api can predict are answered uncharged (see the helper).
                if (confirm)
                    assertConfirmMatchesAuthority(
                        intent,
                        current.state,
                        sourceEnvelope,
                        input.envelope
                    );
                if (confirm)
                    await reserveEscrowConfirm(
                        confirmDid,
                        current.state.pinGeneration,
                        input.shareVersion
                    );
                // The lease is claimed on the blob and PIN read above, which
                // `resolveExpectedPinCharges` validated: a same-PIN refresh whose charges
                // moved since, or that races a compare still in flight, is refused here
                // with nothing sent to the authority.
                let result: AuthorityMutationResult;
                try {
                    result = await applyEnrollmentIntentUnderLease({
                        authProvider,
                        userKey,
                        lease: {
                            action: intent.action,
                            pinAction: intent.pinAction,
                            pin: input.pinSalt ? 'fresh' : preservePin ? 'keep' : 'clear',
                            ...(input.pinSalt ? { pinSalt: input.pinSalt } : {}),
                            shareVersion: input.shareVersion,
                            authorityGeneration: current.state.authorityGeneration,
                            expectedEnrollmentVersion: current.state.enrollmentVersion,
                            expectedPinGeneration: current.state.pinGeneration,
                            enrollmentEpoch: intent.enrollmentEpoch,
                            measurements: attestation.measurements,
                            // LC-2409: what `getAccountContinuity` compares the sign-in email
                            // with. Only an enroll or replace seals the intent's contact.
                            ...((intent.action === 'enroll' || intent.action === 'replace') &&
                            intent.recoveryEmail
                                ? { contactDigest: contactDigest(intent.recoveryEmail) }
                                : {}),
                        },
                        requireOptedIn: true,
                        ...(confirm ? { policyMessage: ESCROW_CONFIRM_WRONG_PIN_MESSAGE } : {}),
                        apply: () =>
                            enclave.applyEnrollmentIntent!({
                                signedIntent: signed,
                                sourceEnvelope,
                                targetEnvelope: input.envelope,
                            }),
                    });
                } catch (error) {
                    if (confirm)
                        await settleEscrowConfirm(
                            confirmDid,
                            current.state.pinGeneration,
                            error instanceof TRPCError &&
                                error.message === ESCROW_CONFIRM_WRONG_PIN_MESSAGE
                                ? 'wrong-pin'
                                : 'other'
                        ).catch(() => undefined);
                    throw error;
                }
                if (confirm)
                    await settleEscrowConfirm(
                        confirmDid,
                        current.state.pinGeneration,
                        'committed'
                    ).catch(() => undefined);
                else if (
                    intent.pinAction === 'set' ||
                    intent.pinAction === 'change' ||
                    intent.pinAction === 'clear'
                )
                    await resetEscrowConfirmCounters(confirmDid).catch(() => undefined);
                if (!result.envelope)
                    throw new TRPCError({
                        code: 'SERVICE_UNAVAILABLE',
                        message: unavailableMessage,
                    });
                return {
                    success: true as const,
                    shareVersion: input.shareVersion,
                    envelope: result.envelope,
                    receipt: result.receipt,
                };
            }
            if (input.signedIntent)
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: 'Signed authority operations require remote mode.',
                });
            const attestation = await enclaveOperation(() => getEscrowEnclave().getAttestation());
            if (
                input.enclaveKeyId !== attestation.keyId ||
                input.envelope.keyId !== attestation.keyId
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Invalid automatic recovery key.',
                });
            }
            const verification = await enclaveOperation(
                () =>
                    getEscrowEnclave().verifyEscrowBlob({
                        envelope: input.envelope,
                        expectedDid: ctx.user.did,
                        expectedShareVersion: input.shareVersion,
                    }),
                true
            );
            if (
                !verification.ok ||
                verification.hasPin !== !!input.pinSalt ||
                (input.clearPin && input.pinSalt)
            ) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Invalid automatic recovery material.',
                });
            }
            const blob = {
                envelope: input.envelope,
                enclaveKeyId: attestation.keyId,
                enclaveMode: attestation.mode,
                measurements: attestation.measurements,
                shareVersion: input.shareVersion,
                createdAt: new Date(),
            };
            let stored;
            const oldBlob = userKey.escrowBlob;
            const oldPin = userKey.escrowPin;
            if (!input.pinSalt && !input.clearPin && oldPin) {
                if (
                    oldBlob &&
                    !oldPin.disabledAt &&
                    oldPin.shareVersion === oldBlob.shareVersion &&
                    // P9.2: carry from the current key OR a still-accepted previous
                    // key (deliberate rotation / lost-sealed-key recovery) — only a
                    // fully unrecognised keyId drops the PIN (see assertFreshEscrowBlob).
                    (oldBlob.enclaveKeyId === attestation.keyId ||
                        (attestation.previousKeyIds ?? []).includes(oldBlob.enclaveKeyId)) &&
                    input.shareVersion > oldBlob.shareVersion &&
                    // A released blob's PIN is retired: it was just used, or the user forgot it.
                    // Releases before the PIN was (re-)set do not count: PIN sign-in keeps the
                    // share version and re-sets the PIN, and that fresh PIN must carry.
                    !(await hasCompletedEscrowHoldForVersion(authProvider, oldBlob.shareVersion, {
                        completedAfter: oldPin.enabledAt,
                    }))
                ) {
                    try {
                        const carried = await getEscrowEnclave().carryPinVerifier({
                            sourceEnvelope: oldBlob.envelope,
                            targetEnvelope: input.envelope,
                            expectedDid: ctx.user.did,
                            sourceShareVersion: oldBlob.shareVersion,
                            targetShareVersion: input.shareVersion,
                            sourceEnrollmentEpoch: oldBlob.enrollmentEpoch,
                            targetEnrollmentEpoch: oldBlob.enrollmentEpoch + 1,
                        });
                        stored = await setEscrowBlobByAuthProvider(
                            authProvider,
                            { ...blob, envelope: carried.envelope },
                            input.shareVersion,
                            undefined,
                            { blob: oldBlob, pin: oldPin }
                        );
                    } catch {
                        // Never log enclave errors: a backend could include decrypted material.
                        console.warn('[LCA escrow/enroll] PIN carry failed; enrolling without PIN');
                    }
                }
                if (!stored) {
                    console.warn(
                        '[LCA escrow/enroll] PIN carry unavailable; enrolling without PIN'
                    );
                }
            }
            stored ??= await setEscrowBlobByAuthProvider(
                authProvider,
                blob,
                input.shareVersion,
                input.pinSalt ? { salt: input.pinSalt } : undefined,
                undefined,
                undefined,
                expectedPinCharges
            );
            if (!stored)
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Key material changed; please retry.',
                });
            return { success: true as const, shareVersion: input.shareVersion };
        }),

    remove: didAndChallengeRoute
        .meta({ openapi: { method: 'DELETE', path: '/keys/escrow', tags: ['Keys'] } })
        .input(AuthInputValidator.extend({ optOut: z.boolean() }).strict())
        .output(removalOutput)
        .mutation(({ input, ctx }) => removeEscrow(input, ctx.user.did, ctx.tenant)),

    // Signed capabilities and encrypted sources belong in a body, never a DELETE query URL.
    disable: didAndChallengeRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/disable', tags: ['Keys'] } })
        .input(removalInput.extend({ signedIntent: SignedEnrollmentIntentValidator }))
        .output(removalOutput)
        .mutation(({ input, ctx }) => removeEscrow(input, ctx.user.did, ctx.tenant)),

    optIn: didAndChallengeRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/opt-in', tags: ['Keys'] } })
        .input(AuthInputValidator.strict())
        .output(successValidator)
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);
            assertDidOwner(userKey, ctx.user.did);
            await setEscrowOptInByAuthProvider(authProvider);
            return { success: true as const };
        }),

    startRecovery: openRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/recover', tags: ['Keys'] } })
        .input(startInput)
        .output(
            holdStatusValidator
                .pick({
                    holdId: true,
                    requestedAt: true,
                    releaseAfter: true,
                    releasePolicy: true,
                    requiresConfirmation: true,
                    holdRecord: true,
                })
                .extend({
                    status: z.literal('pending'),
                    resumeToken: z.string().nullable(),
                    pinSalt: EscrowPinSaltValidator.optional(),
                    codeSent: z.boolean().optional(),
                    delivery: z
                        .object({ codeSent: z.boolean(), proof: AuthorityHoldReceiptValidator })
                        .optional(),
                })
        )
        .mutation(async ({ input, ctx }) => {
            if (isEscrowReleaseKillSwitchEnabled()) {
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: killSwitchMessage,
                });
            }
            let authProvider: AuthProviderMapping;
            // Epoch of the recovery session, when started from one (lost-login recovery).
            let recoverSessionEpoch: number | undefined;
            if (input.releasePolicy === 'pin') await limitPinCompletion(ctx.clientIp, 'start');
            if (input.recoverySessionToken !== undefined) {
                try {
                    const session = await requireRecoverySessionRecord(
                        input.recoverySessionToken,
                        'recover'
                    );
                    assertRecoverProof(session);
                    authProvider = session.authProvider;
                    recoverSessionEpoch = getRecoverySessionEpoch(session);
                } catch (error) {
                    if (!(error instanceof TRPCError) || error.code !== 'UNAUTHORIZED') throw error;
                    throw new TRPCError({ code: 'NOT_FOUND', message: unavailableMessage });
                }
            } else {
                ({ authProvider } = await verifyAndGetContactMethod({
                    authToken: input.authToken!,
                    providerType: input.providerType!,
                }));
            }
            let userKey = await findUserKeyByAuthProvider(authProvider.type, authProvider.id);
            // A crashed PIN operation may have committed a new copy at the authority: adopt
            // it before a hold is bound to the old one.
            if (userKey && isEscrowRemoteMode())
                userKey = await settleExpiredEscrowLease(authProvider, userKey);
            if (
                !userKey?.escrowBlob ||
                userKey.escrowOptedOutAt ||
                !hasConfirmedEscrow(userKey, userKey.escrowBlob.shareVersion) ||
                // A recovery session minted before a revoke or wiping rebind is stale.
                (recoverSessionEpoch !== undefined &&
                    recoverSessionEpoch !== getSecurityEpoch(userKey))
            ) {
                throw new TRPCError({ code: 'NOT_FOUND', message: unavailableMessage });
            }
            // A PIN operation is at the authority: a hold created now would be bound to
            // the copy its intent is replacing. Retryable, nothing created.
            if (userKey.escrowEnrollmentLease)
                throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: escrowBusyMessage });
            if (await hasUnconfirmedEscrowCancellation(userKey.primaryDid)) {
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: killSwitchMessage,
                });
            }
            await assertFreshEscrowBlob(userKey.escrowBlob);
            // LC-2485: the waiting-period reset emails codes to the sealed contact. A school
            // address another student now also has must not receive them; the PIN, a
            // passkey or a recovery phrase still work.
            if (input.releasePolicy === 'hold' && (await isSealedSchoolContactShared(userKey))) {
                console.warn('escrow.hold.shared_school_contact');
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: SHARED_SCHOOL_CONTACT_MESSAGE,
                });
            }
            const now = new Date();
            if (
                input.releasePolicy === 'pin' &&
                (!userKey.escrowPin ||
                    userKey.escrowPin.disabledAt ||
                    userKey.escrowPin.shareVersion !== userKey.shareVersion)
            ) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: ESCROW_PIN_UNAVAILABLE_MESSAGE,
                });
            }
            await expireStaleEscrowHolds(now);
            await ensureHoldIndexes();
            // Policies coexist; reuse waiting holds only while their material is current.
            const pending = await findPendingEscrowHoldByAuthProvider(
                authProvider,
                input.releasePolicy
            );
            if (
                pending &&
                input.releasePolicy === 'hold' &&
                (pending.releasePolicy ?? 'hold') === 'hold' &&
                pending.shareVersion === userKey.escrowBlob.shareVersion
            ) {
                if (!input.restart)
                    return {
                        ...serializeHold(pending),
                        status: 'pending' as const,
                        resumeToken: null,
                    };
                const minAge = getEscrowHoldRestartMinAgeMs();
                if (now.getTime() - pending.requestedAt.getTime() < minAge) {
                    const retryAfter = new Date(
                        pending.requestedAt.getTime() + minAge
                    ).toISOString();
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: `A recovery request was started recently. Try again after ${retryAfter}.`,
                    });
                }
            }
            if (pending) {
                const cancelled = await cancelEscrowHold(pending._id, 'system', 'superseded');
                if (cancelled) {
                    await cancelHoldInEnclave(cancelled, userKey);
                    await notifyEscrowHoldEvent({
                        kind: 'cancelled',
                        hold: cancelled,
                        userKey,
                        reason: 'superseded',
                        tenant: ctx.tenant,
                    });
                }
            }
            if (await hasUnconfirmedEscrowCancellation(userKey.primaryDid)) {
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: killSwitchMessage,
                });
            }
            const resumeToken = generateEscrowResumeToken();
            const cancelToken = generateEscrowCancelToken();
            // P9.1 (attack C): `confirmHold` is defined only by the remote
            // (nitro/authority) backend. A Hold-policy hold there always goes
            // through the enclave's own code-then-confirmation email flow, so
            // lca-api's own Mongo-recipient-sourced 'started' notification is
            // suppressed entirely rather than racing/duplicating it.
            const isAuthorityManagedHold =
                input.releasePolicy === 'hold' && Boolean(getEscrowEnclave().confirmHold);
            const { holdRecord, delivery } = await enclaveOperation(() =>
                getEscrowEnclave().createHold({
                    envelope: userKey.escrowBlob!.envelope,
                    holdId: randomUUID(),
                    expectedDid: userKey.primaryDid,
                    expectedShareVersion: userKey.escrowBlob!.shareVersion,
                    enrollmentEpoch: userKey.escrowBlob!.enrollmentEpoch,
                    releasePolicy: input.releasePolicy,
                    clientEphemeralPublicKey: input.clientEphemeralPublicKey,
                })
            );
            let hold: EscrowHold;
            try {
                hold = await createEscrowHold({
                    holdRecord,
                    authProvider,
                    enclaveEnvelope: userKey.escrowBlob.envelope,
                    primaryDid: userKey.primaryDid,
                    shareVersion: userKey.escrowBlob.shareVersion,
                    identityProofType:
                        input.recoverySessionToken !== undefined
                            ? 'recovery-session'
                            : 'auth-token',
                    requestedAt: now,
                    releaseAfter:
                        input.releasePolicy === 'pin'
                            ? now
                            : new Date(
                                  holdRecord.hold.createdHi +
                                      holdRecord.holdDurationMs +
                                      ESCROW_RELEASE_TIME_MARGIN_MS
                              ),
                    releasePolicy: input.releasePolicy,
                    clientEphemeralPublicKey: input.clientEphemeralPublicKey,
                    resumeTokenHash: hashEscrowResumeToken(resumeToken),
                    cancelTokenHash: hashEscrowCancelToken(cancelToken),
                    startedNotificationPending: !isAuthorityManagedHold,
                    requiresConfirmation: isAuthorityManagedHold,
                    requestIp: ctx.clientIp,
                    tenantId: ctx.tenant?.id,
                });
            } catch (error) {
                if (
                    typeof error === 'object' &&
                    error !== null &&
                    'code' in error &&
                    error.code === 11000
                ) {
                    const raced = await findPendingEscrowHoldByAuthProvider(
                        authProvider,
                        input.releasePolicy
                    );
                    if (
                        raced &&
                        !input.restart &&
                        input.releasePolicy === 'hold' &&
                        (raced.releasePolicy ?? 'hold') === 'hold' &&
                        raced.shareVersion === userKey.escrowBlob.shareVersion
                    )
                        return {
                            ...serializeHold(raced),
                            status: 'pending' as const,
                            resumeToken: null,
                        };
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Recovery state changed; please retry.',
                    });
                }
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Recovery could not be started.',
                });
            }
            if (!isAuthorityManagedHold) {
                await notifyEscrowHoldEvent({
                    kind: 'started',
                    hold,
                    userKey,
                    cancelToken,
                    tenant: ctx.tenant,
                });
            }
            if (input.releasePolicy === 'hold')
                await notifySchoolResetStarted(hold, userKey, ctx.tenant);
            return {
                ...serializeHold(hold),
                status: 'pending' as const,
                resumeToken,
                ...(delivery ? { delivery, codeSent: delivery.codeSent } : {}),
                ...(input.releasePolicy === 'pin' ? { pinSalt: userKey.escrowPin!.salt } : {}),
            };
        }),

    // P9.1 (attack C): no DID session exists yet at this point in the flow
    // (same stage as completeRecovery) — resumeToken is the only credential.
    // The enclave is the sole source of truth for the code; this route never
    // reads or stores it, only relays the guess and its enclave-returned result.
    confirmRecovery: openRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/confirm', tags: ['Keys'] } })
        .input(resumeInput.extend({ code: z.string().regex(/^[0-9]{8}$/) }))
        .output(successValidator.extend({ receipt: AuthorityHoldReceiptValidator.optional() }))
        .mutation(async ({ input }) => {
            if (isEscrowReleaseKillSwitchEnabled()) {
                throw new TRPCError({ code: 'PRECONDITION_FAILED', message: killSwitchMessage });
            }
            const hold = await findEscrowHoldById(input.holdId);
            if (
                !hold ||
                !resumeTokenMatches(hold, input.resumeToken) ||
                hold.status !== 'pending'
            ) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            const userKey = await findUserKeyByAuthProvider(
                hold.authProvider.type,
                hold.authProvider.id
            );
            const envelope = hold.enclaveEnvelope ?? userKey?.escrowBlob?.envelope;
            if (!hold.holdRecord || !envelope) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            await assertHoldContactStillSafe(hold, userKey, 'confirm');
            const confirmHold = getEscrowEnclave().confirmHold;
            if (!confirmHold) throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            const { receipt, confirmedAtMs } = await enclaveOperation(() =>
                confirmHold({
                    envelope,
                    hold: hold.holdRecord!,
                    clientEphemeralPublicKey: hold.clientEphemeralPublicKey,
                    expectedDid: hold.primaryDid,
                    code: input.code,
                })
            );
            // enclaveOperation re-throws on a code mismatch (the enclave
            // itself returns an error there); reaching this line means the
            // code matched. releaseAfter is recomputed from the enclave's
            // own authoritative confirmation time (`confirmedAtMs`), never a
            // locally observed `now` — a retried confirm (lost response,
            // idempotent snapshot) must not add another day on top of a
            // confirmation that already happened [A2].
            await recordEscrowHoldConfirmation(
                hold._id,
                new Date(confirmedAtMs),
                computeEffectiveReleaseAfter({
                    confirmedAtMs,
                    holdDurationMs: hold.holdRecord.holdDurationMs,
                })
            );
            // [D] Returned so the client can verify this confirmation
            // commits to the SAME hold it started (verifyEscrowHoldConfirmation).
            return { success: true as const, receipt };
        }),

    resendRecoveryCode: openRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/resend', tags: ['Keys'] } })
        .input(resumeInput)
        .output(successValidator)
        .mutation(async ({ input }) => {
            if (isEscrowReleaseKillSwitchEnabled()) {
                throw new TRPCError({ code: 'PRECONDITION_FAILED', message: killSwitchMessage });
            }
            const hold = await findEscrowHoldById(input.holdId);
            if (
                !hold ||
                !resumeTokenMatches(hold, input.resumeToken) ||
                hold.status !== 'pending'
            ) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            const userKey = await findUserKeyByAuthProvider(
                hold.authProvider.type,
                hold.authProvider.id
            );
            const envelope = hold.enclaveEnvelope ?? userKey?.escrowBlob?.envelope;
            if (!hold.holdRecord || !envelope) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            await assertHoldContactStillSafe(hold, userKey, 'resend');
            const resendCode = getEscrowEnclave().resendCode;
            if (!resendCode) throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            await enclaveOperation(() =>
                resendCode({
                    envelope,
                    hold: hold.holdRecord!,
                    clientEphemeralPublicKey: hold.clientEphemeralPublicKey,
                    expectedDid: hold.primaryDid,
                })
            );
            return { success: true as const };
        }),

    getStatus: openRoute
        .meta({ openapi: { method: 'GET', path: '/keys/escrow/status', tags: ['Keys'] } })
        .input(statusInput)
        .output(z.object({ hold: holdStatusValidator.nullable() }))
        .query(async ({ input, ctx }) => {
            await expireStaleEscrowHolds(new Date());
            let hold: EscrowHold | null;
            if (input.holdId !== undefined) {
                const resumeToken = input.resumeToken || ctx.providerToken || '';
                hold = resumeToken ? await findEscrowHoldById(input.holdId) : null;
                if (hold && !resumeTokenMatches(hold, resumeToken)) hold = null;
            } else {
                const { authProvider } = await verifyAndGetContactMethod({
                    authToken: input.authToken || ctx.providerToken || '',
                    providerType: input.providerType!,
                });
                hold = await findPendingEscrowHoldByAuthProvider(authProvider, 'hold');
            }
            return { hold: hold ? serializeHold(hold) : null };
        }),

    cancelRecovery: didAndChallengeRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/cancel', tags: ['Keys'] } })
        .input(AuthInputValidator.strict())
        .output(successValidator.extend({ cancelled: z.boolean() }))
        .mutation(async ({ input, ctx }) => {
            const { authProvider } = await verifyAndGetContactMethod(input);
            const userKey = await requireUserKey(authProvider);
            assertDidOwner(userKey, ctx.user.did);
            const pending = await findPendingEscrowHoldByAuthProvider(authProvider, 'hold');
            const hold = pending && (await cancelEscrowHold(pending._id, 'did'));
            if (hold) {
                await cancelHoldInEnclave(hold, userKey);
                await notifyEscrowHoldEvent({
                    kind: 'cancelled',
                    hold,
                    userKey,
                    tenant: ctx.tenant,
                });
            }
            return { success: true as const, cancelled: Boolean(hold) };
        }),

    // No DID auth is possible from an email link, so this is deliberately an
    // openRoute guarded only by the single-use cancelToken. Every failure
    // path — missing hold, wrong token, already used, not pending — returns
    // the identical { cancelled: false } shape so a link can't be used to
    // probe hold state (mirrors resumeToken's uniform-failure behaviour in
    // getStatus/completeRecovery above).
    cancelRecoveryByLink: openRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/cancel-link', tags: ['Keys'] } })
        .input(cancelByLinkInput)
        .output(z.object({ cancelled: z.boolean() }))
        .mutation(async ({ input, ctx }) => {
            await limitCancelLinkAttempts(ctx.clientIp);
            const hold = await findEscrowHoldById(input.holdId);
            if (!hold || !escrowCancelTokenMatches(hold, input.token)) return { cancelled: false };
            const cancelled = await cancelEscrowHoldByCancelToken(
                hold._id,
                hashEscrowCancelToken(input.token)
            );
            if (!cancelled) return { cancelled: false };
            const userKey = await findUserKeyByAuthProvider(
                cancelled.authProvider.type,
                cancelled.authProvider.id
            );
            await cancelHoldInEnclave(cancelled, userKey);
            if (userKey) {
                await notifyEscrowHoldEvent({
                    kind: 'cancelled',
                    hold: cancelled,
                    userKey,
                    tenant: ctx.tenant,
                });
            }
            return { cancelled: true };
        }),

    completeRecovery: openRoute
        .meta({ openapi: { method: 'POST', path: '/keys/escrow/complete', tags: ['Keys'] } })
        .input(
            resumeInput.extend({
                pinProof: z
                    .string()
                    .regex(/^[0-9a-f]{64}$/i)
                    .optional(),
            })
        )
        .output(
            z.object({
                sealedShare: EscrowEnvelopeValidator,
                authShare: ServerEncryptedShareValidator,
                primaryDid: z.string(),
                shareVersion: z.number(),
                rebindSessionToken: RecoverySessionTokenValidator,
            })
        )
        .mutation(async ({ input, ctx }) => {
            if (isEscrowReleaseKillSwitchEnabled()) {
                throw new TRPCError({
                    code: 'PRECONDITION_FAILED',
                    message: killSwitchMessage,
                });
            }
            if (input.pinProof !== undefined) await limitPinCompletion(ctx.clientIp);
            const hold = await findEscrowHoldById(input.holdId);
            if (!hold || !resumeTokenMatches(hold, input.resumeToken)) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This recovery request is invalid.',
                });
            }
            if (hold.status === 'cancelled') {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This recovery request was cancelled.',
                });
            }
            // Legacy Mongo rows can predate the required creation-time record.
            if (hold.status !== 'pending' || !hold.holdRecord)
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            await ensureHoldIndexes();
            const now = new Date();
            if (now < hold.releaseAfter) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'This recovery request is still in its waiting period.',
                });
            }
            let userKey = await findUserKeyByAuthProvider(
                hold.authProvider.type,
                hold.authProvider.id
            );
            if (userKey && isEscrowRemoteMode())
                userKey = await settleExpiredEscrowLease(hold.authProvider, userKey);
            if (
                !userKey?.escrowBlob ||
                userKey.escrowOptedOutAt ||
                userKey.escrowBlob.shareVersion !== hold.shareVersion ||
                !hasConfirmedEscrow(userKey, hold.shareVersion)
            ) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            // A PIN operation is at the authority: comparing now would move its operation
            // revision under the intent. Nothing is charged; the client retries.
            if (hold.releasePolicy === 'pin' && userKey.escrowEnrollmentLease)
                throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: escrowBusyMessage });
            // The authority binds a hold to the exact copy it was created on and refuses
            // it against any other (a PIN operation committed since the hold started).
            // Refuse before reserving, so a stale hold never charges a guess Mongo-side
            // that the authority never counts.
            if (
                isEscrowRemoteMode() &&
                hold.releasePolicy === 'pin' &&
                hold.holdRecord.hold.blobHash !== escrowBlobIdentity(userKey.escrowBlob.envelope)
            )
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            await assertFreshEscrowBlob(userKey.escrowBlob);
            await assertHoldContactStillSafe(hold, userKey, 'complete');
            const encryptedAuthShare = findAuthShareByVersion(userKey, hold.shareVersion);
            if (!encryptedAuthShare || !environment.SEED) {
                throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
            }
            const expectedCiphertext = userKey.escrowBlob.envelope.ciphertext;
            // Marks this compare in flight until the authority answers, so no
            // PIN-operation lease can be claimed under it.
            const compareId = randomUUID();
            const reserved =
                hold.releasePolicy === 'pin'
                    ? await reserveEscrowPinAttempt(
                          hold.authProvider,
                          hold.shareVersion,
                          expectedCiphertext,
                          compareId
                      )
                    : undefined;
            // Best effort: the authority has answered by now, so a failed release must not
            // replace the route's own outcome or skip its cleanup. The marker's TTL
            // stops it blocking a lease for longer than that.
            const releaseCompare = async (): Promise<void> => {
                if (reserved)
                    await releaseEscrowPinCompare(hold.authProvider, compareId).catch(
                        () => undefined
                    );
            };
            if (reserved === null) {
                const current = await findUserKeyByAuthProvider(
                    hold.authProvider.type,
                    hold.authProvider.id
                );
                if (current?.escrowEnrollmentLease)
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: escrowBusyMessage,
                    });
                if (
                    !current?.escrowPin ||
                    current.escrowPin.disabledAt ||
                    current.escrowPin.shareVersion !== hold.shareVersion ||
                    current.shareVersion !== hold.shareVersion ||
                    current.escrowBlob?.envelope.ciphertext !== expectedCiphertext
                ) {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: ESCROW_PIN_UNAVAILABLE_MESSAGE,
                    });
                }
                if (current.escrowPin.failedAttempts >= ESCROW_PIN_MAX_ATTEMPTS) {
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: pinThrottledMessage,
                    });
                }
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'Recovery state changed; please retry.',
                });
            }
            // Claim the pending hold BEFORE releasing secrets. The enclave receives the
            // pending snapshot whose CAS we won; transient refusals reopen only our claim.
            let completed: Awaited<ReturnType<typeof completeEscrowHold>> = null;
            try {
                completed = await completeEscrowHold(hold._id);
                if (!completed) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Recovery state changed; please retry.',
                    });
                }
                // Revalidate after the claim so a rotation/removal cannot release the old snapshot.
                const current = await findUserKeyByAuthProvider(
                    hold.authProvider.type,
                    hold.authProvider.id
                );
                if (
                    !current?.escrowBlob ||
                    current.escrowOptedOutAt ||
                    current.shareVersion !== userKey.shareVersion ||
                    current.escrowBlob.shareVersion !== hold.shareVersion ||
                    current.escrowBlob.envelope.ciphertext !== expectedCiphertext ||
                    !hasConfirmedEscrow(current, hold.shareVersion)
                ) {
                    throw new TRPCError({ code: 'FORBIDDEN', message: invalidMessage });
                }
            } catch (error) {
                // No enclave evaluation occurred, including when Mongo throws rather
                // than returning a lost CAS. Refund before any fallible hold cleanup.
                if (reserved) {
                    await refundEscrowPinAttempt(
                        hold.authProvider,
                        hold.shareVersion,
                        expectedCiphertext
                    );
                    await releaseCompare();
                }
                if (completed) {
                    await markClaimedEscrowHoldFailed(
                        hold._id,
                        'release-failed',
                        completed.completedAt!
                    );
                    await cancelHoldInEnclave(hold, userKey);
                }
                throw error;
            }
            const release = await enclaveOperation(async () => {
                try {
                    return {
                        result: await getEscrowEnclave().releaseEscrow({
                            requestId: hold._id,
                            envelope: (reserved ?? userKey).escrowBlob!.envelope,
                            hold: hold.holdRecord,
                            clientEphemeralPublicKey: hold.clientEphemeralPublicKey,
                            expectedDid: userKey.primaryDid,
                            now,
                            pinProof: input.pinProof,
                        }),
                        mismatch: false as const,
                    };
                } catch (error) {
                    // Keep the typed mismatch inside the wrapper; never expose enclave internals.
                    if (hold.releasePolicy === 'pin' && error instanceof EscrowPinMismatchError) {
                        logEscrowFailure(error);
                        return { mismatch: true as const };
                    }
                    if (reserved && hold.holdRecord.hold.policyVersion !== 2)
                        await refundEscrowPinAttempt(
                            hold.authProvider,
                            hold.shareVersion,
                            expectedCiphertext
                        );
                    // A transport failure may still reach the authority: keep the
                    // compare marked until its TTL. Any answer settles it now.
                    if (!(error instanceof EscrowUnavailableError)) await releaseCompare();
                    // Policy includes "not yet releasable"; time/ledger/transport
                    // refusals map to unavailable. Only malformed blobs are terminal.
                    // Retries still require the enclave's single-use ledger.
                    if (error instanceof EscrowBlobError) {
                        await markClaimedEscrowHoldFailed(
                            hold._id,
                            'release-failed',
                            completed.completedAt!
                        );
                        await cancelHoldInEnclave(hold, userKey);
                    } else {
                        await retryClaimedEscrowHold(hold._id, completed.completedAt!);
                    }
                    throw error;
                }
            });
            if (release.mismatch) {
                const failed = await recordEscrowPinFailure(
                    hold.authProvider,
                    hold.shareVersion,
                    expectedCiphertext
                );
                await releaseCompare();
                const attemptsRemaining =
                    ESCROW_PIN_MAX_ATTEMPTS -
                    (failed?.escrowPin?.failedAttempts ?? reserved!.escrowPin!.failedAttempts);
                const locked = !!failed?.escrowPin?.disabledAt;
                const cancelReason = locked ? 'pin-locked' : 'pin-mismatch';
                await markClaimedEscrowHoldFailed(hold._id, cancelReason, completed.completedAt!);
                await cancelHoldInEnclave(hold, userKey);
                await notifyEscrowHoldEvent({
                    kind: 'cancelled',
                    hold: {
                        ...completed,
                        status: 'cancelled',
                        cancelledBy: 'system',
                        cancelReason,
                        cancelledAt: new Date(),
                    },
                    userKey,
                    tenant: ctx.tenant,
                });
                // The record changed under this compare (re-enrolled, rotated or disabled
                // elsewhere), so no wrong entry was recorded for it. Never answer
                // "Incorrect PIN." here: clients count those as their own recorded entries
                // (own-typos rule), and an unrecorded one would later excuse a real guess.
                if (!failed)
                    throw new TRPCError({ code: 'CONFLICT', message: escrowChangedMessage });
                if (locked) {
                    await lockPin(hold, userKey, ctx.tenant);
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: ESCROW_PIN_LOCKED_MESSAGE,
                    });
                }
                // No structured error-data convention exists: the client parses this exact text.
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: escrowPinMismatchMessage(attemptsRemaining),
                });
            }
            await releaseCompare();
            const { sealed } = release.result;
            if (release.result.receipt)
                await recordEscrowReleaseReceipt(hold._id, release.result.receipt);
            // A successful evaluation also consumes the lifetime budget; do not
            // erase other requests' reservations or replenish guesses here.
            const authShare = await enclaveOperation(async () =>
                decryptAuthShare(encryptedAuthShare, environment.SEED)
            );
            const rebindSessionToken = await createRecoverySession({
                scope: 'rebind',
                authProvider: hold.authProvider,
                // Bound to the epoch read above for this release, for every policy: a
                // revoke or wiping rebind after this point makes the token unusable.
                securityEpoch: getSecurityEpoch(userKey),
                // Only a PIN release may sign in without rotating (keys.completePinSignIn).
                ...(hold.releasePolicy === 'pin'
                    ? {
                          origin: 'pin-release' as const,
                          primaryDid: userKey.primaryDid,
                          shareVersion: hold.shareVersion,
                      }
                    : {}),
            });
            // A PIN release signs a new device in without signing anything out, so the
            // owner gets the "Not you? Secure your account" notice instead of the plain
            // recovery confirmation. Sent here, at the only point the server sees a
            // successful PIN proof, so the client can neither skip nor forge it. Fail-open
            // with a bounded budget (notifyEscrowHoldEvent never throws).
            await notifyEscrowHoldEvent({
                kind: hold.releasePolicy === 'pin' ? 'pin-sign-in' : 'completed',
                hold: completed,
                userKey,
                tenant: ctx.tenant,
                // LC-2409: the school address hears about a PIN sign-in while its alias is live.
                ...(hold.releasePolicy === 'pin'
                    ? { extraRecipients: await getSchoolNoticeRecipients(userKey) }
                    : {}),
            });
            return {
                sealedShare: sealed,
                authShare,
                primaryDid: userKey.primaryDid,
                shareVersion: hold.shareVersion,
                rebindSessionToken,
            };
        }),
});
