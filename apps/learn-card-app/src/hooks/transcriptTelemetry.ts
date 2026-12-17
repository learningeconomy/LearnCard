import { getLogger } from 'learn-card-base/logging/logger';
import { AnalyticsEvents } from '../analytics/events';

/**
 * Privacy-safe telemetry for the transcript arrival flow.
 *
 * Every property is a closed enum value, a boolean, a small count, a coarse duration bucket,
 * or `request_ref`: a random value created on the device for one request in one app session.
 * It is never derived from the request, so it cannot be traced back to a student. No DID,
 * profile ID, credential URI, request ID, name, email, grade or credential content is ever
 * sent. {@link sanitizeTranscriptEventPayload} enforces {@link TRANSCRIPT_EVENT_SCHEMA} on
 * every payload before it reaches analytics or Sentry, so a mistake at a call site drops the
 * property instead of leaking it.
 */

const log = getLogger('transcript-telemetry');

/**
 * Why a transcript candidate got its result. Returned by `assessTranscriptCandidate` itself,
 * so the reported reason is the branch that decided, never a re-derivation.
 */
export const TRANSCRIPT_REASON_CODES = [
    /** Passed every identity check and verified cleanly. */
    'verified',
    /** Matched; the verifier only noted a start date still in the future, which is ignored. */
    'not_yet_valid_ignored',
    /** Not sent by the issuer's configured network profile. */
    'wrong_sender',
    /** The credential's own `issuer` is not the configured issuer DID. */
    'issuer_mismatch',
    /** Not a `ClrCredential`. */
    'not_clr',
    /** The network delivered it before the request was made. */
    'delivered_before_request',
    /** It echoes a request ID that is not this request's. */
    'request_id_mismatch',
    /** Its subject is not the signed-in student. */
    'subject_mismatch',
    /** It has no proof. */
    'proof_missing',
    /** Verification found a definitive problem (bad signature, revoked, suspended, expired). */
    'verification_definitive',
    /** Verification returned only transient or unrecognized problems. */
    'verification_inconclusive',
    /** The verifier threw. */
    'verification_threw',
    /** Accepted after being inconclusive often and long enough. */
    'accepted_after_inconclusive',
] as const;
export type TranscriptReasonCode = (typeof TRANSCRIPT_REASON_CODES)[number];

export const TRANSCRIPT_CANDIDATE_RESULTS = ['match', 'reject', 'invalid', 'retry'] as const;
export const TRANSCRIPT_VERIFICATION_PROBLEMS = [
    'invalid_proof',
    'revoked',
    'suspended',
    'expired',
] as const;
export type TranscriptVerificationProblem = (typeof TRANSCRIPT_VERIFICATION_PROBLEMS)[number];

/** Where a candidate was found: the server-linked delivery, a scan of a list, or a push tap. */
export const TRANSCRIPT_CANDIDATE_PATHS = [
    'linked',
    'incoming',
    'received',
    'notification',
] as const;
export type TranscriptCandidatePath = (typeof TRANSCRIPT_CANDIDATE_PATHS)[number];

/** What the caller did with a candidate's result. */
export const TRANSCRIPT_DECISIONS = [
    'claim',
    'claim_after_inconclusive',
    'wait',
    'reject',
    'show_invalid',
] as const;
export type TranscriptDecision = (typeof TRANSCRIPT_DECISIONS)[number];

/** How a check of the server-linked delivery ended. */
export const TRANSCRIPT_LINKED_OUTCOMES = [
    'claimed',
    'acknowledged',
    'claimed_elsewhere',
    'rejected',
    'invalid',
    'pending_retry',
    'claim_failed',
] as const;
export type TranscriptLinkedOutcome = (typeof TRANSCRIPT_LINKED_OUTCOMES)[number];

/** Why the hook scanned every credential: no server link yet, or the link failed its checks. */
export const TRANSCRIPT_SCAN_MODES = ['no_link', 'link_rejected'] as const;
export type TranscriptScanMode = (typeof TRANSCRIPT_SCAN_MODES)[number];

export const TRANSCRIPT_SCAN_OUTCOMES = [
    'claimed',
    'acknowledged',
    'claimed_elsewhere',
    'invalid',
    'pending_retry',
    'nothing_found',
    'failed',
] as const;
export type TranscriptScanOutcome = (typeof TRANSCRIPT_SCAN_OUTCOMES)[number];

export const TRANSCRIPT_MARK_RECEIVED_OUTCOMES = ['failed', 'recovered'] as const;

export const TRANSCRIPT_INVALID_SURFACES = [
    'opt_in_card',
    'opt_in_banner',
    'request_flow',
] as const;
export type TranscriptInvalidSurface = (typeof TRANSCRIPT_INVALID_SURFACES)[number];

export const CLR_FALLBACK_ERROR_KINDS = [
    'type_error',
    'range_error',
    'reference_error',
    'other',
] as const;
export type ClrFallbackErrorKind = (typeof CLR_FALLBACK_ERROR_KINDS)[number];

