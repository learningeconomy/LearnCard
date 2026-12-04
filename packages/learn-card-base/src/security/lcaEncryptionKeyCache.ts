import type { LCAEncryptionKeyCache } from '@learncard/lca-api-plugin';
import { isPublicComputerMode } from '@learncard/sss-key-manager';
import type { QueryClient } from '@tanstack/react-query';

import {
    clearLcaEncryptionKey,
    clearMemoryLcaEncryptionKeys,
    getLcaEncryptionKey,
    getSecureStorageGeneration,
    setLcaEncryptionKey,
} from './webSecureStorage';
import { publishSecureStorageSignal, subscribeSecureStorageSignals } from './secureStorageSignals';

const listeners = new Set<() => void>();

/** Called when LCA API's key differed from the cached one: reads hashed with it are stale. */
export const subscribeLcaEncryptionKeyReplaced = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const runReplacedListeners = () => listeners.forEach(listener => listener());

/**
 * This tab's LCA API replaced the cached key: this tab's listeners read again, and so do the other
 * tabs', which may have hashed with the old key too. Their memory-only entries are dropped.
 */
export const notifyLcaEncryptionKeyReplaced = () => {
    runReplacedListeners();
    publishSecureStorageSignal('lca-key-replaced');
};

// Another tab replaced the key.
subscribeSecureStorageSignals(signal => {
    if (signal !== 'lca-key-replaced') return;
    clearMemoryLcaEncryptionKeys();
    runReplacedListeners();
});

/**
 * The LCA API plugin's key cache, kept encrypted in web secure storage (the WebView's IndexedDB
 * on iOS/Android too). In Shared Computer mode the key stays in memory only: it is never written to
 * IndexedDB, localStorage or sessionStorage, and sign-out (or another tab's sign-out) drops it.
 * Undefined without IndexedDB or WebCrypto, so the key comes from LCA API.
 */
export const getLcaEncryptionKeyCache = (): LCAEncryptionKeyCache | undefined => {
    if (
        !isPublicComputerMode() &&
        (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle)
    ) {
        return undefined;
    }

    // One cache per wallet session. The generation is the sign-out count (shared by every tab)
    // when the session started: once any tab signs out, this session's late LCA API answers must
    // not write the account's key back.
    const generation = getSecureStorageGeneration();
    // A lookup that fails (no IndexedDB) must not turn into an unhandled rejection here.
    generation.catch(() => undefined);

    return {
        get: async (url, didKey) => getLcaEncryptionKey(url, didKey, await generation),
        set: async (url, didKey, entry) =>
            setLcaEncryptionKey(url, didKey, entry, await generation),
        clear: async (url, didKey) => clearLcaEncryptionKey(url, didKey, await generation),
    };
};

/**
 * After LCA API replaced the cached key: any query may have read LearnCloud with hashes from the
 * old key (counts, lists, records by uri, checklists...), and there's no reliable list of them, so
 * all of them go again. In-flight fetches are cancelled first, because a query with no data yet
 * would otherwise keep its old-key request and show that answer. This only runs when the cached
 * key turns out to be wrong.
 */
export const refetchAfterLcaEncryptionKeyReplaced = async (queryClient: QueryClient) => {
    await queryClient.cancelQueries();
    await queryClient.invalidateQueries();
};
