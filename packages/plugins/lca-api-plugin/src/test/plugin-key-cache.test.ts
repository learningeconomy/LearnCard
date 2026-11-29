import { webcrypto } from 'node:crypto';
import { vi } from 'vitest';
import { getClient } from '@learncard/lca-api-client';

import { getLCAPlugin } from '../plugin';
import type { LCAEncryptionKeyCache, LCAEncryptionKeyCacheEntry } from '../types';

vi.mock('@learncard/lca-api-client', () => ({ getClient: vi.fn() }));

const mockedGetClient = vi.mocked(getClient);

const URL = 'https://lca.example/trpc';
const DID_KEY = 'did:key:z6MkAccount';
const DID_WEB = 'did:web:network.example.com:users:alice';
const CACHED_KEY = 'aa'.repeat(32);
const LCA_KEY = 'bb'.repeat(32);

const deferred = <T>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => {
        resolve = r;
    });
    return { promise, resolve };
};

/** Reports did:key until getProfile resolves, then did:web, like the LCN plugin. */
const makeWallet = ({ startDid = DID_KEY, profileDid = DID_WEB } = {}) => {
    let did = startDid;
    const profile = deferred<{ profileId: string }>();
    const keyAgreement = [{ id: '#k', type: 'X25519', publicKeyBase58: 'same' }];
    const wallet = {
        id: { did: () => did, keypair: () => ({ kty: 'OKP', crv: 'Ed25519', x: 'x', d: 'seed' }) },
        invoke: {
            getProfile: vi.fn(async () => {
                const value = await profile.promise;
                did = profileDid;
                return value;
            }),
            keyToDid: vi.fn(() => DID_KEY),
            // The JWK's private part stands in for the key, so hashes show which key was used.
            generateEd25519KeyFromBytes: vi.fn((bytes: Uint8Array) => ({
                kty: 'OKP',
                crv: 'Ed25519',
                x: 'x',
                d: Buffer.from(bytes).toString('hex'),
            })),
            resolveDid: vi.fn().mockResolvedValue({ keyAgreement }),
            addDidMetadata: vi.fn(),
            decryptDagJwe: vi.fn(async (_jwe: unknown, jwks: Array<{ d: string }>) => jwks[0]?.d),
            crypto: () => webcrypto,
        },
    };
    return {
        wallet,
        loadProfile: () => profile.resolve({ profileId: 'alice' }),
        setDid: (next: string) => {
            did = next;
        },
    };
};

const mockLca = (key = LCA_KEY) => {
    const getEncryptionKey = vi.fn().mockResolvedValue(key);
    mockedGetClient.mockImplementation(
        async () => ({ utilities: { getEncryptionKey: { query: getEncryptionKey } } }) as never
    );
    return getEncryptionKey;
};

const makeCache = (entries: Record<string, LCAEncryptionKeyCacheEntry> = {}) => {
    const store = new Map(Object.entries(entries));
    const cache: LCAEncryptionKeyCache = {
        get: vi.fn(async (url, didKey) => store.get(`${url}|${didKey}`) ?? null),
        set: vi.fn(async (url, didKey, entry) => {
            store.set(`${url}|${didKey}`, entry);
        }),
        clear: vi.fn(async (url, didKey) => {
            store.delete(`${url}|${didKey}`);
        }),
    };
    return { cache, store };
};

const decryptsWith = (plugin: Awaited<ReturnType<typeof getLCAPlugin>>, wallet: unknown) =>
    plugin.methods.decryptDagJwe(wallet as never, {} as never);

/** Settles within a few ticks, or reports 'pending'. */
const settle = <T>(promise: Promise<T>) =>
    Promise.race([promise, new Promise(r => setTimeout(() => r('pending'), 20))]);

