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

const getSafeDiagnosticContext = (
    ctx: unknown,
    path: string | undefined,
    registeredPaths: ReadonlySet<string>
): Record<string, string> => {
    const result: Record<string, string> = {};
    if (path && registeredPaths.has(path)) result.path = path;

    if (!ctx || typeof ctx !== 'object') return result;

    const context = ctx as {
        requestId?: unknown;
        user?: {
            isChallengeValid?: unknown;
            isHolderVerified?: unknown;
            profile?: { profileId?: unknown } | null;
        };
    };

    // requestId is populated by our adapter from API Gateway context, never a
    // caller-controlled header. Reject malformed values as a second boundary.
    if (
        typeof context.requestId === 'string' &&
        /^[A-Za-z0-9_=-]{8,128}$/.test(context.requestId)
    ) {
        result.requestId = context.requestId;
    }

    const profileId = context.user?.profile?.profileId;
    if (
        context.user?.isChallengeValid === true &&
        context.user?.isHolderVerified === true &&
        typeof profileId === 'string' &&
        /^[A-Za-z0-9_-]{1,100}$/.test(profileId)
    ) {
        result.profileId = profileId;
    }

    return result;
};

/**
 * Determines if an error should be reported to Sentry based on its code.
 */
export const shouldReportError = (errorCode: string): boolean => {
    return !IGNORED_ERROR_CODES.includes(errorCode);
};

/**
 * Standardized tRPC error handler for Sentry.
 * Only captures unexpected/critical errors to reduce noise.
 */
type TrpcErrorDetails = {
    error: TRPCError;
    ctx: unknown;
    path?: string;
};

const handleTrpcError = (
    { error, ctx, path }: TrpcErrorDetails,
    registeredPaths: ReadonlySet<string>
): void => {
    error.stack = error.stack?.replace('Mr: ', '');
    error.name = error.message;

    // Check if this is an invalid challenge error (expected, should not report)
    const isInvalidChallenge =
        error.code === 'UNAUTHORIZED' &&
        !(ctx as { user?: { isChallengeValid?: boolean } })?.user?.isChallengeValid;

    // Only capture unexpected/critical errors
    // Filter out expected errors (see IGNORED_ERROR_CODES) and invalid challenge attempts
    if (shouldReportError(error.code) && !isInvalidChallenge) {
        Sentry.captureException(error, {
            extra: getSafeDiagnosticContext(ctx, path, registeredPaths),
            level: error.code === 'INTERNAL_SERVER_ERROR' ? 'error' : 'warning',
        });
    }

    Sentry.getActiveTransaction()?.setHttpStatus(TRPC_ERROR_CODE_HTTP_STATUS[error.code]);
};

/**
 * Only log paths present in the server's router. Unknown paths may be supplied
 * by a caller and could contain arbitrary data.
 */
export const createTrpcErrorHandler = (
    registeredPaths: readonly string[]
): ((details: TrpcErrorDetails) => void) => {
    const safePaths = new Set(registeredPaths);
    return details => handleTrpcError(details, safePaths);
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
