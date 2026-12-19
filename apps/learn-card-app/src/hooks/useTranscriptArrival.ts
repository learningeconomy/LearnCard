import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { App } from '@capacitor/app';
import { PushNotifications, type PushNotificationSchema } from '@capacitor/push-notifications';
import type { PluginListenerHandle } from '@capacitor/core';
import type { VC } from '@learncard/types';
import { LCNNotificationTypeEnumValidator } from '@learncard/types';

import {
    useWallet,
    useGetIncomingCredentials,
    claimIncomingCredential,
    parseForegroundPushNotification,
    getLogger,
} from 'learn-card-base';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { classifyVerificationProblems } from 'learn-card-base/helpers/credentials/clr/verification';
import { useAnalytics, AnalyticsEvents } from '@analytics';
import { storeTranscriptReceipt } from './transcriptReceipt';
import {
    bucketSince,
    emitTranscriptEvent,
    firstTimeThisSession,
    forgetReported,
    getTranscriptRequestRef,
    recordUnconfirmedReason,
    resetTranscriptTelemetryState,
    toVerificationProblem,
    type TranscriptCandidatePath,
    type TranscriptDecision,
    type TranscriptLinkedOutcome,
    type TranscriptReasonCode,
    type TranscriptScanOutcome,
    type TranscriptVerificationProblem,
} from './transcriptTelemetry';
import { completeCredentialNotification } from './completeCredentialNotification';

import {
    claimTranscriptOnce,
    isTranscriptClaimStarted,
    resetTranscriptClaims,
} from './transcriptClaim';

const log = getLogger('transcript-arrival');

/** First poll delay; doubles after every tick up to `MAX_POLL_MS`. */
export const INITIAL_POLL_MS = 5_000;
/** Backoff ceiling for polling `getIncomingCredentials`. */
export const MAX_POLL_MS = 60_000;
/**
 * How long one request is polled for in a single app session. After this the hook
 * stops polling and reports `isPollingExhausted` so the UI can offer a manual path.
 */
export const POLL_WINDOW_MS = 30 * 60_000;
/**
 * Clock-skew allowance for the delivery-time check. `requestedAt` comes from the lca-api
 * server and a credential's `sent` time from the network server; both run on synced
 * server clocks, so a few minutes covers any disagreement between them.
 */
export const DELIVERY_SKEW_MS = 5 * 60_000;
/**
 * A candidate that passed every identity check but whose verification stayed inconclusive
 * (an issuer's did:web host briefly down, a status-list fetch timing out, a JSON-LD context
 * that would not load) is accepted anyway once it has been checked at least this many times...
 */
export const UNCONFIRMED_ACCEPT_ATTEMPTS = 3;
/**
 * ...over at least this long. With the poll schedule (5s, doubling) that is about 35 seconds
 * after the transcript arrived. The viewer re-verifies and shows each record's status.
 */
export const UNCONFIRMED_ACCEPT_AFTER_MS = 30_000;

/** Restoring an accepted transcript's wallet entry failed; retried with backoff. */
class TranscriptWalletRestoreError extends Error {
    constructor(cause: unknown) {
        super('Failed to restore the accepted transcript to the wallet', { cause });
        this.name = 'TranscriptWalletRestoreError';
    }
}

export type TranscriptRequestStatus = 'requested' | 'none_yet' | 'failed' | undefined;

/**
 * `match` — the credential is the requested transcript.
 * `reject` — it is not this request's transcript (another sender, issuer, type, request, or
 * sent before the request). Safe to never re-read it for this request.
 * `invalid` — it looks like this request's transcript (sender profile, issuer DID,
 * `ClrCredential`, sent after the request, no conflicting request ID) but definitively fails:
 * it is for another subject, unsigned, has a bad signature, or is revoked, suspended or
 * expired. Never claimed; the student is told the school's record could not be confirmed.
 * `retry` — every identity check passed but verification was inconclusive (it threw, or
 * returned only transient or unrecognized problems), so it must be evaluated again later.
 */
export type TranscriptCandidateResult = 'match' | 'reject' | 'invalid' | 'retry';

// Session-scoped state, deliberately module-level so it survives remounts of the
// card (WalletPage and SchoolConnect both mount it) for the life of the app session,
// and is shared by every mounted instance and the notification deep link.
const pollWindowStartedAt = new Map<string, number>();
const rejectedUrisByRequest = new Map<string, Set<string>>();
/** Candidates that looked like the transcript but failed definitively, per request. */
const invalidUrisByRequest = new Map<string, Set<string>>();
/** Inconclusive verification attempts per candidate, per request. */
const inconclusiveByRequest = new Map<string, Map<string, { attempts: number; firstAt: number }>>();
/** Failed "mark received" attempts per request this session. */
const markFailuresByRequest = new Map<string, number>();

const getInvalidUris = (requestId: string): Set<string> => {
    let invalid = invalidUrisByRequest.get(requestId);
    if (!invalid) {
        invalid = new Set();
        invalidUrisByRequest.set(requestId, invalid);
    }
    return invalid;
};

/**
 * Records one inconclusive verification of `uri` and says whether it has now been
 * inconclusive often and long enough ({@link UNCONFIRMED_ACCEPT_ATTEMPTS} over
 * {@link UNCONFIRMED_ACCEPT_AFTER_MS}) to accept it as the transcript anyway, and how many
 * inconclusive checks it has had.
 */
const noteInconclusive = (
    requestId: string,
    uri: string,
    now = Date.now()
): { accept: boolean; attempts: number } => {
    let byUri = inconclusiveByRequest.get(requestId);
    if (!byUri) {
        byUri = new Map();
        inconclusiveByRequest.set(requestId, byUri);
    }
    const seen = byUri.get(uri) ?? { attempts: 0, firstAt: now };
    seen.attempts += 1;
    byUri.set(uri, seen);
    return {
        accept:
            seen.attempts >= UNCONFIRMED_ACCEPT_ATTEMPTS &&
            now - seen.firstAt >= UNCONFIRMED_ACCEPT_AFTER_MS,
        attempts: seen.attempts,
    };
};

