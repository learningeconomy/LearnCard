import { expect, spyOn, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { createServer, request, type OutgoingHttpHeaders, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { createMcpApp, createOAuthProxyProvider, InvalidTokenError } from '@learncard/mcp';
import { RECOGNITION_DRAFT_GRANT_HEADER } from '@learncard/types';

import { createStagingMcpApp } from '../staging-hosts';

const passportHost = 'passport-mcp.example.test';
const passportResource = `https://${passportHost}/`;
const passportIssuer = 'https://passport-issuer.example.test/';
const passportSecret = 'synthetic-passport-secret';
const passportClient = 'synthetic-passport-client';
const recognitionHost = 'recognition-mcp.example.test';
const recognitionResource = `https://${recognitionHost}/`;
const recognitionIssuer = 'https://recognition-issuer.example.test';
const recognitionScope = 'recognition:draft';
const resourceMetadataPath = '/.well-known/oauth-protected-resource';
const authorizationMetadataPath = '/.well-known/oauth-authorization-server';
const stageName = 'mcp-learncard-staging';
const stageEnvironment = {
    FLY_APP_NAME: stageName,
    RECOGNITION_RESOURCE_URL: recognitionResource,
    RECOGNITION_OAUTH_ISSUER_URL: recognitionIssuer,
    RECOGNITION_OAUTH_JWKS_URL: `${recognitionIssuer}/jwks`,
    RECOGNITION_PILOT_SUBJECT: 'did:example:recognition-operator',
    RECOGNITION_PILOT_CLIENT_ID: 'synthetic-recognition-client',
    RECOGNITION_PILOT_REDIRECT_URI: 'https://recognition-client.example.test/oauth/callback',
    RECOGNITION_PILOT_GRANT_ID: '7a2d80e2-6f49-42ab-ad3c-6e84266e66a3',
    RECOGNITION_PILOT_BRAIN_TOKEN: 'synthetic-recognition-brain-token',
    RECOGNITION_PILOT_BOOST_ID: '51e4a58a-3dc4-44ab-8d29-0d4746c0e287',
};

const createPassportApp = () =>
    createMcpApp({
        serverInfo: { name: 'synthetic-passport', version: '1.0.0' },
        tools: [],
        auth: {
            issuerUrl: passportIssuer,
            baseUrl: passportResource,
            scopesSupported: ['mcp:read', 'mcp:write'],
            provider: createOAuthProxyProvider({
                authorizationServerUrl: passportIssuer,
                getClient: async () => undefined,
                verifyAccessToken: async token => {
                    try {
                        const claims = jwt.verify(token, passportSecret, {
                            algorithms: ['HS256'],
                            issuer: passportIssuer,
                            audience: passportClient,
                        });
                        if (typeof claims !== 'string' && claims.exp) {
                            return {
                                token,
                                clientId: passportClient,
                                scopes: ['mcp:read'],
                                expiresAt: claims.exp,
                            };
                        }
                    } catch {
                        throw new InvalidTokenError('Invalid Passport test token');
                    }
                    throw new InvalidTokenError('Invalid Passport test token');
                },
            }),
        },
    });

const withServer = async (app: RequestListener, observe: (port: number) => Promise<void>) => {
    const server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
        await observe((server.address() as AddressInfo).port);
    } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
};

const send = (
    port: number,
    path: string,
    headers: OutgoingHttpHeaders | readonly string[] = {},
    body?: string
) =>
    new Promise<{ status: number; challenge: string | undefined; body: string }>(
        (resolve, reject) => {
            const outgoing = request(
                {
                    host: '127.0.0.1',
                    port,
                    path,
                    method: body ? 'POST' : 'GET',
                    setHost: false,
                    agent: false,
                    headers,
                },
                response => {
                    let text = '';
                    response.setEncoding('utf8');
                    response.on('data', (chunk: string) => (text += chunk));
                    response.on('error', reject);
                    response.on('end', () =>
                        resolve({
                            status: response.statusCode ?? 0,
                            challenge: response.headers['www-authenticate'],
                            body: text,
                        })
                    );
                }
            );
            outgoing.on('error', reject);
            outgoing.end(body);
        }
    );

const initialize = (port: number, host: string, token?: string) =>
    send(
        port,
        '/',
        {
            host,
            ...(token ? { authorization: `Bearer ${token}` } : {}),
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
        },
        JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: {
                protocolVersion: '2025-06-18',
                capabilities: {},
                clientInfo: { name: 'staging-mcp-isolation-test', version: '1.0.0' },
            },
        })
    );

