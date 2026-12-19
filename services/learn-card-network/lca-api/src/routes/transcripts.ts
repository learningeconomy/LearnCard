import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import cache from '@cache';
import { t, accountRoute } from '@routes';
import { getClassLinkConfig, getTranscriptIssuerConfig } from '@helpers/classlink.config';
import {
    getAccountDids,
    getOwningFirebaseUids,
    matchClassLinkIdentitiesForAccount,
    resolveClassLinkContext,
    type ClassLinkContext,
} from '@helpers/classlinkContext.helpers';
import { getTranscriptRequesterDid, signIssuerAssertion } from '@helpers/issuerAssertion.helpers';
import { getStateStudentId } from '@helpers/classlinkPii.helpers';
import { callTranscriptIssuer, getRetryDelayMs } from '@helpers/transcriptIssuerCall.helpers';
import {
    countTranscriptAttempt,
    getTranscriptAccountKey,
    isTranscriptBudgetSpent,
    spendTranscriptBudget,
} from '@helpers/transcriptBudget.helpers';
import { TRANSCRIPT_RECORD_TYPES } from 'types/classlink';
import {
    createTranscriptRequest,
    findLatestTranscriptRequest,
    isAwaitingIssuerRetry,
    updateTranscriptRequest,
    markTranscriptRequestReceived,
    type MongoTranscriptRequestType,
    type TranscriptRequestOwner,
} from '../models/TranscriptRequest';
import { findUserKeyByDid, type MongoUserKeyType } from '../models/UserKey';
import { enforceMinorPreferences } from '../models/Preferences';

