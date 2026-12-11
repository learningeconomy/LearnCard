import { afterEach, describe, expect, it, vi } from 'vitest';

import { getOpenClient } from '../src/index';

describe('getOpenClient', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('sends an open procedure as one request, without DID-Auth or challenges', async () => {
        const fetchMock = vi.fn(
            async (_url: RequestInfo | URL, _init?: RequestInit) =>
                new Response(JSON.stringify([{ result: { data: { url: 'https://ok' } } }]), {
                    status: 200,
                    headers: { 'content-type': 'application/json' },
                })
        );
        vi.stubGlobal('fetch', fetchMock);

        const client = getOpenClient('https://lca.example/trpc', { 'X-Tenant-Id': 'vetpass' });
        const result = await client.classlink.getAuthorizeUrl.mutate({
            redirectUri: 'https://app.example/auth/classlink/callback',
            codeChallenge: 'a'.repeat(43),
            state: 'state',
            nonce: 'nonce',
        });

        expect(result).toEqual({ url: 'https://ok' });
        expect(fetchMock).toHaveBeenCalledOnce();
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url.toString()).toContain('classlink.getAuthorizeUrl');
        expect(url.toString()).not.toContain('getChallenges');
        const headers = new Headers(init?.headers);
        expect(headers.get('authorization')).toBeNull();
        expect(headers.get('x-tenant-id')).toBe('vetpass');
    });
});
