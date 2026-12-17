// @vitest-environment jsdom
import React from 'react';
import { cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ initWallet: vi.fn() }));

vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: host.initWallet }) }));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        get: { apiEndpoint: () => 'https://local.test/trpc', tenantId: () => 'school' },
    },
}));

import { useClassLinkAuthorizeUrl, useClassLinkExchangeCode } from './firebase';

const renderMutation = <T,>(hook: () => T): T => {
    const client = new QueryClient();
    const wrapper = ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(hook, { wrapper }).result.current;
};

/** Records each request and answers it with `data`, or a tRPC error when `error` is given. */
const stubApi = (response: { data?: unknown; error?: { code: string; httpStatus: number } }) => {
    const requests: Array<{ path: string; headers: Headers; body: unknown }> = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
        requests.push({
            path: new URL(input.toString()).pathname,
            headers: new Headers(init?.headers),
            body: JSON.parse(String(init?.body)),
        });
        const item = response.error
            ? {
                  error: {
                      message: 'Too many sign-in attempts. Please try again later.',
                      code: -32029,
                      data: response.error,
                  },
              }
            : { result: { data: response.data } };
        return new Response(JSON.stringify([item]), {
            status: response.error?.httpStatus ?? 200,
            headers: { 'content-type': 'application/json' },
        });
    });
    return requests;
};

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

describe('ClassLink sign-in calls', () => {
    const exchangeInput = {
        code: 'code',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'https://app.test/auth/classlink/callback',
        nonce: 'nonce',
    };

    it('requests the authorize URL in one unsigned request, without a wallet', async () => {
        const requests = stubApi({ data: { url: 'https://classlink.test/authorize' } });
        const { mutateAsync } = renderMutation(useClassLinkAuthorizeUrl);

        await expect(
            mutateAsync({
                redirectUri: exchangeInput.redirectUri,
                codeChallenge: 'c'.repeat(43),
                state: 'state',
                nonce: 'nonce',
            })
        ).resolves.toEqual({ url: 'https://classlink.test/authorize' });

        expect(host.initWallet).not.toHaveBeenCalled();
        expect(requests.map(request => request.path)).toEqual(['/trpc/classlink.getAuthorizeUrl']);
        expect(requests[0]!.headers.get('Authorization')).toBeNull();
        expect(requests[0]!.headers.get('X-Tenant-Id')).toBe('school');
    });

    it('exchanges the code in one unsigned request, without a wallet', async () => {
        const requests = stubApi({ data: { token: 'custom-token', displayName: 'Student' } });
        const { mutateAsync } = renderMutation(useClassLinkExchangeCode);

        await expect(mutateAsync(exchangeInput)).resolves.toEqual({
            token: 'custom-token',
            displayName: 'Student',
        });

        expect(host.initWallet).not.toHaveBeenCalled();
        expect(requests.map(request => request.path)).toEqual(['/trpc/classlink.exchangeCode']);
        expect(requests[0]!.body).toEqual({ 0: exchangeInput });
        expect(requests[0]!.headers.get('Authorization')).toBeNull();
        expect(requests[0]!.headers.get('X-Tenant-Id')).toBe('school');
    });

    it("keeps the tRPC error code for the callback's error messages", async () => {
        stubApi({ error: { code: 'TOO_MANY_REQUESTS', httpStatus: 429 } });
        const { mutateAsync } = renderMutation(useClassLinkExchangeCode);

        await expect(mutateAsync(exchangeInput)).rejects.toMatchObject({
            data: { code: 'TOO_MANY_REQUESTS' },
            message: 'Too many sign-in attempts. Please try again later.',
        });
    });
});
