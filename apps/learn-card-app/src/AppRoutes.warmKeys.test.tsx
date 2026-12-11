import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// Every ROUTE_PRELOAD entry must wait on the same prefetch key that warmRoute and the idle
// prefetch use for that path (ROUTE_WARM_KEYS), or the import races its own warm fetch.
const waited = vi.hoisted(() => ({ keys: [] as string[] }));

vi.mock('./helpers/prefetchChunk', () => ({
    prefetchChunk: async () => [],
    waitForPrefetch: async (key: string) => {
        waited.keys.push(key);
    },
}));
vi.mock('learn-card-base', () => ({
    useIsLoggedIn: () => true,
    lazyWithRetry: (load: () => Promise<{ default: React.ComponentType }>) =>
        Object.assign(React.lazy(load), { preload: async () => undefined }),
    ChunkBoundary: ({ children }: React.PropsWithChildren) => <>{children}</>,
    DIDAuthModal: () => null,
    VCClaimModalController: () => null,
    InAppMessageDeepLinkRoute: () => null,
    getInAppMessageEntryPath: (path: string) => path,
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('@sentry/react', () => ({
    withSentryReactRouterV6Routing: <T,>(component: T) => component,
}));
vi.mock('./config/environment', () => ({ environment: { DEV: false } }));
vi.mock('./pages/pathways/hooks/usePathwaysEnabled', () => ({ usePathwaysEnabled: () => false }));
vi.mock('./pages/dashboard/hooks/useDashboardAsHome', () => ({ useDashboardAsHome: () => false }));
vi.mock('./pages/dashboard/DashboardPageRoute', () => ({
    DashboardPageRoute: () => null,
    preloadDashboardPage: async () => undefined,
    warmDashboardPage: async () => undefined,
}));
vi.mock('./pages/login/LoginPage', () => ({ default: () => null }));
vi.mock('./pages/unsubscribe/UnsubscribePage', () => ({ default: () => null }));
vi.mock('./pages/loadingPage/LoadingPage', () => ({ LoadingPage2: () => null }));
vi.mock('./components/generic/GenericErrorBoundary', () => ({
    default: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock('./components/generic/DelayedFallback', () => ({ default: () => null }));
vi.mock('./components/generic/RouteTransitionLoader', () => ({ default: () => null }));
vi.mock('./helpers/dashboardPathMarks', () => ({
    FallbackMarker: ({ children }: React.PropsWithChildren) => <>{children}</>,
    markDashboardPath: () => undefined,
    useDashboardPathMark: () => undefined,
}));

import { ROUTE_PRELOAD } from './AppRoutes';
import { ROUTE_WARM_KEYS } from './buildPlugins/chunkPrefetchList';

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
