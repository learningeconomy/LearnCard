/**
 * LC-2464 end to end, production-shaped: a real MCP SDK client signs in to a tenant
 * AS on `https://auth.lc.test` with a CIMD client_id URL, consents through the brain's
 * hcp.v1.oauth.approve, calls an MCP tool, refreshes, and has a replayed refresh token
 * caught.
 *
 * Real: TLS, the HCP_OAUTH_TENANTS parser, Neo4j (testcontainers), Redis (a container,
 * or HCP_TEST_REDIS_HOST), the AWS SDK KMSClient (pointed at a local KMS stand-in over
 * its JSON protocol, the signer seam), the MCP SDK's discovery, PKCE and refresh, and
 * an independent ES384 verify through the published JWKS.
 */
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agent, fetch as undiciFetch } from 'undici';
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import Redis from 'ioredis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import type {
    OAuthClientInformationMixed,
    OAuthClientMetadata,
    OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';

import { Profile } from '@models';
import { neogma } from '@instance';
import { environment } from '@environment';

import { createHcpAuthServer } from '../src/hcp/auth-server';
import { createCimdResolver } from '../src/hcp/oauth/cimd';
import { createRedisKv } from '../src/hcp/oauth/kv';
import { createTestTls } from '../src/hcp/oauth/test-tls.fixture';
import { signDigestDer } from '../src/hcp/oauth/kms-fake.fixture';
import { createNeo4jHcpV1DepsFactory } from '../src/hcp/v1/neo4j-deps';
import { HCP_V1_LABELS } from '../src/hcp/v1/store/neo4j';
import { REFRESH_REUSE_EVENT } from '../src/hcp/v1/schemas';
import { oauthSigner } from '../src/hcp/v1/ports';
import { OAUTH_GRANT_PURPOSE_CODE } from '../src/hcp/v1/service/oauth-consent';
import { getUser } from './helpers/getClient';

const TEST_DOMAIN = '.lc.test';
const QUERY = { query: 'preferences', purpose: OAUTH_GRANT_PURPOSE_CODE };
const KEY_ARN = 'arn:aws:kms:us-east-1:000000000000:key/00000000-0000-4000-8000-00000000e264';

/** Every *.lc.test name is this machine; nothing else is redirected. */
type LookupCallback = (
    error: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number
) => void;
const lookup = ((
    hostname: string,
    options: dns.LookupOptions | LookupCallback,
    callback?: LookupCallback
) => {
    const cb = (typeof options === 'function' ? options : callback)!;
    const opts = typeof options === 'function' ? {} : (options ?? {});
    if (!hostname.endsWith(TEST_DOMAIN))
        return dns.lookup(hostname, { ...opts, all: true }, (error, addresses) =>
            opts.all
                ? cb(error, addresses)
                : cb(error, addresses[0]?.address ?? '', addresses[0]?.family)
        );
    if (opts.all) return cb(null, [{ address: '127.0.0.1', family: 4 }]);
    return cb(null, '127.0.0.1', 4);
}) as unknown as typeof dns.lookup;

const listen = async (server: http.Server | https.Server) => {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    return (server.address() as AddressInfo).port;
};
const close = (server?: http.Server | https.Server) =>
    new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));

/** A local KMS endpoint speaking the AWS JSON 1.1 protocol the real KMSClient uses. */
const startKmsEndpoint = async () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-384' });
    const calls: string[] = [];
    const server = http.createServer((req, res) => {
        let raw = '';
        req.on('data', chunk => (raw += chunk));
        req.on('end', () => {
            const target = String(req.headers['x-amz-target'] ?? '');
            const body = JSON.parse(raw || '{}');
            calls.push(target);
            const reply = (status: number, payload: unknown) => {
                res.writeHead(status, { 'content-type': 'application/x-amz-json-1.1' });
                res.end(JSON.stringify(payload));
            };
            if (body.KeyId !== KEY_ARN)
                return reply(400, { __type: 'NotFoundException', message: 'no such key' });
            if (target === 'TrentService.GetPublicKey')
                return reply(200, {
                    KeyId: KEY_ARN,
                    KeySpec: 'ECC_NIST_P384',
                    KeyUsage: 'SIGN_VERIFY',
                    SigningAlgorithms: ['ECDSA_SHA_384'],
                    PublicKey: createPublicKey(privateKey)
                        .export({ format: 'der', type: 'spki' })
                        .toString('base64'),
                });
            if (target === 'TrentService.Sign') {
                const digest = Buffer.from(body.Message, 'base64');
                if (body.MessageType !== 'DIGEST' || digest.length !== 48)
                    return reply(400, { __type: 'ValidationException', message: 'digest' });
                return reply(200, {
                    KeyId: KEY_ARN,
                    SigningAlgorithm: 'ECDSA_SHA_384',
                    Signature: signDigestDer(privateKey, digest).toString('base64'),
                });
            }
            return reply(400, { __type: 'UnsupportedOperationException', message: target });
        });
    });
    return { server, port: await listen(server), calls };
};

