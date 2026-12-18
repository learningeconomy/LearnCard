import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ViteDevServer } from 'vite';

import {
    DEV_SERVER_READY_PATH,
    DEV_SERVER_WARMUP_URLS,
    HTTP_WARMUP_SKIP_PREFIXES,
    PAGE_REGISTRY_MODULE,
    importSpecsInModule,
    originForViteServer,
    shouldFollowHttpWarmupImports,
    warmDevServer,
    warmViteDevServerThroughHttp,
} from './warm-dev-server';

/** The file Vite serves at an app URL such as `/src/root.tsx`. */
const appFile = (url: string) => fileURLToPath(new URL(`..${url}`, import.meta.url));

describe('warmDevServer', () => {
    it('warms the client entry and sign-in document and exposes a ready path', () => {
        expect(DEV_SERVER_READY_PATH).toBe('/__lc-dev-ready');
        expect(DEV_SERVER_WARMUP_URLS).toContain('/src/entry.client.tsx');
        expect(DEV_SERVER_WARMUP_URLS).toContain('/src/FullApp.tsx');
        expect(DEV_SERVER_WARMUP_URLS).toContain('/src/pages/developer/DeveloperSignInPage.tsx');
    });

    it('names only app modules that exist', () => {
        const appFiles = [...DEV_SERVER_WARMUP_URLS, ...HTTP_WARMUP_SKIP_PREFIXES];
        const missing = appFiles.filter(url => !existsSync(appFile(url)));
        expect(missing).toEqual([]);
    });
});

describe('importSpecsInModule', () => {
    it('collects static, dynamic, and re-export specifiers from Vite output', () => {
        const source = `
            import "/@id/virtual:react-router/inject-hmr-runtime";
            import * as route0 from "/src/root.tsx";
            export { App } from "/src/App.tsx";
            import("/src/entry.client.tsx");
            import { x } from "/@fs/repo/packages/plugins/openid4vc/src/vci/types.ts";
        `;
        expect(importSpecsInModule(source, 'http://127.0.0.1:3018/src/app.js')).toEqual([
            'http://127.0.0.1:3018/@id/virtual:react-router/inject-hmr-runtime',
            'http://127.0.0.1:3018/src/root.tsx',
            'http://127.0.0.1:3018/src/App.tsx',
            'http://127.0.0.1:3018/src/entry.client.tsx',
            'http://127.0.0.1:3018/@fs/repo/packages/plugins/openid4vc/src/vci/types.ts',
        ]);
    });
});

describe('shouldFollowHttpWarmupImports', () => {
    it('follows the sign-in document and app/virtual modules, not workspace @fs packages', () => {
        expect(shouldFollowHttpWarmupImports('/developer/sign-in')).toBe(true);
        expect(shouldFollowHttpWarmupImports('/src/App.tsx')).toBe(true);
        expect(shouldFollowHttpWarmupImports('/src/pages/developer/DeveloperSignInPage.tsx')).toBe(
            true
        );
        expect(shouldFollowHttpWarmupImports('/src/FullApp.tsx')).toBe(false);
        expect(
            shouldFollowHttpWarmupImports('/@id/__x00__virtual:react-router/browser-manifest')
        ).toBe(true);
        expect(shouldFollowHttpWarmupImports('/@react-router/critical.css')).toBe(true);
        expect(
            shouldFollowHttpWarmupImports('/@fs/repo/packages/plugins/openid4vc/src/vci/types.ts')
        ).toBe(false);
    });

    it('warms the page registry without crawling the pages it lazy-imports', () => {
        const registry = readFileSync(appFile(PAGE_REGISTRY_MODULE), 'utf8');
        // The real registry reaches every page through import(), which the crawler would follow.
        expect(registry).toContain('export const PAGES');
        expect(registry).toMatch(/import\('\.\.\/pages\//);
        expect(DEV_SERVER_WARMUP_URLS).toContain(PAGE_REGISTRY_MODULE);
        expect(shouldFollowHttpWarmupImports(PAGE_REGISTRY_MODULE)).toBe(false);
    });
});

const fakeServer = (overrides: Record<string, unknown>): ViteDevServer =>
    overrides as unknown as ViteDevServer;

describe('originForViteServer', () => {
    it('uses the address the server is listening on', () => {
        const at = (address: string, family: string) =>
            originForViteServer(
                fakeServer({ httpServer: { address: () => ({ address, family, port: 3018 }) } })
            );
        expect(at('::1', 'IPv6')).toBe('http://[::1]:3018');
        expect(at('127.0.0.1', 'IPv4')).toBe('http://127.0.0.1:3018');
        expect(at('0.0.0.0', 'IPv4')).toBe('http://127.0.0.1:3018');
        expect(at('::', 'IPv6')).toBe('http://[::1]:3018');
    });

    it('falls back to resolvedUrls when there is no socket address', () => {
        expect(
            originForViteServer(
                fakeServer({
                    httpServer: { address: () => null },
                    resolvedUrls: { local: ['http://localhost:4000/'], network: [] },
                })
            )
        ).toBe('http://localhost:4000');
    });
});

type Handler = (request: Request) => Response | Promise<Response>;

const servers: { stop: (force?: boolean) => void }[] = [];
afterEach(() => {
    for (const server of servers.splice(0)) server.stop(true);
});

const serve = (hostname: string, handler: Handler): string => {
    const server = Bun.serve({ hostname, port: 0, fetch: handler });
    servers.push(server);
    return `http://${hostname.includes(':') ? `[${hostname}]` : hostname}:${server.port}`;
};

const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } });
const js = (body: string) => new Response(body, { headers: { 'content-type': 'text/javascript' } });

