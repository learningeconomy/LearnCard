import cache from '@cache';
import { isPqcPublishXWingKeysEnabled } from '@environment';
import { DidDocument } from '@learncard/types';

const getXWingCacheSuffix = (): string => (isPqcPublishXWingKeysEnabled() ? ':xwing' : '');

/** Uses the persisted profile ID verbatim; re-normalizing stored escapes can change the ID. */
export const getDidDocCacheKey = (profileId: string): string =>
    `did-doc:${profileId}${getXWingCacheSuffix()}`;

export const getDidDocForProfile = async (profileId: string): Promise<DidDocument> => {
    const result = await cache.get(getDidDocCacheKey(profileId), true);

    return result && JSON.parse(result);
};

export const setDidDocForProfile = async (profileId: string, doc: DidDocument) => {
    return cache.set(getDidDocCacheKey(profileId), JSON.stringify(doc));
};

export const deleteDidDocForProfile = async (profileId: string) => {
    return cache.delete([`did-doc:${profileId}`, `did-doc:${profileId}:xwing`]);
};

export const getDidDocCacheKeyForApp = (slug: string): string => `app-did-doc:${slug}`;

export const getDidDocForApp = async (slug: string): Promise<DidDocument> => {
    const result = await cache.get(getDidDocCacheKeyForApp(slug), true);

    return result && JSON.parse(result);
};

export const setDidDocForApp = async (slug: string, doc: DidDocument) => {
    return cache.set(getDidDocCacheKeyForApp(slug), JSON.stringify(doc));
};

export const getManagerDidDocCacheKey = (id: string): string =>
    `manager-did-doc:${id}${getXWingCacheSuffix()}`;

export const getDidDocForProfileManager = async (id: string): Promise<DidDocument> => {
    const result = await cache.get(getManagerDidDocCacheKey(id), true);

    return result && JSON.parse(result);
};

export const setDidDocForProfileManager = async (id: string, doc: DidDocument) => {
    return cache.set(getManagerDidDocCacheKey(id), JSON.stringify(doc));
};

export const deleteDidDocForProfileManager = async (id: string) => {
    return cache.delete([`manager-did-doc:${id}`, `manager-did-doc:${id}:xwing`]);
};
