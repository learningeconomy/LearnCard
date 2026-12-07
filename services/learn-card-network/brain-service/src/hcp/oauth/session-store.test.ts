import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Redis from 'ioredis';

import { createMemoryHcpV1Store } from '../v1/store/memory';
import { createMemoryKv, createRedisKv, type HcpOAuthKv } from './kv';
import { CODE_TTL_MS, createKvOAuthSessionStore } from './session-store';
import type { PendingAuthorization } from './types';

const pending = (requestId: string, createdAt = Date.now()): PendingAuthorization => ({
    requestId,
    clientId: 'c',
    redirectUri: 'http://127.0.0.1/cb',
    state: 's',
    codeChallenge: 'x',
    codeChallengeMethod: 'S256',
    scope: null,
    resource: 'https://auth.test/mcp',
    createdAt,
});

const behaves = (name: string, makeKv: () => HcpOAuthKv) =>
    describe(`KV session store (${name})`, () => {
        it('shares pending requests and codes across instances, each usable once', async () => {
            const kv = makeKv();
            const clients = createMemoryHcpV1Store();
            const a = createKvOAuthSessionStore(clients, kv);
            const b = createKvOAuthSessionStore(clients, kv); // another Lambda instance
            const id = `req-${Math.random()}`;
            await a.savePending(pending(id));
            expect(await b.getPending(id)).toMatchObject({ requestId: id });
            expect(await b.takePending(id)).toMatchObject({ requestId: id });
            expect(await a.takePending(id)).toBeNull();

            const code = `code-${Math.random()}`;
            await a.saveCode({
                code,
                clientId: 'c',
                redirectUri: 'http://127.0.0.1/cb',
                codeChallenge: 'x',
                codeChallengeMethod: 'S256',
                grantId: 'g',
                subjectDid: 'did:key:s',
                clientDid: 'did:key:c',
                scope: 'hcp:general_preferences:read',
                resource: 'https://auth.test/mcp',
                expiresAt: Date.now() + CODE_TTL_MS,
            });
            const [first, second] = await Promise.all([b.takeCode(code), a.takeCode(code)]);
            expect([first, second].filter(Boolean)).toHaveLength(1);
        });

        it('treats an expired pending request as gone', async () => {
            const store = createKvOAuthSessionStore(createMemoryHcpV1Store(), makeKv());
            const id = `old-${Math.random()}`;
            await store.savePending(pending(id, Date.now() - 16 * 60 * 1000));
            expect(await store.takePending(id)).toBeNull();
        });

        it('setIfAbsent stores once', async () => {
            const kv = makeKv();
            const key = `nx-${Math.random()}`;
            expect(await kv.setIfAbsent(key, 'a', 30)).toBe(true);
            expect(await kv.setIfAbsent(key, 'b', 30)).toBe(false);
            expect(await kv.get(key)).toBe('a');
            expect(await kv.take(key)).toBe('a');
            expect(await kv.get(key)).toBeNull();
        });
    });

behaves('memory', () => createMemoryKv());

// Real Redis when REDIS_HOST/REDIS_PORT are set (CI integration, local runs); else skipped.
const host = process.env.HCP_TEST_REDIS_HOST;
const port = Number(process.env.HCP_TEST_REDIS_PORT ?? 6379);
describe.skipIf(!host)('KV session store against real Redis', () => {
    let redis: Redis;
    beforeAll(() => {
        redis = new Redis({ host, port, lazyConnect: false });
    });
    afterAll(async () => {
        await redis.quit();
    });
    behaves('redis', () => createRedisKv(redis, `hcp-oauth-test:${Date.now()}:`));
});
