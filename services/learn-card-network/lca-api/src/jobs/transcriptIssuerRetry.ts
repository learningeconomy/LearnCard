import { getTranscriptIssuerByKey } from '@helpers/classlink.config';
import {
    findClassLinkIdentitiesForAccount,
    getAccountDids,
} from '@helpers/classlinkContext.helpers';
import { getStateStudentId } from '@helpers/classlinkPii.helpers';
import { getTranscriptRequesterDid, signIssuerAssertion } from '@helpers/issuerAssertion.helpers';
import { getTranscriptAccountKey, spendTranscriptBudget } from '@helpers/transcriptBudget.helpers';
import {
    callTranscriptIssuer,
    getRetryDelayMs,
    MAX_ISSUER_ATTEMPTS,
} from '@helpers/transcriptIssuerCall.helpers';
import {
    findClassLinkIdentityByIdentityKey,
    type MongoClassLinkIdentityType,
} from '../models/ClassLinkIdentity';
import {
    claimDueTranscriptIssuerRetry,
    settleTranscriptIssuerRetry,
    type MongoTranscriptRequestType,
} from '../models/TranscriptRequest';
import { findUserKeyByDid } from '../models/UserKey';

/** The school SSO provider named in the provider-neutral `idp` claim (as the request route). */
const IDP = 'classlink';
/** A claimed retry is not picked up again for this long, even if this run dies mid-attempt. */
export const ISSUER_RETRY_LEASE_MS = 2 * 60_000;
/**
 * The Lambda runs for at most 60 seconds. New attempts start only in the first 30, so even an
 * attempt that waits the issuer's full 15-second timeout (`ISSUER_REQUEST_TIMEOUT_MS`) finishes
 * with time to record it.
 */
export const ISSUER_RETRY_CLAIM_WINDOW_MS = 30_000;
const WORKERS = 3;

export type TranscriptIssuerRetryCounts = {
    accepted: number;
    noneYet: number;
    rescheduled: number;
    failed: number;
};

/** Counts one answered request against the account's budget; never fails the retry. */
const spendBudget = async (record: MongoTranscriptRequestType): Promise<void> => {
    try {
        const ownerDid = record.primaryDid ?? record.did;
        const userKey = await findUserKeyByDid(ownerDid);
        const accountDid = (userKey ? getAccountDids(userKey)[0] : undefined) ?? ownerDid;
        await spendTranscriptBudget(getTranscriptAccountKey(accountDid));
    } catch {
        console.warn('transcripts.retry.budget_count_failed');
    }
};

/**
 * The request's ClassLink identity, only while the requesting account still owns it, using the
 * same ownership rules as the request route (`findClassLinkIdentitiesForAccount`). The account
 * is found by any of its DIDs, so a legitimate DID change (recovery rebind, linked DID) still
 * matches. `null` when the identity no longer exists; `'not_owned'` when it, or the account,
 * moved on. Lookup errors propagate, so the attempt fails closed and is retried later.
 */
const findOwnedIdentity = async (
    record: MongoTranscriptRequestType
): Promise<MongoClassLinkIdentityType | null | 'not_owned'> => {
    const userKey = await findUserKeyByDid(record.primaryDid ?? record.did);
    if (!userKey) return 'not_owned';
    const owned = await findClassLinkIdentitiesForAccount(userKey);
    const identity = owned.find(candidate => candidate.identityKey === record.identityKey);
    if (identity) return identity;
    return (await findClassLinkIdentityByIdentityKey(record.identityKey)) ? 'not_owned' : null;
};

/**
 * One retry of a request that has already been counted as claimed (attempt number
 * `record.issuerRetry.attempts`). Re-signs the assertion with the request's own `jti` (so
 * `request_id` stays the idempotency key the issuer and the app match on) and a fresh
 * `iat`/`exp` (the first assertion lives 5 minutes), from the identity's current state student
 * ID: nothing sensitive is stored for the retry.
 */
