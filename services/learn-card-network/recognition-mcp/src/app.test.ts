import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecognitionMcpApp } from './app';
import { recognitionBatchCardResource } from './batch-card';
import {
    createRecognitionMcpAuth,
    RECOGNITION_AUTHOR_SCOPE,
    RECOGNITION_DRAFT_SCOPE,
    type RecognitionOAuthClaims,
} from './auth';
import type { RecognitionBrain } from './brain';

const issuerUrl = 'https://auth.recognition.example.test';
const resourceUrl = 'https://recognition.example.test/';
const identity = { subject: 'subject-1', clientId: 'client-1' };
const grantId = 'grant-1';
const replacementGrantId = 'grant-2';
const grantBinding = { ...identity, grantId };
const redirectUri = 'https://client.example.test/oauth/callback';
const draftInput = {
    boostId: '5e916240-95e0-418b-a429-a87924caf28a',
    recipientProfileId: 'recipient',
    evidenceRefs: ['PR-123'],
};
const receipt = {
    draftId: 'e57f036a-955a-4e2e-8cc9-28f240120132',
    expiresAt: '2026-12-03T18:00:00.000Z',
};
const templates = {
    records: [{ boostId: draftInput.boostId, name: 'Engineering review', status: 'LIVE' as const }],
};

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const encode = (input: unknown) => Buffer.from(JSON.stringify(input)).toString('base64url');
const header = encode({ alg: 'EdDSA', typ: 'at+jwt' });

const mintFixture = (overrides: Partial<RecognitionOAuthClaims> = {}, signingKey = privateKey) => {
    const claims = encode({
        issuer: issuerUrl,
        audience: resourceUrl,
        ...grantBinding,
        scopes: [RECOGNITION_DRAFT_SCOPE],
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        ...overrides,
    });
    const input = `${header}.${claims}`;
    return `${input}.${sign(null, Buffer.from(input), signingKey).toString('base64url')}`;
};

const verifyFixture = async (token: string): Promise<RecognitionOAuthClaims | null> => {
    const [scheme, claims, signature, extra] = token.split('.');
    if (scheme !== header || !claims || !signature || extra !== undefined) return null;
    if (
        !verify(
            null,
            Buffer.from(`${scheme}.${claims}`),
            publicKey,
            Buffer.from(signature, 'base64url')
        )
    ) {
        return null;
    }
    return JSON.parse(Buffer.from(claims, 'base64url').toString());
};

const verifyOAuthAccessToken = vi.fn(verifyFixture);
const resolveGrant =
    vi.fn<(binding: typeof grantBinding, accessToken: string) => Promise<string | null>>();
const listRecognitionTemplates = vi.fn<RecognitionBrain['listRecognitionTemplates']>();
const draftRecognition = vi.fn<RecognitionBrain['draftRecognition']>();
const onEvent = vi.fn();
const brain = { listRecognitionTemplates, draftRecognition };
const auth = {
    issuerUrl,
    resourceUrl,
    verifyOAuthAccessToken,
    resolveGrant,
    getClient: async (clientId: string) =>
        clientId === identity.clientId
            ? {
                  client_id: clientId,
                  redirect_uris: [redirectUri],
                  token_endpoint_auth_method: 'none',
              }
            : undefined,
};

let server: Server;
let loopback: string;

beforeAll(async () => {
    const app = createRecognitionMcpApp({ auth, brain, onEvent });
    server = await new Promise<Server>(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    loopback = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()));
});

beforeEach(() => {
    vi.resetAllMocks();
    verifyOAuthAccessToken.mockImplementation(verifyFixture);
    resolveGrant.mockResolvedValue(grantId);
    listRecognitionTemplates.mockResolvedValue(templates);
    draftRecognition.mockResolvedValue(receipt);
});

