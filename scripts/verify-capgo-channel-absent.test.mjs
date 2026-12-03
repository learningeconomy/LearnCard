import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyCapgoChannelAbsent } from './verify-capgo-channel-absent.mjs';

const appId = 'com.learncard.app';
const channel = 'pr-123';
const token = 'test-token-never-log';
const options = { appId, channel, token };
const response = (body, status = 200) => ({ status, json: async () => body });
const page = number => Array.from({ length: 50 }, (_, i) => ({ name: `other-${number}-${i}` }));

test('authenticates the documented endpoint and checks every page for an exact name', async () => {
    const requests = [];
    const fetchImpl = async (url, init) => {
        requests.push({ url, init });
        return response(requests.length === 1 ? page(0) : [{ name: 'pr-1234' }]);
    };
    assert.equal(await verifyCapgoChannelAbsent({ ...options, fetchImpl }), true);
    assert.deepEqual(
        requests.map(item => item.url.searchParams.get('page')),
        ['0', '1']
    );
    for (const { url, init } of requests) {
        assert.equal(`${url.origin}${url.pathname}`, 'https://api.capgo.app/channel/');
        assert.equal(url.searchParams.get('app_id'), appId);
        assert.equal(init.headers.authorization, token);
        assert.equal(init.redirect, 'error');
        assert.ok(init.signal instanceof AbortSignal);
    }
});

test('returns false for a channel on a later page', async () => {
    let requests = 0;
    const fetchImpl = async () => response(++requests === 1 ? page(0) : [{ name: channel }]);
    assert.equal(await verifyCapgoChannelAbsent({ ...options, fetchImpl }), false);
    assert.equal(requests, 2);
});

test('fails closed for all HTTP failures and malformed responses', async () => {
    for (const body of [
        null,
        {},
        [null],
        [{}],
        [{ name: '' }],
        [{ name: '  ' }],
        Array.from({ length: 51 }, () => ({ name: 'x' })),
    ]) {
        await assert.rejects(
            verifyCapgoChannelAbsent({ ...options, fetchImpl: async () => response(body) })
        );
    }
    for (const status of [201, 301, 401, 403, 404, 429, 500]) {
        await assert.rejects(
            verifyCapgoChannelAbsent({ ...options, fetchImpl: async () => response([], status) })
        );
    }
    await assert.rejects(
        verifyCapgoChannelAbsent({
            ...options,
            fetchImpl: async () => ({
                status: 200,
                json: async () => {
                    throw new Error('bad json');
                },
            }),
        })
    );
});

test('fails closed on network errors without exposing transport details or tokens', async () => {
    await assert.rejects(
        verifyCapgoChannelAbsent({
            ...options,
            fetchImpl: async () => {
                throw new Error(`network ${token}`);
            },
        }),
        error => error.message === 'Unable to verify the Capgo channel list'
    );
});

test('aborts a request that exceeds its timeout', async () => {
    const keepAlive = setTimeout(() => {}, 1000);
    try {
        await assert.rejects(
            verifyCapgoChannelAbsent({
                ...options,
                timeoutMs: 10,
                fetchImpl: async (_url, { signal }) =>
                    new Promise((_, reject) => {
                        signal.addEventListener('abort', () => reject(signal.reason), {
                            once: true,
                        });
                    }),
            }),
            /Unable to verify/
        );
    } finally {
        clearTimeout(keepAlive);
    }
});

test('fails closed when the page limit is reached', async () => {
    let requests = 0;
    await assert.rejects(
        verifyCapgoChannelAbsent({ ...options, fetchImpl: async () => response(page(requests++)) }),
        /page limit/
    );
    assert.equal(requests, 100);
});

test('CLI rejects missing token without exposing environment values', () => {
    const script = fileURLToPath(new URL('./verify-capgo-channel-absent.mjs', import.meta.url));
    const { CAPGO_TOKEN: _ignored, ...env } = process.env;
    const result = spawnSync(process.execPath, [script, appId, channel], { env, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /token are required/);
});