const getRejectedUris = (requestId: string): Set<string> => {
    let rejected = rejectedUrisByRequest.get(requestId);
    if (!rejected) {
        rejected = new Set();
        rejectedUrisByRequest.set(requestId, rejected);
    }
    return rejected;
};

/**
 * localStorage key flagging a transcript that was claimed but whose "mark received"
 * acknowledgement has not yet succeeded. `useTranscriptArrival` retries any such
 * acknowledgement (without claiming again) the next time it runs for the request.
 */
export const getTranscriptPendingReceivedKey = (userDid: string, requestId: string): string =>
    `transcript_pending_received:${userDid}:${requestId}`;

/**
 * Records that `uri` is a record the school sent for `requestId` that failed definitively
 * (`evaluateTranscriptCandidate` returned `invalid`) when a one-shot path such as a notification
 * tap found it, so every mounted transcript card says so without re-reading it.
 */
export const noteUnconfirmedTranscript = (
    requestId: string,
    uri: string,
    reason?: TranscriptReasonCode
): void => {
    getRejectedUris(requestId).add(uri);
    getInvalidUris(requestId).add(uri);
    if (reason) recordUnconfirmedReason(requestId, reason);
};

/** Test-only: clears the per-session polling window, rejection and claim state. */
export const resetTranscriptArrivalSessionState = (): void => {
    pollWindowStartedAt.clear();
    rejectedUrisByRequest.clear();
    invalidUrisByRequest.clear();
    inconclusiveByRequest.clear();
    markFailuresByRequest.clear();
    resetTranscriptClaims();
    resetTranscriptTelemetryState();
};

const getIssuerId = (vc: VC): string | undefined => {
    const issuer = vc.issuer as string | { id?: string } | undefined;
    return typeof issuer === 'string' ? issuer : issuer?.id;
};

const REQUEST_ID_KEYS = ['requestId', 'request_id'] as const;
const URN_UUID_PREFIX = 'urn:uuid:';

const readRequestIds = (value: unknown): string[] => {
    if (!value || typeof value !== 'object') return [];
    const record = value as Record<string, unknown>;
    return REQUEST_ID_KEYS.map(key => record[key]).filter(
        (id): id is string => typeof id === 'string' && id.length > 0
    );
};

const readEvidenceUrnId = (value: unknown): string[] => {
    if (!value || typeof value !== 'object') return [];
    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' &&
        id.startsWith(URN_UUID_PREFIX) &&
        id.length > URN_UUID_PREFIX.length
        ? [id.slice(URN_UUID_PREFIX.length)]
        : [];
};

/**
 * Request IDs the issuer echoed back on the credential, if any. The partner
 * contract (docs/apps/learn-card-app/transcript-request.md) has the issuer add a
 * top-level `evidence` entry whose `id` is `urn:uuid:<request_id>`; explicit
 * `requestId` / `request_id` fields on `credentialSubject` or an `evidence` entry
 * are accepted too. Echoing is optional while issuers adopt it.
 */
export const getEchoedRequestIds = (vc: VC): string[] => {
    const subjects = Array.isArray(vc.credentialSubject)
        ? vc.credentialSubject
        : [vc.credentialSubject];
    const evidence = (vc as { evidence?: unknown }).evidence;
    const evidenceEntries = Array.isArray(evidence) ? evidence : evidence ? [evidence] : [];

    return [
        ...subjects.flatMap(readRequestIds),
        ...evidenceEntries.flatMap(readRequestIds),
        ...evidenceEntries.flatMap(readEvidenceUrnId),
    ];
};

export type EvaluateTranscriptCandidateParams = {
    vc: VC;
    /**
     * The LearnCard Network profile ID that sent the credential: `from` on an incoming
     * credential, or `from.profileId` on a notification. Never a DID: the network rewrites
     * every profile's DID to its own `did:web:<network>:users:<profileId>`, so a profile DID
     * cannot be compared with the issuer's signing DID.
     */
    senderProfileId: string | undefined;
    /** The issuer's configured network profile ID (`transcriptsGetStatus().issuerProfileId`). */
    expectedSenderProfileId: string;
    /** The DID the issuer signs with; the credential's own `issuer` must equal it. */
    expectedIssuerDid: string;
    userDid: string;
    requestedAt: string;
    /**
     * When the network recorded the delivery: `sent` on the incoming/received credential
     * record, or on the notification. Set by the network server, never by the issuer.
     */
    sentAt: string | undefined;
    /** The active request; when the issuer echoed a request ID it must equal this. */
    expectedRequestId?: string;
    wallet: BespokeLearnCard;
};

/**
 * Whether the network delivered the credential after the request (allowing
 * `DELIVERY_SKEW_MS` of server clock disagreement). The credential's own dates are not
 * used: `validFrom` only says when it becomes valid, and an issuer may re-send a CLR it
 * signed earlier when the record has not changed, so neither says it answers this request.
 */
export const isDeliveredAfterRequest = (
    sentAt: string | undefined,
    requestedAt: string
): boolean => {
    const sentMs = sentAt ? new Date(sentAt).getTime() : NaN;
    const requestedMs = new Date(requestedAt).getTime();
    if (Number.isNaN(sentMs) || Number.isNaN(requestedMs)) return false;
    return sentMs >= requestedMs - DELIVERY_SKEW_MS;
};

export type TranscriptCandidateAssessment = {
    result: TranscriptCandidateResult;
    /** The check that decided `result`; a closed enum, safe to report. */
    reason: TranscriptReasonCode;
    /** For `verification_definitive`: which definitive problem was found. */
    verificationProblem?: TranscriptVerificationProblem;
};

const rejectFor = (reason: TranscriptReasonCode): TranscriptCandidateAssessment => ({
    result: 'reject',
    reason,
});