/** Coarse elapsed-time buckets; exact timings are never sent. */
export const DURATION_BUCKETS = [
    'lt_5s',
    'lt_30s',
    'lt_1m',
    'lt_5m',
    'lt_15m',
    'lt_30m',
    'lt_1h',
    'lt_6h',
    'lt_1d',
    'lt_1w',
    'gte_1w',
    'unknown',
] as const;
export type DurationBucket = (typeof DURATION_BUCKETS)[number];

const BUCKET_LIMITS_MS: Array<[number, DurationBucket]> = [
    [5_000, 'lt_5s'],
    [30_000, 'lt_30s'],
    [60_000, 'lt_1m'],
    [5 * 60_000, 'lt_5m'],
    [15 * 60_000, 'lt_15m'],
    [30 * 60_000, 'lt_30m'],
    [60 * 60_000, 'lt_1h'],
    [6 * 60 * 60_000, 'lt_6h'],
    [24 * 60 * 60_000, 'lt_1d'],
    [7 * 24 * 60 * 60_000, 'lt_1w'],
];

export const bucketDuration = (ms: number): DurationBucket => {
    if (!Number.isFinite(ms) || ms < 0) return 'unknown';
    return BUCKET_LIMITS_MS.find(([limit]) => ms < limit)?.[1] ?? 'gte_1w';
};

/** Coarse time since `isoTime`, or `unknown` when it is missing or unparseable. */
export const bucketSince = (isoTime: string | undefined, now = Date.now()): DurationBucket =>
    isoTime ? bucketDuration(now - new Date(isoTime).getTime()) : 'unknown';

/** Largest count ever reported; anything above is reported as this value. */
export const MAX_REPORTED_COUNT = 50;
const cappedCount = (count: number): number =>
    Math.max(0, Math.min(MAX_REPORTED_COUNT, Math.floor(count)));

const REQUEST_REF_PATTERN = /^tr_[0-9a-f]{12}$/;
const requestRefs = new Map<string, string>();

const randomHex12 = (): string => {
    const bytes = new Uint8Array(6);
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
        globalThis.crypto.getRandomValues(bytes);
    } else {
        for (let index = 0; index < bytes.length; index++) {
            bytes[index] = Math.floor(Math.random() * 256);
        }
    }
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
};

/**
 * An opaque correlation value for one request in this app session. It is random, not a hash
 * of the request, so events about one request can be grouped without identifying anyone.
 */
export const getTranscriptRequestRef = (requestId: string): string => {
    let ref = requestRefs.get(requestId);
    if (!ref) {
        ref = `tr_${randomHex12()}`;
        requestRefs.set(requestId, ref);
    }
    return ref;
};

type FieldSpec =
    | { kind: 'enum'; values: readonly string[] }
    | { kind: 'count' }
    | { kind: 'boolean' }
    | { kind: 'ref' };

const enumOf = (values: readonly string[]): FieldSpec => ({ kind: 'enum', values });
const COUNT: FieldSpec = { kind: 'count' };
const BOOLEAN: FieldSpec = { kind: 'boolean' };
const REF: FieldSpec = { kind: 'ref' };
const SINCE = enumOf(DURATION_BUCKETS);

/** Every property each transcript event may carry, and what values it may take. */
export const TRANSCRIPT_EVENT_SCHEMA = {
    [AnalyticsEvents.TRANSCRIPT_CANDIDATE_EVALUATED]: {
        request_ref: REF,
        path: enumOf(TRANSCRIPT_CANDIDATE_PATHS),
        result: enumOf(TRANSCRIPT_CANDIDATE_RESULTS),
        reason: enumOf(TRANSCRIPT_REASON_CODES),
        verification_problem: enumOf(TRANSCRIPT_VERIFICATION_PROBLEMS),
        decision: enumOf(TRANSCRIPT_DECISIONS),
        inconclusive_attempts: COUNT,
        since_request: SINCE,
    },
    [AnalyticsEvents.TRANSCRIPT_LINKED_OUTCOME]: {
        request_ref: REF,
        outcome: enumOf(TRANSCRIPT_LINKED_OUTCOMES),
        reason: enumOf(TRANSCRIPT_REASON_CODES),
        since_request: SINCE,
    },
    [AnalyticsEvents.TRANSCRIPT_FALLBACK_SCAN]: {
        request_ref: REF,
        mode: enumOf(TRANSCRIPT_SCAN_MODES),
        outcome: enumOf(TRANSCRIPT_SCAN_OUTCOMES),
        reason: enumOf(TRANSCRIPT_REASON_CODES),
        evaluated_count: COUNT,
        skipped_count: COUNT,
        since_request: SINCE,
    },
    [AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED]: {
        request_ref: REF,
        outcome: enumOf(TRANSCRIPT_MARK_RECEIVED_OUTCOMES),
        attempt: COUNT,
    },
    [AnalyticsEvents.TRANSCRIPT_POLL_EXHAUSTED]: {
        request_ref: REF,
        had_link: BOOLEAN,
        invalid_seen: BOOLEAN,
        pending_inconclusive_count: COUNT,
        since_request: SINCE,
    },
    [AnalyticsEvents.TRANSCRIPT_INVALID_RECORD_SHOWN]: {
        request_ref: REF,
        surface: enumOf(TRANSCRIPT_INVALID_SURFACES),
        reason: enumOf(TRANSCRIPT_REASON_CODES),
    },
    [AnalyticsEvents.CLR_VIEWER_FALLBACK_RENDERED]: {
        error_kind: enumOf(CLR_FALLBACK_ERROR_KINDS),
    },
} as const satisfies Record<string, Record<string, FieldSpec>>;