const retryOne = async (
    record: MongoTranscriptRequestType,
    counts: TranscriptIssuerRetryCounts
): Promise<void> => {
    const attempts = record.issuerRetry?.attempts ?? MAX_ISSUER_ATTEMPTS;
    const fail = async (issuerResponseCode: string, issuerHttpStatus?: number): Promise<void> => {
        counts.failed++;
        await settleTranscriptIssuerRetry(record.jti, {
            status: 'failed',
            issuerResponseCode,
            issuerHttpStatus,
        });
    };

    if (attempts > MAX_ISSUER_ATTEMPTS) {
        // Earlier attempts kept failing before an answer was recorded (e.g. this run died).
        await fail('retry_exhausted');
        return;
    }

    const issuer = record.issuerKey ? getTranscriptIssuerByKey(record.issuerKey) : null;
    const identity = await findOwnedIdentity(record);
    if (identity === 'not_owned') {
        // The school identity now belongs to a different account (School Connect moved it),
        // or the requesting account is gone: never send the student's ID for the old request.
        console.warn('transcripts.retry.identity_not_owned');
        await fail('retry_owner_changed');
        return;
    }
    const stateStudentId = identity ? getStateStudentId(identity) : null;
    const requesterDid = getTranscriptRequesterDid();
    if (!issuer || !identity || !stateStudentId || !requesterDid) {
        // Configuration or the student's school sign-in changed since the request: it cannot
        // be sent as the student consented to it, so it ends here like any other failure.
        await fail('retry_unavailable');
        return;
    }

    const sentAt = new Date();
    const { jwt } = await signIssuerAssertion(
        {
            sub: record.did,
            state: record.state,
            state_student_id: stateStudentId,
            idp: IDP,
            idp_tenant: identity.tenantId,
            auth_time: Math.floor(identity.lastAuthTime.getTime() / 1000),
            consent_at: Math.floor(record.consentAt.getTime() / 1000),
        },
        { issuerDid: requesterDid, audience: issuer.audience, now: sentAt, jti: record.jti }
    );
    const outcome = await callTranscriptIssuer(issuer.endpoint, {
        jwt,
        requestId: record.jti,
        sentAt,
    });
    const httpStatus = 'httpStatus' in outcome ? outcome.httpStatus : undefined;

    if (outcome.kind === 'accepted' || outcome.kind === 'ambiguous') {
        counts.accepted++;
        await settleTranscriptIssuerRetry(record.jti, {
            status: 'requested',
            issuerHttpStatus: httpStatus,
            issuerResponseCode: outcome.kind === 'ambiguous' ? 'no_response' : undefined,
            expectedBy: outcome.kind === 'accepted' ? outcome.expectedBy : undefined,
        });
        await spendBudget(record);
        return;
    }
    if (outcome.kind === 'none_yet') {
        counts.noneYet++;
        await settleTranscriptIssuerRetry(record.jti, {
            status: 'none_yet',
            issuerHttpStatus: httpStatus,
        });
        await spendBudget(record);
        return;
    }
    if (outcome.kind === 'failed' && httpStatus === 409) {
        // A conflict on a re-sent request_id: the issuer already has it (an earlier attempt
        // reached it after all). Keep waiting for the transcript, as for an ambiguous answer.
        counts.accepted++;
        await settleTranscriptIssuerRetry(record.jti, {
            status: 'requested',
            issuerHttpStatus: httpStatus,
            issuerResponseCode: 'duplicate',
        });
        await spendBudget(record);
        return;
    }
    if (outcome.kind === 'transient' && attempts < MAX_ISSUER_ATTEMPTS) {
        counts.rescheduled++;
        await settleTranscriptIssuerRetry(record.jti, {
            nextAttemptAt: new Date(Date.now() + getRetryDelayMs(attempts, outcome.retryAfterMs)),
            issuerHttpStatus: httpStatus,
        });
        return;
    }
    await fail(outcome.kind === 'transient' ? 'retry_exhausted' : 'failed', httpStatus);
};

/**
 * Retries transcript requests whose issuer was unreachable or busy (see
 * `MongoTranscriptRequestType.issuerRetry`), oldest due first, until the claim window closes.
 * Each request gets at most {@link MAX_ISSUER_ATTEMPTS} attempts in all, backing off (and
 * honoring `Retry-After` within bounds) between them; then it is marked `failed` so the
 * student can ask again. Logs counts only: no request, account or student data.
 */
export const runTranscriptIssuerRetry = async (
    now: () => Date = () => new Date()
): Promise<TranscriptIssuerRetryCounts> => {
    const counts: TranscriptIssuerRetryCounts = {
        accepted: 0,
        noneYet: 0,
        rescheduled: 0,
        failed: 0,
    };
    const claimUntil = now().getTime() + ISSUER_RETRY_CLAIM_WINDOW_MS;
    let errors = 0;
    const worker = async (): Promise<void> => {
        // Never start an attempt that could outlive the Lambda.
        while (now().getTime() < claimUntil) {
            const record = await claimDueTranscriptIssuerRetry(now(), ISSUER_RETRY_LEASE_MS);
            if (!record) return;
            try {
                await retryOne(record, counts);
            } catch {
                // The caught error may carry the signed assertion or student data; never log it.
                // The lease expires and the next run tries again (the attempt still counts).
                errors++;
            }
        }
    };
    await Promise.all(Array.from({ length: WORKERS }, worker));
    if (errors > 0) console.error('transcripts.retry.errors', { count: errors });
    if (counts.failed > 0) console.warn('transcripts.retry.failed', { count: counts.failed });
    return counts;
};
