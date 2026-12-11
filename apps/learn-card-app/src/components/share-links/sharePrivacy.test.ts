import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
const capture = vi.hoisted(() => ({
    stop: vi.fn(),
    analytics: vi.fn(async () => undefined),
    logger: vi.fn(),
}));
vi.mock('@sentry/react', () => ({ getReplay: () => ({ stop: capture.stop }) }));
vi.mock('@capacitor-firebase/analytics', () => ({
    FirebaseAnalytics: { setEnabled: capture.analytics },
}));
vi.mock('learn-card-base/logging/logger', () => ({
    configureLoggerContext: capture.logger,
    getLogger: () => ({ debug: vi.fn(), error: vi.fn() }),
}));
import {
    scrubShareTelemetry,
    isShareViewerPath,
    enterSharePrivacy,
    isSharePrivateSession,
    useSharePrivateSession,
} from './sharePrivacy';
describe('share privacy', () => {
    it.each([
        ['/s', true],
        ['/s/', true],
        ['/s/abc', true],
        ['/settings', false],
        ['/share-boost', false],
        ['/wallet/s/abc', false],
    ])('recognizes only the private viewer prefix: %s', (pathname, expected) => {
        expect(isShareViewerPath(pathname)).toBe(expected);
    });
    it('scrubs initial URLs, router breadcrumbs, and nested error text without changing the address bar', () => {
        const before = window.location.href;
        const event = {
            request: { url: 'https://tenant.example/s/abc#secret' },
            data: { from: '/s/abc#other', to: '/home' },
            message: 'Failed https://tenant.example/s/abc?x=1#key',
        };
        const result = scrubShareTelemetry(event);
        expect(JSON.stringify(result)).not.toMatch(/secret|other|#key/);
        expect(event.request.url).toContain('#secret');
        expect(window.location.href).toBe(before);
    });
    it('scrubs Recognition consent links, encoded login returns, and RPC error URLs', () => {
        const ticket = 'a'.repeat(43);
        const consentUrl = `/recognition/connect?request=${ticket}`;
        const loginReturn = `/login?redirectTo=${encodeURIComponent(consentUrl)}`;
        const event = {
            request: {
                url: consentUrl,
                query_string: `request=${ticket}`,
                data: { request: ticket },
            },
            breadcrumbs: [{ data: { from: consentUrl, to: loginReturn } }],
            exception: {
                message: `Failed /trpc/recognitionOAuth.getConsent,profile.getProfile?input=${encodeURIComponent(JSON.stringify({ request: ticket }))}`,
            },
        };

        const safeEvent = scrubShareTelemetry(event);
        expect(JSON.stringify(safeEvent)).not.toContain(ticket);
        expect(safeEvent.request.url).toBe('/recognition/connect?[redacted]');
        expect(safeEvent.breadcrumbs[0]?.data.to).toContain('/login?redirectTo=');
        expect(event.breadcrumbs[0]?.data.to).toBe(loginReturn);
    });
    it('scrubs cyclic telemetry without overflowing the stack', () => {
        const event: Record<string, unknown> = { message: 'Failed /s/abc#secret' };
        event.self = event;
        event.list = [event, { parent: event }];
        const shared = { url: '/s/abc#shared' };
        event.a = shared;
        event.b = shared;
        const result = scrubShareTelemetry(event);
        expect(result.self).toBe('[Circular]');
        expect(result.list).toEqual(['[Circular]', { parent: '[Circular]' }]);
        expect(result.a).toEqual({ url: '/s/abc#[redacted]' });
        expect(result.b).toBe('[Shared]');
        expect(JSON.stringify(result)).not.toMatch(/secret|#shared/);
    });
    it('serializes shared cyclic subgraphs to a bounded, scrubbed payload', () => {
        // Each node points twice to the next; reusing clones made JSON.stringify walk 2^22 paths.
        let reads = 0;
        const nodes = Array.from({ length: 22 }, (_, index) => {
            const node: Record<string, unknown> = {};
            Object.defineProperty(node, 'url', {
                enumerable: true,
                get: () => {
                    reads += 1;
                    return `/s/node-${index}#secret-${index}`;
                },
            });
            return node;
        });
        nodes.forEach((node, index) => {
            const next = nodes[index + 1] ?? nodes[0];
            node.left = next;
            node.right = next;
        });
        const serialized = JSON.stringify(scrubShareTelemetry({ request: { data: nodes[0] } }));
        expect(reads).toBe(nodes.length);
        expect(serialized.length).toBeLessThan(2048);
        expect(serialized).not.toMatch(/secret/);
        expect(serialized.match(/\/s\/node-\d+#\[redacted\]/g)).toHaveLength(nodes.length);
        expect(serialized.match(/"\[Shared\]"/g)).toHaveLength(nodes.length - 1);
        expect(serialized.match(/"\[Circular\]"/g)).toHaveLength(2);
    });
    it('keeps Date values intact', () => {
        const timestamp = new Date('2026-11-01T00:00:00Z');
        expect(scrubShareTelemetry({ timestamp }).timestamp).toBe(timestamp);
    });
    it('updates mounted privacy consumers after render without repeating capture resets', async () => {
        const { result, unmount } = renderHook(() => useSharePrivateSession());
        expect(result.current).toBe(false);
        await act(async () => {
            enterSharePrivacy();
            enterSharePrivacy();
        });
        expect(capture.stop).toHaveBeenCalledOnce();
        expect(result.current).toBe(true);
        unmount();
    });
    it('keeps capture disabled for the rest of the document', () => {
        enterSharePrivacy();
        expect(isSharePrivateSession()).toBe(true);
    });
    it('configures capture on initial viewer routes even when privacy starts enabled', async () => {
        const previous = window.location.href;
        try {
            window.history.replaceState(null, '', '/s/example');
            vi.resetModules();
            vi.clearAllMocks();
            const privacy = await import('./sharePrivacy');
            expect(privacy.isSharePrivateSession()).toBe(true);
            privacy.enterSharePrivacy();
            privacy.enterSharePrivacy();
            expect(capture.stop).toHaveBeenCalledOnce();
        } finally {
            window.history.replaceState(null, '', previous);
        }
    });
});
