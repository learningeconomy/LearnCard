import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// Every ROUTE_PRELOAD entry must wait on the same prefetch key that warmRoute and the idle
// prefetch use for that path (ROUTE_WARM_KEYS), or the import races its own warm fetch.
const waited = vi.hoisted(() => ({ keys: [] as string[] }));

vi.mock('../helpers/prefetchChunk', () => ({
    prefetchChunk: async () => [],
    waitForPrefetch: async (key: string) => {
        waited.keys.push(key);
    },
}));
// pages.ts builds lazy pages with lazyWithRetry from this subpath; stub preload so the
// test checks the warm key, not how long the real page module takes to load.
vi.mock('learn-card-base/helpers/lazyWithRetry', () => ({
    lazyWithRetry: (load: () => Promise<{ default: React.ComponentType }>) =>
        Object.assign(React.lazy(load), { preload: async () => undefined }),
}));
vi.mock('../pages/dashboard/DashboardPageRoute', () => ({
    DashboardPageRoute: () => null,
    preloadDashboardPage: async () => undefined,
    warmDashboardPage: async () => undefined,
}));

import { ROUTE_PRELOAD } from './routePreload';
import { ROUTE_WARM_KEYS } from '../buildPlugins/chunkPrefetchList';

describe('ROUTE_PRELOAD warm keys', () => {
    it('preloads exactly the paths ROUTE_WARM_KEYS warms', () => {
        expect(Object.keys(ROUTE_PRELOAD).sort()).toEqual(Object.keys(ROUTE_WARM_KEYS).sort());
    });

    it.each(Object.keys(ROUTE_WARM_KEYS))('%s waits on its ROUTE_WARM_KEYS chunk', async path => {
        waited.keys.length = 0;
        await ROUTE_PRELOAD[path]?.();
        expect(waited.keys).toEqual([ROUTE_WARM_KEYS[path]]);
    });
});
