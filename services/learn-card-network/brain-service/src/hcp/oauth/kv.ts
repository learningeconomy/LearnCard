import type Redis from 'ioredis';

/**
 * The short-lived shared state the HCP OAuth AS keeps (LC-2464): pending authorization
 * requests, authorization codes, the CIMD cache and the refresh grace window. Redis in
 * production, so every Lambda instance sees the same state; memory for unit tests.
 */
export type HcpOAuthKv = {
    set(key: string, value: string, ttlSeconds: number): Promise<void>;
    /** SET NX: true when this call stored the value, false when the key existed. */
    setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
    get(key: string): Promise<string | null>;
    /** Atomic get-and-delete, so a one-time value is used at most once. */
    take(key: string): Promise<string | null>;
    delete(key: string): Promise<void>;
};

export const createMemoryKv = (now: () => number = Date.now): HcpOAuthKv => {
    const entries = new Map<string, { value: string; expiresAt: number }>();
    const live = (key: string) => {
        const entry = entries.get(key);
        if (!entry) return null;
        if (entry.expiresAt <= now()) {
            entries.delete(key);
            return null;
        }
        return entry;
    };
    return {
        async set(key, value, ttlSeconds) {
            entries.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
        },
        async setIfAbsent(key, value, ttlSeconds) {
            if (live(key)) return false;
            entries.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
            return true;
        },
        async get(key) {
            return live(key)?.value ?? null;
        },
        async take(key) {
            const entry = live(key);
            entries.delete(key);
            return entry?.value ?? null;
        },
        async delete(key) {
            entries.delete(key);
        },
    };
};

/** The ioredis calls the Redis adapter makes. */
export type RedisLike = Pick<Redis, 'set' | 'get' | 'getdel' | 'del'>;

/**
 * Redis-backed KV. Unlike the brain's general cache helpers, errors propagate: a lost
 * write must fail the OAuth request, not silently drop a pending authorization.
 */
export const createRedisKv = (redis: RedisLike, prefix = 'hcp-oauth:'): HcpOAuthKv => ({
    async set(key, value, ttlSeconds) {
        await redis.set(prefix + key, value, 'EX', Math.max(1, Math.ceil(ttlSeconds)));
    },
    async setIfAbsent(key, value, ttlSeconds) {
        const result = await redis.set(
            prefix + key,
            value,
            'EX',
            Math.max(1, Math.ceil(ttlSeconds)),
            'NX'
        );
        return result === 'OK';
    },
    async get(key) {
        return redis.get(prefix + key);
    },
    async take(key) {
        return redis.getdel(prefix + key);
    },
    async delete(key) {
        await redis.del(prefix + key);
    },
});
