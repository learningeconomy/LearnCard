import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

import { trackRequestFailures } from './request-failures.helpers';

// Exercises trackRequestFailures against real Firefox cancellations. A local server
// owns every response so a script can be stalled mid-body, then canceled by a reload.
// Synchronization uses server-side signals and a per-request header, never a browser
// event listener attached after the navigation that may already have produced it.

type ScriptPlan = 'ok' | 'stall';

let server: Server;
let origin: string;
let plan: ScriptPlan[] = [];
let moduleRequests = 0;
const stalled = new Set<ServerResponse>();
const servedSignals = new Map<number, { promise: Promise<void>; resolve: () => void }>();

/** Resolves once the server has sent headers for the nth `/module.js` request (1-based). */
const moduleServed = (nth: number): Promise<void> => {
    let signal = servedSignals.get(nth);
    if (!signal) {
        let resolve!: () => void;
        const promise = new Promise<void>(done => (resolve = done));
        signal = { promise, resolve };
        servedSignals.set(nth, signal);
    }
    return signal.promise;
};

/** The header the server stamps on each `/module.js` response with its request number. */
const MODULE_REQUEST_HEADER = 'x-module-request';

const documentWith = (withScript: boolean): string =>
    `<!doctype html><html><head>${
        withScript ? '<script type="module" src="/module.js"></script>' : ''
    }</head><body>request failures</body></html>`;

test.beforeAll(async () => {
    server = createServer((request, response) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (path === '/module.js') {
            const step = plan.shift() ?? 'ok';
            const nth = ++moduleRequests;
            response.writeHead(200, {
                'Content-Type': 'text/javascript',
                'Cache-Control': 'no-store',
                [MODULE_REQUEST_HEADER]: String(nth),
            });
            void moduleServed(nth);
            servedSignals.get(nth)?.resolve();
            if (step === 'stall') {
                // Headers and part of the body arrive; the rest never does.
                response.write('/* stalled');
                stalled.add(response);
                return;
            }
            response.end('window.__moduleLoads = (window.__moduleLoads ?? 0) + 1;');
            return;
        }
        response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
        response.end(documentWith(path === '/with-script'));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterEach(() => {
    for (const response of stalled) response.destroy();
    stalled.clear();
    servedSignals.clear();
    moduleRequests = 0;
    plan = [];
});

test.afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
});

const CANCELED = 'Request failed: /module.js (NS_BINDING_ABORTED)';

const moduleLoads = (page: Page): Promise<number | undefined> =>
    page.evaluate(() => (window as { __moduleLoads?: number }).__moduleLoads);

/**
 * Wait until the server is stalling the nth `/module.js` request, then leave the document
 * so Firefox cancels it. `reload` re-requests the script in the new document; `/empty`
 * does not. The server-side signal cannot be missed, however early the response arrived.
 */
const cancelStalledModule = async (
    page: Page,
    nth: number,
    leaveTo: 'reload' | '/empty'
): Promise<void> => {
    await moduleServed(nth);
    const canceled = page.waitForEvent(
        'requestfailed',
        request =>
            request.url().endsWith('/module.js') &&
            request.failure()?.errorText === 'NS_BINDING_ABORTED'
    );
    if (leaveTo === 'reload') await page.reload({ waitUntil: 'commit' });
    else await page.goto(`${origin}/empty`);
    await canceled;
};

test('forgives a canceled module script once a later script request completes @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['stall', 'ok'];
    await page.goto(`${origin}/with-script`, { waitUntil: 'commit' });
    await cancelStalledModule(page, 1, 'reload');
    await expect.poll(() => moduleLoads(page)).toBe(1);
    await expect.poll(errors).toEqual([]);
});

test('reports a canceled module script whose URL only loaded before the failure @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['ok', 'stall'];
    await page.goto(`${origin}/with-script`);
    await expect.poll(() => moduleLoads(page)).toBe(1);
    await page.reload({ waitUntil: 'commit' });
    await cancelStalledModule(page, 2, '/empty');
    expect(errors()).toEqual([CANCELED]);
});

test('reports a canceled module script when the retry never finishes its body @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['stall', 'stall'];
    await page.goto(`${origin}/with-script`, { waitUntil: 'commit' });
    await moduleServed(1);
    // Armed before the reload, and matched by request number, so it can only be the
    // retry: a 200 with part of its body that never emits requestfinished.
    const retried = page.waitForResponse(
        response =>
            response.url().endsWith('/module.js') &&
            response.headers()[MODULE_REQUEST_HEADER] === '2'
    );
    await cancelStalledModule(page, 1, 'reload');
    expect((await retried).ok()).toBe(true);
    expect(errors()).toEqual([CANCELED]);
});

test('reports a canceled module script recovered only by an unrelated fetch @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['stall', 'ok'];
    await page.goto(`${origin}/with-script`, { waitUntil: 'commit' });
    await cancelStalledModule(page, 1, '/empty');
    const body = await page.evaluate(() => fetch('/module.js').then(response => response.text()));
    expect(body).toContain('__moduleLoads');
    expect(errors()).toEqual([CANCELED]);
});
