import type { LCAEncryptionKeyCache } from '@learncard/lca-api-plugin';
import type { QueryClient } from '@tanstack/react-query';

import {
    clearLcaEncryptionKey,
    getLcaEncryptionKey,
    getSecureStorageGeneration,
    setLcaEncryptionKey,
} from './webSecureStorage';

const listeners = new Set<() => void>();

/** Called when LCA API's key differed from the cached one: reads hashed with it are stale. */
export const subscribeLcaEncryptionKeyReplaced = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const notifyLcaEncryptionKeyReplaced = () => listeners.forEach(listener => listener());

/**
 * The LCA API plugin's key cache, kept encrypted in web secure storage (the WebView's IndexedDB
 * on iOS/Android too). Undefined without IndexedDB or WebCrypto, so the key comes from LCA API.
 */
export const getLcaEncryptionKeyCache = (): LCAEncryptionKeyCache | undefined => {
    if (typeof indexedDB === 'undefined' || !globalThis.crypto?.subtle) return undefined;
    // One cache per wallet session: once sign-out clears secure storage, this session's late
    // LCA API answers must not write the account's key back.
    const generation = getSecureStorageGeneration();
    const isCurrent = () => getSecureStorageGeneration() === generation;
    return {
        get: async (url, didKey) => (isCurrent() ? getLcaEncryptionKey(url, didKey) : null),
        set: (url, didKey, entry) => setLcaEncryptionKey(url, didKey, entry, generation),
        clear: async (url, didKey) => {
            if (isCurrent()) await clearLcaEncryptionKey(url, didKey);
        },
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
