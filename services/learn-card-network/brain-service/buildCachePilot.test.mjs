import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { bundleOptions } from './bundleOptions.mjs';

const require = createRequire(import.meta.url);
const purePlugins = require('./pureEsbuildPlugins.cjs');

test('pilot rejects external resolution and Node options before loading build tools', () => {
    const script = fileURLToPath(new URL('./buildCachePilot.mjs', import.meta.url));
    for (const [name, value] of [
        ['NODE_PATH', '/tmp/brain-pilot-external'],
        ['NODE_OPTIONS', '--no-warnings'],
    ]) {
        const env = { ...process.env, NODE_PATH: '', NODE_OPTIONS: '', [name]: value };
        const child = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
        assert.equal(child.status, 1, child.stderr);
        assert.match(
            child.stderr,
            new RegExp(`Brain cache pilot requires ${name} to be unset or empty`)
        );
        assert.doesNotMatch(child.stderr, /Cannot find package 'esbuild'/);
    }
});

test('normal builds retain the same plugins, order, Sentry options and retry wrapper', () => {
    const originalLoad = Module._load;
    const originalEnv = { ...process.env };
    const sentry = { name: 'sentry-test-plugin' };
    const wrapped = { name: 'sentry-retry-test-plugin' };
    let sentryOptions;
    let retryInput;
    process.env.SENTRY_BUILD_TELEMETRY = 'false';
    process.env.SENTRY_AUTH_TOKEN = 'test-token';
    process.env.SENTRY_ORG = 'test-org';
    process.env.SENTRY_PROJECT = 'test-project';
    Module._load = function (request, ...args) {
        if (request === '@sentry/esbuild-plugin') {
            return { sentryEsbuildPlugin: options => ((sentryOptions = options), sentry) };
        }
        if (request.endsWith('/scripts/sentry-rate-limit-retry.cjs')) {
            return { withSentryRateLimitRetry: plugin => ((retryInput = plugin), wrapped) };
        }
        return originalLoad.call(this, request, ...args);
    };
    try {
        const normalPlugins = require('./esbuildPlugins.cjs');
        assert.deepEqual(normalPlugins, [...purePlugins, wrapped]);
        assert.equal(retryInput, sentry);
        assert.deepEqual(sentryOptions, {
            telemetry: false,
            authToken: 'test-token',
            org: 'test-org',
            project: 'test-project',
        });
    } finally {
        Module._load = originalLoad;
        for (const key of [
            'SENTRY_BUILD_TELEMETRY',
            'SENTRY_AUTH_TOKEN',
            'SENTRY_ORG',
            'SENTRY_PROJECT',
        ]) {
            if (originalEnv[key] === undefined) delete process.env[key];
            else process.env[key] = originalEnv[key];
        }
    }
});

test('DIDKit plugin copies the WASM and wrapper next to either build output', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'brain-pilot-test-'));
    const wasm = join(temporary, 'didkit_wasm_bg.wasm');
    const outdir = join(temporary, 'out');
    const originalResolve = Module._resolveFilename;
    writeFileSync(wasm, 'wasm bytes');
    writeFileSync(join(temporary, 'didkit_wasm.js'), 'wasm wrapper');
    Module._resolveFilename = function (request, ...args) {
        if (request === '@learncard/didkit-plugin/dist/didkit_wasm_bg.wasm') return wasm;
        return originalResolve.call(this, request, ...args);
    };
    try {
        let onEnd;
        purePlugins[1].setup({ initialOptions: { outdir }, onEnd: callback => (onEnd = callback) });
        onEnd();
        assert.equal(readFileSync(join(outdir, 'didkit_wasm_bg.wasm'), 'utf8'), 'wasm bytes');
        assert.equal(
            readFileSync(join(outdir, 'readable-delivery-didkit.mjs'), 'utf8'),
            'wasm wrapper'
        );
    } finally {
        Module._resolveFilename = originalResolve;
        rmSync(temporary, { recursive: true, force: true });
    }
});

test('pilot and normal bundle settings differ only in output directory and plugins', () => {
    for (const environment of ['production', 'test']) {
        const normal = bundleOptions(['normal'], 'dist', environment);
        const pilot = bundleOptions(purePlugins, 'dist-cache-pilot', environment);
        assert.deepEqual({ ...normal, outdir: pilot.outdir, plugins: pilot.plugins }, pilot);
        assert.equal(pilot.minify, environment === 'production');
        assert.equal(pilot.sourcemap, environment === 'production' ? undefined : 'inline');
    }
});
