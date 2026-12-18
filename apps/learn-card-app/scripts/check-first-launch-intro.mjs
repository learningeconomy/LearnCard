#!/usr/bin/env node
// First-launch guard for the native intro (learningeconomy/LearnCard #2194 review).
//
// Serves a production build of learn-card-app, opens it in Chromium with an iPhone viewport and UA,
// and makes Capacitor report iOS (window.webkit.messageHandlers.bridge) like the native shell does.
// Storage starts empty, so there is no saved language and the intro has not been completed.
// It records every same-origin JS/CSS request from navigation until the first intro slide is
// visible, plus a short settle period, and fails if app-boot JS/CSS was requested or if the
// Capacitor Device chunk (the dynamic import in detectInitialLocale) was not.
//
// Usage: node scripts/check-first-launch-intro.mjs [--build <dir>] [--settle-ms 500]
import { chromium, devices } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const CONTENT_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.wasm': 'application/wasm',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
};

/** Static server with SPA fallback, confined to the build directory. */
export const createBuildServer = directory => {
    const root = resolve(directory);
    return createServer((request, response) => {
        const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
        const file = resolve(root, '.' + path);
        if (!file.startsWith(root + sep) && file !== root) {
            response.writeHead(403).end();
            return;
        }
        const target =
            existsSync(file) && statSync(file).isFile() ? file : join(root, 'index.html');
        response.setHeader(
            'Content-Type',
            CONTENT_TYPES[extname(target)] ?? 'application/octet-stream'
        );
        response.setHeader('Cache-Control', 'no-store');
        response.end(readFileSync(target));
    });
};

const chunkName = path =>
    path.replace(/^.*\/assets\//, '').replace(/-[A-Za-z0-9_-]{8}\.(js|css)$/, '.$1');

export const runFirstLaunchCheck = async ({ buildDir, settleMs = 500 }) => {
    const server = createBuildServer(buildDir);
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch();
    try {
        const context = await browser.newContext({ ...devices['iPhone 14'] });
        await context.addInitScript(() => {
            // Capacitor treats the page as iOS when the native bridge message handler exists.
            const w = window;
            w.webkit = w.webkit || {};
            w.webkit.messageHandlers = w.webkit.messageHandlers || {};
            w.webkit.messageHandlers.bridge = w.webkit.messageHandlers.bridge || {
                postMessage() {},
            };
        });
        const page = await context.newPage();
        const requests = [];
        const t0 = Date.now();
        page.on('request', request => {
            const url = new URL(request.url());
            if (url.origin !== base || !/\.(js|css)$/.test(url.pathname)) return;
            requests.push({ ms: Date.now() - t0, path: url.pathname });
        });
        await page.goto(base + '/', { waitUntil: 'commit' });
        await page
            .locator('.intro-slides-pagination')
            .waitFor({ state: 'visible', timeout: 30_000 });
        const slideVisibleMs = Date.now() - t0;
        await page.waitForTimeout(settleMs);
        const windowEndMs = Date.now() - t0;
        const introStillVisible = await page.locator('.intro-slides-pagination').isVisible();
        const platform = await page.evaluate(() => window.Capacitor?.getPlatform?.());
        const inWindow = requests.filter(r => r.ms <= windowEndMs);
        const boot = inWindow.filter(r => /^app-boot\./.test(chunkName(r.path)));
        const device = inWindow.filter(r => /^capacitor-device\./.test(chunkName(r.path)));
        const failures = [];
        if (platform !== 'ios') failures.push(`Capacitor platform is ${platform}, expected ios`);
        if (!introStillVisible)
            failures.push('the intro left the screen before the settle period ended');
        if (boot.length > 0)
            failures.push(
                `app-boot requested before the first intro slide settled: ${boot.map(r => r.path).join(', ')}`
            );
        if (device.length === 0) failures.push('the Capacitor Device chunk was not requested');
        return { slideVisibleMs, windowEndMs, platform, requests: inWindow, failures };
    } finally {
        await browser.close();
        server.close();
    }
};

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
    const { values } = parseArgs({
        options: {
            build: { type: 'string', default: join(appDir, 'build') },
            'settle-ms': { type: 'string', default: '500' },
        },
    });
    const result = await runFirstLaunchCheck({
        buildDir: values.build,
        settleMs: Number(values['settle-ms']),
    });
    console.log(
        `First intro slide visible at ${result.slideVisibleMs} ms; request window ends at ${result.windowEndMs} ms; Capacitor platform ${result.platform}`
    );
    for (const r of result.requests) console.log(`  ${String(r.ms).padStart(6)} ms  ${r.path}`);
    if (result.failures.length > 0) {
        for (const f of result.failures) console.error(`FAIL: ${f}`);
        process.exit(1);
    }
    console.log('PASS: app-boot was not requested and the Capacitor Device chunk was.');
}
