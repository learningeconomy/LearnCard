import cache from '@cache';
import { DidDocument } from '@learncard/types';

// Keep stale keys bounded even when explicit invalidation is unavailable.
const DID_DOC_TTL_SECS = 5 * 60;

/** Uses the persisted profile ID verbatim; re-normalizing stored escapes can change the ID. */
// Version the key so documents cached before key assembly became fail-closed
// cannot survive indefinitely under the sliding expiration policy.
export const getDidDocCacheKey = (profileId: string): string => `profile-did-doc-v2:${profileId}`;

export const getDidDocForProfile = async (profileId: string): Promise<DidDocument> => {
    const result = await cache.get(getDidDocCacheKey(profileId));

    return result && JSON.parse(result);
};

export const setDidDocForProfile = async (profileId: string, doc: DidDocument) => {
    return cache.set(getDidDocCacheKey(profileId), JSON.stringify(doc), DID_DOC_TTL_SECS);
};

export const deleteDidDocForProfile = async (profileId: string) => {
    return cache.delete([getDidDocCacheKey(profileId)]);
};

export const getDidDocCacheKeyForApp = (slug: string): string => `app-did-doc-v2:${slug}`;

export const getDidDocForApp = async (slug: string): Promise<DidDocument> => {
    const result = await cache.get(getDidDocCacheKeyForApp(slug));

    return result && JSON.parse(result);
};

export const setDidDocForApp = async (slug: string, doc: DidDocument) => {
    return cache.set(getDidDocCacheKeyForApp(slug), JSON.stringify(doc), DID_DOC_TTL_SECS);
};

export const getManagerDidDocCacheKey = (id: string): string => `manager-did-doc:${id}`;

export const getDidDocForProfileManager = async (id: string): Promise<DidDocument> => {
    const result = await cache.get(getManagerDidDocCacheKey(id), true);

    return result && JSON.parse(result);
};

export const setDidDocForProfileManager = async (id: string, doc: DidDocument) => {
    return cache.set(getManagerDidDocCacheKey(id), JSON.stringify(doc));
};

export const deleteDidDocForProfileManager = async (id: string) => {
    return cache.delete([getManagerDidDocCacheKey(id)]);
};