describe('warmViteDevServerThroughHttp', () => {
    const seeds = ['/developer/sign-in', '/src/entry.client.tsx'];

    it('resolves once the sign-in document and client entry both load', async () => {
        const origin = serve('::1', request =>
            new URL(request.url).pathname === '/developer/sign-in' ? html('<p>hi</p>') : js('')
        );
        await warmViteDevServerThroughHttp(origin, seeds);
    });

    it('rejects when the client entry is not 2xx', async () => {
        const origin = serve('127.0.0.1', request =>
            new URL(request.url).pathname === '/developer/sign-in'
                ? html('<p>hi</p>')
                : new Response('nope', { status: 500 })
        );
        await expect(warmViteDevServerThroughHttp(origin, seeds)).rejects.toThrow(
            /entry\.client\.tsx \(HTTP 500\)/
        );
    });

    it('rejects when nothing listens at the origin (e.g. Vite bound only to ::1)', async () => {
        const origin = serve('127.0.0.1', () => js(''));
        servers.pop()?.stop(true);
        await expect(warmViteDevServerThroughHttp(origin, seeds)).rejects.toThrow(
            /required requests did not load/
        );
    });

    it('rejects when the connection closes while the body is read', async () => {
        const origin = serve('127.0.0.1', request => {
            if (new URL(request.url).pathname === '/developer/sign-in') return html('<p>hi</p>');
            const body = new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('export {}'));
                    setTimeout(() => controller.error(new Error('socket closed')), 10);
                },
            });
            return new Response(body, { headers: { 'content-type': 'text/javascript' } });
        });
        await expect(warmViteDevServerThroughHttp(origin, seeds)).rejects.toThrow(
            /entry\.client\.tsx/
        );
    });
});

describe('warmDevServer plugin', () => {
    it('logs a failed warmup, keeps readiness at 503, and leaves no unhandled rejection', async () => {
        const unhandled: unknown[] = [];
        const onUnhandled = (reason: unknown) => unhandled.push(reason);
        process.on('unhandledRejection', onUnhandled);
        const errorLog = spyOn(console, 'error').mockImplementation(() => {});
        try {
            const middlewares: ((
                request: { url: string },
                response: { statusCode: number; setHeader: () => void; end: (b: string) => void },
                next: () => void
            ) => void)[] = [];
            const server = fakeServer({
                httpServer: { listening: true, once: () => {}, address: () => null },
                warmupRequest: () => Promise.reject(new Error('connection closed')),
                environments: { client: { waitForRequestsIdle: async () => {} } },
                middlewares: { use: (fn: (typeof middlewares)[number]) => middlewares.push(fn) },
            });
            const plugin = warmDevServer();
            const post = (plugin.configureServer as (s: ViteDevServer) => () => void)(server);
            post();
            await new Promise(resolve => setTimeout(resolve, 20));

            const response = {
                statusCode: 0,
                body: '',
                setHeader: () => {},
                end(b: string) {
                    this.body = b;
                },
            };
            middlewares[0]!({ url: DEV_SERVER_READY_PATH }, response, () => {});
            expect(response.statusCode).toBe(503);
            expect(errorLog).toHaveBeenCalled();
            expect(unhandled).toEqual([]);
        } finally {
            process.off('unhandledRejection', onUnhandled);
            errorLog.mockRestore();
        }
    });
});
