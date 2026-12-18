/**
 * Fixed-window rate limiting built on the atomic `cache.incr(key, ttl)` counter
 * (Redis INCR + EXPIRE-on-first-write), mirroring the inline pattern already
 * used by the app-store notification routes.
 *
 * Fixed-window (not sliding/token-bucket) is deliberate: it's one round trip and
 * it's what the existing cache primitive gives us. The known tradeoff is that a
 * caller can burst up to 2x the limit across a window boundary. That's fine for
 * abuse damping; it is not a precise quota.
 */
import { TRPCError } from '@trpc/server';

import cache from '@cache';

export type RateLimitWindow = {
    /** Cache key for this window. Namespace it — keys share one Redis. */
    key: string;
    /** Max permitted increments within the window. */
    limit: number;
    /** Window length in seconds. */
    windowSeconds: number;
    /** Human-readable limit description, surfaced in the error message. */
    description: string;
};

/**
 * Consume the requested units against each window, in order, and throw once any is
 * exhausted.
 *
 * Fails CLOSED: if the cache is unavailable, `cache.incr` returns `undefined`
 * and we throw rather than silently letting unlimited traffic through. Callers
 * on a pre-auth path should therefore treat a throw as "degrade gracefully",
 * never as "fail the user's request" — see `resolveEmailLocale`.
 *
 * Note the windows are consumed in array order and we stop at the first
 * breach, so later windows aren't incremented once an earlier one trips. Put
 * the cheapest/broadest window first.
 */
export const enforceRateLimits = async (windows: RateLimitWindow[]): Promise<void> => {
    for (const { key, limit, windowSeconds, description } of windows) {
        const count = await cache.incr(key, windowSeconds);

        if (count === undefined) {
            throw new TRPCError({
                code: 'INTERNAL_SERVER_ERROR',
                message: 'Rate limiting service unavailable',
            });
        }

        if (count > limit) {
            throw new TRPCError({
                code: 'TOO_MANY_REQUESTS',
                message: `Rate limit exceeded: ${description}`,
            });
        }
    }
};

// Check the admission marker and debit the fixed window in one Redis operation. A
// lost response or concurrent confirmation can reuse the same admission safely.
const DEBIT_ONCE = `
if redis.call('EXISTS', KEYS[2]) == 1 then return 1 end
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
if count >= tonumber(ARGV[1]) then return 0 end
redis.call('INCR', KEYS[1])
if redis.call('TTL', KEYS[1]) < 0 then
    redis.call('EXPIRE', KEYS[1], ARGV[2])
end
redis.call('SET', KEYS[2], '1', 'EX', ARGV[3])
return 1
`;

export const enforceRateLimitOnce = async (
    { key, limit, windowSeconds, description }: RateLimitWindow,
    requestId: string,
    retrySeconds: number
): Promise<void> => {
    let allowed: unknown;
    try {
        allowed = await (cache.redis ?? cache.node).eval(
            DEBIT_ONCE,
            2,
            key,
            `${key}:admitted:${requestId}`,
            limit,
            windowSeconds,
            retrySeconds
        );
    } catch (cause) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Rate limiting service unavailable',
            cause,
        });
    }

    if (allowed === 0) {
        throw new TRPCError({
            code: 'TOO_MANY_REQUESTS',
            message: `Rate limit exceeded: ${description}`,
        });
    }
    if (allowed !== 1) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Rate limiting service unavailable',
        });
    }
};

export default enforceRateLimits;