test('the Fly health check uses the configured Passport resource host', async () => {
    const config = Bun.TOML.parse(
        await Bun.file(new URL('../../../fly.mcp.staging.toml', import.meta.url)).text()
    ) as { env: { MCP_SERVER_URL: string }; http_service: { checks: unknown[] } };
    expect(config.http_service.checks).toContainEqual(
        expect.objectContaining({
            method: 'GET',
            path: resourceMetadataPath,
            headers: { Host: new URL(config.env.MCP_SERVER_URL).host },
        })
    );
});

test('advertises each staging host’s own resource, issuer, and scopes', async () => {
    const app = await createStagingMcpApp(createPassportApp(), passportResource, stageEnvironment);
    await withServer(app, async port => {
        const [passport, recognition, passportAuth, recognitionAuth] = await Promise.all([
            send(port, resourceMetadataPath, { host: passportHost }),
            send(port, resourceMetadataPath, { host: `${recognitionHost}:443` }),
            send(port, authorizationMetadataPath, { host: passportHost }),
            send(port, authorizationMetadataPath, { host: recognitionHost }),
        ]);
        expect(passport.status).toBe(200);
        expect(JSON.parse(passport.body)).toMatchObject({
            resource: passportResource,
            authorization_servers: [passportIssuer],
            scopes_supported: ['mcp:read', 'mcp:write'],
        });
        expect(recognition.status).toBe(200);
        expect(JSON.parse(recognition.body)).toMatchObject({
            resource: recognitionResource,
            authorization_servers: [recognitionIssuer],
            scopes_supported: [recognitionScope],
        });
        expect(passportAuth.status).toBe(200);
        expect(JSON.parse(passportAuth.body)).toMatchObject({ issuer: passportIssuer });
        expect(recognitionAuth.status).toBe(200);
        expect(JSON.parse(recognitionAuth.body)).toMatchObject({ issuer: recognitionIssuer });
    });
});

