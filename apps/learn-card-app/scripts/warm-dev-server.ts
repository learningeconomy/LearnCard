import type { Plugin, ViteDevServer } from 'vite';
import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Playwright and `lc verify` treat "the HTML document is 200" as ready. On a cold Vite
 * 8 server, the first sign-in still discovers pre-bundle chunks and triggers
 * "optimized dependencies changed. reloading", which aborts `import('/src/entry.client.tsx')`.
 * Warm these entries after listen and expose a readiness URL that stays 503 until that
 * reload has already happened, with no browser attached.
 */
export const DEV_SERVER_READY_PATH = '/__lc-dev-ready';

/** The page registry: every route's page, each behind a dynamic import. */
export const PAGE_REGISTRY_MODULE = '/src/routing/pages.ts';

export const DEV_SERVER_WARMUP_URLS = [
    '/src/entry.client.tsx',
    '/src/root.tsx',
    '/src/App.tsx',
    // App lazy-imports FullApp; warmupRequest only follows static imports, so the
    // first sign-in used to discover this graph in the browser and abort Firefox's
    // module import (the page stays on the HydrateFallback "Loading").
    '/src/FullApp.tsx',
    PAGE_REGISTRY_MODULE,
    '/src/pages/developer/DeveloperSignInPage.tsx',
    '/src/components/app-url-listener/AppUrlListener.tsx',
] as const;

