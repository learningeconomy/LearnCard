import axios from 'axios';
import { z } from 'zod';

import { parseExpectedDelivery } from '@helpers/transcriptDelivery.helpers';

/**
 * The issuer API (see the transcript-request docs) asks for an answer within 15 seconds.
 * The API Lambda that sends the first attempt has a 29-second budget (the API Gateway
 * limit), so there is no room for a second attempt inline; retries run from the scheduled
 * `transcriptIssuerRetry` job instead.
 */
export const ISSUER_REQUEST_TIMEOUT_MS = 15_000;
/** Attempts per request, including the first one made while the student waits. */
export const MAX_ISSUER_ATTEMPTS = 6;
/** Delay before the first retry; doubles per attempt up to {@link MAX_RETRY_DELAY_MS}. */
export const BASE_RETRY_DELAY_MS = 30_000;
export const MAX_RETRY_DELAY_MS = 8 * 60_000;
/** A `Retry-After` is honored within these bounds, so an issuer can slow us but not stall us. */
export const MIN_RETRY_AFTER_MS = 30_000;
export const MAX_RETRY_AFTER_MS = 15 * 60_000;

/** HTTP answers meaning "try again later": the request did not reach a working issuer. */
const TRANSIENT_HTTP_STATUSES = new Set([429, 502, 503, 504]);
/**
 * Axios error codes where the issuer may have received the request before the connection
 * ended (a timeout or reset after sending). Never retried: the issuer may have accepted it.
 */
const AMBIGUOUS_ISSUER_ERROR_CODES = new Set([
    'ECONNABORTED',
    'ETIMEDOUT',
    'ECONNRESET',
    'EPIPE',
    'ERR_CANCELED',
]);
/** Axios error codes raised before anything was sent (no connection to the issuer). */
const NEVER_SENT_ERROR_CODES = new Set([
    'ECONNREFUSED',
    'ENOTFOUND',
    'EAI_AGAIN',
    'ENETUNREACH',
    'EHOSTUNREACH',
]);

export type IssuerOutcome =
    | { kind: 'accepted'; httpStatus: number; expectedBy?: Date }
    | { kind: 'none_yet'; httpStatus: number }
    /** No HTTP answer, but the issuer may have received it. Kept `requested`. */
    | { kind: 'ambiguous' }
    /** Worth retrying later: never sent, or a 429/502/503/504 answer. */
    | { kind: 'transient'; httpStatus?: number; retryAfterMs?: number }
    | { kind: 'failed'; httpStatus?: number };

const errorCode = (error: unknown): string | undefined => {
    if (!error || typeof error !== 'object') return undefined;
    const { isAxiosError, response, code } = error as {
        isAxiosError?: unknown;
        response?: unknown;
        code?: unknown;
    };
    return isAxiosError === true && response === undefined && typeof code === 'string'
        ? code
        : undefined;
};

/** `Retry-After` as milliseconds from `now` (delta-seconds or an HTTP date), if readable. */
export const parseRetryAfter = (value: unknown, now: Date = new Date()): number | undefined => {
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
    const text = String(raw).trim();
    if (/^\d+$/.test(text)) return Number(text) * 1000;
    const at = Date.parse(text);
    return Number.isFinite(at) ? Math.max(0, at - now.getTime()) : undefined;
};

/**
 * How long to wait before attempt `attempt + 1`, after `attempt` attempts have been made. Uses
 * the issuer's `Retry-After` when it gave one, bounded to
 * [{@link MIN_RETRY_AFTER_MS}, {@link MAX_RETRY_AFTER_MS}].
 */
export const getRetryDelayMs = (attempt: number, retryAfterMs?: number): number => {
    if (retryAfterMs !== undefined)
        return Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, retryAfterMs));
    return Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * 2 ** Math.max(0, attempt - 1));
};

const ResponseBodyValidator = z.object({ status: z.enum(['accepted', 'none_yet']) });

/**
 * Sends one transcript request to the issuer and classifies the answer. Never throws and never
 * returns the HTTP error, whose config holds the signed assertion.
 *
 * `sentAt` anchors a relative delivery estimate (`expectedInSeconds`), so a retry's estimate is
 * counted from that retry.
 */
export const callTranscriptIssuer = async (
    endpoint: string,
    { jwt, requestId, sentAt = new Date() }: { jwt: string; requestId: string; sentAt?: Date }
): Promise<IssuerOutcome> => {
    try {
        const response = await axios.post<unknown>(
            endpoint,
            { assertion: jwt, request_id: requestId },
            {
                headers: { Authorization: `Bearer ${jwt}` },
                timeout: ISSUER_REQUEST_TIMEOUT_MS,
                maxRedirects: 0,
                validateStatus: () => true,
            }
        );
        const httpStatus = response.status;
        if (TRANSIENT_HTTP_STATUSES.has(httpStatus)) {
            const retryAfterMs = parseRetryAfter(
                (response.headers as Record<string, unknown> | undefined)?.['retry-after']
            );
            return {
                kind: 'transient',
                httpStatus,
                ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
            };
        }
        const body = ResponseBodyValidator.safeParse(response.data);
        if (body.success) {
            if ((httpStatus === 200 || httpStatus === 202) && body.data.status === 'accepted') {
                const expectedBy = parseExpectedDelivery(response.data, sentAt);
                return { kind: 'accepted', httpStatus, ...(expectedBy ? { expectedBy } : {}) };
            }
            if (httpStatus === 200 && body.data.status === 'none_yet')
                return { kind: 'none_yet', httpStatus };
        }
        return { kind: 'failed', httpStatus };
    } catch (error) {
        const code = errorCode(error);
        if (code && AMBIGUOUS_ISSUER_ERROR_CODES.has(code)) return { kind: 'ambiguous' };
        if (code && NEVER_SENT_ERROR_CODES.has(code)) return { kind: 'transient' };
        return { kind: 'failed' };
    }
};
