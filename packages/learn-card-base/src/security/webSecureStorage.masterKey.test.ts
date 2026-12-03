// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const URL = 'https://lca.example/trpc';
const DID_KEY = 'did:key:z6MkAccount';
const ENTRY = { didWeb: 'did:web:network.example.com:users:alice', key: 'ab'.repeat(32) };
const PRIVATE_KEY = 'cd'.repeat(32);

/** One tab: its own copy of the module, over the IndexedDB every tab shares. */
const openTab = async () => {
    vi.resetModules();
    return import('./webSecureStorage');
};

const countMasterKeys = () =>
    new Promise<number>((resolve, reject) => {
        const open = indexedDB.open('lcb-secure-web');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
            const count = open.result.transaction('keys', 'readonly').objectStore('keys').count();
            count.onsuccess = () => {
                open.result.close();
                resolve(count.result);
            };
        };
    });

beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('crypto', webcrypto);
    sessionStorage.clear();
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('first-time master key creation', () => {
    it('keeps the private key and the LCA key readable when both are first written together', async () => {
        const storage = await openTab();

        await Promise.all([
            storage.setPrivateKey(PRIVATE_KEY),
            storage.setLcaEncryptionKey(URL, DID_KEY, ENTRY),
        ]);

        expect(await storage.getPrivateKey()).toBe(PRIVATE_KEY);
        expect(await storage.getLcaEncryptionKey(URL, DID_KEY)).toEqual(ENTRY);
        expect(await countMasterKeys()).toBe(1);
    });

    it('does not let ten simultaneous first writes overwrite each other', async () => {
        // The reviewer's reproduction: 10 of 10 racing first writes left the private key unreadable.
        for (let round = 0; round < 10; round += 1) {
            vi.stubGlobal('indexedDB', new IDBFactory());
            const storage = await openTab();

            await Promise.all([
                storage.setPrivateKey(PRIVATE_KEY),
                storage.setLcaEncryptionKey(URL, DID_KEY, ENTRY),
                storage.setLcaEncryptionKey(URL, 'did:key:z6MkOther', ENTRY),
                storage.setLcaEncryptionKey('https://other.example/trpc', DID_KEY, ENTRY),
            ]);

            expect(await storage.getPrivateKey()).toBe(PRIVATE_KEY);
            expect(await storage.getLcaEncryptionKey(URL, DID_KEY)).toEqual(ENTRY);
            expect(await storage.getLcaEncryptionKey(URL, 'did:key:z6MkOther')).toEqual(ENTRY);
            expect(
                await storage.getLcaEncryptionKey('https://other.example/trpc', DID_KEY)
            ).toEqual(ENTRY);
            expect(await countMasterKeys()).toBe(1);
        }
    });

    it('agrees on one master key across two tabs creating it at the same time', async () => {
        const tabA = await openTab();
        const tabB = await openTab();

        await Promise.all([
            tabA.setPrivateKey(PRIVATE_KEY),
            tabB.setLcaEncryptionKey(URL, DID_KEY, ENTRY),
        ]);

        // Each tab can read what the other wrote, so they ended up with the same key.
        expect(await tabB.getPrivateKey()).toBe(PRIVATE_KEY);
        expect(await tabA.getLcaEncryptionKey(URL, DID_KEY)).toEqual(ENTRY);
        expect(await countMasterKeys()).toBe(1);
    });

    it('adopts the stored key when its own candidate loses the race', async () => {
        const tabA = await openTab();
        const tabB = await openTab();

        // Tab B reads "no key yet" and generates a candidate, then tab A stores its key first.
        const realGenerateKey = webcrypto.subtle.generateKey.bind(webcrypto.subtle);
        const generateKey = vi.spyOn(webcrypto.subtle, 'generateKey');
        let releaseB: () => void = () => undefined;
        const bMayStore = new Promise<void>(resolve => (releaseB = resolve));
        generateKey.mockImplementationOnce(async (...args: Parameters<typeof realGenerateKey>) => {
            await bMayStore;
            return realGenerateKey(...args);
        });

        const bWrite = tabB.setLcaEncryptionKey(URL, DID_KEY, ENTRY);
        await vi.waitFor(() => expect(generateKey).toHaveBeenCalledTimes(1));

        await tabA.setPrivateKey(PRIVATE_KEY);
        releaseB();
        await bWrite;

        expect(await tabA.getPrivateKey()).toBe(PRIVATE_KEY);
        expect(await tabA.getLcaEncryptionKey(URL, DID_KEY)).toEqual(ENTRY);
        expect(await countMasterKeys()).toBe(1);
    });
});
