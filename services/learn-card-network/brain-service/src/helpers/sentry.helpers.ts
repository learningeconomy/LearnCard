import { environment } from '@environment';
import * as Sentry from '@sentry/serverless';
import { TRPC_ERROR_CODE_HTTP_STATUS } from 'trpc-to-openapi';
import type { TRPCError } from '@trpc/server';

/**
 * Error codes that are expected/non-critical and should not be sent to Sentry.
 * These typically represent user errors, expected authentication failures, or
 * client-visible state conflicts such as re-consenting to the same contract.
 */
const IGNORED_ERROR_CODES = ['BAD_REQUEST', 'NOT_FOUND', 'FORBIDDEN', 'CONFLICT'];

/**
 * Determines if an error should be reported to Sentry based on its code.
 */
export const shouldReportError = (errorCode: string): boolean => {
    return !IGNORED_ERROR_CODES.includes(errorCode);
};

/** Longest message or stack text written per log line, so one error cannot flood the log. */
const MAX_LOG_TEXT = 2000;

const clip = (text: string | undefined): string | undefined =>
    text === undefined ? undefined : text.slice(0, MAX_LOG_TEXT);

/**
 * One structured log line per failed request, so a REST or tRPC failure can be diagnosed
 * from CloudWatch even where Sentry is off or filters it. Logs only the route, the error
 * code, its message, the underlying cause and the calling profile ID: never request
 * input, headers, tokens or the context object. Server errors (5xx) also log the stack.
 */
export const logTrpcError = ({
    error,
    ctx,
    path,
}: {
    error: TRPCError;
    ctx: unknown;
    path?: string;
}): void => {
    const status = TRPC_ERROR_CODE_HTTP_STATUS[error.code] ?? 500;
    const cause = error.cause;
    const profileId = (ctx as { user?: { profile?: { profileId?: unknown } } } | undefined)?.user
        ?.profile?.profileId;
    const entry = {
        path: path ?? 'unknown',
        code: error.code,
        status,
        message: clip(error.message),
        ...(typeof profileId === 'string' ? { profileId } : {}),
        ...(cause && cause !== error
            ? { causeName: cause.name, causeMessage: clip(cause.message) }
            : {}),
        ...(status >= 500 ? { stack: clip((cause ?? error).stack) } : {}),
    };
    if (status >= 500) console.error('api.request.error', JSON.stringify(entry));
    else console.warn('api.request.error', JSON.stringify(entry));
};

/**
 * Standardized tRPC error handler for Sentry.
 * Only captures unexpected/critical errors to reduce noise.
 */
export const handleTrpcError = ({
    error,
    ctx,
    path,
}: {
    error: TRPCError;
    ctx: unknown;
    path?: string;
}): void => {
    error.stack = error.stack?.replace('Mr: ', '');
    error.name = error.message;

    // Never let logging break error handling.
    try {
        logTrpcError({ error, ctx, path });
    } catch {
        // ignore
    }

    // Check if this is an invalid challenge error (expected, should not report)
    const isInvalidChallenge =
        error.code === 'UNAUTHORIZED' &&
        !(ctx as { user?: { isChallengeValid?: boolean } })?.user?.isChallengeValid;

    // Only capture unexpected/critical errors
    // Filter out expected errors (see IGNORED_ERROR_CODES) and invalid challenge attempts
    if (shouldReportError(error.code) && !isInvalidChallenge) {
        Sentry.captureException(error, {
            extra: { ctx, path },
            level: error.code === 'INTERNAL_SERVER_ERROR' ? 'error' : 'warning',
        });
    }

    Sentry.getActiveTransaction()?.setHttpStatus(TRPC_ERROR_CODE_HTTP_STATUS[error.code]);
};

/**
 * Sentry beforeSend hook to filter out expected/non-critical errors.
 * This provides a second layer of filtering at the Sentry SDK level.
 */
export const sentryBeforeSend: NonNullable<Sentry.AWSLambda.NodeOptions['beforeSend']> = (
    event,
    hint
) => {
    const error = hint.originalException;

    if (error && typeof error === 'object' && 'code' in error) {
        const code = (error as { code: string }).code;

        if (IGNORED_ERROR_CODES.includes(code)) {
            return null;
        }
    }

    return event;
};

/**
 * Returns the appropriate traces sample rate based on environment.
 * Production: 10% sampling for meaningful data with reduced quota usage.
 * Staging/Dev: 1% sampling to minimize costs while still catching issues.
 */
export const getTracesSampleRate = (): number => {
    const env = environment.SENTRY_ENV;

    if (env === 'production') {
        return 0.1;
    }

    return 0.01;
};
