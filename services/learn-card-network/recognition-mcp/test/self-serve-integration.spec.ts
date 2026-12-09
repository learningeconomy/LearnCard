import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import { initLearnCard } from '@learncard/init';
import { getClient } from '@learncard/network-brain-client';
import { ACT_AS_HEADER } from '@learncard/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import Redis from 'ioredis';
import { GenericContainer } from 'testcontainers';
import { expect, it, vi } from 'vitest';

import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brainServer } from '../../brain-service/src/dids';
import { createCodeChallenge } from '../../brain-service/src/hcp/oauth/pkce';
import { getRecognitionDraft } from '../../brain-service/src/recognition/drafts';
import { getRecognitionOAuthServer } from '../../brain-service/src/recognition/oauth/runtime';
import { testUnsignedBoost } from '../../brain-service/test/helpers/send';
import { createRecognitionSelfServeApp } from '../src/self-serve';

const MANUAL_PROOF = process.env.LEARNCARD_RECOGNITION_CIMD_PROOF_DIR;
const CLIENT_ID = 'https://chatgpt.com/oauth/client.json';
const CALLBACK = 'https://chatgpt.com/connector_platform_oauth_redirect';

vi.mock('../../brain-service/src/hcp/oauth/cimd', async importOriginal => {
    const actual = await importOriginal<typeof import('../../brain-service/src/hcp/oauth/cimd')>();
    if (process.env.LEARNCARD_RECOGNITION_CIMD_PROOF_DIR) return actual;
    return {
        ...actual,
        createCimdResolver: () => ({
            resolve: async (clientId: string) => ({
                client_id: clientId,
                client_name: 'ChatGPT',
                redirect_uris: [CALLBACK],
                token_endpoint_auth_method: 'none',
                grant_types: ['authorization_code'],
                response_types: ['code'],
                localhostOnly: false,
            }),
        }),
    };
});

