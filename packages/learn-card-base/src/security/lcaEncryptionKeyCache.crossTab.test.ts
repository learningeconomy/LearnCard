// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL = 'https://lca.example/trpc';
const DID_KEY = 'did:key:z6MkAccount';
const ENTRY = { didWeb: 'did:web:network.example.com:users:alice', key: 'ab'.repeat(32) };
const MODE_KEY = 'lc-session-mode';
const SIGNAL_KEY = 'lcb-secure-web:signal';

/** One tab: its own copy of the modules, over the IndexedDB (and BroadcastChannel) all tabs share. */
const openTab = async () => {
    vi.resetModules();
    const storage = await import('./webSecureStorage');
    const cacheModule = await import('./lcaEncryptionKeyCache');
    return { storage, ...cacheModule };
};

const databaseNames = async () => (await indexedDB.databases()).map(db => db.name);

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

describe('sign-out across tabs', () => {
    it('drops a late LCA API answer in a second tab after the first tab signed out', async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        // Tab B's session started, and its LCA API answer is still in flight.
        const cacheB = tabB.getLcaEncryptionKeyCache()!;
        await cacheB.get(URL, DID_KEY);

        await tabA.storage.clearAll();
        await cacheB.set(URL, DID_KEY, ENTRY);

        // The reviewer's reproduction: this used to leave a readable entry and a new database.
        expect(await databaseNames()).not.toContain('lcb-secure-web');
        expect(await tabB.getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
        expect(await cacheB.get(URL, DID_KEY)).toBeNull();
    });

    it('wipes what the other tab already saved, and lets a new session save again', async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const cacheB = tabB.getLcaEncryptionKeyCache()!;
        await cacheB.set(URL, DID_KEY, ENTRY);

        await tabA.storage.clearAll();

        expect(await cacheB.get(URL, DID_KEY)).toBeNull();

        // Signing back in starts a new session, which is current again.
        const signedBackIn = (await openTab()).getLcaEncryptionKeyCache()!;
        await signedBackIn.set(URL, DID_KEY, ENTRY);
        expect(await signedBackIn.get(URL, DID_KEY)).toEqual(ENTRY);
    });

    it('keeps the generation across page loads, so a session from before sign-out stays dropped', async () => {
        const tabA = await openTab();
        const staleSession = (await openTab()).getLcaEncryptionKeyCache()!;
        await staleSession.get(URL, DID_KEY);

        await tabA.storage.clearAll();
        await tabA.storage.clearAll();
        // A page load after sign-out must not make the old session look current again.
        await openTab();
        await staleSession.set(URL, DID_KEY, ENTRY);

        expect(await databaseNames()).not.toContain('lcb-secure-web');
    });

    it('serializes a write and a sign-out through the same Web Lock', async () => {
        const held: string[] = [];
        let queue: Promise<unknown> = Promise.resolve();
        vi.stubGlobal('navigator', {
            locks: {
                request: (name: string, callback: () => Promise<unknown>) => {
                    held.push(name);
                    const run = queue.then(callback);
                    queue = run.catch(() => undefined);
                    return run;
                },
            },
        });
        const tabA = await openTab();
        const tabB = await openTab();
        const cacheB = tabB.getLcaEncryptionKeyCache()!;
        await cacheB.get(URL, DID_KEY);

        // Both start together, write first: the write finishes, then sign-out wipes it.
        await Promise.all([cacheB.set(URL, DID_KEY, ENTRY), tabA.storage.clearAll()]);

        expect(held).toEqual(['lcb-secure-web', 'lcb-secure-web']);
        expect(await cacheB.get(URL, DID_KEY)).toBeNull();
        expect(await databaseNames()).not.toContain('lcb-secure-web');
    });

    it("clears the other tab's memory-only key in Shared Computer mode, and drops its late write", async () => {
        sessionStorage.setItem(MODE_KEY, 'public');
        const tabA = await openTab();
        const tabB = await openTab();
        const cacheB = tabB.getLcaEncryptionKeyCache()!;
        const lateB = tabB.getLcaEncryptionKeyCache()!;
        await cacheB.set(URL, DID_KEY, ENTRY);

        await tabA.storage.clearAll();

        // The 'cleared' signal arrives from the BroadcastChannel a moment later.
        await vi.waitFor(async () => expect(await cacheB.get(URL, DID_KEY)).toBeNull());
        await lateB.set(URL, DID_KEY, ENTRY);
        expect(await lateB.get(URL, DID_KEY)).toBeNull();
        expect(await tabB.getLcaEncryptionKeyCache()!.get(URL, DID_KEY)).toBeNull();
    });
});

