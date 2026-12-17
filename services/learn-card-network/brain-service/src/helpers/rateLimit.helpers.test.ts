import MemoryRedis from 'ioredis-mock';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const testCache = vi.hoisted(() => ({ incr: vi.fn(), node: {} }));
vi.mock('@cache', () => ({ default: testCache }));
const { incr } = testCache;

import { enforceRateLimitOnce, enforceRateLimits } from './rateLimit.helpers';

const window = (over: Partial<Parameters<typeof enforceRateLimits>[0][number]> = {}) => ({
    key: 'k',
    limit: 10,
    windowSeconds: 3600,
    description: 'max 10 per hour',
    ...over,
});

describe('enforceRateLimits', () => {
    beforeEach(() => incr.mockReset());

    it('permits a call at the limit and rejects the one past it', async () => {
        incr.mockResolvedValueOnce(10);
        await expect(enforceRateLimits([window()])).resolves.toBeUndefined();

        incr.mockResolvedValueOnce(11);
        await expect(enforceRateLimits([window()])).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
            message: 'Rate limit exceeded: max 10 per hour',
        });
    });

    it('passes the window length through as the key TTL', async () => {
        incr.mockResolvedValueOnce(1);
        await enforceRateLimits([window({ key: 'ip:1.2.3.4', windowSeconds: 60 })]);

        expect(incr).toHaveBeenCalledWith('ip:1.2.3.4', 60);
    });

    // Fails closed: an unreachable cache must not silently become "unlimited".
    it('rejects when the cache is unavailable rather than allowing the call', async () => {
        incr.mockResolvedValueOnce(undefined);

        await expect(enforceRateLimits([window()])).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
    });

    it('trips on whichever window is exhausted first', async () => {
        incr.mockResolvedValueOnce(1).mockResolvedValueOnce(99);

        await expect(
            enforceRateLimits([
                window({ key: 'broad', limit: 3000, description: 'broad' }),
                window({ key: 'narrow', limit: 10, description: 'narrow' }),
            ])
        ).rejects.toMatchObject({ message: 'Rate limit exceeded: narrow' });
    });

    // Stopping at the first breach keeps a tripped broad window from also
    // burning down the narrower per-email budget.
    it('does not consume later windows once an earlier one trips', async () => {
        incr.mockResolvedValueOnce(3001);

        await expect(
            enforceRateLimits([
                window({ key: 'broad', limit: 3000, description: 'broad' }),
                window({ key: 'narrow', limit: 10, description: 'narrow' }),
            ])
        ).rejects.toMatchObject({ message: 'Rate limit exceeded: broad' });

        expect(incr).toHaveBeenCalledTimes(1);
        expect(incr).toHaveBeenCalledWith('broad', 3600);
    });

    it('consumes every window when all are under budget', async () => {
        incr.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

        await enforceRateLimits([window({ key: 'a' }), window({ key: 'b' })]);

        expect(incr).toHaveBeenCalledTimes(2);
    });
});

describe('enforceRateLimitOnce', () => {
    it('debits concurrent retries once, then permits that request at the limit', async () => {
        const node = new MemoryRedis();
        testCache.node = node;
        const limit = window({ key: 'badge-emails:sender', limit: 2 });

        await Promise.all(
            Array.from({ length: 6 }, () => enforceRateLimitOnce(limit, 'same-proposal', 60))
        );
        expect(await node.get(limit.key)).toBe('1');

        await enforceRateLimitOnce(limit, 'second-proposal', 60);
        await expect(enforceRateLimitOnce(limit, 'same-proposal', 60)).resolves.toBeUndefined();
        await expect(enforceRateLimitOnce(limit, 'different-proposal', 60)).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(await node.get(limit.key)).toBe('2');
        expect(await node.exists(limit.key + ':admitted:different-proposal')).toBe(0);
    });

    it('fails closed when the admission debit cannot be confirmed', async () => {
        testCache.node = { eval: vi.fn().mockRejectedValue(new Error('disconnected')) };

        await expect(enforceRateLimitOnce(window(), 'proposal', 60)).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Rate limiting service unavailable',
        });
    });
});