const rpc = (
    token: string | undefined,
    method = 'tools/list',
    params: unknown = {},
    { signal, origin }: { signal?: AbortSignal; origin?: string } = {},
    endpoint = loopback
) =>
    fetch(endpoint + '/', {
        method: 'POST',
        headers: {
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            ...(origin ? { origin } : {}),
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal,
    });

describe('Recognition MCP HTTP authentication', () => {
    it('registers approval as an app-only action and routes it through the verified draft binding', async () => {
        const siteOrigin = 'https://learncard.example.test';
        const batchId = 'a'.repeat(64);
        const status = {
            batchId,
            draftCount: 1,
            expiresAt: receipt.expiresAt,
            nominations: [
                { draftId: receipt.draftId, recipientProfileId: 'recipient', status: 'approved' },
            ],
        };
        const approveCardBatch = vi.fn().mockResolvedValue(status);
        const app = createRecognitionMcpApp({
            auth,
            brain,
            batchReview: {
                siteOrigin,
                brain: { assembleBatch: vi.fn(), getBatchStatus: vi.fn(), approveCardBatch },
            },
        });
        const scopedServer = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        try {
            const endpoint = 'http://127.0.0.1:' + (scopedServer.address() as AddressInfo).port;
            const token = mintFixture();
            const catalog = await rpc(token, 'tools/list', {}, undefined, endpoint);
            const {
                result: { tools },
            } = await catalog.json();
            const approval = tools.find(
                (tool: { name: string }) => tool.name === 'approve_recognition_batch'
            );
            expect(approval?._meta).toEqual({
                ui: { visibility: ['app'] },
                securitySchemes: [{ type: 'oauth2', scopes: [RECOGNITION_DRAFT_SCOPE] }],
            });
            const openReview = tools.find(
                (tool: { name: string }) => tool.name === 'get_recognition_batch_status'
            );
            expect(openReview?._meta).toMatchObject({
                ui: { resourceUri: recognitionBatchCardResource.uri },
            });

            const resource = await rpc(
                token,
                'resources/read',
                { uri: recognitionBatchCardResource.uri },
                undefined,
                endpoint
            );
            expect(await resource.json()).toMatchObject({
                result: {
                    contents: [
                        { _meta: { 'openai/widgetCSP': { redirect_domains: [siteOrigin] } } },
                    ],
                },
            });

            const input = {
                batchId,
                verifier: 'b'.repeat(64),
                selectedDraftIds: [receipt.draftId],
            };
            const call = { name: 'approve_recognition_batch', arguments: input };
            const denied = await rpc(
                mintFixture({ scopes: [] }),
                'tools/call',
                call,
                undefined,
                endpoint
            );
            expect(denied.status).toBe(403);
            expect(approveCardBatch).not.toHaveBeenCalled();

            const approved = await rpc(token, 'tools/call', call, undefined, endpoint);
            expect(await approved.json()).toMatchObject({ result: { structuredContent: status } });
            expect(approveCardBatch).toHaveBeenCalledExactlyOnceWith(
                { clientId: identity.clientId, grantId },
                input,
                expect.any(AbortSignal)
            );
        } finally {
            await new Promise<void>(resolve => scopedServer.close(() => resolve()));
        }
    });

    it('restricts browser requests to the configured Recognition origin', async () => {
        const token = mintFixture();
        const forbidden = await rpc(
            token,
            'tools/list',
            {},
            { origin: 'https://other.example.test' }
        );
        expect(forbidden.status).toBe(403);
        expect(verifyOAuthAccessToken).not.toHaveBeenCalled();
        expect(resolveGrant).not.toHaveBeenCalled();

        const allowed = await rpc(token, 'tools/list', {}, { origin: new URL(resourceUrl).origin });
        expect(allowed.status).toBe(200);
        expect(await allowed.json()).toHaveProperty('result.tools');
        expect(verifyOAuthAccessToken).toHaveBeenCalledOnce();
    });

    it('advertises Recognition’s exact root resource in discovery and bearer challenges', async () => {
        const discovery = await fetch(`${loopback}/.well-known/oauth-protected-resource`);
        expect(discovery.status).toBe(200);
        expect(await discovery.json()).toMatchObject({
            resource: resourceUrl,
            authorization_servers: [issuerUrl],
            scopes_supported: [RECOGNITION_DRAFT_SCOPE],
        });
        const authorizationServer = await fetch(
            `${loopback}/.well-known/oauth-authorization-server`
        );
        expect(await authorizationServer.json()).toMatchObject({ issuer: issuerUrl });

        const response = await rpc(undefined);
        expect(response.status).toBe(401);
        expect(response.headers.get('www-authenticate')).toContain(
            `resource_metadata="${resourceUrl}.well-known/oauth-protected-resource"`
        );
        expect(verifyOAuthAccessToken).not.toHaveBeenCalled();
        expect(resolveGrant).not.toHaveBeenCalled();
    });

    it.each([
        { audience: 'https://passport.example.test/' },
        { audience: 'https://hcp.example.test/' },
        { audience: `${resourceUrl}mcp` },
        { issuer: 'https://unexpected.example.test/' },
        { issuer: `${issuerUrl}/` },
        { subject: '' },
        { clientId: '' },
        { grantId: undefined },
        { grantId: '' },
        { grantId: ' grant-1' },
        { expiresAt: 0 },
        { expiresAt: Number.POSITIVE_INFINITY },
    ])('rejects verified claims outside the Recognition contract %o', async overrides => {
        const response = await rpc(mintFixture(overrides));

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ error: 'invalid_token' });
        expect(resolveGrant).not.toHaveBeenCalled();
    });

    it('rejects a JWT from another signer and rejects a Brain-style bearer', async () => {
        const wrongSigner = generateKeyPairSync('ed25519').privateKey;
        const forged = await rpc(mintFixture({}, wrongSigner));
        expect(forged.status).toBe(401);
        const brainFixture = `${encode({ alg: 'EdDSA' })}.${encode({
            vp: { holder: 'did:web:example.test:users:org' },
            nonce: 'auth-grant:recognition:draft:example',
        })}.signature`;
        expect((await rpc(brainFixture)).status).toBe(401);
        expect(resolveGrant).not.toHaveBeenCalled();
    });

    it.each([{ scopes: [] }, { scopes: ['recognition:*'] }, { scopes: ['recognition:issue'] }])(
        'rejects a token without the exact draft scope %o',
        async ({ scopes }) => {
            const response = await rpc(mintFixture({ scopes }));

            expect(response.status).toBe(403);
            expect(await response.json()).toMatchObject({ error: 'insufficient_scope' });
            expect(resolveGrant).not.toHaveBeenCalled();
        }
    );

    it('requests only the missing scope from its own metadata after verifying the other scope', async () => {
        const authorGrantId = 'author-grant';
        const publishRecognitionTemplate = vi.fn();
        const app = createRecognitionMcpApp({
            auth: {
                ...auth,
                resolveAuthorGrant: async ({ grantId }) =>
                    grantId === authorGrantId ? grantId : null,
            },
            brain,
            authorBrain: { draftRecognitionTemplate: vi.fn(), publishRecognitionTemplate },
        });
        const scopedServer = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });
        try {
            const endpoint = 'http://127.0.0.1:' + (scopedServer.address() as AddressInfo).port;
            const draftOnly = mintFixture();
            const authorOnly = mintFixture({ authorGrantId, scopes: [RECOGNITION_AUTHOR_SCOPE] });
            const cases = [
                {
                    token: draftOnly,
                    tool: {
                        name: 'publish_recognition_template',
                        arguments: { boostId: draftInput.boostId },
                    },
                    scope: RECOGNITION_AUTHOR_SCOPE,
                },
                {
                    token: authorOnly,
                    tool: { name: 'list_recognition_templates', arguments: {} },
                    scope: RECOGNITION_DRAFT_SCOPE,
                },
            ];
            const metadata = new URL('.well-known/oauth-protected-resource', resourceUrl).href;
            for (const { token, tool, scope } of cases) {
                const result = await rpc(token, 'tools/call', tool, undefined, endpoint);
                expect(result.status).toBe(200);
                const response = await result.json();
                expect(response).toMatchObject({
                    result: {
                        structuredContent: { error: { code: 'unauthorized' } },
                        _meta: {
                            'mcp/www_authenticate': [
                                'Bearer resource_metadata="' +
                                    metadata +
                                    '", error="insufficient_scope", ' +
                                    'error_description="Authorize this Recognition action", scope="' +
                                    scope +
                                    '"',
                            ],
                        },
                        isError: true,
                    },
                });
                expect(JSON.stringify(response)).not.toContain(token);
            }
            expect(publishRecognitionTemplate).not.toHaveBeenCalled();
            expect(listRecognitionTemplates).not.toHaveBeenCalled();

            const unverified = await rpc(
                mintFixture({ audience: 'https://other.example.test/' }),
                'tools/call',
                cases[0]?.tool,
                undefined,
                endpoint
            );
            expect(unverified.status).toBe(401);
            expect(await unverified.json()).toMatchObject({ error: 'invalid_token' });

            const published = {
                boostId: draftInput.boostId,
                boostUri: 'lc:network:example.test/trpc:boost:' + draftInput.boostId,
                name: 'Reviewed badge',
                status: 'PROVISIONAL',
            };
            publishRecognitionTemplate.mockResolvedValueOnce(published);
            const publish = (lock?: boolean) =>
                rpc(
                    authorOnly,
                    'tools/call',
                    {
                        name: 'publish_recognition_template',
                        arguments: {
                            boostId: draftInput.boostId,
                            ...(lock === undefined ? {} : { lock }),
                        },
                    },
                    undefined,
                    endpoint
                );
            await expect((await publish()).json()).resolves.toMatchObject({
                result: { structuredContent: published },
            });
            publishRecognitionTemplate.mockResolvedValueOnce({ ...published, status: 'LIVE' });
            await expect((await publish(true)).json()).resolves.toMatchObject({
                result: { structuredContent: { ...published, status: 'LIVE' } },
            });
            expect(
                publishRecognitionTemplate.mock.calls.map(([, arguments_]) => arguments_)
            ).toEqual([
                { boostId: draftInput.boostId },
                { boostId: draftInput.boostId, lock: true },
            ]);
        } finally {
            await new Promise<void>(resolve => scopedServer.close(() => resolve()));
        }
    });

    it('requires a live grant before returning the MCP tool catalog', async () => {
        resolveGrant.mockResolvedValue(null);

        const response = await rpc(mintFixture());

        expect(response.status).toBe(401);
        expect(resolveGrant).toHaveBeenCalledExactlyOnceWith(grantBinding, expect.any(String));
        expect(listRecognitionTemplates).not.toHaveBeenCalled();
        expect(draftRecognition).not.toHaveBeenCalled();
    });

    it('keeps two live grants for the same OAuth identity separate', async () => {
        resolveGrant.mockImplementation(async ({ grantId: requested }) =>
            requested === grantId || requested === replacementGrantId ? requested : null
        );
        const params = { name: 'draft_recognition', arguments: draftInput };
        const results = await Promise.all([
            rpc(mintFixture(), 'tools/call', params),
            rpc(mintFixture({ grantId: replacementGrantId }), 'tools/call', params),
        ]);

        expect(results.map(result => result.status)).toEqual([200, 200]);
        expect(resolveGrant).toHaveBeenCalledWith(grantBinding, expect.any(String));
        expect(resolveGrant).toHaveBeenCalledWith(
            { ...identity, grantId: replacementGrantId },
            expect.any(String)
        );
        expect(draftRecognition).toHaveBeenCalledTimes(2);
        expect(draftRecognition).toHaveBeenCalledWith(
            { grantId, clientId: identity.clientId },
            draftInput,
            expect.any(AbortSignal)
        );
        expect(draftRecognition).toHaveBeenCalledWith(
            { grantId: replacementGrantId, clientId: identity.clientId },
            draftInput,
            expect.any(AbortSignal)
        );
    });

    it('denies a revoked grant while a separate grant for the same identity remains live', async () => {
        resolveGrant.mockImplementation(async ({ grantId: requested }) =>
            requested === replacementGrantId ? replacementGrantId : null
        );
        const params = { name: 'draft_recognition', arguments: draftInput };

        const revoked = await rpc(mintFixture(), 'tools/call', params);
        expect(revoked.status).toBe(401);
        expect(await revoked.json()).toMatchObject({ error: 'invalid_token' });

        const live = await rpc(mintFixture({ grantId: replacementGrantId }), 'tools/call', params);
        expect(live.status).toBe(200);
        expect(draftRecognition).toHaveBeenCalledExactlyOnceWith(
            { grantId: replacementGrantId, clientId: identity.clientId },
            draftInput,
            expect.any(AbortSignal)
        );
    });

    it('denies a resolver response that remaps the token to a replacement grant', async () => {
        resolveGrant.mockResolvedValue(replacementGrantId);

        const response = await rpc(mintFixture(), 'tools/call', {
            name: 'draft_recognition',
            arguments: draftInput,
        });

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ error: 'invalid_token' });
        expect(resolveGrant).toHaveBeenCalledExactlyOnceWith(grantBinding, expect.any(String));
        expect(draftRecognition).not.toHaveBeenCalled();
    });

    it('reports a grant lookup outage without leaking verifier details', async () => {
        resolveGrant.mockRejectedValue(new Error('PRIVATE_GRANT_LOOKUP_FAILURE'));

        const response = await rpc(mintFixture());

        expect(response.status).toBe(500);
        expect(await response.text()).not.toContain('PRIVATE_GRANT_LOOKUP_FAILURE');
        expect(onEvent).toHaveBeenCalledExactlyOnceWith('error', 'auth_verification_failed');
    });

    it('lists and calls the two tools with only the verified binding', async () => {
        const token = mintFixture();
        const listing = await rpc(token);
        expect(listing.status).toBe(200);
        const toolList = await listing.json();
        expect(toolList.result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
            'draft_recognition',
            'list_recognition_templates',
        ]);

        const list = await rpc(token, 'tools/call', {
            name: 'list_recognition_templates',
            arguments: {},
        });
        expect(list.status).toBe(200);
        expect(await list.json()).toMatchObject({ result: { structuredContent: templates } });
        expect(listRecognitionTemplates).toHaveBeenCalledExactlyOnceWith(
            { grantId, clientId: identity.clientId },
            { limit: 20 },
            expect.any(AbortSignal)
        );

        const draft = await rpc(token, 'tools/call', {
            name: 'draft_recognition',
            arguments: draftInput,
        });
        expect(draft.status).toBe(200);
        expect(await draft.json()).toMatchObject({ result: { structuredContent: receipt } });
        expect(draftRecognition).toHaveBeenCalledExactlyOnceWith(
            { grantId, clientId: identity.clientId },
            draftInput,
            expect.any(AbortSignal)
        );
        expect(resolveGrant.mock.calls).toEqual([
            [grantBinding, token],
            [grantBinding, token],
            [grantBinding, token],
        ]);
    });

    it('proxies an authorization request with the Recognition resource and PKCE challenge', async () => {
        const request = new URL('/authorize', loopback);
        const challenge = 'a'.repeat(43);
        request.search = new URLSearchParams({
            client_id: identity.clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            code_challenge_method: 'S256',
            code_challenge: challenge,
            scope: RECOGNITION_DRAFT_SCOPE,
            resource: resourceUrl,
        }).toString();

        const response = await fetch(request, { redirect: 'manual' });
        expect(response.status).toBe(302);

        const location = new URL(response.headers.get('location')!);
        expect(location.origin).toBe(new URL(issuerUrl).origin);
        expect(location.pathname).toBe('/oauth/authorize');
        expect(location.searchParams.get('resource')).toBe(resourceUrl);
        expect(location.searchParams.get('code_challenge')).toBe(challenge);
        expect(location.searchParams.get('scope')).toBe(RECOGNITION_DRAFT_SCOPE);
    });

    it('keeps the token exchange at the configured authorization server', async () => {
        const upstreamRequests: { path: string | undefined; body: string }[] = [];
        const upstream = createServer(async (request, response) => {
            const chunks: Buffer[] = [];
            for await (const chunk of request) chunks.push(chunk);
            upstreamRequests.push({ path: request.url, body: Buffer.concat(chunks).toString() });
            if (request.url === '/oauth/token') {
                response.writeHead(307, { location: '/unexpected-destination' }).end();
            } else {
                response.writeHead(200, { 'content-type': 'application/json' });
                response.end(
                    JSON.stringify({ access_token: 'fixture-token', token_type: 'Bearer' })
                );
            }
        });
        await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));

        try {
            const { port } = upstream.address() as AddressInfo;
            const { provider } = createRecognitionMcpAuth({
                ...auth,
                authorizationServerUrl: `http://127.0.0.1:${port}`,
            });
            const client = await auth.getClient(identity.clientId);
            if (!client) throw new Error('OAuth fixture client unavailable');

            await expect(
                provider.exchangeAuthorizationCode(
                    client,
                    'fixture-code',
                    'fixture-verifier',
                    redirectUri,
                    new URL(resourceUrl)
                )
            ).rejects.toThrow();

            expect(upstreamRequests).toHaveLength(1);
            expect(upstreamRequests[0]?.path).toBe('/oauth/token');
            const request = new URLSearchParams(upstreamRequests[0]?.body);
            expect(request.get('resource')).toBe(resourceUrl);
            expect(request.get('code_verifier')).toBe('fixture-verifier');
        } finally {
            await new Promise<void>(resolve => upstream.close(() => resolve()));
        }
    });

    it('aborts the in-flight tool when its HTTP request disconnects', async () => {
        const onAbort = vi.fn();
        draftRecognition.mockImplementation(
            (_binding, _input, signal) =>
                new Promise(resolve => {
                    signal?.addEventListener(
                        'abort',
                        () => {
                            onAbort();
                            resolve(receipt);
                        },
                        { once: true }
                    );
                })
        );
        const controller = new AbortController();
        const request = rpc(
            mintFixture(),
            'tools/call',
            {
                name: 'draft_recognition',
                arguments: draftInput,
            },
            { signal: controller.signal }
        );
        const disconnected = expect(request).rejects.toMatchObject({ name: 'AbortError' });

        try {
            await vi.waitFor(() => expect(draftRecognition).toHaveBeenCalledOnce());
        } finally {
            controller.abort();
        }
        await disconnected;
        await vi.waitFor(() => expect(onAbort).toHaveBeenCalledOnce());
    });

    it.each([
        'http://recognition.example.test/',
        `${resourceUrl}mcp`,
        `${resourceUrl}?query`,
        `${resourceUrl}?`,
        `${resourceUrl}#`,
    ])('fails startup for a non-root or insecure remote resource %s', invalidResourceUrl => {
        expect(() =>
            createRecognitionMcpApp({
                auth: { ...auth, resourceUrl: invalidResourceUrl },
                brain,
            })
        ).toThrow(TypeError);
    });

    it.each([
        { issuerUrl: 'https://AUTH.recognition.example.test' },
        { issuerUrl: 'https://user:password@auth.recognition.example.test/' },
        { issuerUrl: `${issuerUrl}#` },
        { authorizationServerUrl: 'http://auth.recognition.example.test/' },
        { authorizationServerUrl: `${issuerUrl}?` },
        { tokenPath: '@different-origin.example.test/token' },
    ])('rejects invalid or insecure authorization server configuration', overrides => {
        expect(() => createRecognitionMcpApp({ auth: { ...auth, ...overrides }, brain })).toThrow(
            TypeError
        );
    });
});

