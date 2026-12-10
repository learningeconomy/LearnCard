/**
 * Per-app Express rate limiters for OAuth authorization and MCP HTTP routes.
 *
 * A new MemoryStore is created for each app instance so tests (and multiple
 * listeners) do not share one process-wide counter. Limits are IP-based.
 */
import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';

export type OAuthHttpRateLimitOptions = {
    /** Window length in milliseconds. Defaults to 60s. */
    windowMs?: number;
    /** Max requests per IP per window. Defaults to 100. */
    limit?: number;
};

export const DEFAULT_OAUTH_HTTP_RATE_LIMIT = {
    windowMs: 60_000,
    limit: 100,
} as const;

export const createOAuthHttpRateLimiter = (
    options: OAuthHttpRateLimitOptions = {}
): RateLimitRequestHandler =>
    rateLimit({
        windowMs: options.windowMs ?? DEFAULT_OAUTH_HTTP_RATE_LIMIT.windowMs,
        limit: options.limit ?? DEFAULT_OAUTH_HTTP_RATE_LIMIT.limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: {
            error: 'temporarily_unavailable',
            error_description: 'Too many requests. Try again later.',
        },
    });