/**
 * The single, tested rule set for deciding whether an incoming credential is the
 * transcript a student asked for, in two tiers:
 *
 * 1. Is it this request's transcript? The sender profile check is mandatory (network sends
 *    are authenticated, so it cannot be spoofed); the credential's own `issuer` must also be
 *    the expected issuer, in addition to, never instead of, the sender check. It must be a
 *    `ClrCredential`, delivered after the request (by the network's own `sent` time), and any
 *    request ID it echoes must be this one. Failing any of these is a `reject`.
 * 2. How well does it verify? Once it is this request's transcript by those checks, a wrong
 *    subject, a missing or bad signature, or a revoked, suspended or expired status is
 *    `invalid` (shown to the student, never claimed). Problems that may be transient
 *    (resolution, status-list fetch, network, JSON-LD context load, unrecognized errors, or
 *    the verifier throwing) are `retry`, never cached as a rejection; the caller accepts it
 *    after a bounded number of inconclusive checks. A start date that is still in the future
 *    is not a problem.
 *
 * Returns the result with the reason code of the check that decided it, so telemetry reports
 * the same branch that ruled and cannot drift from these rules.
 */
export const assessTranscriptCandidate = async ({
    vc,
    senderProfileId,
    expectedSenderProfileId,
    expectedIssuerDid,
    userDid,
    requestedAt,
    sentAt,
    expectedRequestId,
    wallet,
}: EvaluateTranscriptCandidateParams): Promise<TranscriptCandidateAssessment> => {
    if (!expectedSenderProfileId || senderProfileId !== expectedSenderProfileId) {
        return rejectFor('wrong_sender');
    }
    if (!expectedIssuerDid || getIssuerId(vc) !== expectedIssuerDid) {
        return rejectFor('issuer_mismatch');
    }
    if (!vc.type?.includes('ClrCredential')) return rejectFor('not_clr');
    if (!isDeliveredAfterRequest(sentAt, requestedAt)) return rejectFor('delivered_before_request');

    const echoedRequestIds = getEchoedRequestIds(vc);
    if (
        expectedRequestId &&
        echoedRequestIds.length > 0 &&
        !echoedRequestIds.includes(expectedRequestId)
    ) {
        return rejectFor('request_id_mismatch');
    }

    // From here on it is the school's answer to this request; anything wrong with it is
    // something the student should hear about rather than wait on.
    const subject = Array.isArray(vc.credentialSubject)
        ? vc.credentialSubject[0]
        : vc.credentialSubject;
    if (subject?.id !== userDid) {
        log.warn('transcript-arrival.candidate.invalid', { reason: 'subject_mismatch' });
        return { result: 'invalid', reason: 'subject_mismatch' };
    }
    if (!(vc as { proof?: unknown }).proof) {
        log.warn('transcript-arrival.candidate.invalid', { reason: 'proof_missing' });
        return { result: 'invalid', reason: 'proof_missing' };
    }

    try {
        const verification = await wallet.invoke.verifyCredential(vc);
        const { verdict, reason, notYetValid } = classifyVerificationProblems({
            errors: verification?.errors ?? [],
            warnings: verification?.warnings ?? [],
            status: verification?.status,
        });
        if (verdict === 'definitive') {
            const verificationProblem = toVerificationProblem(reason);
            log.warn('transcript-arrival.candidate.invalid', {
                reason: 'verification_definitive',
                verificationProblem,
            });
            return { result: 'invalid', reason: 'verification_definitive', verificationProblem };
        }
        if (verdict === 'inconclusive') {
            log.warn('transcript-arrival.verify.inconclusive');
            return { result: 'retry', reason: 'verification_inconclusive' };
        }
        return { result: 'match', reason: notYetValid ? 'not_yet_valid_ignored' : 'verified' };
    } catch (error) {
        log.warn('transcript-arrival.verify.failed', error);
        return { result: 'retry', reason: 'verification_threw' };
    }
};

/** The result of {@link assessTranscriptCandidate}, for callers that do not report why. */
export const evaluateTranscriptCandidate = async (
    params: EvaluateTranscriptCandidateParams
): Promise<TranscriptCandidateResult> => (await assessTranscriptCandidate(params)).result;

/**
 * Boolean form of `evaluateTranscriptCandidate` for one-shot callers. Only a confirmed
 * `match` is true: a transient verification failure or an invalid record counts as no match.
 */
export const isMatchingTranscript = async (
    params: EvaluateTranscriptCandidateParams
): Promise<boolean> => (await evaluateTranscriptCandidate(params)) === 'match';

export type UseTranscriptArrivalParams = {
    status: TranscriptRequestStatus;
    /** DID the issuer signs transcripts with. */
    issuerDid: string | undefined;
    /** LearnCard Network profile ID the issuer sends transcripts from. */
    issuerProfileId: string | undefined;
    requestId: string | undefined;
    requestedAt: string | undefined;
    receivedAt: string | undefined;
    /**
     * Network URI of the delivery the server linked to this request
     * (`transcriptsGetStatus().latest.deliveredCredentialUri`). When set, only that credential
     * is considered; without it (older requests, a missed link) the hook scans as before.
     */
    deliveredCredentialUri?: string;
};

/**
 * Result of a manual check: `found` when this check added the transcript or found a record
 * it could not confirm, `not_found` when the fresh incoming list held nothing for this
 * request, `failed` when the list could not be fetched or the check itself failed.
 */
type IncomingCredentialList = ReturnType<typeof useGetIncomingCredentials>['data'];

export type TranscriptCheckOutcome = 'found' | 'not_found' | 'failed';

export type UseTranscriptArrivalResult = {
    /**
     * True once this request was polled for the whole `POLL_WINDOW_MS` this session
     * without a match. The transcript may still have arrived (and be waiting in
     * notifications / incoming credentials), so callers should offer a manual path.
     */
    isPollingExhausted: boolean;
    /**
     * True when the credential the server linked to this request failed the checks, so it
     * will not be added. The hook keeps scanning for another delivery; the UI should stop
     * saying the transcript is being added and offer a manual path.
     */
    isLinkRejected: boolean;
    /**
     * True when the school sent something that looks like this request's transcript but it
     * failed definitively (wrong subject, bad or missing signature, revoked, suspended,
     * expired). It is never claimed; callers should say so and offer to request again rather
     * than keep waiting.
     */
    hasUnconfirmedRecord: boolean;
    /**
     * Restarts the polling window, forgets cached rejections, fetches the incoming list
     * again, and checks that fresh list (after any check already running). Resolves with the
     * outcome only once the fresh results were examined; never rejects.
     */
    checkAgain: () => Promise<TranscriptCheckOutcome>;
};

