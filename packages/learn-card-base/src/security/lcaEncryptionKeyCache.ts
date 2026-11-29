import type { LCAEncryptionKeyCache } from '@learncard/lca-api-plugin';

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