describe('key replacement across tabs', () => {
    it('tells the other tab to read again and drops its memory-only key', async () => {
        sessionStorage.setItem(MODE_KEY, 'public');
        const tabA = await openTab();
        const tabB = await openTab();
        const listenerA = vi.fn();
        const listenerB = vi.fn();
        tabA.subscribeLcaEncryptionKeyReplaced(listenerA);
        tabB.subscribeLcaEncryptionKeyReplaced(listenerB);
        const cacheB = tabB.getLcaEncryptionKeyCache()!;
        await cacheB.set(URL, DID_KEY, ENTRY);

        tabA.notifyLcaEncryptionKeyReplaced();

        expect(listenerA).toHaveBeenCalledTimes(1);
        await vi.waitFor(() => expect(listenerB).toHaveBeenCalledTimes(1));
        expect(await cacheB.get(URL, DID_KEY)).toBeNull();
        // It is a one-way signal: tab A is not told again, and tab B doesn't echo it back.
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(listenerA).toHaveBeenCalledTimes(1);
        expect(listenerB).toHaveBeenCalledTimes(1);
    });

    it('does not tell the other tab about a signal it never sent', async () => {
        const tabA = await openTab();
        const tabB = await openTab();
        const listenerB = vi.fn();
        tabB.subscribeLcaEncryptionKeyReplaced(listenerB);

        // Sign-out is not a key replacement.
        await tabA.storage.clearAll();
        await new Promise(resolve => setTimeout(resolve, 20));

        expect(listenerB).not.toHaveBeenCalled();
    });

    describe('without BroadcastChannel', () => {
        beforeEach(() => vi.stubGlobal('BroadcastChannel', undefined));

        it('falls back to a storage event, without leaving anything in localStorage', async () => {
            const tabA = await openTab();
            const tabB = await openTab();
            const listenerB = vi.fn();
            tabB.subscribeLcaEncryptionKeyReplaced(listenerB);
            const setItem = vi.spyOn(Storage.prototype, 'setItem');

            tabA.notifyLcaEncryptionKeyReplaced();

            const [, sent] = setItem.mock.calls.find(([key]) => key === SIGNAL_KEY)!;
            expect(sent).not.toContain(DID_KEY);
            expect(sent).not.toContain(ENTRY.key);
            expect(localStorage.getItem(SIGNAL_KEY)).toBeNull();

            // The browser delivers it to the other tabs (not the writer).
            window.dispatchEvent(new StorageEvent('storage', { key: SIGNAL_KEY, newValue: sent }));
            expect(listenerB).toHaveBeenCalledTimes(1);
            // Removing the key fires another event with no value, which means nothing.
            window.dispatchEvent(new StorageEvent('storage', { key: SIGNAL_KEY, newValue: null }));
            window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: sent }));
            expect(listenerB).toHaveBeenCalledTimes(1);
        });

        it("carries sign-out to the other tab's memory too", async () => {
            sessionStorage.setItem(MODE_KEY, 'public');
            const tabB = await openTab();
            const cacheB = tabB.getLcaEncryptionKeyCache()!;
            await cacheB.set(URL, DID_KEY, ENTRY);

            window.dispatchEvent(
                new StorageEvent('storage', {
                    key: SIGNAL_KEY,
                    newValue: JSON.stringify({ signal: 'cleared', nonce: 1 }),
                })
            );

            expect(await cacheB.get(URL, DID_KEY)).toBeNull();
        });

        it('never writes to localStorage in Shared Computer mode', async () => {
            sessionStorage.setItem(MODE_KEY, 'public');
            const tabA = await openTab();
            const setItem = vi.spyOn(Storage.prototype, 'setItem');

            tabA.notifyLcaEncryptionKeyReplaced();
            await tabA.storage.clearAll();

            expect(setItem.mock.calls.filter(([key]) => key === SIGNAL_KEY)).toEqual([]);
            expect(Object.keys(localStorage)).toEqual([]);
        });
    });
});