/**
 * Watches for the transcript a student requested and auto-accepts it the moment it
 * matches, so there is no separate "accept" decision for something already asked
 * for. Active only while a request is outstanding (`status === 'requested'` and no
 * `receivedAt` yet). While the page is visible it polls `getIncomingCredentials`
 * with exponential backoff (5s doubling to a 60s cap) and stops after
 * `POLL_WINDOW_MS` per app session. Refetches on app foreground/resume and on any
 * `CREDENTIAL_RECEIVED` push received in the foreground. Credentials already
 * rejected for a request are never re-read. Never accepts more than one credential
 * per request, across every mounted instance (see `claimTranscriptOnce`). A matching
 * transcript the student already accepted by hand (it is no longer incoming) is found
 * via `getReceivedCredentials` and only acknowledged, never claimed again; if its wallet
 * index entry is still missing on a later check (network accept succeeded, wallet write
 * failed) it is re-added first, and the request is acknowledged only once the
 * transcript is in the wallet.
 *
 * Verification is tiered (see `evaluateTranscriptCandidate`): a candidate that passed every
 * identity check but verified inconclusively is re-checked on the normal schedule and then
 * accepted after {@link UNCONFIRMED_ACCEPT_ATTEMPTS} checks over
 * {@link UNCONFIRMED_ACCEPT_AFTER_MS}, so a brief issuer outage never leaves the student
 * waiting. A definitive problem is never claimed and is reported as `hasUnconfirmedRecord`.
 *
 * When the server has linked a delivery to the request (`deliveredCredentialUri`), only
 * that credential is read and claimed, still through `evaluateTranscriptCandidate` (issuer
 * DID, `ClrCredential`, subject, verification). If it fails those checks or is confirmed
 * missing from incoming and received credentials, the hook falls back to scanning.
 * Until a link exists, every poll tick and foreground
 * `CREDENTIAL_RECEIVED` push also refreshes the transcript status so the link is seen.
 */
