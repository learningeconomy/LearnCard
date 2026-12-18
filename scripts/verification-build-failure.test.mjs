import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { classifyVerificationBuildFailure } from './verification-build-failure.mjs';

const withLog = async (contents, action) => {
    const directory = await mkdtemp(join(tmpdir(), 'verify-build-test-'));
    try {
        const path = join(directory, 'build.log');
        if (contents !== undefined) await writeFile(path, contents);
        await action(path, directory);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
};

const cases = [
    ['daemon-unavailable', 'ERROR: Cannot connect to the Docker daemon at unix:///private.sock'],
    ['disk-full', '#3 ERROR: write /private-token: no space left on device'],
    ['dns-failure', '#3 ERROR: lookup registry.example on 10.0.0.1:53: no such host'],
    ['registry-auth', '#3 ERROR: unauthorized: authentication required'],
    ['registry-rate-limit', '#3 ERROR: toomanyrequests: private-token'],
    ['tls-certificate', '#3 ERROR: x509: certificate signed by unknown authority'],
    ['connection-timeout', '#3 ERROR: failed to resolve source: i/o timeout'],
    ['connection-refused', '#3 ERROR: dial tcp 10.0.0.1:443: connect: connection refused'],
    [
        'build-step-failed',
        'ERROR: failed to solve: process "bun build" did not complete successfully: exit code: 1',
    ],
];

test('recognizes fixed Docker failure signatures without returning log contents', async () => {
    for (const [category, line] of cases) {
        await withLog(
            `\u001b[31m${line}\u001b[0m https://private-token.invalid/path\n`,
            async path => {
                const result = await classifyVerificationBuildFailure(path);
                assert.deepEqual(result, { status: 'classified', categories: [category] });
                assert.doesNotMatch(
                    JSON.stringify(result),
                    /private|https|registry\.example|10\.0\.0/
                );
            }
        );
    }
});

test('retains each matching category only once', async () => {
    await withLog(
        'ERROR: no space left on device\nERROR: no space left on device\nERROR: i/o timeout\n',
        async path => {
            assert.deepEqual(await classifyVerificationBuildFailure(path), {
                status: 'classified',
                categories: ['disk-full', 'connection-timeout'],
            });
        }
    );
});

test('distinguishes unknown, empty, missing and unavailable logs', async () => {
    await withLog(
        'build succeeded, no space left on device in documentation\nERROR: private-token\n',
        async path => {
            assert.deepEqual(await classifyVerificationBuildFailure(path), {
                status: 'unknown',
                categories: [],
            });
        }
    );
    await withLog('', async path => {
        assert.deepEqual(await classifyVerificationBuildFailure(path), {
            status: 'empty',
            categories: [],
        });
    });
    await withLog(undefined, async (path, directory) => {
        assert.deepEqual(await classifyVerificationBuildFailure(path), {
            status: 'missing',
            categories: [],
        });
        assert.deepEqual(await classifyVerificationBuildFailure(directory), {
            status: 'unavailable',
            categories: [],
        });
        await symlink(directory, path);
        assert.deepEqual(await classifyVerificationBuildFailure(path), {
            status: 'unavailable',
            categories: [],
        });
    });
});

test('reads only the final MiB and discards a truncated first line', async () => {
    const first = 'ERROR: no space left on device\n';
    const tail = `ERROR: ${'x'.repeat(1024 * 1024)}\nERROR: i/o timeout\n`;
    await withLog(first + tail, async path => {
        assert.deepEqual(await classifyVerificationBuildFailure(path), {
            status: 'classified',
            categories: ['connection-timeout'],
        });
    });
});

test('handles long adversarial lines without backtracking', async () => {
    const log = `ERROR: ${'process '.repeat(64_000)}not a build failure\n`;
    await withLog(log, async path => {
        // Run in a subprocess so a regex regression can be terminated even if it blocks the loop.
        const { stdout } = await promisify(execFile)(
            process.execPath,
            [
                '--input-type=module',
                '-e',
                "import { classifyVerificationBuildFailure } from './scripts/verification-build-failure.mjs'; console.log(JSON.stringify(await classifyVerificationBuildFailure(process.argv[1])));",
                path,
            ],
            { timeout: 5000 }
        );
        assert.deepEqual(JSON.parse(stdout), { status: 'unknown', categories: [] });
    });
});
