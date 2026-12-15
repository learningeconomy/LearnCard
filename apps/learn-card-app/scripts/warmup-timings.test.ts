import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ViteDevServer } from 'vite';

import { DEV_SERVER_WARMUP_URLS, warmDevServer, warmViteDevServer } from './warm-dev-server';

const fakeServer = (overrides: Record<string, unknown>): ViteDevServer =>
    overrides as unknown as ViteDevServer;

const servers: { stop: (force?: boolean) => void }[] = [];
afterEach(() => {
    for (const server of servers.splice(0)) server.stop(true);
});

const serve = (hostname: string, handler: (request: Request) => Response): string => {
    const server = Bun.serve({ hostname, port: 0, fetch: handler });
    servers.push(server);
    return `http://${hostname}:${server.port}`;
};

const html = (body: string) => new Response(body, { headers: { 'content-type': 'text/html' } });
const js = (body: string) => new Response(body, { headers: { 'content-type': 'text/javascript' } });

describe('verification warmup timings', () => {
    it('persists and updates an active phase, then finishes the shared warmup', async () => {
        const directory = mkdtempSync(join(tmpdir(), 'lc-warm-timing-'));
        const previous = process.env.LC_VERIFY_DIRECTORY;
        process.env.LC_VERIFY_DIRECTORY = directory;
        const origin = serve('127.0.0.1', request =>
            new URL(request.url).pathname === '/developer/sign-in' ? html('<p>hi</p>') : js('')
        );
        let release!: () => void;
        const gate = new Promise<void>(resolve => (release = resolve));
        let calls = 0;
        const server = fakeServer({
            httpServer: { listening: true, once: () => {}, address: () => null },
            resolvedUrls: { local: [origin], network: [] },
            warmupRequest: async () => {
                calls += 1;
                if (calls === 1) await gate;
            },
            environments: { client: { waitForRequestsIdle: async () => {} } },
        });
        try {
            const plugin = warmDevServer();
            // The listener starts warmup before verification/server.ts awaits it.
            (plugin.configureServer as (s: ViteDevServer) => () => void)(server);
            const sharedWarmup = warmViteDevServer(server);
            const path = join(directory, 'warmup-timings.json');
            const initial = JSON.parse(readFileSync(path, 'utf8'));
            expect(initial).toEqual([
                { phase: 'warmup-total', status: 'running', durationMs: expect.any(Number) },
                { phase: 'warmup-seed', status: 'running', durationMs: expect.any(Number) },
            ]);
            expect(statSync(path).mode & 0o777).toBe(0o600);
            await new Promise(resolve => setTimeout(resolve, 2100));
            const running = JSON.parse(readFileSync(path, 'utf8'));
            expect(running[1].durationMs).toBeGreaterThan(0);
            release();
            await sharedWarmup;
            const completed = JSON.parse(readFileSync(path, 'utf8'));
            expect(completed.map((entry: { phase: string }) => entry.phase)).toEqual([
                'warmup-total',
                'warmup-seed',
                'warmup-seed-idle',
                'warmup-prime',
                'warmup-prime-idle',
                'warmup-http-crawl',
                'warmup-final-idle',
            ]);
            expect(completed.every((entry: { status: string }) => entry.status === 'passed')).toBe(
                true
            );
            expect(calls).toBe(DEV_SERVER_WARMUP_URLS.length);
        } finally {
            release();
            if (previous === undefined) delete process.env.LC_VERIFY_DIRECTORY;
            else process.env.LC_VERIFY_DIRECTORY = previous;
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('records failed phases without recording the error or changing it', async () => {
        const directory = mkdtempSync(join(tmpdir(), 'lc-warm-timing-'));
        const previous = process.env.LC_VERIFY_DIRECTORY;
        process.env.LC_VERIFY_DIRECTORY = directory;
        const failure = new Error('private-error-marker');
        const server = fakeServer({
            warmupRequest: async () => {
                throw failure;
            },
        });
        try {
            await expect(warmViteDevServer(server)).rejects.toBe(failure);
            const report = readFileSync(join(directory, 'warmup-timings.json'), 'utf8');
            expect(report).not.toContain('private-error-marker');
            expect(JSON.parse(report).map((entry: { status: string }) => entry.status)).toEqual([
                'failed',
                'failed',
            ]);
        } finally {
            if (previous === undefined) delete process.env.LC_VERIFY_DIRECTORY;
            else process.env.LC_VERIFY_DIRECTORY = previous;
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it.each(['rejection', 'http-error'] as const)(
        'records optional prime %s without preventing the required crawl',
        async failureMode => {
            const directory = mkdtempSync(join(tmpdir(), 'lc-warm-timing-'));
            const previous = process.env.LC_VERIFY_DIRECTORY;
            process.env.LC_VERIFY_DIRECTORY = directory;
            const origin = serve('127.0.0.1', request =>
                new URL(request.url).pathname === '/developer/sign-in' ? html('<p>hi</p>') : js('')
            );
            const originalFetch = globalThis.fetch;
            let calls = 0;
            const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((...args) => {
                if (calls++ === 0)
                    return failureMode === 'rejection'
                        ? Promise.reject(new Error('private-prime-error'))
                        : Promise.resolve(new Response('private-prime-error', { status: 503 }));
                return originalFetch(...args);
            });
            const server = fakeServer({
                httpServer: { address: () => null },
                resolvedUrls: { local: [origin], network: [] },
                warmupRequest: async () => {},
                environments: { client: { waitForRequestsIdle: async () => {} } },
            });
            try {
                await warmViteDevServer(server);
                const report = readFileSync(join(directory, 'warmup-timings.json'), 'utf8');
                const timings = JSON.parse(report) as { phase: string; status: string }[];
                expect(timings.find(timing => timing.phase === 'warmup-prime')?.status).toBe(
                    'failed'
                );
                expect(timings.find(timing => timing.phase === 'warmup-http-crawl')?.status).toBe(
                    'passed'
                );
                expect(timings.find(timing => timing.phase === 'warmup-total')?.status).toBe(
                    'passed'
                );
                expect(report).not.toContain('private-prime-error');
            } finally {
                fetchSpy.mockRestore();
                if (previous === undefined) delete process.env.LC_VERIFY_DIRECTORY;
                else process.env.LC_VERIFY_DIRECTORY = previous;
                rmSync(directory, { recursive: true, force: true });
            }
        }
    );

    it('does not let an unavailable diagnostics directory change warmup failures', async () => {
        const directory = mkdtempSync(join(tmpdir(), 'lc-warm-timing-'));
        const previous = process.env.LC_VERIFY_DIRECTORY;
        process.env.LC_VERIFY_DIRECTORY = join(directory, 'missing');
        const log = spyOn(console, 'error').mockImplementation(() => {});
        const failure = new Error('warmup failure');
        try {
            await expect(
                warmViteDevServer(
                    fakeServer({
                        warmupRequest: async () => {
                            throw failure;
                        },
                    })
                )
            ).rejects.toBe(failure);
            expect(readdirSync(directory)).toEqual([]);
        } finally {
            log.mockRestore();
            if (previous === undefined) delete process.env.LC_VERIFY_DIRECTORY;
            else process.env.LC_VERIFY_DIRECTORY = previous;
            rmSync(directory, { recursive: true, force: true });
        }
    });

    it('continues successful warmup without diagnostics and when diagnostics cannot be written', async () => {
        const directory = mkdtempSync(join(tmpdir(), 'lc-warm-timing-'));
        const previous = process.env.LC_VERIFY_DIRECTORY;
        const log = spyOn(console, 'error').mockImplementation(() => {});
        const origin = serve('127.0.0.1', request =>
            new URL(request.url).pathname === '/developer/sign-in' ? html('<p>hi</p>') : js('')
        );
        const server = () =>
            fakeServer({
                httpServer: { address: () => null },
                resolvedUrls: { local: [origin], network: [] },
                warmupRequest: async () => {},
                environments: { client: { waitForRequestsIdle: async () => {} } },
            });
        try {
            delete process.env.LC_VERIFY_DIRECTORY;
            await warmViteDevServer(server());
            expect(readdirSync(directory)).toEqual([]);

            process.env.LC_VERIFY_DIRECTORY = join(directory, 'missing');
            await warmViteDevServer(server());
            expect(readdirSync(directory)).toEqual([]);
            expect(log).toHaveBeenCalledTimes(1);
        } finally {
            log.mockRestore();
            if (previous === undefined) delete process.env.LC_VERIFY_DIRECTORY;
            else process.env.LC_VERIFY_DIRECTORY = previous;
            rmSync(directory, { recursive: true, force: true });
        }
    });
});
