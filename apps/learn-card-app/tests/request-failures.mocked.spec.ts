import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test, type Page } from '@playwright/test';

import { trackRequestFailures } from './request-failures.helpers';

// Exercises trackRequestFailures against real Firefox cancellations. A local server
// owns every response so a script can be stalled mid-body, then canceled by a reload.

type ScriptPlan = 'ok' | 'stall';

let server: Server;
let origin: string;
let plan: ScriptPlan[] = [];
const stalled = new Set<ServerResponse>();

const documentWith = (withScript: boolean): string =>
    `<!doctype html><html><head>${
        withScript ? '<script type="module" src="/module.js"></script>' : ''
    }</head><body>request failures</body></html>`;

test.beforeAll(async () => {
    server = createServer((request, response) => {
        const path = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (path === '/module.js') {
            const step = plan.shift() ?? 'ok';
            response.writeHead(200, {
                'Content-Type': 'text/javascript',
                'Cache-Control': 'no-store',
            });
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
    plan = [];
});

test.afterAll(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
});

const CANCELED = 'Request failed: /module.js (NS_BINDING_ABORTED)';

const moduleLoads = (page: Page): Promise<number | undefined> =>
    page.evaluate(() => (window as { __moduleLoads?: number }).__moduleLoads);

/**
 * Start a module script that stalls mid-body, then leave the document so Firefox
 * cancels it. `reload` re-requests the script in the new document; `/empty` does not.
 */
const cancelStalledModule = async (page: Page, leaveTo: 'reload' | '/empty'): Promise<void> => {
    const canceled = page.waitForEvent(
        'requestfailed',
        request =>
            request.url().endsWith('/module.js') &&
            request.failure()?.errorText === 'NS_BINDING_ABORTED'
    );
    await page.waitForResponse(response => response.url().endsWith('/module.js'));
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
    await cancelStalledModule(page, 'reload');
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
    await cancelStalledModule(page, '/empty');
    expect(errors()).toEqual([CANCELED]);
});

test('reports a canceled module script when the retry never finishes its body @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['stall', 'stall'];
    await page.goto(`${origin}/with-script`, { waitUntil: 'commit' });
    const retried = page.waitForResponse(
        response => response.url().endsWith('/module.js') && response.ok()
    );
    await cancelStalledModule(page, 'reload');
    // The retry has a 200 and part of its body, but never emits requestfinished.
    await retried;
    expect(errors()).toEqual([CANCELED]);
});

test('reports a canceled module script recovered only by an unrelated fetch @mocked', async ({
    page,
}) => {
    const errors = trackRequestFailures(page);
    plan = ['stall', 'ok'];
    await page.goto(`${origin}/with-script`, { waitUntil: 'commit' });
    await cancelStalledModule(page, '/empty');
    const body = await page.evaluate(() => fetch('/module.js').then(response => response.text()));
    expect(body).toContain('__moduleLoads');
    expect(errors()).toEqual([CANCELED]);
});