describe('Recognition MCP tool responses', () => {
    it.each([
        {
            name: 'list_recognition_templates',
            input: {},
            mockResponse: () =>
                listRecognitionTemplates.mockResolvedValueOnce({
                    records: [{ boostId: 'invalid-template-id', status: 'LIVE' }],
                }),
        },
        {
            name: 'draft_recognition',
            input: draftInput,
            mockResponse: () =>
                draftRecognition.mockResolvedValueOnce({ ...receipt, expiresAt: 'invalid-expiry' }),
        },
    ])('reports an invalid Brain response from $name as an upstream failure', async testCase => {
        testCase.mockResponse();

        const response = await rpc(mintFixture(), 'tools/call', {
            name: testCase.name,
            arguments: testCase.input,
        });

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            result: {
                isError: true,
                structuredContent: {
                    error: {
                        code: 'upstream_unavailable',
                        message: 'The Recognition service returned an invalid response.',
                    },
                },
            },
        });
    });

    it('reports malformed template mutation receipts as upstream failures', async () => {
        const authorGrantId = 'author-grant';
        const malformedReceipt = vi.fn().mockResolvedValue({ boostId: 'invalid-template-id' });
        const app = createRecognitionMcpApp({
            auth: {
                ...auth,
                resolveAuthorGrant: async ({ grantId }) =>
                    grantId === authorGrantId ? grantId : null,
            },
            brain,
            authorBrain: {
                draftRecognitionTemplate: malformedReceipt,
                publishRecognitionTemplate: malformedReceipt,
            },
        });
        const authorServer = await new Promise<Server>(resolve => {
            const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
        });

        try {
            const endpoint = 'http://127.0.0.1:' + (authorServer.address() as AddressInfo).port;
            const token = mintFixture({ authorGrantId, scopes: [RECOGNITION_AUTHOR_SCOPE] });
            const tools = [
                {
                    name: 'draft_recognition_template',
                    arguments: {
                        template: {
                            name: 'Reviewed badge',
                            description: 'Recognizes mentoring',
                            criteria: { narrative: 'Mentored a learner' },
                        },
                    },
                },
                {
                    name: 'publish_recognition_template',
                    arguments: { boostId: draftInput.boostId },
                },
            ];
            for (const tool of tools) {
                const response = await rpc(token, 'tools/call', tool, undefined, endpoint);
                expect(response.status).toBe(200);
                expect(await response.json()).toMatchObject({
                    result: {
                        isError: true,
                        structuredContent: {
                            error: {
                                code: 'upstream_unavailable',
                                message: 'The Recognition service returned an invalid response.',
                            },
                        },
                    },
                });
            }
        } finally {
            await new Promise<void>(resolve => authorServer.close(() => resolve()));
        }
    });
});