it(
    'connects a publisher-managed organization through real consent and a live draft grant',
    async () => {
        const issuerUrl =
            process.env.LEARNCARD_RECOGNITION_CIMD_ISSUER ??
            'https://recognition-issuer.example.test/recognition/oauth';
        const resourceUrl =
            process.env.LEARNCARD_RECOGNITION_CIMD_RESOURCE ?? 'https://recognition.example.test/';
        const siteOrigin = MANUAL_PROOF ? 'http://127.0.0.1:48370' : 'https://app.example.test';
        const brokerKey = randomBytes(32);
        const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
        vi.stubEnv('RECOGNITION_OAUTH_ISSUER_URL', issuerUrl);
        vi.stubEnv('RECOGNITION_RESOURCE_URL', resourceUrl);
        vi.stubEnv('RECOGNITION_SITE_URL', siteOrigin);
        vi.stubEnv('RECOGNITION_OAUTH_BROKER_KEY', brokerKey.toString('base64url'));
        const keyPem = privateKey.export({ format: 'pem', type: 'pkcs8' });
        vi.stubEnv('RECOGNITION_OAUTH_SIGNING_KEY', Buffer.from(keyPem).toString('base64'));
        const redisContainer = await new GenericContainer('redis:7-alpine')
            .withExposedPorts(6379)
            .start();
        const redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
        const originalDomain = environment.DOMAIN_NAME;
        let issuerServer:
            | ReturnType<NonNullable<ReturnType<typeof getRecognitionOAuthServer>>['app']['listen']>
            | undefined;
        let resourceServer:
            ReturnType<ReturnType<typeof createRecognitionSelfServeApp>['listen']> | undefined;

        try {
            await redis.ping();
            cache.redis = redis;
            await brainServer.register(fastifyTRPCPlugin, {
                prefix: '/trpc',
                trpcOptions: {
                    router: appRouter,
                    createContext,
                    allowMethodOverride: true,
                    onError: ({ path, error }) => {
                        if (error.code === 'INTERNAL_SERVER_ERROR') {
                            console.error(path, error.message, error.cause?.message);
                        }
                    },
                },
            });
            await brainServer.listen({ host: '127.0.0.1', port: MANUAL_PROOF ? 48371 : 0 });
            const brainPort = (brainServer.server.address() as AddressInfo).port;
            environment.DOMAIN_NAME = `localhost%3A${brainPort}`;
            const brainUrl = `http://127.0.0.1:${brainPort}/trpc`;
            const didkit = await readFile(
                new URL(
                    '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
                    import.meta.url
                )
            );
            const wallet = (seed: string) => initLearnCard({ seed, network: brainUrl, didkit });
            // This fixed identity is exclusively for a fresh loopback-only test network.
            const [manager, recipient] = await Promise.all([
                wallet('4'.repeat(64)),
                wallet(randomBytes(32).toString('hex')),
            ]);
            await manager.invoke.createProfile({
                profileId: 'recognition-test-owner',
                displayName: 'Recognition test owner',
            });
            await recipient.invoke.createProfile({
                profileId: 'recognition-test-learner',
                displayName: 'Recognition test learner',
            });
            const organizationId = 'recognition-test-org';
            const orgDid = await manager.invoke.createManagedServiceProfile({
                profileId: organizationId,
                displayName: 'Recognition Demo Lab',
                type: 'organization',
            });
            const sign = (challenge?: string) =>
                manager.invoke.getDidAuthVp({ challenge, proofFormat: 'jwt' });
            const orgClient = await getClient(brainUrl, sign, undefined, {
                [ACT_AS_HEADER]: organizationId,
            });
            const ownerClient = await getClient(brainUrl, sign);
            const otherClient = await getClient(brainUrl, challenge =>
                recipient.invoke.getDidAuthVp({ challenge, proofFormat: 'jwt' })
            );
            const publish = (name: string) =>
                orgClient.boost.createBoost.mutate({
                    credential: { ...testUnsignedBoost, issuer: orgDid },
                    name,
                    status: 'LIVE',
                });
            const uri = await publish('Reliability Contributor');
            const boostId = uri.split(':').at(-1)!;
            await publish('Unselected badge');
            const draftInput = {
                boostId,
                recipientProfileId: 'recognition-test-learner',
                evidenceRefs: ['https://example.com/sample-reliability-work'],
            };
            const verifyDraft = async (draftId: string) => {
                const grants = await orgClient.authGrants.getAuthGrants.query();
                const [grant] = grants.filter(
                    record => record.scope === `recognition:draft:${boostId}`
                );
                expect(grant).toBeDefined();
                expect(
                    await getRecognitionDraft(
                        { issuerProfileId: organizationId, grantId: grant!.id },
                        draftId
                    )
                ).toMatchObject(draftInput);
                return grant!;
            };

            const oauth = getRecognitionOAuthServer();
            if (!oauth) throw new Error('Recognition issuer is disabled');
            issuerServer = oauth.app.listen(MANUAL_PROOF ? 48372 : 0, '127.0.0.1');
            await once(issuerServer, 'listening');
            const issuerLocal = `http://127.0.0.1:${(issuerServer.address() as AddressInfo).port}`;
            const jwksUrl = issuerUrl + '/jwks.json';
            if (!MANUAL_PROOF) {
                const nativeFetch = globalThis.fetch;
                vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
                    nativeFetch(
                        String(input) === jwksUrl
                            ? issuerLocal + '/recognition/oauth/jwks.json'
                            : input,
                        init
                    )
                );
            }

            resourceServer = createRecognitionSelfServeApp({
                resourceUrl,
                issuerUrl,
                jwksUrl,
                brainUrl,
                siteOrigin,
                brokerKey,
            }).listen(MANUAL_PROOF ? 48373 : 0, '127.0.0.1');
            await once(resourceServer, 'listening');

            if (MANUAL_PROOF) {
                await writeFile(
                    `${MANUAL_PROOF}/ready.json`,
                    JSON.stringify({
                        organizationId,
                        boostId,
                        recipientId: 'recognition-test-learner',
                    }),
                    { mode: 0o600 }
                );
                const deadline = Date.now() + 20 * 60_000;
                while (Date.now() < deadline) {
                    const draftId = await readFile(`${MANUAL_PROOF}/complete`, 'utf8').catch(
                        () => null
                    );
                    if (draftId) {
                        await verifyDraft(draftId.trim());
                        return;
                    }
                    await delay(1_000);
                }
                throw new Error('Interactive ChatGPT proof did not complete before timeout');
            }

            const verifier = randomBytes(32).toString('base64url');
            const query = new URLSearchParams({
                client_id: CLIENT_ID,
                redirect_uri: CALLBACK,
                response_type: 'code',
                scope: 'recognition:draft',
                resource: resourceUrl,
                code_challenge: createCodeChallenge(verifier),
                code_challenge_method: 'S256',
            });
            const authorization = await fetch(
                `${issuerLocal}/recognition/oauth/authorize?${query}`,
                { redirect: 'manual' }
            );
            expect(authorization.status).toBe(303);
            const request = new URL(authorization.headers.get('Location')!).searchParams.get(
                'request'
            )!;
            expect(await ownerClient.recognitionOAuth.getConsent.query({ request })).toEqual({
                clientName: 'ChatGPT',
                organizations: [{ profileId: organizationId, displayName: 'Recognition Demo Lab' }],
            });
            expect(
                (await otherClient.recognitionOAuth.getConsent.query({ request })).organizations
            ).toEqual([]);
            await expect(
                otherClient.recognitionOAuth.listBadges.query({ request, organizationId })
            ).rejects.toThrow();
            await expect(
                orgClient.recognitionOAuth.getConsent.query({ request })
            ).rejects.toThrow();
            const available = await ownerClient.recognitionOAuth.listBadges.query({
                request,
                organizationId,
            });
            expect(available.badges).toHaveLength(2);
            const approved = await ownerClient.recognitionOAuth.decide.mutate({
                request,
                selection: { organizationId, boostId },
            });
            const code = new URL(approved.redirectUrl).searchParams.get('code')!;
            const exchange = await fetch(`${issuerLocal}/recognition/oauth/token`, {
                method: 'POST',
                body: new URLSearchParams({
                    grant_type: 'authorization_code',
                    code,
                    client_id: CLIENT_ID,
                    redirect_uri: CALLBACK,
                    code_verifier: verifier,
                    resource: resourceUrl,
                }),
            });
            expect(exchange.status).toBe(200);
            const { access_token: token } = (await exchange.json()) as { access_token: string };
            const transport = new StreamableHTTPClientTransport(
                new URL(`http://127.0.0.1:${(resourceServer.address() as AddressInfo).port}/`),
                { requestInit: { headers: { Authorization: `Bearer ${token}` } } }
            );
            const client = new Client({ name: 'recognition-integration', version: '1.0.0' });
            try {
                await client.connect(transport);
                const templates = await client.callTool({
                    name: 'list_recognition_templates',
                    arguments: {},
                });
                expect(templates.structuredContent).toMatchObject({
                    records: [{ boostId, name: 'Reliability Contributor' }],
                });
                const response = await client.callTool({
                    name: 'draft_recognition',
                    arguments: draftInput,
                });
                const draftId = response.structuredContent?.draftId;
                expect(draftId).toEqual(expect.any(String));
                const grant = await verifyDraft(String(draftId));
                await orgClient.authGrants.revokeAuthGrant.mutate({ id: grant.id });
                await expect(client.listTools()).rejects.toThrow();
            } finally {
                await client.close();
            }
        } finally {
            resourceServer?.closeAllConnections();
            issuerServer?.closeAllConnections();
            resourceServer?.close();
            issuerServer?.close();
            await brainServer.close();
            delete cache.redis;
            await redis.quit();
            await redisContainer.stop();
            environment.DOMAIN_NAME = originalDomain;
            vi.unstubAllEnvs();
            vi.unstubAllGlobals();
        }
    },
    MANUAL_PROOF ? 21 * 60_000 : 120_000
);