const FAILURE = "We couldn't reach your school records right now. Please try again later.";
const DEDUPE_SECONDS = 600;
/** The school SSO provider named in the provider-neutral `idp` claim. */
const IDP = 'classlink';
const unlockScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
end
return 0`;
const project = (record: MongoTranscriptRequestType) => ({
    status: record.status,
    requestedAt: record.requestedAt,
    requestId: record.jti,
    ...(record.status === 'requested' && record.expectedBy
        ? { expectedBy: record.expectedBy.toISOString() }
        : {}),
    // The issuer could not be reached yet; the server keeps retrying it.
    ...(isAwaitingIssuerRetry(record) ? { retrying: true as const } : {}),
});
/** A request that a new one would duplicate: recent, or still being retried with the issuer. */
const recent = (record: MongoTranscriptRequestType | null): record is MongoTranscriptRequestType =>
    isAwaitingIssuerRetry(record) ||
    (record?.status === 'requested' &&
        Date.now() - record.requestedAt.getTime() < DEDUPE_SECONDS * 1000);
/**
 * Every identifier of the caller's account: its owning Firebase uids (see
 * `getOwningFirebaseUids`) and DIDs. Requests are owned by the account, so a ClassLink rebind
 * to another Firebase uid keeps their history, while a fresh wallet made for a uid that its
 * owner's ClassLink identity was moved away from does not inherit that history.
 */
const accountOwner = (
    userKey: MongoUserKeyType,
    firebaseUids: string[]
): TranscriptRequestOwner => ({
    firebaseUids,
    dids: getAccountDids(userKey),
});

const eligibility = ({ tenant, identity }: ClassLinkContext) => {
    const config = getClassLinkConfig();
    const issuer = getTranscriptIssuerConfig(tenant);
    if (
        !tenant?.transcriptEnabled ||
        !config ||
        // The app can only recognise an arriving transcript by the issuer's DID and the
        // network profile that sends it, so requests need both.
        !issuer?.did ||
        !issuer.profileId ||
        tenant.state !== identity.state ||
        !getTranscriptRequesterDid()
    )
        return 'not_enabled' as const;
    if (
        !Number.isFinite(identity.lastAuthTime.getTime()) ||
        Date.now() - identity.lastAuthTime.getTime() > config.maxAuthAgeSeconds * 1000
    )
        return 'reauth_required' as const;
    if (!getStateStudentId(identity)) return 'no_state_id' as const;
    return undefined;
};

export const transcriptsRouter = t.router({
    getStatus: accountRoute
        .input(z.object({}).strict().optional())
        .output(
            z.object({
                eligible: z.boolean(),
                reason: z.enum(['no_state_id', 'reauth_required', 'not_enabled']).optional(),
                stateDisplayName: z.string(),
                issuerDid: z.string().optional(),
                /** LearnCard Network profile ID the issuer sends transcripts from. */
                issuerProfileId: z.string().optional(),
                /** What kind of record the issuer sends; unset means unknown. */
                recordType: z.enum(TRANSCRIPT_RECORD_TYPES).optional(),
                latest: z
                    .object({
                        status: z.enum(['requested', 'none_yet', 'failed']),
                        requestedAt: z.date(),
                        requestId: z.string(),
                        receivedAt: z.string().datetime().optional(),
                        /** When the issuer expects to deliver a `requested` transcript. */
                        expectedBy: z.string().datetime().optional(),
                        /**
                         * When the network delivered the credential the server linked to this
                         * request (the network's `sent` time). The app still has to claim it.
                         */
                        deliveredAt: z.string().datetime().optional(),
                        /** Network URI of the delivered credential linked to this request. */
                        deliveredCredentialUri: z.string().optional(),
                        /** The issuer was unreachable; the server is retrying the request. */
                        retrying: z.literal(true).optional(),
                    })
                    .optional(),
            })
        )
        .query(async ({ ctx }) => {
            try {
                const context = await resolveClassLinkContext(ctx.user.accountDid);
                if (context.identity.isMinorHint) await enforceMinorPreferences(ctx.user.did);
                const reason = eligibility(context);
                const issuer = getTranscriptIssuerConfig(context.tenant);
                const latest = await findLatestTranscriptRequest(
                    accountOwner(context.userKey, context.ownerFirebaseUids),
                    context.identity.state
                );
                return {
                    eligible: !reason,
                    reason,
                    stateDisplayName: context.tenant?.displayName ?? '',
                    issuerDid: issuer?.did,
                    issuerProfileId: issuer?.profileId,
                    recordType: issuer?.recordType,
                    latest: latest
                        ? {
                              ...project(latest),
                              requestId: latest.jti,
                              receivedAt: latest.receivedAt?.toISOString(),
                              ...(latest.deliveredAt && latest.deliveredCredentialUri
                                  ? {
                                        deliveredAt: latest.deliveredAt.toISOString(),
                                        deliveredCredentialUri: latest.deliveredCredentialUri,
                                    }
                                  : {}),
                          }
                        : undefined,
                };
            } catch (error) {
                if (error instanceof TRPCError) throw error;
                throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: FAILURE });
            }
        }),
    markReceived: accountRoute
        .input(z.object({ requestId: z.string().min(1) }).strict())
        .output(z.object({ success: z.literal(true) }))
        .mutation(async ({ ctx, input }) => {
            try {
                // Ownership is the caller's account (every uid and DID), never the input.
                const userKey = await findUserKeyByDid(ctx.user.accountDid);
                const record = userKey
                    ? await markTranscriptRequestReceived(
                          input.requestId,
                          accountOwner(
                              userKey,
                              await getOwningFirebaseUids(
                                  userKey,
                                  await matchClassLinkIdentitiesForAccount(userKey)
                              )
                          )
                      )
                    : null;
                if (!record)
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: 'Transcript request not found.',
                    });
                return { success: true as const };
            } catch (error) {
                if (error instanceof TRPCError) throw error;
                throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: FAILURE });
            }
        }),
    request: accountRoute
        .input(
            z
                .object({
                    consent: z.literal(true),
                    /**
                     * The caller's own latest request, which the school answered with a record
                     * the app could not confirm (wrong subject, bad signature, revoked). Lets a
                     * new request replace it inside the dedupe window; budget and lock apply.
                     */
                    replaceRequestId: z.string().min(1).optional(),
                })
                .strict()
        )
        .output(
            z.object({
                status: z.enum(['requested', 'none_yet', 'failed']),
                requestedAt: z.date(),
                requestId: z.string(),
                expectedBy: z.string().datetime().optional(),
                /** The issuer was unreachable; the server is retrying the request. */
                retrying: z.literal(true).optional(),
            })
        )
        .mutation(async ({ ctx, input }) => {
            const redis = cache.redis ?? cache.node;
            let lockKey: string | undefined;
            const lockToken = randomUUID();
            try {
                const context = await resolveClassLinkContext(ctx.user.accountDid);
                const reason = eligibility(context);
                const issuer = getTranscriptIssuerConfig(context.tenant);
                const { identity, firebaseUid, userKey, ownerFirebaseUids } = context;
                const stateStudentId = getStateStudentId(identity);
                const requesterDid = getTranscriptRequesterDid();
                if (!requesterDid) {
                    // Never sign as did:web:localhost outside local runs; no issuer can verify it.
                    console.error(
                        'transcripts.request.requester_did_unconfigured: set DOMAIN_NAME to the public did:web domain'
                    );
                }
                if (reason || !issuer || !stateStudentId || !requesterDid) {
                    throw new TRPCError({
                        code: 'PRECONDITION_FAILED',
                        message:
                            reason === 'reauth_required'
                                ? 'Reconnect your school account to request your transcript.'
                                : 'Your transcript is not available to request right now.',
                    });
                }
                // Lock and budget are per account (primaryDid), so neither a second DID nor a
                // rebound Firebase uid gives a student a fresh allowance against the issuer. A
                // legacy account with an empty primaryDid falls back to its first DID, never ''
                // (which every such account would share).
                const accountDid = getAccountDids(userKey)[0] ?? ctx.user.accountDid;
                const accountKey = getTranscriptAccountKey(accountDid);
                const key = `transcripts:lock:${accountKey}`;
                // Fails closed: a Redis error here aborts before anything reaches the issuer.
                const acquired = await redis.set(key, lockToken, 'EX', DEDUPE_SECONDS, 'NX');
                if (acquired) lockKey = key;
                const latest = await findLatestTranscriptRequest(
                    accountOwner(userKey, ownerFirebaseUids),
                    identity.state
                );
                // Never replace a request the server is still retrying with the issuer.
                const replacing = Boolean(
                    input.replaceRequestId &&
                    latest?.jti === input.replaceRequestId &&
                    !isAwaitingIssuerRetry(latest)
                );
                if (recent(latest) && !replacing) return project(latest);
                if (!acquired)
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'Your transcript request is already in progress.',
                    });
                // Two limits, both failing closed: a high cap on raw attempts (abuse), and a
                // budget that only requests the issuer answered use up (spent after the call).
                if (
                    !(await countTranscriptAttempt(accountKey)) ||
                    (await isTranscriptBudgetSpent(accountKey))
                )
                    throw new TRPCError({
                        code: 'TOO_MANY_REQUESTS',
                        message: 'Please wait before requesting your transcript again.',
                    });
                const consentAt = new Date();
                const { jwt, jti } = await signIssuerAssertion(
                    {
                        sub: ctx.user.did,
                        state: identity.state,
                        state_student_id: stateStudentId,
                        idp: IDP,
                        idp_tenant: identity.tenantId,
                        auth_time: Math.floor(identity.lastAuthTime.getTime() / 1000),
                        consent_at: Math.floor(consentAt.getTime() / 1000),
                    },
                    { issuerDid: requesterDid, audience: issuer.audience, now: consentAt }
                );
                const record = await createTranscriptRequest({
                    jti,
                    firebaseUid,
                    did: ctx.user.did,
                    ...(userKey.primaryDid ? { primaryDid: userKey.primaryDid } : {}),
                    identityKey: identity.identityKey,
                    state: identity.state,
                    issuerKey: issuer.key,
                    consentAt,
                    status: 'requested',
                });
                const outcome = await callTranscriptIssuer(issuer.endpoint, {
                    jwt,
                    requestId: jti,
                    sentAt: record.requestedAt,
                });
                const issuerHttpStatus = 'httpStatus' in outcome ? outcome.httpStatus : undefined;
                if (outcome.kind === 'transient') {
                    // Unreachable or busy: keep it `requested` and let the scheduled job retry it
                    // (same jti, fresh assertion). It does not use up the student's budget.
                    const issuerRetry = {
                        attempts: 1,
                        nextAttemptAt: new Date(
                            Date.now() + getRetryDelayMs(1, outcome.retryAfterMs)
                        ),
                    };
                    const pending = {
                        ...record,
                        ...(issuerHttpStatus === undefined ? {} : { issuerHttpStatus }),
                        issuerResponseCode: 'retrying',
                        issuerRetry,
                    };
                    await updateTranscriptRequest(jti, {
                        ...(issuerHttpStatus === undefined ? {} : { issuerHttpStatus }),
                        issuerResponseCode: 'retrying',
                        issuerRetry,
                    });
                    console.warn('transcripts.request.issuer_retry_scheduled', {
                        httpStatus: issuerHttpStatus,
                    });
                    return project(pending);
                }
                const status: MongoTranscriptRequestType['status'] =
                    outcome.kind === 'accepted' || outcome.kind === 'ambiguous'
                        ? 'requested'
                        : outcome.kind === 'none_yet'
                          ? 'none_yet'
                          : 'failed';
                const expectedBy = outcome.kind === 'accepted' ? outcome.expectedBy : undefined;
                if (outcome.kind === 'ambiguous') {
                    // The issuer may have accepted it (e.g. it answered after the timeout).
                    // Keep it `requested` so it is deduped, the app keeps polling for a
                    // transcript echoing this request_id, and markReceived still matches.
                    console.warn('transcripts.request.issuer_outcome_unknown');
                }
                await updateTranscriptRequest(jti, {
                    status,
                    ...(issuerHttpStatus === undefined ? {} : { issuerHttpStatus }),
                    ...(outcome.kind === 'ambiguous' ? { issuerResponseCode: 'no_response' } : {}),
                    ...(expectedBy ? { expectedBy } : {}),
                });
                if (status === 'failed')
                    throw new TRPCError({ code: 'BAD_GATEWAY', message: FAILURE });
                // Only a request the issuer answered (or may have) uses up the budget. A failed
                // count is not worth failing a request the issuer already has.
                await spendTranscriptBudget(accountKey).catch(() =>
                    console.warn('transcripts.request.budget_count_failed')
                );
                return project({ ...record, status, expectedBy });
            } catch (error) {
                if (error instanceof TRPCError) throw error;
                throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: FAILURE });
            } finally {
                if (lockKey) {
                    // A failed release stays bounded by the lock TTL; never leak a cache error.
                    await redis.eval(unlockScript, 1, lockKey, lockToken).catch(() => undefined);
                }
            }
        }),
});