test('serves separate HTTP auth challenges and keeps the bearer tokens on their own host', async () => {
    const app = await createStagingMcpApp(createPassportApp(), passportResource, stageEnvironment);
    const passportToken = jwt.sign({ sub: 'did:example:passport-user' }, passportSecret, {
        algorithm: 'HS256',
        issuer: passportIssuer,
        audience: passportClient,
        expiresIn: '5m',
    });
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const kid = 'synthetic-recognition-key';
    const recognitionToken = jwt.sign(
        {
            client_id: stageEnvironment.RECOGNITION_PILOT_CLIENT_ID,
            grant_id: stageEnvironment.RECOGNITION_PILOT_GRANT_ID,
            scope: recognitionScope,
        },
        privateKey,
        {
            algorithm: 'ES256',
            header: { alg: 'ES256', typ: 'at+jwt', kid },
            issuer: recognitionIssuer,
            audience: recognitionResource,
            subject: stageEnvironment.RECOGNITION_PILOT_SUBJECT,
            jwtid: 'synthetic-recognition-token',
            expiresIn: '5m',
        }
    );
    // The combined app uses its real verifiers. Only the issuer keys and staging Brain
    // responses are local test fixtures, so no CI request goes to hosted services.
    const fetchFixture = async (...[input, init]: Parameters<typeof fetch>) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.href === stageEnvironment.RECOGNITION_OAUTH_JWKS_URL) {
            return Response.json({
                keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256' }],
            });
        }
        if (url.origin !== 'https://staging.network.learncard.com')
            throw new Error('Unexpected outbound fetch in MCP host isolation test');

        const headers = new Headers(init?.headers);
        expect(headers.get('authorization')).toBe(
            `Bearer ${stageEnvironment.RECOGNITION_PILOT_BRAIN_TOKEN}`
        );
        expect(headers.get(RECOGNITION_DRAFT_GRANT_HEADER)).toBe(
            stageEnvironment.RECOGNITION_PILOT_GRANT_ID
        );
        if (url.pathname === '/trpc/recognition.getDraftGrantBinding') {
            return Response.json([
                { result: { data: { grantId: stageEnvironment.RECOGNITION_PILOT_GRANT_ID } } },
            ]);
        }
        if (url.pathname === '/trpc/recognition.listRecognitionTemplates') {
            return Response.json([
                {
                    result: {
                        data: {
                            records: [
                                {
                                    boostId: stageEnvironment.RECOGNITION_PILOT_BOOST_ID,
                                    status: 'LIVE',
                                },
                            ],
                        },
                    },
                },
            ]);
        }
        throw new Error('Unexpected Brain request in MCP host isolation test');
    };
    const externalFetch = spyOn(globalThis, 'fetch').mockImplementation(
        Object.assign(fetchFixture, { preconnect: globalThis.fetch.preconnect })
    );
    try {
        await withServer(app, async port => {
            const [passport, recognition, passportAccepted, passportRejected, recognitionRejected] =
                await Promise.all([
                    initialize(port, passportHost),
                    initialize(port, recognitionHost),
                    initialize(port, passportHost, passportToken),
                    initialize(port, passportHost, recognitionToken),
                    initialize(port, recognitionHost, passportToken),
                ]);
            expect(passport.status).toBe(401);
            expect(passport.challenge).toContain(
                `resource_metadata="https://${passportHost}${resourceMetadataPath}"`
            );
            expect(recognition.status).toBe(401);
            expect(recognition.challenge).toContain(
                `resource_metadata="https://${recognitionHost}${resourceMetadataPath}"`
            );
            expect(passportAccepted.status).toBe(200);
            expect(JSON.parse(passportAccepted.body)).toMatchObject({
                result: { serverInfo: { name: 'synthetic-passport' } },
            });
            for (const rejected of [passportRejected, recognitionRejected]) {
                expect(rejected.status).toBe(401);
                expect(JSON.parse(rejected.body)).toMatchObject({ error: 'invalid_token' });
            }
            expect(externalFetch).not.toHaveBeenCalled();

            const recognitionAccepted = await initialize(port, recognitionHost, recognitionToken);
            expect(recognitionAccepted.status).toBe(200);
            expect(JSON.parse(recognitionAccepted.body)).toMatchObject({
                result: { serverInfo: { name: 'learncard-recognition' } },
            });
        });
    } finally {
        externalFetch.mockRestore();
    }
});

test('does not select an MCP resource from unknown, malformed, or forwarded hosts', async () => {
    const app = await createStagingMcpApp(createPassportApp(), passportResource, stageEnvironment);
    await withServer(app, async port => {
        const forwarded = {
            'x-forwarded-host': recognitionHost,
            forwarded: `host=${recognitionHost}`,
        };
        const missingHost = await send(port, resourceMetadataPath, forwarded);
        // The HTTP parser may reject a missing Host before the router runs.
        expect([400, 404]).toContain(missingHost.status);

        for (const host of ['unknown.example.test', `${passportHost}, ${recognitionHost}`]) {
            const denied = await send(port, resourceMetadataPath, { host, ...forwarded });
            expect(denied.status).toBe(404);
        }
        const duplicate = await send(port, resourceMetadataPath, [
            'Host',
            passportHost,
            'Host',
            recognitionHost,
        ]);
        expect(duplicate.status).toBe(404);

        const passport = await send(port, resourceMetadataPath, {
            host: passportHost,
            ...forwarded,
        });
        expect(passport.status).toBe(200);
        expect(JSON.parse(passport.body)).toMatchObject({ resource: passportResource });
    });
});