export const useTranscriptArrival = ({
    status,
    issuerDid,
    issuerProfileId,
    requestId,
    requestedAt,
    receivedAt,
    deliveredCredentialUri,
}: UseTranscriptArrivalParams): UseTranscriptArrivalResult => {
    const { initWallet, addVCtoWallet } = useWallet();
    const queryClient = useQueryClient();
    const { track } = useAnalytics();
    // useWallet/useAnalytics return new functions every render; keep them out of the
    // check's dependencies so it only re-runs when its inputs change.
    const depsRef = useRef({ initWallet, addVCtoWallet, track });
    depsRef.current = { initWallet, addVCtoWallet, track };
    const hasAcceptedRef = useRef(false);
    const pendingMarkRef = useRef<string>(undefined);
    const busyRef = useRef(false);
    /** A check was requested while one was running; run it again with the latest inputs. */
    const rerunRef = useRef(false);
    /**
     * Runs the check, optionally over a freshly fetched incoming list. Resolves `false` only
     * when the check itself failed (it is then retried with backoff).
     */
    const checkCredentialsRef = useRef<(incoming?: IncomingCredentialList) => Promise<boolean>>(
        async () => true
    );
    /** Settles when the running check (if any) finishes. */
    const inFlightRef = useRef<Promise<void>>(undefined);
    const retryRef = useRef({ delay: INITIAL_POLL_MS, at: 0 });
    /**
     * When an accepted transcript's wallet entry was first seen missing, by URI. A hand
     * claim (e.g. the generic claim modal) accepts on the network before its own wallet
     * write lands, so a single miss is not proof the write failed.
     */
    const walletMissAtRef = useRef(new Map<string, number>());
    const linkedMissAtRef = useRef<{ requestId: string; uri: string; at: number }>(undefined);
    const [isVisible, setIsVisible] = useState(
        typeof document === 'undefined' ? true : document.visibilityState === 'visible'
    );
    const [isPollingExhausted, setIsPollingExhausted] = useState(false);
    const [isLinkRejected, setIsLinkRejected] = useState(false);
    const [pollGeneration, setPollGeneration] = useState(0);
    const [unconfirmedRequestId, setUnconfirmedRequestId] = useState<string | undefined>(() =>
        requestId && invalidUrisByRequest.get(requestId)?.size ? requestId : undefined
    );

    const isActive = Boolean(
        status === 'requested' &&
        !receivedAt &&
        issuerDid &&
        issuerProfileId &&
        requestId &&
        requestedAt
    );

    const { data: incomingCredentials, refetch } = useGetIncomingCredentials(isActive);

    // A new request means a fresh credential may legitimately arrive again.
    useEffect(() => {
        hasAcceptedRef.current = false;
        retryRef.current = { delay: INITIAL_POLL_MS, at: 0 };
        setIsPollingExhausted(false);
        setIsLinkRejected(false);
        // Another instance (or an earlier mount) may already have found an invalid record.
        setUnconfirmedRequestId(
            requestId && invalidUrisByRequest.get(requestId)?.size ? requestId : undefined
        );
    }, [requestId]);

    useEffect(() => {
        const handleVisibilityChange = (): void => {
            setIsVisible(document.visibilityState === 'visible');
        };
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
    }, []);

    const checkCredentials = useCallback(
        async (freshIncoming?: IncomingCredentialList): Promise<boolean> => {
            if (!isActive) return true;
            // Never drop a request made mid-check (e.g. a refetch delivering a new incoming
            // list while a foreground re-check runs): queue one rerun of the latest closure.
            if (busyRef.current) {
                rerunRef.current = true;
                return true;
            }
            if (Date.now() < retryRef.current.at) return true;
            if (!issuerDid || !issuerProfileId || !requestId || !requestedAt) return true;

            const trackEvent = depsRef.current.track;
            const requestRef = getTranscriptRequestRef(requestId);
            const isLinked = (uri: string): boolean =>
                Boolean(deliveredCredentialUri) && uri === deliveredCredentialUri;
            /** Outcome of this check's scan of every credential (no link, or the link failed). */
            const scan: {
                evaluated: number;
                skipped: number;
                outcome: TranscriptScanOutcome;
                reason?: TranscriptReasonCode;
            } = { evaluated: 0, skipped: 0, outcome: 'nothing_found' };
            /** The candidate being claimed or restored, so a failure is attributed to it. */
            let claimingUri: string | undefined;
            const noteLinked = (outcome: TranscriptLinkedOutcome, reason?: TranscriptReasonCode) =>
                emitTranscriptEvent(trackEvent, AnalyticsEvents.TRANSCRIPT_LINKED_OUTCOME, {
                    request_ref: requestRef,
                    outcome,
                    reason,
                    since_request: bucketSince(requestedAt),
                });
            /** Records how a candidate ended: an event for the link, the scan summary otherwise. */
            const noteOutcome = (
                uri: string,
                outcome: TranscriptLinkedOutcome & TranscriptScanOutcome,
                reason?: TranscriptReasonCode
            ): void => {
                if (isLinked(uri)) {
                    noteLinked(outcome, reason);
                    return;
                }
                scan.outcome = outcome;
                scan.reason = reason;
            };
            const noteClaimFailed = (): void => {
                if (!claimingUri) return;
                if (isLinked(claimingUri)) noteLinked('claim_failed');
                else scan.outcome = 'failed';
                claimingUri = undefined;
            };

            busyRef.current = true;
            let finishInFlight: () => void = () => undefined;
            inFlightRef.current = new Promise<void>(resolve => {
                finishInFlight = resolve;
            });
            let ok = true;
            try {
                const { initWallet: loadWallet, addVCtoWallet: addToWallet } = depsRef.current;
                const wallet = await loadWallet();
                const userDid = wallet.id.did();
                const storageKey = getTranscriptPendingReceivedKey(userDid, requestId);
                const persistPending = (pending: boolean): void => {
                    try {
                        if (pending) localStorage.setItem(storageKey, 'true');
                        else localStorage.removeItem(storageKey);
                    } catch (error) {
                        log.warn('transcript-arrival.pending-storage.failed', error);
                    }
                };
                try {
                    if (localStorage.getItem(storageKey)) pendingMarkRef.current = requestId;
                } catch (error) {
                    log.warn('transcript-arrival.pending-storage.failed', error);
                }
                /**
                 * Makes sure the transcript is in the wallet index, re-adding it (which re-runs
                 * managed verification) when a network accept outlived a failed wallet write.
                 *
                 * With `confirmMiss`, a missing entry is only re-added once it is still missing
                 * at least `INITIAL_POLL_MS` after it was first seen missing; until then this
                 * throws so the check is retried with backoff. That keeps a hand claim whose
                 * network accept finished before its wallet write from being saved twice.
                 */
                const ensureInWallet = async (
                    uri: string,
                    { confirmMiss = false }: { confirmMiss?: boolean } = {}
                ): Promise<void> => {
                    const records = await wallet.index.LearnCloud.get(
                        { uri },
                        { cache: 'skip-cache' }
                    );
                    if (records && records.length > 0) {
                        walletMissAtRef.current.delete(uri);
                        return;
                    }
                    if (confirmMiss) {
                        const firstMissAt = walletMissAtRef.current.get(uri);
                        if (firstMissAt === undefined) {
                            walletMissAtRef.current.set(uri, Date.now());
                            throw new Error('The transcript is not in the wallet yet');
                        }
                        if (Date.now() - firstMissAt < INITIAL_POLL_MS) {
                            throw new Error('The transcript is not in the wallet yet');
                        }
                    }
                    log.warn('transcript-arrival.wallet-entry.missing');
                    const added = await addToWallet({ uri });
                    if (!added) throw new Error('The transcript could not be added to the wallet');
                };
                const markReceived = async (): Promise<void> => {
                    try {
                        await wallet.invoke.transcriptsMarkReceived({ requestId });
                    } catch (error) {
                        const failures = (markFailuresByRequest.get(requestId) ?? 0) + 1;
                        markFailuresByRequest.set(requestId, failures);
                        emitTranscriptEvent(trackEvent, AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, {
                            request_ref: requestRef,
                            outcome: 'failed',
                            attempt: failures,
                        });
                        throw error;
                    }
                    const failures = markFailuresByRequest.get(requestId);
                    if (failures) {
                        markFailuresByRequest.delete(requestId);
                        emitTranscriptEvent(trackEvent, AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, {
                            request_ref: requestRef,
                            outcome: 'recovered',
                            attempt: failures + 1,
                        });
                    }
                    pendingMarkRef.current = undefined;
                    persistPending(false);
                    await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ['incomingCredentials'] }),
                        queryClient.invalidateQueries({ queryKey: ['transcriptStatus'] }),
                        queryClient.invalidateQueries({ queryKey: ['useGetCredentials'] }),
                    ]);
                    void trackEvent(AnalyticsEvents.TRANSCRIPT_ARRIVED, {});
                };
                if (pendingMarkRef.current === requestId) {
                    hasAcceptedRef.current = true;
                    await markReceived();
                    return true;
                }
                if (hasAcceptedRef.current) return true;

                const rejected = getRejectedUris(requestId);
                setIsLinkRejected(
                    Boolean(deliveredCredentialUri && rejected.has(deliveredCredentialUri))
                );
                // Shared across instances: another card or the notification path may have found it.
                if (invalidUrisByRequest.get(requestId)?.size) setUnconfirmedRequestId(requestId);
                const getReceived = () => wallet.invoke.getReceivedCredentials(issuerProfileId);
                let incoming = freshIncoming ?? incomingCredentials;
                let received: Awaited<ReturnType<typeof getReceived>> | undefined;
                let linkedMissing = false;
                if (deliveredCredentialUri && !rejected.has(deliveredCredentialUri) && incoming) {
                    const uri = deliveredCredentialUri;
                    const previousMiss = linkedMissAtRef.current;
                    const sameLink =
                        previousMiss?.requestId === requestId && previousMiss.uri === uri;
                    if (incoming.some(credential => credential.uri === uri)) {
                        linkedMissAtRef.current = undefined;
                    } else if (!sameLink) {
                        // One cached miss can be a delivery or hand-accept still settling.
                        received = await getReceived();
                        if (received && !received.some(credential => credential.uri === uri)) {
                            linkedMissAtRef.current = { requestId, uri, at: Date.now() };
                        }
                    } else if (Date.now() - previousMiss.at >= INITIAL_POLL_MS) {
                        // Confirm with successful fresh reads, incoming first so a claim
                        // moving between lists can still be seen in the received list.
                        const refreshed = await refetch({ cancelRefetch: false });
                        if (refreshed.isSuccess && refreshed.data) {
                            incoming = refreshed.data;
                            if (incoming.some(credential => credential.uri === uri)) {
                                linkedMissAtRef.current = undefined;
                            } else {
                                received = await getReceived();
                                if (received?.some(credential => credential.uri === uri)) {
                                    linkedMissAtRef.current = undefined;
                                } else {
                                    linkedMissing = Boolean(received);
                                }
                            }
                        }
                    }
                }
                // Prefer the linked credential again if it reappears. A miss is not a
                // rejection, and the fallback uses all the normal verification checks.
                const isCandidate = (uri: string): boolean =>
                    !deliveredCredentialUri ||
                    rejected.has(deliveredCredentialUri) ||
                    linkedMissing ||
                    uri === deliveredCredentialUri;
                const noteRejected = (uri: string): void => {
                    rejected.add(uri);
                    if (isLinked(uri)) {
                        log.warn('transcript-arrival.linked.rejected');
                        setIsLinkRejected(true);
                    }
                };
                /** A credential skipped before it was read (wrong sender, sent before the request). */
                const skipUnread = (uri: string, reason: TranscriptReasonCode): void => {
                    rejected.add(uri);
                    if (isLinked(uri)) noteLinked('rejected', reason);
                    else scan.skipped += 1;
                };
                /**
                 * Applies a candidate assessment: caches a rejection, records an invalid record for
                 * the student to see, and turns an inconclusive candidate into a match once it
                 * has been inconclusive long enough. Reports the decision. Returns the reason to
                 * report the claim with when it should be claimed now, otherwise undefined.
                 */
                const settle = (
                    uri: string,
                    { result, reason, verificationProblem }: TranscriptCandidateAssessment,
                    list: 'incoming' | 'received'
                ): TranscriptReasonCode | undefined => {
                    const path: TranscriptCandidatePath = isLinked(uri) ? 'linked' : list;
                    if (path !== 'linked') scan.evaluated += 1;
                    let decision: TranscriptDecision;
                    let inconclusiveAttempts: number | undefined;
                    if (result === 'match') {
                        decision = 'claim';
                    } else if (result === 'retry') {
                        const { accept, attempts } = noteInconclusive(requestId, uri);
                        inconclusiveAttempts = attempts;
                        decision = accept ? 'claim_after_inconclusive' : 'wait';
                        if (accept) log.warn('transcript-arrival.match.unconfirmed');
                    } else {
                        noteRejected(uri);
                        decision = result === 'invalid' ? 'show_invalid' : 'reject';
                        if (result === 'invalid') {
                            getInvalidUris(requestId).add(uri);
                            recordUnconfirmedReason(requestId, reason);
                            setUnconfirmedRequestId(requestId);
                        }
                    }
                    emitTranscriptEvent(
                        trackEvent,
                        AnalyticsEvents.TRANSCRIPT_CANDIDATE_EVALUATED,
                        {
                            request_ref: requestRef,
                            path,
                            result,
                            reason,
                            verification_problem: verificationProblem,
                            decision,
                            inconclusive_attempts: inconclusiveAttempts,
                            since_request: bucketSince(requestedAt),
                        }
                    );
                    if (decision === 'claim') return reason;
                    if (decision === 'claim_after_inconclusive')
                        return 'accepted_after_inconclusive';
                    if (decision === 'wait') noteOutcome(uri, 'pending_retry', reason);
                    else if (decision === 'show_invalid') noteOutcome(uri, 'invalid', reason);
                    else if (path === 'linked') noteLinked('rejected', reason);
                    return undefined;
                };

                for (const credInfo of incoming ?? []) {
                    // Another instance (or the notification deep link) is claiming or has
                    // claimed it; if that claim fails it is forgotten and this loop retries.
                    if (hasAcceptedRef.current || isTranscriptClaimStarted(requestId)) break;
                    if (rejected.has(credInfo.uri) || !isCandidate(credInfo.uri)) continue;
                    // `from` is the sender's network profileId (or an app listing ID). Only the
                    // issuer's configured profile qualifies; no lookup, no credential read.
                    if (credInfo.from !== issuerProfileId) {
                        skipUnread(credInfo.uri, 'wrong_sender');
                        continue;
                    }

                    try {
                        const vc = await wallet.read.get(credInfo.uri);
                        if (!vc) continue;

                        const assessment = await assessTranscriptCandidate({
                            vc: vc as VC,
                            senderProfileId: credInfo.from,
                            expectedSenderProfileId: issuerProfileId,
                            expectedIssuerDid: issuerDid,
                            userDid,
                            requestedAt,
                            sentAt: credInfo.sent,
                            expectedRequestId: requestId,
                            wallet,
                        });
                        const claimReason = settle(credInfo.uri, assessment, 'incoming');
                        if (!claimReason) continue;

                        hasAcceptedRef.current = true;
                        log.info(
                            isLinked(credInfo.uri)
                                ? 'transcript-arrival.linked.match'
                                : 'transcript-arrival.match.found'
                        );

                        claimingUri = credInfo.uri;
                        let claimedHere: boolean;
                        try {
                            claimedHere = await claimTranscriptOnce(requestId, async () => {
                                const { added } = await claimIncomingCredential({
                                    uri: credInfo.uri,
                                    wallet,
                                    addVCtoWallet: addToWallet,
                                    queryClient,
                                });
                                // The write reported nothing added without throwing: confirm
                                // the entry exists (or add it) before acknowledging.
                                if (!added) await ensureInWallet(credInfo.uri);
                                storeTranscriptReceipt(userDid, requestId, credInfo.uri);
                            });
                        } catch (error) {
                            hasAcceptedRef.current = false;
                            throw error;
                        }
                        claimingUri = undefined;
                        // Claimed elsewhere: that caller acknowledges it (or leaves the
                        // pending flag, which this hook retries).
                        if (!claimedHere) {
                            noteOutcome(credInfo.uri, 'claimed_elsewhere', claimReason);
                            break;
                        }
                        noteOutcome(credInfo.uri, 'claimed', claimReason);
                        pendingMarkRef.current = requestId;
                        persistPending(true);
                        await markReceived();
                        // The claim's own notification update misses a notification that is
                        // not stored yet (auto-accept often wins that race); retry it here.
                        void completeCredentialNotification({
                            wallet,
                            uri: credInfo.uri,
                            queryClient,
                        });
                        break;
                    } catch (error) {
                        noteClaimFailed();
                        log.error('transcript-arrival.check.failed', error, {
                            path: isLinked(credInfo.uri) ? 'linked' : 'incoming',
                        });
                        if (pendingMarkRef.current === requestId) throw error;
                    }
                }

                // A transcript claimed by hand (notifications list, generic claim modal) is
                // accepted on the network and leaves the incoming list without anyone
                // acknowledging the request. Look for it among the credentials already
                // accepted from the issuer and acknowledge it here, whichever path claimed
                // it. Skipped while (or after) a claim this session owns the acknowledgement.
                if (hasAcceptedRef.current || isTranscriptClaimStarted(requestId)) return true;
                try {
                    const receivedCredentials = received ?? (await getReceived()) ?? [];
                    if (
                        deliveredCredentialUri &&
                        receivedCredentials.some(
                            credential => credential.uri === deliveredCredentialUri
                        )
                    ) {
                        linkedMissAtRef.current = undefined;
                    }
                    for (const credInfo of receivedCredentials) {
                        if (hasAcceptedRef.current || isTranscriptClaimStarted(requestId)) break;
                        if (rejected.has(credInfo.uri) || !isCandidate(credInfo.uri)) continue;
                        if (credInfo.from !== issuerProfileId) {
                            skipUnread(credInfo.uri, 'wrong_sender');
                            continue;
                        }
                        if (!isDeliveredAfterRequest(credInfo.sent, requestedAt)) {
                            skipUnread(credInfo.uri, 'delivered_before_request');
                            continue;
                        }

                        const vc = await wallet.read.get(credInfo.uri);
                        if (!vc) continue;

                        const assessment = await assessTranscriptCandidate({
                            vc: vc as VC,
                            senderProfileId: credInfo.from,
                            expectedSenderProfileId: issuerProfileId,
                            expectedIssuerDid: issuerDid,
                            userDid,
                            requestedAt,
                            sentAt: credInfo.sent,
                            expectedRequestId: requestId,
                            wallet,
                        });
                        const claimReason = settle(credInfo.uri, assessment, 'received');
                        if (!claimReason) continue;

                        log.info('transcript-arrival.accepted-elsewhere.found');
                        hasAcceptedRef.current = true;
                        // Accepted on the network is not the same as saved: a claim whose
                        // network accept succeeded but whose wallet write failed lands here
                        // too, and the received card only reads the wallet index. Restore the
                        // entry first (single-flight, like a claim) and acknowledge only once
                        // it is in the wallet; a failed restore is retried with backoff. A
                        // first miss only schedules a re-check: a hand claim still writing
                        // its entry must not be raced into a duplicate wallet record.
                        claimingUri = credInfo.uri;
                        let restoredHere: boolean;
                        try {
                            restoredHere = await claimTranscriptOnce(requestId, async () => {
                                await ensureInWallet(credInfo.uri, { confirmMiss: true });
                                storeTranscriptReceipt(userDid, requestId, credInfo.uri);
                            });
                        } catch (error) {
                            hasAcceptedRef.current = false;
                            throw new TranscriptWalletRestoreError(error);
                        }
                        claimingUri = undefined;
                        if (!restoredHere) {
                            noteOutcome(credInfo.uri, 'claimed_elsewhere', claimReason);
                            break;
                        }
                        noteOutcome(credInfo.uri, 'acknowledged', claimReason);
                        pendingMarkRef.current = requestId;
                        persistPending(true);
                        await markReceived();
                        void completeCredentialNotification({
                            wallet,
                            uri: credInfo.uri,
                            queryClient,
                        });
                        break;
                    }
                } catch (error) {
                    if (
                        pendingMarkRef.current === requestId ||
                        error instanceof TranscriptWalletRestoreError
                    ) {
                        throw error;
                    }
                    log.warn('transcript-arrival.received-check.failed', error);
                }
            } catch (error) {
                ok = false;
                noteClaimFailed();
                retryRef.current.at = Date.now() + retryRef.current.delay;
                retryRef.current.delay = Math.min(retryRef.current.delay * 2, MAX_POLL_MS);
                log.error('transcript-arrival.retry.pending', error);
            } finally {
                // One summary per check that scanned something; empty polls report nothing.
                if (scan.evaluated > 0 || scan.skipped > 0 || scan.outcome !== 'nothing_found') {
                    emitTranscriptEvent(trackEvent, AnalyticsEvents.TRANSCRIPT_FALLBACK_SCAN, {
                        request_ref: requestRef,
                        mode: deliveredCredentialUri ? 'link_rejected' : 'no_link',
                        outcome: scan.outcome,
                        reason: scan.reason,
                        evaluated_count: scan.evaluated,
                        skipped_count: scan.skipped,
                        since_request: bucketSince(requestedAt),
                    });
                }
                busyRef.current = false;
                finishInFlight();
                if (rerunRef.current) {
                    rerunRef.current = false;
                    void checkCredentialsRef.current();
                }
            }
            return ok;
        },
        [
            isActive,
            incomingCredentials,
            issuerDid,
            issuerProfileId,
            requestId,
            requestedAt,
            deliveredCredentialUri,
            queryClient,
            refetch,
        ]
    );

    checkCredentialsRef.current = checkCredentials;

    /** Until the server links a delivery, re-read the status so a new link is picked up. */
    const hasLinkRef = useRef(Boolean(deliveredCredentialUri));
    hasLinkRef.current = Boolean(deliveredCredentialUri);
    const requestedAtRef = useRef(requestedAt);
    requestedAtRef.current = requestedAt;
    const refreshStatusUntilLinked = useCallback((): void => {
        if (hasLinkRef.current) return;
        void queryClient.invalidateQueries({ queryKey: ['transcriptStatus'] });
    }, [queryClient]);

    // A newly linked delivery may not be in the cached incoming list yet.
    useEffect(() => {
        if (isActive && deliveredCredentialUri) void refetch();
    }, [isActive, deliveredCredentialUri, refetch]);

    useEffect(() => {
        void checkCredentials();
    }, [checkCredentials]);

    // Bounded backoff polling. Each tick refetches incoming credentials and also
    // re-runs the check directly, so a failed "mark received" acknowledgement is
    // retried even once the claimed credential is no longer incoming.
    useEffect(() => {
        if (!isActive || !isVisible || !requestId) return;

        const startedAt = pollWindowStartedAt.get(requestId) ?? Date.now();
        pollWindowStartedAt.set(requestId, startedAt);

        let cancelled = false;
        let delay = INITIAL_POLL_MS;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const schedule = (): void => {
            const remaining = POLL_WINDOW_MS - (Date.now() - startedAt);
            if (remaining <= 0) {
                setIsPollingExhausted(true);
                if (firstTimeThisSession(`poll-exhausted:${requestId}`)) {
                    emitTranscriptEvent(
                        depsRef.current.track,
                        AnalyticsEvents.TRANSCRIPT_POLL_EXHAUSTED,
                        {
                            request_ref: getTranscriptRequestRef(requestId),
                            had_link: hasLinkRef.current,
                            invalid_seen: Boolean(invalidUrisByRequest.get(requestId)?.size),
                            pending_inconclusive_count:
                                inconclusiveByRequest.get(requestId)?.size ?? 0,
                            since_request: bucketSince(requestedAtRef.current),
                        }
                    );
                }
                return;
            }
            timer = setTimeout(tick, Math.min(delay, remaining));
        };

        const tick = (): void => {
            if (cancelled) return;
            void refetch();
            refreshStatusUntilLinked();
            void checkCredentialsRef.current();
            delay = Math.min(delay * 2, MAX_POLL_MS);
            schedule();
        };

        schedule();

        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
        };
    }, [isActive, isVisible, requestId, refetch, refreshStatusUntilLinked, pollGeneration]);

    // Refetch on app foreground/resume and on a foreground CREDENTIAL_RECEIVED push.
    // These are event-driven (not timers), so they stay on after the polling window.
    useEffect(() => {
        if (!isActive) return;

        let disposed = false;
        let appStateHandle: PluginListenerHandle | undefined;
        let pushHandle: PluginListenerHandle | undefined;

        App.addListener('appStateChange', ({ isActive: appIsActive }) => {
            if (appIsActive) {
                void refetch();
                // The request may have settled meanwhile (e.g. issuer retries ended).
                refreshStatusUntilLinked();
                // Also re-checks credentials claimed by hand while the app was away.
                void checkCredentialsRef.current();
            }
        })
            .then(handle => {
                if (disposed) void handle.remove();
                else appStateHandle = handle;
            })
            .catch(error => log.warn('transcript-arrival.app-state-listener-failed', error));

        PushNotifications.addListener(
            'pushNotificationReceived',
            (payload: PushNotificationSchema) => {
                const notification = parseForegroundPushNotification(payload);
                if (
                    notification?.type === LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED
                ) {
                    void refetch();
                    // The server links a transcript delivery as it stores this notification.
                    refreshStatusUntilLinked();
                }
            }
        )
            .then(handle => {
                if (disposed) void handle.remove();
                else pushHandle = handle;
            })
            .catch(error => log.warn('transcript-arrival.push-listener-failed', error));

        return () => {
            disposed = true;
            if (appStateHandle) void appStateHandle.remove();
            if (pushHandle) void pushHandle.remove();
        };
    }, [isActive, refetch, refreshStatusUntilLinked]);

    const checkAgain = useCallback(async (): Promise<TranscriptCheckOutcome> => {
        if (!requestId) return 'not_found';
        pollWindowStartedAt.delete(requestId);
        rejectedUrisByRequest.delete(requestId);
        linkedMissAtRef.current = undefined;
        forgetReported(`poll-exhausted:${requestId}`);
        retryRef.current = { delay: INITIAL_POLL_MS, at: 0 };
        setIsPollingExhausted(false);
        setIsLinkRejected(false);
        setPollGeneration(generation => generation + 1);
        // Fetch first, then examine exactly that fresh list: a check over the previous list
        // could report "not here yet" for a transcript that just arrived.
        const fresh = await Promise.resolve(refetch()).catch(() => undefined);
        if (!fresh || fresh.isError) return 'failed';
        // Let a check already running (e.g. one the refetch itself triggered) finish first.
        while (busyRef.current && inFlightRef.current) await inFlightRef.current;
        const ok = await checkCredentialsRef.current(fresh.data);
        if (!ok) return 'failed';
        return hasAcceptedRef.current || Boolean(invalidUrisByRequest.get(requestId)?.size)
            ? 'found'
            : 'not_found';
    }, [requestId, refetch]);

    return {
        isPollingExhausted,
        isLinkRejected,
        hasUnconfirmedRecord: Boolean(requestId && unconfirmedRequestId === requestId),
        checkAgain,
    };
};
