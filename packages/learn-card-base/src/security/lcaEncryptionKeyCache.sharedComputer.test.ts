// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL = 'https://lca.example/trpc';
const DID_KEY = 'did:key:z6MkAccount';
const ENTRY = { didWeb: 'did:web:network.example.com:users:alice', key: 'ab'.repeat(32) };
const MODE_KEY = 'lc-session-mode';

/** A fresh page load: its own copy of the modules (and so its own memory), over the same browser. */
const loadPage = async () => {
    vi.resetModules();
    const storage = await import('./webSecureStorage');
    const { getLcaEncryptionKeyCache } = await import('./lcaEncryptionKeyCache');
    return { storage, getLcaEncryptionKeyCache };
};

const databaseNames = async () => (await indexedDB.databases()).map(db => db.name);

/** Every string held in localStorage and sessionStorage, keys and values. */
const webStorageContents = () =>
    JSON.stringify([
        Object.entries(localStorage),
        Object.keys(localStorage),
        Object.entries(sessionStorage),
        Object.keys(sessionStorage),
    ]);

const enterSharedComputerMode = () => sessionStorage.setItem(MODE_KEY, 'public');

beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('crypto', webcrypto);
    localStorage.clear();
    sessionStorage.clear();
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('LCA key cache in Shared Computer mode', () => {
    it('keeps the key in memory: nothing reaches IndexedDB, localStorage or sessionStorage', async () => {
        enterSharedComputerMode();
        const open = vi.spyOn(indexedDB, 'open');
        const { getLcaEncryptionKeyCache } = await loadPage();
        const cache = getLcaEncryptionKeyCache()!;

        await cache.set(URL, DID_KEY, ENTRY);

        // It still works for this page...
        expect(await cache.get(URL, DID_KEY)).toEqual(ENTRY);
        // ...but no database was opened or created, and no web storage holds any of it.
        expect(open).not.toHaveBeenCalled();
        expect(await databaseNames()).toEqual([]);
        const stored = webStorageContents();
        expect(stored).not.toContain(ENTRY.key);
        expect(stored).not.toContain(ENTRY.didWeb);
        expect(stored).not.toContain(DID_KEY);
        expect(Object.keys(localStorage)).toEqual([]);
        expect(Object.keys(sessionStorage)).toEqual([MODE_KEY]);
    });

    it('is still available where IndexedDB and WebCrypto are not, because it never needs them', async () => {
        enterSharedComputerMode();
        vi.stubGlobal('indexedDB', undefined);
        vi.stubGlobal('crypto', {});
        const { getLcaEncryptionKeyCache } = await loadPage();
        const cache = getLcaEncryptionKeyCache();

        expect(cache).toBeDefined();
        await cache!.set(URL, DID_KEY, ENTRY);
        expect(await cache!.get(URL, DID_KEY)).toEqual(ENTRY);
    });

    it('leaves nothing behind when the tab closes without signing out', async () => {
        enterSharedComputerMode();
        const first = await loadPage();
        await first.getLcaEncryptionKeyCache()!.set(URL, DID_KEY, ENTRY);

        // The tab is gone: the next page load shares the browser, not the memory.
        const next = await loadPage();

        expect(await next.getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
        expect(await databaseNames()).toEqual([]);
        expect(webStorageContents()).not.toContain(ENTRY.key);
    });

    it('does not read a key an earlier private session saved on this device', async () => {
        const privatePage = await loadPage();
        await privatePage.getLcaEncryptionKeyCache()!.set(URL, DID_KEY, ENTRY);
        expect(await privatePage.getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toEqual(ENTRY);

        enterSharedComputerMode();
        const sharedPage = await loadPage();

        expect(await sharedPage.getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
    });

    it('clears the key from memory on sign-out', async () => {
        enterSharedComputerMode();
        const { getLcaEncryptionKeyCache, storage } = await loadPage();
        const cache = getLcaEncryptionKeyCache()!;
        await cache.set(URL, DID_KEY, ENTRY);
        await cache.set(URL, 'did:key:z6MkOther', ENTRY);

        await storage.clearAll();

        expect(await cache.get(URL, DID_KEY)).toBeNull();
        expect(await cache.get(URL, 'did:key:z6MkOther')).toBeNull();
        expect(await getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
    });

    it('drops a late answer that lands after sign-out', async () => {
        enterSharedComputerMode();
        const { getLcaEncryptionKeyCache, storage } = await loadPage();
        const cache = getLcaEncryptionKeyCache()!;

        await storage.clearAll();
        await cache.set(URL, DID_KEY, ENTRY);

        expect(await cache.get(URL, DID_KEY)).toBeNull();
        expect(await getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
        expect(await databaseNames()).not.toContain('lcb-secure-web');
    });

    it('clears one entry from memory', async () => {
        enterSharedComputerMode();
        const { getLcaEncryptionKeyCache } = await loadPage();
        const cache = getLcaEncryptionKeyCache()!;
        await cache.set(URL, DID_KEY, ENTRY);
        await cache.set(URL, 'did:key:z6MkOther', ENTRY);

        await cache.clear(URL, DID_KEY);

        expect(await cache.get(URL, DID_KEY)).toBeNull();
        expect(await cache.get(URL, 'did:key:z6MkOther')).toEqual(ENTRY);
    });

    it('still validates entries', async () => {
        enterSharedComputerMode();
        const { getLcaEncryptionKeyCache } = await loadPage();
        const cache = getLcaEncryptionKeyCache()!;

        await expect(cache.set(URL, DID_KEY, { ...ENTRY, key: 'abc' })).rejects.toThrow();
        expect(await cache.get(URL, DID_KEY)).toBeNull();
    });
});
