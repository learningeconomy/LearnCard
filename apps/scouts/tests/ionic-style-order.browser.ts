import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

let directory: string;
let server: Server;
let origin: string;

test.beforeAll(async () => {
    const { createFixtureServer } = await import('../../../scripts/verify-web-sqlite-build.mjs');
    const { build } = await import('vite');
    const { default: tailwindcss } = await import('@tailwindcss/vite');
    directory = await mkdtemp(resolve(tmpdir(), 'scoutpass-ionic-style-order-'));
    const app = resolve(__dirname, '..');
    const template = await readFile(resolve(app, 'index.html'), 'utf8');
    await build({
        configFile: false,
        envFile: false,
        root: app,
        publicDir: false,
        logLevel: 'warn',
        plugins: [
            tailwindcss(),
            {
                name: 'ionic-style-order-fixture',
                transformIndexHtml: {
                    order: 'pre',
                    handler: () =>
                        template
                            // The fixture needs Ionic and app CSS, not startup polyfills.
                            .replace(/<script type="module">[\s\S]*?<\/script>/, '')
                            .replace('/src/index', '/tests/ionic-style-order/main.ts'),
                },
            },
        ],
        build: {
            outDir: directory,
            emptyOutDir: false,
            rollupOptions: { input: resolve(app, 'index.html') },
        },
    });
    server = createFixtureServer(directory);
    await new Promise<void>(ready => server.listen(0, '127.0.0.1', ready));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing fixture server port');
    origin = `http://127.0.0.1:${address.port}`;
});

test.afterAll(async () => {
    if (server) await new Promise<void>(done => server.close(() => done()));
    if (directory) await rm(directory, { recursive: true, force: true });
});

for (const mode of ['md', 'ios']) {
    for (const hasAnchor of [true, false]) {
        test(`production CSS ${mode}: ${hasAnchor ? 'keeps search and menu styling' : 'reproduces search regression without anchor'}`, async ({
            page,
        }) => {
            if (!hasAnchor) {
                await page.route('**/index.html?*', async route => {
                    const response = await route.fetch();
                    const html = (await response.text()).replace(
                        '<style id="ionic-runtime-style-anchor"></style>',
                        ''
                    );
                    await route.fulfill({ response, body: html });
                });
            }
            await page.goto(`${origin}/index.html?mode=${mode}`);
            const result = page.locator('#appearance');
            await expect(result).toHaveText(/^\{/);
            const appearance = JSON.parse(await result.innerText());
            expect(appearance.mode).toBe(mode);
            expect(appearance.inputPadding).toBe(hasAnchor ? '48px' : '0px');
            if (hasAnchor) {
                expect(appearance.iconToTextGap).toBeGreaterThanOrEqual(0);
                expect(appearance.listPadding).toBe('10px');
                expect(appearance.listMargin).toBe('12px');
            } else {
                expect(appearance.iconToTextGap).toBeLessThan(0);
                if (mode === 'md') {
                    expect(appearance.listPadding).toBe('8px');
                    expect(appearance.listMargin).toBe('0px');
                }
            }
        });
    }
}
