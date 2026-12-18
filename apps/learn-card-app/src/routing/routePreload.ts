import { PAGES, type PageKey } from './pages';
import { prefetchChunk, waitForPrefetch } from '../helpers/prefetchChunk';
import { ROUTE_WARM_KEYS, type PrefetchChunkKey } from '../buildPlugins/chunkPrefetchList';
import { warmDashboardPage } from '../pages/dashboard/DashboardPageRoute';

/** Paths gated behind the AI feature flag — only prefetch when enabled. */
const AI_GATED_PATHS = new Set([
    '/ai/assistant',
    '/ai/insights',
    '/ai/pathways',
    '/ai/topics',
    '/ai/sessions',
]);

type RouteManifest = {
    routes: Record<string, { path?: string; module: string; clientLoaderModule?: string }>;
};

/** The React Router route module URLs for a path (src/routes/pages/*), which the router fetches when navigation starts. */
const routeModuleUrls = (path: string): string[] => {
    const { __reactRouterManifest: manifest } = window as Window & {
        __reactRouterManifest?: RouteManifest;
    };
    if (!manifest) return [];
    const urls: string[] = [];
    for (const route of Object.values(manifest.routes)) {
        if (route.path !== path) continue;
        for (const url of [route.clientLoaderModule, route.module]) {
            if (url) urls.push(url);
        }
    }
    return urls;
};

/**
 * Loads the React Router route modules for a path ahead of navigation. Importing the manifest's
 * URLs gives the router the same module instances when it asks for them.
 */
const importRouteModules = (path: string): void => {
    for (const url of routeModuleUrls(path))
        void import(/* @vite-ignore */ url).catch(() => undefined);
};

/** fetch()es the route module files into the HTTP cache without evaluating them (LC-2437). */
const fetchRouteModules = (path: string): void => {
    for (const url of routeModuleUrls(path)) {
        void fetch(url, { priority: 'low' } as RequestInit)
            .then(response => response.arrayBuffer())
            .catch(() => undefined);
    }
};

/** Routes reachable from the wallet, side menu and mobile nav, warmed ahead of navigation. */
const WARM_ROUTES: Record<string, PageKey> = {
    '/dashboard': 'dashboard',
    // Wallet (Passport) — same chunk for all three aliases.
    '/passport': 'wallet',
    '/wallet': 'wallet',
    '/home': 'wallet',
    // Wallet category routes (also rendered as squares on /wallet).
    '/skills': 'skills',
    '/socialBadges': 'socialBadges',
    '/achievements': 'achievements',
    '/qualifications': 'qualifications',
    '/learninghistory': 'learningHistory',
    '/accomplishments': 'accomplishments',
    '/accommodations': 'accommodations',
    '/workhistory': 'workHistory',
    '/families': 'families',
    '/school-connect': 'schoolConnect',
    '/ids': 'ids',
    '/memberships': 'memberships',
    '/currencies': 'currencies',
    // AI routes — gated by the AI feature flag in prefetchRoutes.
    '/ai/assistant': 'myAssistant',
    '/ai/insights': 'aiInsights',
    '/ai/pathways': 'aiPathways',
    '/ai/topics': 'aiTopics',
    '/ai/sessions': 'aiSessions',
    // Side menu root links.
    '/launchpad': 'myApps',
    '/launchpad/browse': 'launchPad',
    '/contacts': 'addressBook',
    '/notifications': 'notifications',
    // Mobile navbar / wallet header.
    '/boost': 'boostCms',
    '/issue': 'issueCredential',
    '/boost-a-friend': 'boostAFriend',
    // Other commonly side-menu-linked routes.
    '/privacy-and-data': 'privacySettings',
    '/resume-builder': 'resumeBuilder',
};

/**
 * Path-keyed navigation helper for routes reachable from the wallet, side menu and mobile nav.
 * Callers await the matching entry before navigating: it waits for any in-flight fetch() warm-up,
 * then import()s so the current page stays mounted (no Suspense fallback flash). Speculative
 * warm-up uses warmRoute / prefetchRoutes instead.
 */
const warmThenImport =
    (key: PrefetchChunkKey, preload: () => Promise<void>) => async (): Promise<void> => {
        await waitForPrefetch(key);
        await preload();
    };

export const ROUTE_PRELOAD: Record<string, () => Promise<void>> = Object.fromEntries(
    Object.entries(WARM_ROUTES).map(([path, page]) => [
        path,
        warmThenImport(ROUTE_WARM_KEYS[path]!, () => {
            importRouteModules(path);
            return PAGES[page].preload();
        }),
    ])
);

/**
 * Warm a route's files into the HTTP cache with fetch() — never a speculative import()
 * that could poison the module map. Safe for idle, accept-screen, and early boot.
 *
 * /dashboard uses warmDashboardPage, which is also fetch-only. Import (and LC-2415
 * page_direct) happens only when dashboard is selected for navigation via ROUTE_PRELOAD.
 */
export const warmRoute = (path: string): void => {
    if (path === '/dashboard') {
        void warmDashboardPage();
        return;
    }
    const key = ROUTE_WARM_KEYS[path];
    if (!key) return;
    void prefetchChunk(key);
    fetchRouteModules(path);
};

interface PrefetchOptions {
    /** When false, AI routes are skipped — the user can't access them anyway. */
    aiEnabled?: boolean;
}

/**
 * Idle-warm routes in ROUTE_WARM_KEYS so first-time navigation from anywhere
 * (wallet squares, side menu, mobile nav, deep links) lands on a warm HTTP
 * cache. Uses fetch(), not import(), so a failed warm-up can't poison the module map.
 * AI routes are skipped when the caller indicates the user doesn't have AI access.
 */
export const prefetchRoutes = ({ aiEnabled = true }: PrefetchOptions = {}): void => {
    // Safari before 17.4 has no requestIdleCallback.
    const schedule = (cb: () => void) =>
        'requestIdleCallback' in window
            ? window.requestIdleCallback(cb, { timeout: 2000 })
            : setTimeout(cb, 200);

    schedule(() => {
        const warmed = new Set<PrefetchChunkKey>();
        Object.entries(ROUTE_WARM_KEYS).forEach(([path, key]) => {
            if (!aiEnabled && AI_GATED_PATHS.has(path)) return;
            if (warmed.has(key)) return;
            warmed.add(key);
            void prefetchChunk(key);
            fetchRouteModules(path);
        });
    });
};
