// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateLearnCard, getTestCache } from '@learncard/core';
import { getLearnCloudPlugin } from '@learncard/learn-cloud-plugin';

vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: {
        get: { switchedDid: () => undefined },
        use: { switchedDid: () => undefined },
    },
    walletStore: { use: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) } },
}));

/** The only fake below the SDK is the LearnCloud transport (and identity "encryption"). */
const server = vi.hoisted(() => ({
    uris: new Set<string>(),
    respond: undefined as undefined | ((input: Record<string, unknown>) => unknown),
}));
vi.mock('@learncard/learn-cloud-client', () => ({
    getClient: () => ({
        utilities: { getDid: { query: async () => 'did:web:learncloud.example' } },
        index: {
            get: {
                query: async (input: Record<string, unknown>) => {
                    if (server.respond) return server.respond(input);
                    // Same matching a real server does: the query's hashed uri field.
                    const wanted =
                        (input.query as { fields?: { $in?: string[] } }).fields?.$in ?? [];
                    const records = [...server.uris]
                        .filter(uri => wanted.includes(`uri:${JSON.stringify(uri)}`))
                        .map(uri => ({ encryptedRecord: { id: `id-${uri}`, uri } }));
                    return { records, hasMore: false };
                },
            },
        },
    }),
}));

import { flushPendingHcpForget, beginHcpDeleteIntent } from './forgetHcpCredentials';
import { setHcpHeldCredentialsEnabled } from './hcpHeldCredentialsGate';
import { getPendingHcpForget, resetPendingHcpForgetForTests } from './pendingHcpForgetStore';

const DID = 'did:key:zProfile';
const URI = 'lc:cred:1';

/** A real LearnCard with the real LearnCloud plugin and the real core cache wrappers. */
const buildWallet = async (forget: (input: { uris: string[] }) => Promise<unknown>) => {
    const source = {
        id: { did: () => DID, keypair: () => ({ d: 'unused' }) },
        invoke: {
            hash: async (message: string) => message,
            createDagJwe: async (item: unknown) => item,
            decryptDagJwe: async (value: unknown) => value,
        },
    };
    const cloud = await getLearnCloudPlugin(
        source as never,
        'https://cloud.example',
        [],
        [],
        false
    );
    const sdk = await generateLearnCard({ plugins: [cloud, getTestCache()] } as never);
    Object.assign(sdk, {
        id: source.id,
        invoke: {
            ...sdk.invoke,
            ...source.invoke,
            getHcpClient: async () => ({ credentials: { forget: { mutate: forget } } }),
        },
    });
    return sdk as never as Parameters<typeof flushPendingHcpForget>[0] & {
        cache: {
            setIndex: (name: string, query: unknown, value: unknown) => Promise<unknown>;
            setIndexPage: (name: string, query: unknown, value: unknown) => Promise<unknown>;
        };
    };
};

setHcpHeldCredentialsEnabled(true);

beforeEach(() => {
    localStorage.clear();
    resetPendingHcpForgetForTests();
    server.uris = new Set([URI]);
    server.respond = undefined;
});

describe('confirming absence through the real SDK index', () => {
    it('withdraws after the delete commits even though an earlier read filled the page cache', async () => {
        const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
        const wallet = await buildWallet(forget);
        await beginHcpDeleteIntent(wallet, URI, [URI]);
        await flushPendingHcpForget(wallet, DID);
        expect(forget).not.toHaveBeenCalled();
        expect(getPendingHcpForget(DID)?.intents).toHaveLength(1);

        server.uris.delete(URI);
        await flushPendingHcpForget(wallet, DID);
        expect(forget).toHaveBeenCalledWith({ uris: [URI] });
    });

    it('is not fooled by a cached empty index when the remote still has the record', async () => {
        const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
        const wallet = await buildWallet(forget);
        await wallet.cache.setIndex('LearnCloud', { uri: URI }, []);
        await wallet.cache.setIndexPage(
            'LearnCloud',
            { uri: URI },
            { records: [], hasMore: false }
        );
        await beginHcpDeleteIntent(wallet, URI, [URI]);

        await flushPendingHcpForget(wallet, DID);

        expect(forget).not.toHaveBeenCalled();
        expect(getPendingHcpForget(DID)?.intents).toHaveLength(1);
        expect(getPendingHcpForget(DID)?.uris).toEqual([]);
    });

    it('is not held back by a cached positive when the remote delete already committed', async () => {
        const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
        const wallet = await buildWallet(forget);
        const stale = { id: `id-${URI}`, uri: URI };
        await wallet.cache.setIndex('LearnCloud', { uri: URI }, [stale]);
        await wallet.cache.setIndexPage(
            'LearnCloud',
            { uri: URI },
            { records: [stale], hasMore: false }
        );
        await beginHcpDeleteIntent(wallet, URI, [URI]);
        server.uris.delete(URI);

        await flushPendingHcpForget(wallet, DID);

        expect(forget).toHaveBeenCalledWith({ uris: [URI] });
    });

    it('finds the record on a later page', async () => {
        const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
        const wallet = await buildWallet(forget);
        server.respond = input =>
            input.cursor
                ? { records: [{ encryptedRecord: { id: 'r', uri: URI } }], hasMore: false }
                : { records: [], hasMore: true, cursor: 'page-2' };
        await beginHcpDeleteIntent(wallet, URI, [URI]);

        await flushPendingHcpForget(wallet, DID);

        expect(forget).not.toHaveBeenCalled();
        expect(getPendingHcpForget(DID)?.intents).toHaveLength(1);
    });

    it.each([
        ['the page read throws', () => Promise.reject(new Error('offline'))],
        [
            'a later page throws',
            (input: Record<string, unknown>) =>
                input.cursor
                    ? Promise.reject(new Error('page 2 failed'))
                    : { records: [], hasMore: true, cursor: 'page-2' },
        ],
        ['more pages are promised without a cursor', () => ({ records: [], hasMore: true })],
        ['the cursor repeats', () => ({ records: [], hasMore: true, cursor: 'same' })],
        ['the page has no records array', () => ({ hasMore: false })],
    ])('stays unknown and keeps the intent when %s', async (_label, respond) => {
        const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
        const wallet = await buildWallet(forget);
        server.respond = respond as never;
        server.uris.delete(URI); // the record really is gone, but we couldn't prove it
        await beginHcpDeleteIntent(wallet, URI, [URI]);

        await flushPendingHcpForget(wallet, DID);

        expect(forget).not.toHaveBeenCalled();
        expect(getPendingHcpForget(DID)?.intents).toHaveLength(1);
        expect(getPendingHcpForget(DID)?.uris).toEqual([]);
    });
});
