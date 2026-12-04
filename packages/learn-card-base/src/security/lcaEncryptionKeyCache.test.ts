// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL = 'https://lca.example/trpc';
const DID_KEY = 'did:key:z6MkAccount';
const ENTRY = { didWeb: 'did:web:network.example.com:users:alice', key: 'ab'.repeat(32) };

const load = async () => {
    const storage = await import('./webSecureStorage');
    const { getLcaEncryptionKeyCache } = await import('./lcaEncryptionKeyCache');
    return { storage, getLcaEncryptionKeyCache };
};

/** Every record in the secrets store, as IndexedDB holds it. */
const readRawSecrets = () =>
    new Promise<Record<string, unknown>>((resolve, reject) => {
        const open = indexedDB.open('lcb-secure-web');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const store = open.result.transaction('secrets', 'readonly').objectStore('secrets');
            const keys = store.getAllKeys();
            const values = store.getAll();
            values.onsuccess = () => {
                resolve(
                    Object.fromEntries(keys.result.map((key, i) => [String(key), values.result[i]]))
                );
                open.result.close();
            };
        };
    });

beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('crypto', webcrypto);
});
afterEach(() => vi.unstubAllGlobals());

describe('LCA API key cache in web secure storage', () => {
    it('round-trips an entry by LCA API URL and did:key', async () => {
        const { getLcaEncryptionKeyCache } = await load();
        const cache = getLcaEncryptionKeyCache()!;

        await cache.set(URL, DID_KEY, ENTRY);

        expect(await cache.get(URL, DID_KEY)).toEqual(ENTRY);
        expect(await cache.get('https://other.example/trpc', DID_KEY)).toBeNull();
        expect(await cache.get(URL, 'did:key:z6MkSomeoneElse')).toBeNull();
    });

    it('stores only ciphertext', async () => {
        const { getLcaEncryptionKeyCache, storage } = await load();
        await getLcaEncryptionKeyCache()!.set(URL, DID_KEY, ENTRY);

        const raw = await readRawSecrets();
        const id = storage.getLcaEncryptionKeyId(URL, DID_KEY);
        expect(Object.keys(raw)).toEqual([id]);
        expect(raw[id]).toEqual({
            version: 2,
            iv: expect.any(String),
            cipher: expect.any(String),
            keyVersion: 1,
        });
        const serialized = JSON.stringify(raw);
        expect(serialized).not.toContain(ENTRY.key);
        expect(serialized).not.toContain(ENTRY.didWeb);
        expect(serialized).not.toContain(
            Buffer.from(ENTRY.key, 'hex').toString('base64').slice(0, 16)
        );
    });

    it('will not read an entry moved to another account', async () => {
        const { getLcaEncryptionKeyCache, storage } = await load();
        const cache = getLcaEncryptionKeyCache()!;
        await cache.set(URL, DID_KEY, ENTRY);
        const raw = await readRawSecrets();

        // Copy the ciphertext under another account's ID; AES-GCM AAD binds it to the first.
        const otherId = storage.getLcaEncryptionKeyId(URL, 'did:key:z6MkOther');
        await new Promise<void>((resolve, reject) => {
            const open = indexedDB.open('lcb-secure-web');
            open.onsuccess = () => {
                const t = open.result.transaction('secrets', 'readwrite');
                t.objectStore('secrets').put(
                    raw[storage.getLcaEncryptionKeyId(URL, DID_KEY)],
                    otherId
                );
                t.oncomplete = () => {
                    open.result.close();
                    resolve();
                };
                t.onerror = () => reject(t.error);
            };
        });

        await expect(cache.get(URL, 'did:key:z6MkOther')).resolves.toBeNull();
    });

    it('rejects entries that are not a did:web and a 32-byte hex key', async () => {
        const { getLcaEncryptionKeyCache } = await load();
        const cache = getLcaEncryptionKeyCache()!;

        await expect(
            cache.set(URL, DID_KEY, { didWeb: DID_KEY, key: ENTRY.key })
        ).rejects.toThrow();
        await expect(cache.set(URL, DID_KEY, { ...ENTRY, key: 'abc' })).rejects.toThrow();
        expect(await cache.get(URL, DID_KEY)).toBeNull();
    });

    it('clears one entry, and sign-out clears everything', async () => {
        const { getLcaEncryptionKeyCache, storage } = await load();
        const cache = getLcaEncryptionKeyCache()!;
        await cache.set(URL, DID_KEY, ENTRY);
        await cache.set(URL, 'did:key:z6MkOther', ENTRY);

        await cache.clear(URL, DID_KEY);
        expect(await cache.get(URL, DID_KEY)).toBeNull();
        expect(await cache.get(URL, 'did:key:z6MkOther')).toEqual(ENTRY);

        // AuthCoordinatorProvider's sign-out calls clearAll (clearWebSecureAll).
        await storage.clearAll();
        expect(await cache.get(URL, 'did:key:z6MkOther')).toBeNull();
    });

    it('drops a write that lands after sign-out cleared storage', async () => {
        const { getLcaEncryptionKeyCache, storage } = await load();
        const cache = getLcaEncryptionKeyCache()!;

        // LCA API answers this session's key check only after sign-out wiped secure storage.
        await storage.clearAll();
        await cache.set(URL, DID_KEY, ENTRY);

        const names = (await indexedDB.databases()).map(db => db.name);
        expect(names).not.toContain('lcb-secure-web');
        expect(await getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
    });

    it('is unavailable without IndexedDB or WebCrypto, so the key comes from LCA API', async () => {
        vi.stubGlobal('indexedDB', undefined);
        expect((await load()).getLcaEncryptionKeyCache()).toBeUndefined();

        vi.resetModules();
        vi.stubGlobal('indexedDB', new IDBFactory());
        vi.stubGlobal('crypto', {});
        expect((await load()).getLcaEncryptionKeyCache()).toBeUndefined();
    });
});