export type TranscriptTelemetryEvent = keyof typeof TRANSCRIPT_EVENT_SCHEMA;

const isAllowedValue = (spec: FieldSpec, value: unknown): boolean => {
    switch (spec.kind) {
        case 'enum':
            return typeof value === 'string' && spec.values.includes(value);
        case 'count':
            return (
                typeof value === 'number' &&
                Number.isInteger(value) &&
                value >= 0 &&
                value <= MAX_REPORTED_COUNT
            );
        case 'boolean':
            return typeof value === 'boolean';
        case 'ref':
            return typeof value === 'string' && REQUEST_REF_PATTERN.test(value);
    }
};

/**
 * Keeps only the properties {@link TRANSCRIPT_EVENT_SCHEMA} allows for `event`, with allowed
 * values (counts are capped first). Anything else is dropped and the drop is logged by
 * property name only.
 */
export const sanitizeTranscriptEventPayload = (
    event: TranscriptTelemetryEvent,
    properties: Record<string, unknown>
): Record<string, string | number | boolean> => {
    const schema: Record<string, FieldSpec> = TRANSCRIPT_EVENT_SCHEMA[event];
    const safe: Record<string, string | number | boolean> = {};
    for (const [key, raw] of Object.entries(properties)) {
        if (raw === undefined) continue;
        const spec = schema[key];
        const value = spec?.kind === 'count' && typeof raw === 'number' ? cappedCount(raw) : raw;
        if (spec && isAllowedValue(spec, value)) {
            safe[key] = value as string | number | boolean;
        } else {
            log.warn('transcript-telemetry.property.dropped', { event, property: key });
        }
    }
    return safe;
};

/** The analytics `track` function, or undefined where analytics is unavailable. */
export type TranscriptTrack = ((event: never, properties: never) => unknown) | undefined;

/**
 * Sends one transcript event to analytics and leaves the same, sanitized payload as a Sentry
 * breadcrumb, so any error the flow reports later carries the decisions that led to it.
 * Never throws.
 */
export const emitTranscriptEvent = (
    track: TranscriptTrack,
    event: TranscriptTelemetryEvent,
    properties: Record<string, unknown>
): void => {
    // Telemetry must never affect the flow it observes: every step swallows its own failure.
    let safe: Record<string, string | number | boolean>;
    try {
        safe = sanitizeTranscriptEventPayload(event, properties);
    } catch {
        return;
    }
    try {
        const send = track as
            ((name: string, payload: Record<string, unknown>) => unknown) | undefined;
        void Promise.resolve(send?.(event, safe)).catch(() => undefined);
    } catch {
        // Analytics unavailable.
    }
    try {
        log.breadcrumb({ category: 'transcript', message: event, data: safe, level: 'info' });
    } catch {
        // Sentry unavailable.
    }
};

/** Maps `classifyVerificationProblems()`'s reason to its telemetry enum value. */
export const toVerificationProblem = (
    reason: string | undefined
): TranscriptVerificationProblem | undefined => {
    if (reason === 'invalid-proof') return 'invalid_proof';
    if (reason === 'revoked' || reason === 'suspended' || reason === 'expired') return reason;
    return undefined;
};

/** The class of a render error, as a closed enum. The message is never read. */
export const toClrFallbackErrorKind = (error: unknown): ClrFallbackErrorKind => {
    if (error instanceof TypeError) return 'type_error';
    if (error instanceof RangeError) return 'range_error';
    if (error instanceof ReferenceError) return 'reference_error';
    return 'other';
};

/** Why a request's unconfirmed record failed, reported when the student is shown it. */
const unconfirmedReasons = new Map<string, TranscriptReasonCode>();

export const recordUnconfirmedReason = (requestId: string, reason: TranscriptReasonCode): void => {
    unconfirmedReasons.set(requestId, reason);
};

export const getUnconfirmedReason = (requestId: string): TranscriptReasonCode | undefined =>
    unconfirmedReasons.get(requestId);

const reportedOnce = new Set<string>();

/** True the first time `key` is seen this session; used to report a shown state once. */
export const firstTimeThisSession = (key: string): boolean => {
    if (reportedOnce.has(key)) return false;
    reportedOnce.add(key);
    return true;
};

/** Lets a later state be reported again (e.g. after "check again" restarts polling). */
export const forgetReported = (key: string): void => {
    reportedOnce.delete(key);
};

/** Test-only: clears request refs and once-per-session markers. */
export const resetTranscriptTelemetryState = (): void => {
    requestRefs.clear();
    reportedOnce.clear();
    unconfirmedReasons.clear();
};
