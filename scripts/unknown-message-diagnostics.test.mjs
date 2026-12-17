import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { recordUnknownMessageFailure } from '../packages/learn-card-base/src/in-app-messages/examples/unknown-message-diagnostics.mjs';

const collect = async (url, matched, all) => {
    const labels = [];
    const v = {
        step: async (_page, label, action) => {
            labels.push(label);
            return action();
        },
    };
    const calls = [];
    const page = {
        url: () => url,
        getByRole: (role, options) => {
            calls.push([role, options]);
            return {
                count: async () => (options?.includeHidden ? all : matched),
            };
        },
    };
    await recordUnknownMessageFailure(v, page);
    return { labels, calls };
};

test('records only fixed route and dialog categories', async () => {
    for (const [url, route] of [
        ['https://example.test/passport?private-token=secret', 'home'],
        ['https://example.test/login?token=secret', 'login'],
        ['https://example.test/m/private-token', 'message'],
        ['https://example.test/private-token', 'other'],
    ]) {
        for (const [matched, all, dialog] of [
            [0, 0, 'none'],
            [1, 1, 'matched'],
            [0, 1, 'excluded'],
        ]) {
            const { labels, calls } = await collect(url, matched, all);
            assert.deepEqual(
                calls,
                matched
                    ? [['dialog', undefined]]
                    : [
                          ['dialog', undefined],
                          ['dialog', { includeHidden: true }],
                      ]
            );
            assert.deepEqual(labels, [
                `unknown-message-route-${route}`,
                `unknown-message-dialog-${dialog}`,
            ]);
            assert.doesNotMatch(JSON.stringify(labels), /private-token|secret|https:/);
        }
    }
});

test('ignores unavailable page state and failed evidence writes', async () => {
    const page = {
        url: () => {
            throw new Error('private-token');
        },
        getByRole: () => {
            throw new Error('private-token');
        },
    };
    await assert.doesNotReject(
        recordUnknownMessageFailure(
            {
                step: () => {
                    throw new Error('private-token');
                },
            },
            page
        )
    );
    const goodPage = {
        url: () => 'https://example.test/login',
        getByRole: () => ({ count: async () => 0 }),
    };
    await assert.doesNotReject(
        recordUnknownMessageFailure(
            {
                step: () => {
                    throw new Error('private-token');
                },
            },
            goodPage
        )
    );
});