describe('getLCAPlugin encryption key cache', () => {
    beforeEach(() => mockedGetClient.mockReset());

    it('uses a cached key without waiting on LCA API', async () => {
        const getEncryptionKey = mockLca();
        const { wallet } = makeWallet();
        const { cache } = makeCache({
            [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
        });

        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        // The profile never loads in this test, so LCA API never answers.
        expect(await settle(decryptsWith(plugin, wallet))).toBe(CACHED_KEY);
        expect(typeof (await settle(plugin.methods.hash(wallet as never, 'a:1')))).toBe('string');
        expect(getEncryptionKey).not.toHaveBeenCalled();
        expect(cache.get).toHaveBeenCalledWith(URL, DID_KEY);
    });

    it.each([
        [
            'another did:key',
            { [`${URL}|did:key:z6MkSomeoneElse`]: { didWeb: DID_WEB, key: CACHED_KEY } },
        ],
        [
            'another LCA API URL',
            { [`https://other.example/trpc|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY } },
        ],
    ])('ignores an entry for %s and waits on LCA API', async (_label, entries) => {
        const getEncryptionKey = mockLca();
        const { wallet, loadProfile } = makeWallet();
        const { cache } = makeCache(entries);
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        const decrypted = decryptsWith(plugin, wallet);
        expect(await settle(decrypted)).toBe('pending');
        loadProfile();
        expect(await decrypted).toBe(LCA_KEY);
        expect(getEncryptionKey).toHaveBeenCalledOnce();
    });

    it("ignores an entry for a different did:web than the wallet's", async () => {
        mockLca();
        const { wallet } = makeWallet({ startDid: 'did:web:network.example.com:users:bob' });
        const { cache } = makeCache({
            [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
        });
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        expect(await settle(decryptsWith(plugin, wallet))).toBe('pending');
    });

    it('replaces a cached key LCA API disagrees with and reports it', async () => {
        mockLca(LCA_KEY);
        const { wallet, loadProfile } = makeWallet();
        const { cache, store } = makeCache({
            [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
        });
        const onEncryptionKeyReplaced = vi.fn();
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
            onEncryptionKeyReplaced,
        });
        expect(await decryptsWith(plugin, wallet)).toBe(CACHED_KEY);

        loadProfile();
        await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);

        expect(store.get(`${URL}|${DID_KEY}`)).toEqual({ didWeb: DID_WEB, key: LCA_KEY });
        expect(onEncryptionKeyReplaced).toHaveBeenCalledOnce();
        expect(await decryptsWith(plugin, wallet)).toBe(LCA_KEY);
    });

    it('leaves a matching cached key alone', async () => {
        mockLca(CACHED_KEY);
        const { wallet, loadProfile } = makeWallet();
        const { cache } = makeCache({
            [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
        });
        const onEncryptionKeyReplaced = vi.fn();
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
            onEncryptionKeyReplaced,
        });

        loadProfile();
        await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);

        expect(cache.set).not.toHaveBeenCalled();
        expect(onEncryptionKeyReplaced).not.toHaveBeenCalled();
    });

    it('caches the did:web key after the first verified fetch', async () => {
        mockLca();
        const { wallet, loadProfile } = makeWallet();
        const { cache, store } = makeCache();
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        loadProfile();
        await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);

        expect(store.get(`${URL}|${DID_KEY}`)).toEqual({ didWeb: DID_WEB, key: LCA_KEY });
    });

    it("does not let a managed profile's wallet overwrite the account's entry", async () => {
        const getEncryptionKey = mockLca(LCA_KEY);
        const child = 'did:web:network.example.com:users:child';
        const { wallet, loadProfile } = makeWallet({ startDid: child, profileDid: child });
        const entry = { didWeb: DID_WEB, key: CACHED_KEY };
        const { cache, store } = makeCache({ [`${URL}|${DID_KEY}`]: entry });
        const onEncryptionKeyReplaced = vi.fn();
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
            onEncryptionKeyReplaced,
        });

        loadProfile();
        await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);

        expect(getEncryptionKey).toHaveBeenCalledOnce();
        expect(store.get(`${URL}|${DID_KEY}`)).toEqual(entry);
        expect(cache.set).not.toHaveBeenCalled();
        expect(cache.clear).not.toHaveBeenCalled();
        expect(onEncryptionKeyReplaced).not.toHaveBeenCalled();
    });

    it('caches the key when the profile flips the DID during the cache read', async () => {
        mockLca();
        const { wallet, loadProfile, setDid } = makeWallet();
        const { cache, store } = makeCache();
        // The network plugin's own profile lookup lands while the cache read is pending.
        cache.get = vi.fn(async () => {
            setDid(DID_WEB);
            return null;
        });
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        loadProfile();
        await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);

        expect(store.get(`${URL}|${DID_KEY}`)).toEqual({ didWeb: DID_WEB, key: LCA_KEY });
    });

    it('rejects writes while LCA API has not confirmed the cached key, and retries', async () => {
        const getEncryptionKey = mockLca(CACHED_KEY);
        // Down for the check at startup and for the write's retry, then back.
        getEncryptionKey
            .mockRejectedValueOnce(new Error('LCA API is down'))
            .mockRejectedValueOnce(new Error('LCA API is down'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { wallet, loadProfile } = makeWallet();
            const { cache } = makeCache({
                [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
            });
            const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
                encryptionKeyCache: cache,
            });

            loadProfile();
            await expect(
                plugin.methods.awaitVerifiedEncryptionKey(wallet as never)
            ).rejects.toThrow('LCA API is down');
            // Reads keep working with the cached key.
            expect(await decryptsWith(plugin, wallet)).toBe(CACHED_KEY);

            await expect(
                plugin.methods.awaitVerifiedEncryptionKey(wallet as never)
            ).resolves.toBeUndefined();
            expect(getEncryptionKey).toHaveBeenCalledTimes(3);
        } finally {
            warn.mockRestore();
        }
    });

    it('lets writes through after a failed check when nothing was cached', async () => {
        const getEncryptionKey = mockLca();
        getEncryptionKey.mockRejectedValue(new Error('LCA API is down'));
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { wallet, loadProfile } = makeWallet();
            const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
                encryptionKeyCache: makeCache().cache,
            });

            loadProfile();
            await expect(
                plugin.methods.awaitVerifiedEncryptionKey(wallet as never)
            ).resolves.toBeUndefined();
        } finally {
            warn.mockRestore();
        }
    });

    it('holds writes until LCA API has checked the cached key', async () => {
        mockLca();
        const { wallet, loadProfile } = makeWallet();
        const { cache } = makeCache({
            [`${URL}|${DID_KEY}`]: { didWeb: DID_WEB, key: CACHED_KEY },
        });
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
            encryptionKeyCache: cache,
        });

        const verified = plugin.methods.awaitVerifiedEncryptionKey(wallet as never);
        expect(await settle(verified)).toBe('pending');
        loadProfile();
        await expect(verified).resolves.toBeUndefined();
    });

    it('falls back to LCA API when the cache storage fails', async () => {
        const getEncryptionKey = mockLca();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const { wallet, loadProfile } = makeWallet();
            const cache: LCAEncryptionKeyCache = {
                get: vi.fn().mockRejectedValue(new Error('CryptoKey not storable')),
                set: vi.fn().mockRejectedValue(new Error('CryptoKey not storable')),
                clear: vi.fn(),
            };
            const plugin = await getLCAPlugin(wallet as never, URL, true, undefined, {
                encryptionKeyCache: cache,
            });

            const decrypted = decryptsWith(plugin, wallet);
            loadProfile();
            expect(await decrypted).toBe(LCA_KEY);
            await plugin.methods.awaitVerifiedEncryptionKey(wallet as never);
            expect(getEncryptionKey).toHaveBeenCalledOnce();
        } finally {
            warn.mockRestore();
        }
    });
});