const IMPORT_SPEC_RE =
    /(?:(?:import|export)\s+(?:type\s+)?(?:[^'"();]+from\s*)?|import\s*\(\s*)["']([^"']+)["']/g;

/** Pull same-origin import/export specifiers out of a Vite HTML or JS response. */
export const importSpecsInModule = (source: string, base: string): string[] => {
    const found: string[] = [];
    for (const match of source.matchAll(new RegExp(IMPORT_SPEC_RE, 'g'))) {
        const spec = match[1];
        if (!spec || spec.startsWith('data:')) continue;
        try {
            found.push(new URL(spec, base).href);
        } catch {
            // Invalid specifier; skip.
        }
    }
    return found;
};

/** Loopback host for a listening address; wildcard binds map to the loopback of the same family. */
const loopbackHost = (address: string, family: string): string => {
    if (address === '0.0.0.0') return '127.0.0.1';
    if (address === '::') return '[::1]';
    return family === 'IPv6' || address.includes(':') ? `[${address}]` : address;
};

/** Where the dev server actually listens, e.g. `http://[::1]:3000` when Vite bound only IPv6. */
export const originForViteServer = (server: ViteDevServer): string => {
    const address = server.httpServer?.address();
    if (typeof address === 'object' && address) {
        return `http://${loopbackHost(address.address, String(address.family))}:${address.port}`;
    }
    const local = server.resolvedUrls?.local[0];
    if (local) return new URL(local).origin;
    throw new Error('Vite server is not listening');
};

/**
 * Sequentially fetch the sign-in document and the app's `/src/` graph over HTTP.
 * A first Firefox tab otherwise bursts still-cold app modules and hangs on
 * Loading (or deadlocks under HTTP/1.1's 6-connection cap).
 *
 * Do not recursively walk `/@fs/` workspace packages. That crawl pulled ~2000
 * package modules, discovered lazy-route deps (xterm, streamdown, …), and
 * triggered repeated "optimized dependencies changed. reloading" cycles that
 * blew the 240s verification readiness budget when three shards ran at once.
 * `warmupRequest(FullApp)` plus `waitForRequestsIdle` already transforms the
 * static package graph those routes need.
 */
// FullApp and the page registry are still in DEV_SERVER_WARMUP_URLS (warmupRequest +
// waitForRequestsIdle). Seeding them here would walk the entire /src graph
// over HTTP (~2000 modules, ~50s) and is what blew the CI readiness budget.
const HTTP_WARMUP_SEEDS = [
    '/developer/sign-in',
    '/@react-router/critical.css?pathname=/developer/sign-in',
    '/@id/__x00__virtual:react-router/inject-hmr-runtime',
    '/@id/__x00__virtual:react-router/browser-manifest',
    '/src/entry.client.tsx',
    '/src/root.tsx',
    '/src/App.tsx',
    '/src/pages/developer/DeveloperSignInPage.tsx',
    '/src/components/app-url-listener/AppUrlListener.tsx',
] as const;

/** Readiness requires both of these to load with a 2xx; everything else is best effort. */
export const HTTP_WARMUP_REQUIRED = ['/developer/sign-in', '/src/entry.client.tsx'] as const;

export const HTTP_WARMUP_SKIP_PREFIXES = ['/src/FullApp.tsx', PAGE_REGISTRY_MODULE] as const;

const isAppModule = (pathname: string): boolean =>
    pathname.startsWith('/src/') || pathname.startsWith('/@id/');

/** Follow imports from the sign-in document and app/virtual modules, not @fs packages. */
export const shouldFollowHttpWarmupImports = (pathname: string): boolean => {
    if (HTTP_WARMUP_SKIP_PREFIXES.some(skip => pathname === skip || pathname.endsWith(skip))) {
        return false;
    }
    return (
        pathname === '/' ||
        pathname.startsWith('/src/') ||
        pathname.startsWith('/@id/') ||
        pathname.startsWith('/@react-router/') ||
        pathname.startsWith('/developer/')
    );
};

export const warmViteDevServerThroughHttp = async (
    origin: string,
    seeds: readonly string[] = HTTP_WARMUP_SEEDS,
    required: readonly string[] = HTTP_WARMUP_REQUIRED
): Promise<void> => {
    const seen = new Set<string>();
    const missing = new Map(required.map(path => [new URL(path, origin).href, 'not requested']));
    const high: string[] = [];
    const low: string[] = [];
    const enqueue = (href: string): void => {
        try {
            const url = new URL(href);
            if (url.origin !== origin || url.pathname === DEV_SERVER_READY_PATH) return;
            // Pre-bundled deps are cheap for the browser; spend warmup on app/workspace graphs.
            if (url.pathname.includes('/node_modules/')) return;
            (isAppModule(url.pathname) ? high : low).push(href);
        } catch {
            // Invalid URL; skip.
        }
    };
    for (const seed of seeds) enqueue(new URL(seed, origin).href);
    const started = performance.now();
    while (high.length > 0 || low.length > 0) {
        const href = high.shift() ?? low.shift()!;
        if (seen.has(href)) continue;
        seen.add(href);
        let response: Response;
        let text: string;
        try {
            response = await fetch(href);
            if (!response.ok) {
                if (missing.has(href)) missing.set(href, `HTTP ${response.status}`);
                continue;
            }
            // Read the body even for skipped types: a required request only counts once it loaded.
            text = await response.text();
        } catch (error) {
            if (missing.has(href)) missing.set(href, String(error));
            continue;
        }
        missing.delete(href);
        const contentType = response.headers.get('content-type') ?? '';
        if (!/javascript|ecmascript|html|xml|css/.test(contentType)) continue;
        const pathname = new URL(href).pathname;
        if (
            /javascript|ecmascript|html|xml/.test(contentType) &&
            shouldFollowHttpWarmupImports(pathname)
        ) {
            for (const next of importSpecsInModule(text, href)) enqueue(next);
        }
    }
    let src = 0;
    let fs = 0;
    let id = 0;
    let other = 0;
    for (const href of seen) {
        const pathname = new URL(href).pathname;
        if (pathname.startsWith('/src/')) src += 1;
        else if (pathname.startsWith('/@fs/')) fs += 1;
        else if (pathname.startsWith('/@id/')) id += 1;
        else other += 1;
    }
    const ms = Math.round(performance.now() - started);
    console.info(
        `[warm] http crawl ${seen.size} urls (src=${src} fs=${fs} id=${id} other=${other}) in ${ms}ms`
    );
    if (missing.size > 0) {
        const failures = [...missing].map(([href, reason]) => `${href} (${reason})`).join(', ');
        throw new Error(`[warm] required requests did not load: ${failures}`);
    }
};

// vite.config.mts (loaded by Vite's config loader) and verification/server.ts each get
// their own instance of this module, so the registry lives on globalThis.
const WARMUP_REGISTRY = Symbol.for('learncard.warmViteDevServer');
const warmupByServer: WeakMap<ViteDevServer, Promise<void>> = ((
    globalThis as Record<symbol, unknown>
)[WARMUP_REGISTRY] ??= new WeakMap()) as WeakMap<ViteDevServer, Promise<void>>;

type WarmupPhase =
    | 'warmup-seed'
    | 'warmup-seed-idle'
    | 'warmup-prime'
    | 'warmup-prime-idle'
    | 'warmup-http-crawl'
    | 'warmup-final-idle'
    | 'warmup-total';
type WarmupTiming = {
    phase: WarmupPhase;
    status: 'running' | 'passed' | 'failed';
    durationMs: number;
};

/** Record only fixed phase names and durations; diagnostic failures never change warmup. */
const createWarmupTimings = (directory: string | undefined) => {
    const timings: WarmupTiming[] = [];
    const active = new Map<WarmupTiming, number>();
    let unavailable = false;
    const save = (): void => {
        if (!directory || unavailable) return;
        const now = performance.now();
        for (const [timing, started] of active) timing.durationMs = Math.round(now - started);
        const path = join(directory, 'warmup-timings.json');
        const temporary = `${path}.${process.pid}.tmp`;
        try {
            writeFileSync(temporary, `${JSON.stringify(timings, null, 2)}\n`, { mode: 0o600 });
            renameSync(temporary, path);
        } catch {
            unavailable = true;
            console.error('[warm] Could not save warmup timings; continuing without them.');
        }
    };
    const start = (phase: WarmupPhase) => {
        const timing: WarmupTiming = { phase, status: 'running', durationMs: 0 };
        timings.push(timing);
        active.set(timing, performance.now());
        save();
        return (status: 'passed' | 'failed'): void => {
            timing.durationMs = Math.round(performance.now() - active.get(timing)!);
            timing.status = status;
            active.delete(timing);
            save();
        };
    };
    const measure = async <T>(phase: WarmupPhase, action: () => Promise<T>): Promise<T> => {
        const finish = start(phase);
        try {
            const value = await action();
            finish('passed');
            return value;
        } catch (error) {
            finish('failed');
            throw error;
        }
    };
    return { start, measure, save };
};

export const warmViteDevServer = async (server: ViteDevServer): Promise<void> => {
    const existing = warmupByServer.get(server);
    if (existing) return existing;
    const warmup = (async () => {
        const started = performance.now();
        // The verification child receives this before Vite's listening hook can start warmup.
        // Other dev servers retain their ordinary behavior without a diagnostics file.
        const timings = createWarmupTimings(process.env.LC_VERIFY_DIRECTORY);
        const finishTotal = timings.start('warmup-total');
        const heartbeat = process.env.LC_VERIFY_DIRECTORY
            ? setInterval(timings.save, 2000)
            : undefined;
        heartbeat?.unref();
        try {
            await timings.measure('warmup-seed', async () => {
                for (const url of DEV_SERVER_WARMUP_URLS) await server.warmupRequest(url);
            });
            // warmupRequest only waits for that URL. Static imports are queued as further
            // warmup work and would otherwise still be transforming when /__lc-dev-ready
            // flipped, so the first Firefox document could hang on Loading.
            await timings.measure('warmup-seed-idle', () =>
                server.environments.client.waitForRequestsIdle()
            );
            const afterSeed = Math.round(performance.now() - started);
            console.info(`[warm] warmupRequest+idle in ${afterSeed}ms`);
            const origin = originForViteServer(server);
            // The first HTML fetch discovers prebundle entries and can reload. Do that
            // once, then wait, so the HTTP crawl is not aborted mid-walk.
            await timings
                .measure('warmup-prime', async () => {
                    const response = await fetch(`${origin}/developer/sign-in`);
                    if (!response.ok) throw new Error('Warmup prime request failed');
                })
                .catch(() => undefined);
            await timings.measure('warmup-prime-idle', () =>
                server.environments.client.waitForRequestsIdle()
            );
            const afterPrime = Math.round(performance.now() - started);
            console.info(`[warm] primed sign-in+idle in ${afterPrime - afterSeed}ms`);
            await timings.measure('warmup-http-crawl', () => warmViteDevServerThroughHttp(origin));
            const afterCrawl = Math.round(performance.now() - started);
            await timings.measure('warmup-final-idle', () =>
                server.environments.client.waitForRequestsIdle()
            );
            const total = Math.round(performance.now() - started);
            console.info(`[warm] final idle in ${total - afterCrawl}ms; total ${total}ms`);
            finishTotal('passed');
        } catch (error) {
            finishTotal('failed');
            throw error;
        } finally {
            if (heartbeat) clearInterval(heartbeat);
        }
    })();
    // The plugin's listen hook and verification/server.ts both call this for the same
    // server; share one warmup instead of crawling twice concurrently. Forget a failed
    // attempt so a retry can start over.
    warmupByServer.set(server, warmup);
    warmup.catch(() => warmupByServer.delete(server));
    await warmup;
};

export const warmDevServer = (): Plugin => {
    let ready = false;
    let warming: Promise<void> | undefined;

    const startWarmup = (server: ViteDevServer): void => {
        warming ??= warmViteDevServer(server)
            .then(() => {
                ready = true;
            })
            .catch(error => {
                // startWarmup is fire-and-forget from the listen hook; rethrowing would be an
                // unhandled rejection that can kill Vite. Stay up, keep readiness at 503.
                console.error('[warm] dev server warmup failed; readiness stays 503', error);
                warming = undefined;
            });
    };

    return {
        name: 'learncard-warm-dev-server',
        apply: 'serve',
        configureServer(server) {
            const onListen = (): void => {
                startWarmup(server);
            };
            if (server.httpServer?.listening) onListen();
            else server.httpServer?.once('listening', onListen);
            return () => {
                if (server.httpServer?.listening) onListen();
                else server.httpServer?.once('listening', onListen);
                server.middlewares.use((request, response, next) => {
                    const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
                    if (pathname !== DEV_SERVER_READY_PATH) {
                        next();
                        return;
                    }
                    if (!ready) {
                        response.statusCode = 503;
                        response.setHeader('Cache-Control', 'no-store');
                        response.end('warming');
                        return;
                    }
                    response.statusCode = 200;
                    response.setHeader('Cache-Control', 'no-store');
                    response.end('ready');
                });
            };
        },
    };
};