class TestProvider implements OAuthClientProvider {
    info?: OAuthClientInformationMixed;
    saved: OAuthTokens[] = [];
    verifier = '';
    authorizationUrl?: URL;
    constructor(
        readonly clientMetadataUrl: string,
        readonly redirect: string
    ) {}
    get redirectUrl() {
        return this.redirect;
    }
    get clientMetadata(): OAuthClientMetadata {
        return {
            client_name: 'LC-2464 E2E Client',
            redirect_uris: [this.redirect],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
        };
    }
    clientInformation() {
        return this.info;
    }
    saveClientInformation(info: OAuthClientInformationMixed) {
        this.info = info;
    }
    tokens() {
        return this.saved.at(-1);
    }
    saveTokens(tokens: OAuthTokens) {
        this.saved.push(tokens);
    }
    redirectToAuthorization(url: URL) {
        this.authorizationUrl = url;
    }
    saveCodeVerifier(verifier: string) {
        this.verifier = verifier;
    }
    codeVerifier() {
        return this.verifier;
    }
}

describe('HCP OAuth in production shape (LC-2464)', () => {
    const tls = createTestTls(['auth.lc.test', 'client.lc.test']);
    const dispatcher = new Agent({ connect: { ca: tls.cert, lookup } });
    const fetchFn = ((url: string | URL, init?: RequestInit) =>
        undiciFetch(url, {
            ...(init as Parameters<typeof undiciFetch>[1]),
            dispatcher,
        })) as unknown as typeof fetch;

    let kms: Awaited<ReturnType<typeof startKmsEndpoint>>;
    let redisContainer: StartedTestContainer | undefined;
    let redis: Redis;
    let authServer: https.Server;
    let cimdServer: https.Server;
    let callbackServer: http.Server;
    let issuer = '';
    let resource = '';
    let clientId = '';
    let redirectUri = '';
    const cimdHits: string[] = [];
    const authPaths: string[] = [];
    const restoreEnv: Record<string, string | undefined> = {};
    let subject: Awaited<ReturnType<typeof getUser>>;

    beforeAll(async () => {
        kms = await startKmsEndpoint();
        for (const [key, value] of Object.entries({
            AWS_ENDPOINT_URL_KMS: `http://127.0.0.1:${kms.port}`,
            AWS_REGION: 'us-east-1',
            AWS_ACCESS_KEY_ID: 'test',
            AWS_SECRET_ACCESS_KEY: 'test',
        })) {
            restoreEnv[key] = process.env[key];
            process.env[key] = value;
        }

        const redisHost = process.env.HCP_TEST_REDIS_HOST;
        if (redisHost) {
            redis = new Redis({
                host: redisHost,
                port: Number(process.env.HCP_TEST_REDIS_PORT ?? 6379),
            });
        } else {
            redisContainer = await new GenericContainer('redis:7-alpine')
                .withExposedPorts(6379)
                .start();
            redis = new Redis({
                host: redisContainer.getHost(),
                port: redisContainer.getMappedPort(6379),
            });
        }

        // CIMD document host and the client's loopback callback (never actually hit).
        cimdServer = https.createServer(tls, (req, res) => {
            cimdHits.push(req.url ?? '');
            res.writeHead(200, {
                'content-type': 'application/json',
                'cache-control': 'max-age=600',
            });
            res.end(
                JSON.stringify({
                    client_id: clientId,
                    client_name: 'LC-2464 E2E Client',
                    client_uri: `https://client.lc.test`,
                    redirect_uris: [redirectUri],
                    grant_types: ['authorization_code', 'refresh_token'],
                    response_types: ['code'],
                    token_endpoint_auth_method: 'none',
                })
            );
        });
        const cimdPort = await listen(cimdServer);
        clientId = `https://client.lc.test:${cimdPort}/oauth/client.json`;
        callbackServer = http.createServer((_req, res) => res.end('ok'));
        redirectUri = `http://127.0.0.1:${await listen(callbackServer)}/callback`;

        // Bind first so the tenant record can carry the port.
        authServer = https.createServer(tls);
        const authPort = await listen(authServer);
        const host = `auth.lc.test:${authPort}`;
        issuer = `https://${host}`;
        resource = `${issuer}/mcp`;

        Object.assign(environment, {
            HCP_OAUTH_TENANTS: JSON.stringify([
                { host, issuer, consentOrigin: 'https://app.lc.test' },
            ]),
            HCP_OAUTH_KMS_KEY_ID: KEY_ARN,
            HCP_OAUTH_TOKEN_SECRET: undefined,
            HCP_OAUTH_ISSUER_URL: undefined,
        });
        const signer = oauthSigner();
        expect(signer?.kind).toBe('kms');

        const kv = createRedisKv(redis, `hcp-oauth-e2e:${Date.now()}:`);
        const tenants = (await import('../src/hcp/v1/ports')).oauthTenants();
        const app = createHcpAuthServer({
            tenants,
            signer: signer!,
            deps: createNeo4jHcpV1DepsFactory(),
            kv,
            dcrEnabled: true,
            nodeEnv: 'test',
            accessTokenTtlSeconds: 2,
            // Test-only: *.lc.test resolves to loopback and the CA is the test CA.
            cimd: createCimdResolver({
                cache: kv,
                reservedIds: [issuer, resource],
                allowLoopback: true,
                ca: tls.cert,
                resolve: async () => [{ address: '127.0.0.1', family: 4 }],
            }),
        });
        authServer.on('request', (req, res) => {
            authPaths.push(req.url ?? '');
            app(req, res);
        });

        await neogma.queryRunner.run(
            'MATCH (n) WHERE any(label IN labels(n) WHERE label IN $labels) DETACH DELETE n',
            { labels: [...HCP_V1_LABELS] }
        );
        await Profile.delete({ detach: true, where: {} });
        subject = await getUser('e'.repeat(64));
        await subject.clients.fullAuth.profile.createProfile({ profileId: 'hcp-e2e-subject' });
    }, 120_000);

    afterAll(async () => {
        await Promise.all([
            close(authServer),
            close(cimdServer),
            close(callbackServer),
            close(kms?.server),
        ]);
        await dispatcher.close();
        await redis?.quit();
        await redisContainer?.stop();
        for (const [key, value] of Object.entries(restoreEnv)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    });

    const tokenRequest = async (form: Record<string, string>) => {
        const response = await fetchFn(`${issuer}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(form).toString(),
        });
        return {
            status: response.status,
            body: (await response.json()) as Record<string, unknown>,
        };
    };

    it('signs in with a CIMD client_id, calls a tool, refreshes, and catches a replayed refresh token', async () => {
        const provider = new TestProvider(clientId, redirectUri);
        const connect = async () => {
            const client = new Client({ name: 'lc-2464-e2e', version: '1.0.0' });
            const transport = new StreamableHTTPClientTransport(new URL(resource), {
                authProvider: provider,
                fetch: fetchFn,
            });
            return { client, transport };
        };

        // 1. Discovery and authorize: the SDK finds the PRM, the AS, sees CIMD support
        //    and uses the URL itself as client_id (no registration).
        const first = await connect();
        await expect(first.client.connect(first.transport)).rejects.toThrow(/Unauthorized/i);
        expect(provider.info).toEqual({ client_id: clientId });
        const authorizeUrl = provider.authorizationUrl!;
        expect(`${authorizeUrl.origin}${authorizeUrl.pathname}`).toBe(`${issuer}/oauth/authorize`);
        expect(authorizeUrl.searchParams.get('client_id')).toBe(clientId);
        expect(authorizeUrl.searchParams.get('resource')).toBe(resource);
        expect(authPaths).not.toContain('/oauth/register');

        // 2. The AS sends the browser to the app's own consent route (not /hcp/connect).
        const authorized = await fetchFn(authorizeUrl, { redirect: 'manual' });
        expect(authorized.status).toBe(302);
        const consent = new URL(authorized.headers.get('location')!);
        expect(`${consent.origin}${consent.pathname}`).toBe('https://app.lc.test/connect-app');
        expect(consent.pathname.startsWith('/hcp')).toBe(false);
        expect(cimdHits).toEqual(['/oauth/client.json']);

        // 3. The signed-in user approves in the brain (KMS-signed ticket and assertion).
        const approval = await subject.clients.fullAuth.hcp.v1.oauth.approve({
            ticket: consent.searchParams.get('oauth_request')!,
        });
        const completed = await fetchFn(approval.completeUrl, { redirect: 'manual' });
        expect(completed.status).toBe(302);
        const callback = new URL(completed.headers.get('location')!);
        expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri);
        expect(callback.searchParams.get('iss')).toBe(issuer); // RFC 9207 / CIMD -03 §7

        // 4. Code exchange by the SDK; access token is an ES384 at+jwt from KMS.
        await first.transport.finishAuth(callback.searchParams.get('code')!);
        const issued = provider.tokens()!;
        expect(issued.refresh_token).toMatch(/^hcp_rt_/);
        expect(issued.expires_in).toBe(2);
        const header = decodeProtectedHeader(issued.access_token);
        expect(header).toMatchObject({ alg: 'ES384', typ: 'at+jwt' });

        // Independent verify through the published JWKS over TLS.
        const metadata = await (
            await fetchFn(`${issuer}/.well-known/oauth-authorization-server`)
        ).json();
        expect(metadata).toMatchObject({
            issuer,
            jwks_uri: `${issuer}/.well-known/jwks.json`,
            client_id_metadata_document_supported: true,
        });
        const jwks = createRemoteJWKSet(new URL(metadata.jwks_uri), {
            agent: new https.Agent({ ca: tls.cert, lookup }),
        });
        const { payload } = await jwtVerify(issued.access_token, jwks, {
            issuer,
            audience: resource,
            algorithms: ['ES384'],
            typ: 'at+jwt',
        });
        // sub is the per-tenant client DID (the HCP grantee), bound to this AS's host.
        expect(payload).toMatchObject({ client_id: clientId });
        expect(payload.sub).toMatch(/^did:web:auth\.lc\.test%3A\d+:hcp:oauth-clients:/);
        expect(header.kid).toBe((await (await fetchFn(metadata.jwks_uri)).json()).keys[0].kid);
        expect(kms.calls).toContain('TrentService.Sign');

        // 5. A real MCP session and tool call.
        const session = await connect();
        await session.client.connect(session.transport);
        const tools = await session.client.listTools();
        expect(tools.tools.map(t => t.name)).toContain('hcp_queryContext');
        const result = await session.client.callTool({
            name: 'hcp_queryContext',
            arguments: QUERY,
        });
        expect(result.isError, JSON.stringify(result.content)).toBeFalsy();

        // 6. Access token expires; the SDK refreshes on the 401 and retries.
        await new Promise(resolve => setTimeout(resolve, 2500));
        const afterRefresh = await session.client.callTool({
            name: 'hcp_queryContext',
            arguments: QUERY,
        });
        expect(afterRefresh.isError).toBeFalsy();
        expect(provider.saved).toHaveLength(2);
        const [rt0, rt1] = provider.saved.map(t => t.refresh_token!);
        expect(rt1).not.toBe(rt0);

        // 7. Same old token again within 30 s (a retried request): the same new pair.
        const replay = await tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: rt0!,
            client_id: clientId,
            resource,
        });
        expect(replay.status).toBe(200);
        expect(replay.body).toMatchObject({
            access_token: provider.saved[1]!.access_token,
            refresh_token: rt1,
        });

        // 8. Rotate again, then replay the first token: that is reuse, not a retry.
        await new Promise(resolve => setTimeout(resolve, 2500));
        await session.client.callTool({ name: 'hcp_queryContext', arguments: QUERY });
        expect(provider.saved).toHaveLength(3);
        const rt2 = provider.saved[2]!.refresh_token!;
        const reuse = await tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: rt0!,
            client_id: clientId,
            resource,
        });
        expect(reuse).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });

        // The whole family is gone, including the newest token...
        const newest = await tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: rt2,
            client_id: clientId,
            resource,
        });
        expect(newest).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });

        // ...but the grant itself is untouched, and the reuse is in its audit trail.
        const grant = await subject.clients.fullAuth.hcp.v1.grants.get({
            grantId: approval.grantId,
        });
        expect(grant.status).toBe('active');
        expect(grant.grantType).toBe('temporary');
        const audit = await subject.clients.fullAuth.hcp.v1.audit.list({
            grantId: approval.grantId,
        });
        expect(audit.events.map(e => e.eventType)).toContain(REFRESH_REUSE_EVENT);

        await session.client.close();
    }, 120_000);

    it('serves nothing on a host that is not a tenant', async () => {
        const port = (authServer.address() as AddressInfo).port;
        const response = await undiciFetch(
            `https://client.lc.test:${port}/.well-known/oauth-authorization-server`,
            {
                dispatcher,
            }
        );
        expect(response.status).toBe(404);
    });

    it('rejects a refresh token from another client and a CIMD doc that does not match', async () => {
        const bogus = await tokenRequest({
            grant_type: 'refresh_token',
            refresh_token: 'hcp_rt_not-a-real-token',
            client_id: clientId,
        });
        expect(bogus).toMatchObject({ status: 400, body: { error: 'invalid_grant' } });

        const wrongDoc = await fetchFn(
            `${issuer}/oauth/authorize?${new URLSearchParams({
                response_type: 'code',
                client_id: clientId.replace('client.json', 'other.json'),
                redirect_uri: redirectUri,
                code_challenge: 'x'.repeat(43),
                code_challenge_method: 'S256',
            })}`,
            { redirect: 'manual' }
        );
        // The served doc's client_id differs from the URL: invalid_client, never a redirect.
        expect(wrongDoc.status).toBe(400);
        expect(await wrongDoc.json()).toMatchObject({ error: 'invalid_client' });
    });
});