test('keeps unenrolled staging on the Passport hostname only', async () => {
    const app = await createStagingMcpApp(createPassportApp(), passportResource, {
        FLY_APP_NAME: stageName,
    });
    await withServer(app, async port => {
        const passport = await send(port, resourceMetadataPath, { host: passportHost });
        expect(passport.status).toBe(200);
        expect(JSON.parse(passport.body)).toMatchObject({ resource: passportResource });
        const recognition = await send(port, resourceMetadataPath, { host: recognitionHost });
        expect(recognition.status).toBe(404);
    });
});

test('loads Recognition only in configured staging and contains load-time failures', async () => {
    // The process isolation keeps the broken module out of the other host tests.
    const child = Bun.spawn(
        [
            process.execPath,
            '--conditions=development',
            '-e',
            `
            import assert from 'node:assert/strict';
            import { mock } from 'bun:test';
            import express from 'express';

            let attempts = 0;
            mock.module('@learncard/recognition-mcp/staging', () => {
                attempts++;
                throw new Error('synthetic module load failure');
            });

            const { createStagingMcpApp } = await import('../staging-hosts.ts');
            const passport = express();
            const passportResource = 'https://passport.example.test/';
            const configured = { RECOGNITION_RESOURCE_URL: 'https://recognition.example.test/' };
            for (const appName of ['mcp-learncard', undefined]) {
                const app = await createStagingMcpApp(passport, passportResource, {
                    ...configured,
                    FLY_APP_NAME: appName,
                });
                assert.equal(app, passport);
            }
            const staging = { FLY_APP_NAME: 'mcp-learncard-staging' };
            await createStagingMcpApp(passport, passportResource, staging);
            assert.equal(attempts, 0);

            const hosted = await createStagingMcpApp(passport, passportResource, {
                ...configured,
                ...staging,
            });
            assert.equal(attempts, 1);
            assert.equal(typeof hosted.listen, 'function');
            `,
        ],
        { cwd: import.meta.dir, stdout: 'ignore', stderr: 'pipe' }
    );
    const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(exitCode, stderr).toBe(0);
    expect(stderr).toContain('recognition_staging_disabled');
    expect(stderr).not.toContain('synthetic module load failure');
});

test.each([
    ['missing settings', { RECOGNITION_OAUTH_JWKS_URL: undefined }, recognitionHost],
    [
        'invalid URL',
        { RECOGNITION_OAUTH_JWKS_URL: 'https://demo:invalid-secret@issuer.example.test/jwks' },
        recognitionHost,
    ],
    [
        'a conflicting hostname',
        { RECOGNITION_RESOURCE_URL: `https://${passportHost}:8443/` },
        `${passportHost}:8443`,
    ],
] as const)(
    'keeps Passport available when Recognition has %s',
    async (_, override, disabledHost) => {
        const warning = spyOn(console, 'warn').mockImplementation(() => undefined);
        try {
            const app = await createStagingMcpApp(createPassportApp(), passportResource, {
                ...stageEnvironment,
                ...override,
            });
            expect(warning.mock.calls).toEqual([[{ event: 'recognition_staging_disabled' }]]);
            await withServer(app, async port => {
                const passport = await send(port, resourceMetadataPath, { host: passportHost });
                expect(passport.status).toBe(200);
                expect(JSON.parse(passport.body)).toMatchObject({
                    resource: passportResource,
                    authorization_servers: [passportIssuer],
                });
                const recognition = await send(port, resourceMetadataPath, { host: disabledHost });
                expect(recognition.status).toBe(404);
            });
        } finally {
            warning.mockRestore();
        }
    }
);
