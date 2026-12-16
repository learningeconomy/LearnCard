import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';

import { getDidWeb } from '@learncard/helpers';
import { initLearnCard } from '@learncard/init';
import { getClient } from '@learncard/network-brain-client';
import {
    ACT_AS_HEADER,
    RECOGNITION_SESSION_DESIGN_GRANT_HEADER,
    RecognitionBatchCardValidator,
} from '@learncard/types';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import Redis from 'ioredis';
import { GenericContainer } from 'testcontainers';
import { expect, it, vi } from 'vitest';

import { neogma } from '@instance';
import { getProfileByProfileId } from '../../brain-service/src/accesslayer/profile/read';
import { updateProfile } from '../../brain-service/src/accesslayer/profile/update';
import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brainServer } from '../../brain-service/src/dids';
import { createCodeChallenge } from '../../brain-service/src/oauth/pkce';
import { getRecognitionDraft } from '../../brain-service/src/recognition/drafts';
import { getRecognitionOAuthServer } from '../../brain-service/src/recognition/oauth/runtime';
import { testUnsignedBoost } from '../../brain-service/test/helpers/send';
import { createRecognitionSelfServeApp } from '../src/self-serve';
import { startRecognitionClaimSigner } from './claim-signing-fixture';

const MANUAL_PROOF = process.env.LEARNCARD_RECOGNITION_CIMD_PROOF_DIR;
const CLIENT_ID = 'https://chatgpt.com/oauth/client.json';
const CALLBACK = 'https://chatgpt.com/connector_platform_oauth_redirect';

vi.mock('../../brain-service/src/oauth/cimd', async importOriginal => {
    const actual = await importOriginal<typeof import('../../brain-service/src/oauth/cimd')>();
    if (process.env.LEARNCARD_RECOGNITION_CIMD_PROOF_DIR) return actual;
    return {
        ...actual,
        createCimdResolver: () => ({
            resolve: async (clientId: string) => ({
                client_id: clientId,
                client_name: 'ChatGPT',
                redirect_uris: [CALLBACK],
                token_endpoint_auth_method: 'none',
                grant_types: ['authorization_code', 'refresh_token'],
                response_types: ['code'],
                localhostOnly: false,
            }),
        }),
    };
});

it(
    'keeps nominations, session awards, and personal sends separate on the same OAuth issuer',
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
        if (!MANUAL_PROOF) {
            vi.stubEnv('RECOGNITION_PERSONAL_CHAT_CLIENT_ID', CLIENT_ID);
            vi.stubEnv('RECOGNITION_PERSONAL_CHAT_SENDER_PROFILE_ID', 'recognition-test-owner');
            // The keyed inbox worker runs inline in this fixture without dispatching to SQS.
            vi.stubEnv('INBOX_QUEUE_URL', 'http://127.0.0.1:1/000000000000/recognition-test');
        }
        const keyPem = privateKey.export({ format: 'pem', type: 'pkcs8' });
        vi.stubEnv('RECOGNITION_OAUTH_SIGNING_KEY', Buffer.from(keyPem).toString('base64'));
        const redisContainer = await new GenericContainer('redis:7-alpine')
            .withExposedPorts(6379)
            .start();
        const redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
        const originalDomain = environment.DOMAIN_NAME;
        const originalDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
        const originalSessionGrant = environment.RECOGNITION_SESSION_AWARD_GRANT_ID;
        const originalSessionDesignGrant = environment.RECOGNITION_SESSION_DESIGN_GRANT_ID;
        const originalSessionDesignRecipient = environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID;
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
            const domain = `localhost%3A${brainPort}`;
            environment.DOMAIN_NAME = domain;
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
            const recipientProfileId = 'recognition-test-learner';
            await manager.invoke.createProfile({
                profileId: 'recognition-test-owner',
                displayName: 'Recognition test owner',
            });
            await recipient.invoke.createProfile({
                profileId: recipientProfileId,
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
            const learnerClient = await getClient(brainUrl, challenge =>
                recipient.invoke.getDidAuthVp({ challenge, proofFormat: 'jwt' })
            );
            const publish = (
                name: string,
                status: 'LIVE' | 'PROVISIONAL' = 'LIVE',
                canView = true
            ) =>
                orgClient.boost.createBoost.mutate({
                    credential: { ...testUnsignedBoost, issuer: orgDid },
                    name,
                    status,
                    defaultPermissions: { canView },
                });
            const uri = await publish('Reliability Contributor', 'PROVISIONAL');
            const boostId = uri.split(':').at(-1)!;
            await publish('Unselected badge');
            const draftInput = {
                boostId,
                recipientProfileId,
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

            const prepareSessionPilot = async () => {
                const provider = await wallet(randomBytes(32).toString('hex'));
                const providerProfileId = 'recognition-test-session-provider';
                const organizationName = 'Fossil Field Lab';
                const providerDid = await provider.invoke.createServiceProfile({
                    profileId: providerProfileId,
                    displayName: organizationName,
                    shortBio: 'Learner badges for fieldwork.',
                    bio: 'A test organization for badges earned through fossil observation.',
                });
                const providerClient = await getClient(brainUrl, async challenge => {
                    const proof = await provider.invoke.getDidAuthVp({
                        challenge,
                        proofFormat: 'jwt',
                    });
                    if (typeof proof !== 'string')
                        throw new Error('Expected a signed provider JWT');
                    return proof;
                });
                const badgeName = 'Dino Track Detective';
                const badgeUri = await providerClient.boost.createBoost.mutate({
                    credential: { ...testUnsignedBoost, issuer: providerDid },
                    name: badgeName,
                    status: 'LIVE',
                    defaultPermissions: { canView: true },
                });
                const boostId = badgeUri.split(':').at(-1)!;
                const grantId = await provider.invoke.addAuthGrant({
                    name: 'Session badge pilot',
                    scope: `recognition:draft:${boostId}`,
                });
                const designGrantId = await provider.invoke.addAuthGrant({
                    name: 'Session badge design pilot',
                    scope: `recognition:session:design:${recipientProfileId}:1`,
                });
                const learnerProfile = await getProfileByProfileId(recipientProfileId);
                if (!learnerProfile) throw new Error('Expected the enrolled learner profile');
                vi.stubEnv('RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID', providerProfileId);
                vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID', recipientProfileId);
                const enrolledRecipient = await getProfileByProfileId(recipientProfileId);
                if (!enrolledRecipient) throw new Error('Expected an enrolled learner');
                vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_DID', enrolledRecipient.did);
                vi.stubEnv('RECOGNITION_PILOT_CLIENT_ID', CLIENT_ID);
                vi.stubEnv('RECOGNITION_PILOT_BOOST_ID', boostId);
                environment.RECOGNITION_SESSION_AWARD_GRANT_ID = grantId;
                environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = designGrantId;
                environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = learnerProfile.did;
                const connection = {
                    subject: getDidWeb(domain, recipientProfileId),
                    clientId: CLIENT_ID,
                    recipientProfileId,
                };
                return {
                    provider,
                    providerClient,
                    providerDid,
                    providerProfileId,
                    organizationName,
                    badgeName,
                    badgeUri,
                    enrollment: {
                        ...connection,
                        grantId,
                        brainToken: await provider.invoke.getAPITokenForAuthGrant(grantId),
                        boostId,
                    },
                    designEnrollment: {
                        ...connection,
                        grantId: designGrantId,
                        brainToken: await provider.invoke.getAPITokenForAuthGrant(designGrantId),
                    },
                };
            };
            const pilot = MANUAL_PROOF ? undefined : await prepareSessionPilot();

            const oauth = getRecognitionOAuthServer();
            if (!oauth) throw new Error('Recognition issuer is disabled');
            issuerServer = oauth.app.listen(MANUAL_PROOF ? 48372 : 0, '127.0.0.1');
            await once(issuerServer, 'listening');
            const issuerLocal = `http://127.0.0.1:${(issuerServer.address() as AddressInfo).port}`;
            const jwksUrl = issuerUrl + '/jwks.json';
            const brainSessionCredentials: string[] = [];
            if (!MANUAL_PROOF) {
                const nativeFetch = globalThis.fetch;
                vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
                    const headers = new Headers(init?.headers);
                    if (
                        String(input).startsWith(brainUrl + '/') &&
                        headers.has(RECOGNITION_SESSION_DESIGN_GRANT_HEADER)
                    ) {
                        brainSessionCredentials.push(headers.get('authorization') ?? '');
                    }
                    return nativeFetch(
                        String(input) === jwksUrl
                            ? issuerLocal + '/recognition/oauth/jwks.json'
                            : input,
                        init
                    );
                });
            }

            resourceServer = createRecognitionSelfServeApp({
                resourceUrl,
                issuerUrl,
                jwksUrl,
                brainUrl,
                siteOrigin,
                brokerKey,
                sessionPilot: pilot?.enrollment,
                sessionDesignPilot: pilot?.designEnrollment,
            }).listen(MANUAL_PROOF ? 48373 : 0, '127.0.0.1');
            await once(resourceServer, 'listening');
            const mcpUrl = new URL(
                `http://127.0.0.1:${(resourceServer.address() as AddressInfo).port}/`
            );

            if (MANUAL_PROOF) {
                await writeFile(
                    `${MANUAL_PROOF}/ready.json`,
                    JSON.stringify({
                        organizationId,
                        boostId,
                        recipientId: recipientProfileId,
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

            if (!pilot) throw new Error('Expected a session pilot enrollment');
            const beginConsent = async (clientId = CLIENT_ID) => {
                const verifier = randomBytes(32).toString('base64url');
                const query = new URLSearchParams({
                    client_id: clientId,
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
                return { request, verifier };
            };
            const exchangeConsentForTokens = async (redirectUrl: string, verifier: string) => {
                const code = new URL(redirectUrl).searchParams.get('code')!;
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
                return (await exchange.json()) as { access_token: string; refresh_token?: string };
            };
            const exchangeConsentForToken = async (redirectUrl: string, verifier: string) => {
                return (await exchangeConsentForTokens(redirectUrl, verifier)).access_token;
            };
            const mcpTransport = (token: string, endpoint = mcpUrl) =>
                new StreamableHTTPClientTransport(endpoint, {
                    requestInit: { headers: { Authorization: `Bearer ${token}` } },
                });
            const exchangeConsent = async (redirectUrl: string, verifier: string) =>
                mcpTransport(await exchangeConsentForToken(redirectUrl, verifier));
            const awardInput = {
                assessmentId: randomUUID(),
                assessmentEvidence:
                    'The learner compared two sets of fossil tracks and explained which observation supports their conclusion.',
            };
            const { request, verifier } = await beginConsent();
            // Put a full page of ineligible managed profiles before the first organization.
            const managedProfiles = [
                ...Array.from({ length: 50 }, (_, index) => ({
                    profileId: `a-child-${index}`,
                    type: 'child',
                })),
                ...Array.from({ length: 31 }, (_, index) => ({
                    profileId: `z-organization-${index}`,
                    type: 'organization',
                })),
            ];
            await neogma.queryRunner.run(
                `MATCH (actor:Profile {profileId:'recognition-test-owner'})
                 UNWIND $managedProfiles AS fixture
                 CREATE (profile:Profile)-[:MANAGED_BY]->(actor)
                 SET profile = fixture,
                     profile.did = 'did:example:' + fixture.profileId,
                     profile.displayName = fixture.profileId,
                     profile.isServiceProfile = true`,
                { managedProfiles }
            );
            const consentPage = await ownerClient.recognitionOAuth.getConsent.query({ request });
            expect(consentPage).toMatchObject({
                clientName: 'ChatGPT',
                actorProfileId: 'recognition-test-owner',
            });
            expect(consentPage).not.toHaveProperty('sessionAward');
            expect(consentPage).not.toHaveProperty('sessionDesign');
            expect(consentPage.organizations).toContainEqual({
                profileId: organizationId,
                displayName: 'Recognition Demo Lab',
            });
            expect(consentPage.organizations).toHaveLength(30);
            expect(consentPage.nextCursor).toBeDefined();
            const nextConsentPage = await ownerClient.recognitionOAuth.getConsent.query({
                request,
                cursor: consentPage.nextCursor,
            });
            expect(nextConsentPage.nextCursor).toBeUndefined();
            const listedOrganizationIds = [
                ...consentPage.organizations,
                ...nextConsentPage.organizations,
            ].map(({ profileId }) => profileId);
            expect(listedOrganizationIds).toHaveLength(32);
            expect(new Set(listedOrganizationIds).size).toBe(32);
            expect(listedOrganizationIds.every(id => !id.startsWith('a-child-'))).toBe(true);
            expect(
                (await learnerClient.recognitionOAuth.getConsent.query({ request })).organizations
            ).toEqual([]);
            await expect(
                learnerClient.recognitionOAuth.listBadges.query({ request, organizationId })
            ).rejects.toThrow();
            await expect(
                orgClient.recognitionOAuth.getConsent.query({ request })
            ).rejects.toThrow();
            const hidden = await publish('Hidden badge', 'PROVISIONAL', false);
            const otherVisible: string[] = [];
            for (let index = 0; index < 30; index++) {
                const uri = await publish(`Candidate badge ${index}`);
                otherVisible.push(uri.split(':').at(-1)!);
            }
            const available = await ownerClient.recognitionOAuth.listBadges.query({
                request,
                organizationId,
            });
            expect(available.badges).toHaveLength(30);
            expect(available.nextCursor).toBeDefined();
            const remaining = await ownerClient.recognitionOAuth.listBadges.query({
                request,
                organizationId,
                cursor: available.nextCursor,
            });
            expect(remaining.nextCursor).toBeUndefined();
            const allBadges = [...available.badges, ...remaining.badges];
            expect(allBadges).toHaveLength(32);
            expect(new Set(allBadges.map(badge => badge.boostId)).size).toBe(32);
            expect(allBadges).toContainEqual({ boostId, name: 'Reliability Contributor' });
            expect(allBadges.map(badge => badge.boostId)).toEqual(
                expect.arrayContaining(otherVisible)
            );
            expect(allBadges.map(badge => badge.name)).toContain('Unselected badge');
            expect(allBadges.map(badge => badge.name)).not.toContain('Hidden badge');
            await expect(
                ownerClient.recognitionOAuth.decide.mutate({
                    request,
                    selection: { organizationId, boostId: hidden.split(':').at(-1)! },
                })
            ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
            const approved = await ownerClient.recognitionOAuth.decide.mutate({
                request,
                selection: { organizationId, boostId },
            });
            const client = new Client({ name: 'recognition-integration', version: '1.0.0' });
            try {
                await client.connect(await exchangeConsent(approved.redirectUrl, verifier));
                const tools = (await client.listTools()).tools.map(tool => tool.name);
                expect(tools).toContain('draft_recognition');
                expect(tools).not.toContain('award_session_badge');
                expect(tools).not.toContain('create_and_offer_session_badge');
                await expect(
                    client.callTool({ name: 'award_session_badge', arguments: awardInput })
                ).resolves.toMatchObject({
                    isError: true,
                    content: [
                        {
                            type: 'text',
                            text: expect.stringContaining('Tool award_session_badge not found'),
                        },
                    ],
                });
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

                const organization = (await getProfileByProfileId(organizationId))!;
                const consentingActor = (await getProfileByProfileId('recognition-test-owner'))!;
                environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                    [organization.did]: consentingActor.did,
                });
                const signingAuthority = { endpoint: 'https://signer.example.test/', name: 'demo' };
                await orgClient.profile.registerSigningAuthority.mutate({
                    ...signingAuthority,
                    did: consentingActor.did,
                });
                const reviewInput = {
                    issuerProfileId: organizationId,
                    grantId: grant.id,
                    draftId: String(draftId),
                    signingAuthority,
                };
                await expect(
                    learnerClient.recognition.reviewDraft.query(reviewInput)
                ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
                const review = await ownerClient.recognition.reviewDraft.query(reviewInput);
                expect(review).toMatchObject({
                    badgeName: 'Reliability Contributor',
                    recipientProfileId: draftInput.recipientProfileId,
                    evidenceRefs: draftInput.evidenceRefs,
                });
                await expect(
                    ownerClient.recognition.approveDraft.mutate({
                        ...reviewInput,
                        reviewDigest: review.reviewDigest,
                    })
                ).resolves.toMatchObject({ challenge: expect.any(String) });

                // Keeping the handle and organization relationship cannot transfer the connection.
                await updateProfile(consentingActor, { did: 'did:example:replacement' });
                await expect(client.listTools()).rejects.toThrow();
                await updateProfile(consentingActor, { did: consentingActor.did });
                await expect(client.listTools()).resolves.toMatchObject({
                    tools: expect.any(Array),
                });
                await orgClient.authGrants.revokeAuthGrant.mutate({ id: grant.id });
                await expect(client.listTools()).rejects.toThrow();
                await expect(
                    ownerClient.recognition.reviewDraft.query(reviewInput)
                ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
            } finally {
                await client.close();
            }

            const sessionConsent = await beginConsent();
            const learnerConsent = await learnerClient.recognitionOAuth.getConsent.query({
                request: sessionConsent.request,
            });
            expect(learnerConsent.sessionAward).toEqual({
                organizationName: pilot.organizationName,
                badgeName: pilot.badgeName,
                enrollmentId: expect.stringMatching(/^[a-f0-9]{64}$/u),
            });
            const enrollmentId = learnerConsent.sessionAward!.enrollmentId;

            const otherClientRequest = await beginConsent(
                'https://claude.ai/oauth/mcp-oauth-client-metadata'
            );
            await expect(
                learnerClient.recognitionOAuth.getConsent.query({
                    request: otherClientRequest.request,
                })
            ).resolves.not.toHaveProperty('sessionAward');
            await expect(
                learnerClient.recognitionOAuth.decide.mutate({
                    request: otherClientRequest.request,
                    sessionAward: enrollmentId,
                })
            ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });

            await expect(
                ownerClient.recognitionOAuth.decide.mutate({
                    request: sessionConsent.request,
                    sessionAward: enrollmentId,
                })
            ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
            const sessionApproved = await learnerClient.recognitionOAuth.decide.mutate({
                request: sessionConsent.request,
                sessionAward: enrollmentId,
            });
            const learner = new Client({
                name: 'recognition-session-integration',
                version: '1.0.0',
            });
            let signer: Awaited<ReturnType<typeof startRecognitionClaimSigner>> | undefined;
            try {
                await learner.connect(
                    await exchangeConsent(sessionApproved.redirectUrl, sessionConsent.verifier)
                );
                expect((await learner.listTools()).tools.map(tool => tool.name).sort()).toEqual([
                    'award_session_badge',
                    'list_recognition_templates',
                ]);
                await expect(
                    learner.callTool({ name: 'list_recognition_templates', arguments: {} })
                ).resolves.toMatchObject({
                    structuredContent: {
                        records: [{ boostId: pilot.enrollment.boostId, name: pilot.badgeName }],
                    },
                });
                // Queue test notifications locally, even when the signing helper uses real HTTP.
                vi.stubEnv('NODE_ENV', 'test');
                const offerBadge = (assessmentId: string) =>
                    learner.callTool({
                        name: 'award_session_badge',
                        arguments: { ...awardInput, assessmentId },
                    });
                const award = await offerBadge(awardInput.assessmentId);
                expect(award).toMatchObject({
                    structuredContent: {
                        nominations: [
                            {
                                draftId: expect.any(String),
                                badgeName: pilot.badgeName,
                                recipientProfileId,
                                status: 'pending',
                            },
                        ],
                    },
                });
                expect(award.structuredContent).not.toHaveProperty('claimUrl');
                expect(award.structuredContent).not.toHaveProperty('reviewUrl');
                const result = award.structuredContent as {
                    batchId: string;
                    nominations: Array<{ draftId: string }>;
                };
                await expect(
                    getRecognitionDraft(
                        {
                            issuerProfileId: pilot.providerProfileId,
                            grantId: pilot.enrollment.grantId,
                        },
                        result.nominations[0]!.draftId
                    )
                ).resolves.toMatchObject({
                    boostId: pilot.enrollment.boostId,
                    recipientProfileId,
                    evidenceRefs: [awardInput.assessmentEvidence],
                });

                vi.stubEnv('DOMAIN_NAME', domain);
                signer = await startRecognitionClaimSigner(pilot.providerDid, didkit);
                await pilot.provider.invoke.registerSigningAuthority(
                    signer.endpoint,
                    signer.name,
                    signer.did
                );
                const batchId = result.batchId;
                const settings =
                    await pilot.providerClient.recognition.getScheduleApprovalPolicy.query({
                        batchId,
                    });
                expect(settings).toMatchObject({ source: 'session', canManage: true });
                const template = settings.eligibleTemplates.find(
                    item => item.uri === pilot.badgeUri
                );
                const learnerReview = settings.eligibleRecipients.find(
                    item => item.profileId === recipientProfileId
                );
                if (!template?.reviewDigest || !learnerReview?.reviewDigest) {
                    throw new Error(
                        'Expected the provider to be able to confirm the badge and learner'
                    );
                }
                await pilot.providerClient.recognition.setScheduleApprovalPolicy.mutate({
                    batchId,
                    expectedRevision: settings.revision,
                    policy: {
                        mode: 'automatic',
                        templateUris: [pilot.badgeUri],
                        recipientProfileIds: [recipientProfileId],
                        weeklyLimit: 1,
                    },
                    templateReviews: [{ uri: pilot.badgeUri, reviewDigest: template.reviewDigest }],
                    recipientReviews: [
                        { profileId: recipientProfileId, reviewDigest: learnerReview.reviewDigest },
                    ],
                });
                const settingsSavedAt = Date.now();
                await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(settingsSavedAt), {
                    interval: 1,
                    timeout: 200,
                });
                const earned = await offerBadge(randomUUID());
                expect(earned).toMatchObject({
                    structuredContent: {
                        claimUrl: expect.stringContaining('/recognition/claim/'),
                        nominations: [{ status: 'approved', approvalSource: 'session' }],
                    },
                });
                const receipt = RecognitionBatchCardValidator.omit({ reviewUrl: true }).parse(
                    earned.structuredContent
                );
                if (!receipt.claimUrl)
                    throw new Error('Expected a claim link for the earned badge');
                const claimUrl = new URL(receipt.claimUrl);
                const claim = await learnerClient.recognition.getMyRecognitionClaim.query({
                    draftId: claimUrl.pathname.split('/').at(-1)!,
                });
                if (!claim) throw new Error('Expected an approved claim for the enrolled learner');
                const credentialUri = await learnerClient.boost.claimBoostWithLink.mutate({
                    boostUri: claim.boostUri,
                    challenge: claim.challenge,
                });
                if (environment.NODE_ENV !== 'test') expect(signer.successfulIssues).toBe(1);
                expect(
                    (await recipient.invoke.getReceivedCredentials()).map(record => record.uri)
                ).toEqual([credentialUri]);

                vi.stubEnv(
                    'RECOGNITION_PILOT_SESSION_RECIPIENT_DID',
                    'did:key:different-controller'
                );
                await expect(learner.listTools()).rejects.toMatchObject({
                    code: 401,
                });
                await pilot.provider.invoke.revokeAuthGrant(pilot.enrollment.grantId);
                await expect(learner.listTools()).rejects.toThrow();

                const designConsent = await beginConsent();
                const designPage = await learnerClient.recognitionOAuth.getConsent.query({
                    request: designConsent.request,
                });
                expect(designPage.sessionDesign).toEqual({
                    organizationName: pilot.organizationName,
                    weeklyLimit: 1,
                    enrollmentId: expect.stringMatching(/^[a-f0-9]{64}$/u),
                });
                const designEnrollmentId = designPage.sessionDesign!.enrollmentId;
                await expect(
                    ownerClient.recognitionOAuth.decide.mutate({
                        request: designConsent.request,
                        sessionDesign: designEnrollmentId,
                    })
                ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
                const designApproved = await learnerClient.recognitionOAuth.decide.mutate({
                    request: designConsent.request,
                    sessionDesign: designEnrollmentId,
                });
                const designer = new Client({
                    name: 'recognition-session-design-integration',
                    version: '1.0.0',
                });
                try {
                    await designer.connect(
                        await exchangeConsent(designApproved.redirectUrl, designConsent.verifier)
                    );
                    expect((await designer.listTools()).tools.map(tool => tool.name)).toEqual([
                        'create_and_offer_session_badge',
                    ]);
                    const skySleuth = {
                        assessmentId: randomUUID(),
                        assessmentEvidence:
                            'The learner compared two light sources and proposed a second viewpoint to distinguish them.',
                        template: {
                            name: 'Sky Sleuth',
                            description:
                                'Recognizes careful reasoning about a night-sky observation.',
                            criteria: {
                                narrative:
                                    'Compare two explanations and name evidence that could distinguish them.',
                            },
                        },
                    };
                    const designAndOffer = (assessmentId: string) =>
                        designer.callTool({
                            name: 'create_and_offer_session_badge',
                            arguments: { ...skySleuth, assessmentId },
                        });
                    const [designed, repeated] = await Promise.all([
                        designAndOffer(skySleuth.assessmentId),
                        designAndOffer(skySleuth.assessmentId),
                    ]);
                    expect(designed).toMatchObject({
                        structuredContent: {
                            badgeName: 'Sky Sleuth',
                            claimUrl: expect.stringContaining('/recognition/claim/'),
                            expiresAt: expect.any(String),
                        },
                    });
                    expect(repeated.structuredContent).toEqual(designed.structuredContent);
                    await expect(designAndOffer(randomUUID())).resolves.toMatchObject({
                        isError: true,
                        structuredContent: { error: { code: 'rate_limited' } },
                    });
                    await expect(designAndOffer(skySleuth.assessmentId)).resolves.toMatchObject({
                        structuredContent: designed.structuredContent,
                    });

                    const designClaimUrl = designed.structuredContent?.claimUrl;
                    if (typeof designClaimUrl !== 'string') throw new Error('Expected a claim URL');
                    const designClaimInput = {
                        draftId: new URL(designClaimUrl).pathname.split('/').at(-1)!,
                    };
                    expect(designClaimInput.draftId).not.toBe(claimUrl.pathname.split('/').at(-1));
                    await expect(
                        ownerClient.recognition.getMyRecognitionClaim.query(designClaimInput)
                    ).resolves.toBeNull();
                    const designClaim =
                        await learnerClient.recognition.getMyRecognitionClaim.query(
                            designClaimInput
                        );
                    if (!designClaim) throw new Error('Expected an approved Sky Sleuth claim');
                    expect(designClaim.boostUri).not.toBe(pilot.badgeUri);
                    const designedCredentialUri =
                        await learnerClient.boost.claimBoostWithLink.mutate({
                            boostUri: designClaim.boostUri,
                            challenge: designClaim.challenge,
                        });
                    if (environment.NODE_ENV !== 'test') expect(signer.successfulIssues).toBe(2);
                    expect(
                        (await recipient.invoke.getReceivedCredentials())
                            .map(record => record.uri)
                            .sort()
                    ).toEqual([credentialUri, designedCredentialUri].sort());
                    expect(await recipient.read.get(designedCredentialUri)).toMatchObject({
                        name: 'Sky Sleuth',
                        description: expect.stringContaining('Assessed by an AI agent'),
                        proof: expect.anything(),
                    });

                    const designRecipientDid = environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID;
                    environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID =
                        'did:key:different-controller';
                    await expect(designer.listTools()).rejects.toMatchObject({ code: 401 });
                    environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = designRecipientDid;
                    await pilot.provider.invoke.revokeAuthGrant(pilot.designEnrollment.grantId);
                    await expect(designer.listTools()).rejects.toThrow();
                } finally {
                    await designer.close();
                }

                const selfServeGrantId = await pilot.provider.invoke.addAuthGrant({
                    name: 'Staging opt-in badge design',
                    scope: 'recognition:session:design:staging-opt-in:1:2',
                });
                environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = selfServeGrantId;
                environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = undefined;
                vi.stubEnv('RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID', undefined);
                const selfServeServer = createRecognitionSelfServeApp({
                    resourceUrl,
                    issuerUrl,
                    jwksUrl,
                    brainUrl,
                    siteOrigin,
                    brokerKey,
                    sessionDesignPilot: {
                        grantId: selfServeGrantId,
                        clientId: CLIENT_ID,
                        selfServe: true,
                    },
                }).listen(0, '127.0.0.1');
                const pilotClients: Client[] = [];
                try {
                    await once(selfServeServer, 'listening');
                    const selfServeUrl = new URL(
                        `http://127.0.0.1:${(selfServeServer.address() as AddressInfo).port}/`
                    );
                    const createPilotLearner = async (profileId: string) => {
                        const account = await wallet(randomBytes(32).toString('hex'));
                        await account.invoke.createProfile({ profileId, displayName: profileId });
                        const client = await getClient(brainUrl, challenge =>
                            account.invoke.getDidAuthVp({ challenge, proofFormat: 'jwt' })
                        );
                        return { account, client };
                    };
                    const [firstLearner, secondLearner, thirdLearner] = await Promise.all([
                        createPilotLearner('recognition-opt-in-first'),
                        createPilotLearner('recognition-opt-in-second'),
                        createPilotLearner('recognition-opt-in-third'),
                    ]);
                    const connectPilotLearner = async (client: typeof learnerClient) => {
                        const authorization = await beginConsent();
                        const consent = await client.recognitionOAuth.getConsent.query({
                            request: authorization.request,
                        });
                        expect(consent.sessionDesign).toMatchObject({
                            organizationName: pilot.organizationName,
                            weeklyLimit: 1,
                            enrollmentId: expect.stringMatching(/^[a-f0-9]{64}$/u),
                        });
                        const enrollmentId = consent.sessionDesign!.enrollmentId;
                        const approved = await client.recognitionOAuth.decide.mutate({
                            request: authorization.request,
                            sessionDesign: enrollmentId,
                        });
                        const mcp = new Client({
                            name: 'recognition-open-pilot',
                            version: '1.0.0',
                        });
                        pilotClients.push(mcp);
                        const accessToken = await exchangeConsentForToken(
                            approved.redirectUrl,
                            authorization.verifier
                        );
                        await mcp.connect(mcpTransport(accessToken, selfServeUrl));
                        expect((await mcp.listTools()).tools.map(tool => tool.name)).toEqual([
                            'create_and_offer_session_badge',
                        ]);
                        return { mcp, enrollmentId, accessToken };
                    };
                    const first = await connectPilotLearner(firstLearner.client);
                    const second = await connectPilotLearner(secondLearner.client);
                    const third = await connectPilotLearner(thirdLearner.client);
                    expect(
                        new Set([first.enrollmentId, second.enrollmentId, third.enrollmentId]).size
                    ).toBe(3);

                    const brokerCredential = brainSessionCredentials.find(header =>
                        header.startsWith('Bearer lc-recognition-session-broker.')
                    );
                    if (!brokerCredential) throw new Error('Expected an MCP service credential');
                    expect(brokerCredential).not.toContain(first.accessToken);
                    const requestBrain = (
                        procedure: string,
                        authorization: string,
                        grantId = selfServeGrantId
                    ) =>
                        fetch(`${brainUrl}/${procedure}`, {
                            headers: {
                                Authorization: authorization,
                                [RECOGNITION_SESSION_DESIGN_GRANT_HEADER]: grantId,
                            },
                        });
                    const sessionBinding = 'recognition.getSessionDesignGrantBinding';
                    expect((await requestBrain(sessionBinding, brokerCredential)).status).toBe(200);
                    expect(
                        (
                            await requestBrain(
                                sessionBinding,
                                brokerCredential,
                                pilot.designEnrollment.grantId
                            )
                        ).status
                    ).toBe(401);
                    expect(
                        (await requestBrain('authGrants.getAuthGrants', brokerCredential)).status
                    ).toBe(401);
                    expect(
                        (await requestBrain(sessionBinding, `Bearer ${first.accessToken}`)).status
                    ).toBe(401);

                    const wrongClient = await beginConsent(
                        'https://claude.ai/oauth/mcp-oauth-client-metadata'
                    );
                    await expect(
                        firstLearner.client.recognitionOAuth.getConsent.query({
                            request: wrongClient.request,
                        })
                    ).resolves.not.toHaveProperty('sessionDesign');
                    await expect(
                        firstLearner.client.recognitionOAuth.decide.mutate({
                            request: wrongClient.request,
                            sessionDesign: first.enrollmentId,
                        })
                    ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });

                    const badge = {
                        assessmentId: randomUUID(),
                        assessmentEvidence:
                            'The learner designed a comparison that changed only one condition.',
                        template: {
                            name: 'Careful Comparison',
                            description: 'Recognizes the design of a fair comparison.',
                            criteria: {
                                narrative: 'Change one condition and define what to measure.',
                            },
                        },
                    };
                    const offer = (mcp: Client, assessmentId = badge.assessmentId) =>
                        mcp.callTool({
                            name: 'create_and_offer_session_badge',
                            arguments: { ...badge, assessmentId },
                        });
                    const rateLimited = {
                        isError: true,
                        structuredContent: { error: { code: 'rate_limited' } },
                    };
                    const firstOffer = await offer(first.mcp);
                    await expect(offer(first.mcp, randomUUID())).resolves.toMatchObject(
                        rateLimited
                    );
                    const secondOffer = await offer(second.mcp);
                    await expect(offer(third.mcp)).resolves.toMatchObject(rateLimited);
                    await expect(offer(first.mcp)).resolves.toMatchObject({
                        structuredContent: firstOffer.structuredContent,
                    });
                    const claimInput = (result: Awaited<ReturnType<typeof offer>>) => {
                        expect(result).toMatchObject({
                            structuredContent: {
                                badgeName: badge.template.name,
                                claimUrl: expect.stringContaining('/recognition/claim/'),
                            },
                        });
                        return {
                            draftId: new URL(String(result.structuredContent?.claimUrl)).pathname
                                .split('/')
                                .at(-1)!,
                        };
                    };
                    const firstInput = claimInput(firstOffer);
                    const secondInput = claimInput(secondOffer);
                    expect(firstInput).not.toEqual(secondInput);
                    await expect(
                        firstLearner.client.recognition.getMyRecognitionClaim.query(secondInput)
                    ).resolves.toBeNull();
                    await expect(
                        secondLearner.client.recognition.getMyRecognitionClaim.query(firstInput)
                    ).resolves.toBeNull();
                    const [firstClaim, secondClaim] = await Promise.all([
                        firstLearner.client.recognition.getMyRecognitionClaim.query(firstInput),
                        secondLearner.client.recognition.getMyRecognitionClaim.query(secondInput),
                    ]);
                    if (!firstClaim || !secondClaim)
                        throw new Error('Both learners must have a claim');
                    const firstLink = {
                        boostUri: firstClaim.boostUri,
                        challenge: firstClaim.challenge,
                    };
                    const secondLink = {
                        boostUri: secondClaim.boostUri,
                        challenge: secondClaim.challenge,
                    };
                    await expect(
                        firstLearner.client.boost.claimBoostWithLink.mutate(secondLink)
                    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
                    await expect(
                        secondLearner.client.boost.claimBoostWithLink.mutate(firstLink)
                    ).rejects.toMatchObject({ data: { code: 'NOT_FOUND' } });
                    const [firstUri, secondUri] = await Promise.all([
                        firstLearner.client.boost.claimBoostWithLink.mutate(firstLink),
                        secondLearner.client.boost.claimBoostWithLink.mutate(secondLink),
                    ]);
                    expect(
                        (await firstLearner.account.invoke.getReceivedCredentials()).map(
                            record => record.uri
                        )
                    ).toEqual([firstUri]);
                    expect(
                        (await secondLearner.account.invoke.getReceivedCredentials()).map(
                            record => record.uri
                        )
                    ).toEqual([secondUri]);
                    if (environment.NODE_ENV !== 'test') expect(signer.successfulIssues).toBe(4);

                    await pilot.provider.invoke.revokeAuthGrant(selfServeGrantId);
                    await expect(first.mcp.listTools()).rejects.toThrow();
                    await expect(offer(second.mcp)).rejects.toThrow();
                } finally {
                    await Promise.all(pilotClients.map(client => client.close()));
                    selfServeServer.closeAllConnections();
                    selfServeServer.close();
                }
            } finally {
                await Promise.all([learner.close(), signer?.close()]);
            }

            const personalSigner = await startRecognitionClaimSigner(
                getDidWeb(domain, 'recognition-test-owner'),
                didkit,
                [recipient.id.did('key')]
            );
            const personal = new Client({
                name: 'personal-badge-card-integration',
                version: '1.0.0',
            });
            try {
                await manager.invoke.registerSigningAuthority(
                    personalSigner.endpoint,
                    personalSigner.name,
                    personalSigner.did
                );
                const consent = await beginConsent();
                const walletOAuth = manager.invoke.getLCNClient().recognitionOAuth;
                await expect(
                    walletOAuth.getConsent.query({ request: consent.request })
                ).resolves.toMatchObject({ personalSendInChatAvailable: true });
                const approved = await walletOAuth.decide.mutate({
                    request: consent.request,
                    personalSendInChat: true,
                });
                const initial = await exchangeConsentForTokens(
                    approved.redirectUrl,
                    consent.verifier
                );
                if (!initial.refresh_token) throw new Error('Expected a renewable chat connection');
                const refresh = await fetch(`${issuerLocal}/recognition/oauth/token`, {
                    method: 'POST',
                    body: new URLSearchParams({
                        grant_type: 'refresh_token',
                        client_id: CLIENT_ID,
                        refresh_token: initial.refresh_token,
                        resource: resourceUrl,
                    }),
                });
                expect(refresh.status).toBe(200);
                const renewed = (await refresh.json()) as { access_token: string };
                await personal.connect(mcpTransport(renewed.access_token));

                const incoming = () =>
                    recipient.invoke.getIncomingCredentials('recognition-test-owner');
                expect(await incoming()).toEqual([]);
                const preview = await personal.callTool({
                    name: 'prepare_personal_badge',
                    arguments: {
                        recipientProfileId,
                        name: 'Thanks for Teaching',
                        description: 'For helping me learn about post-quantum cryptography.',
                    },
                });
                expect(preview).toMatchObject({
                    structuredContent: {
                        confirmInChat: true,
                        proposal: { senderProfileId: 'recognition-test-owner', recipientProfileId },
                    },
                });
                expect(await incoming()).toEqual([]);
                const confirmation = preview._meta?.['learncard/personalBadgeConfirmation'];
                expect(confirmation).toMatchObject({
                    proposalId: expect.any(String),
                    confirmationToken: expect.any(String),
                });
                if (!confirmation || typeof confirmation !== 'object') {
                    throw new Error('Expected private badge card metadata');
                }
                const send = () =>
                    personal.callTool({
                        name: 'send_personal_badge',
                        arguments: confirmation as Record<string, unknown>,
                    });
                const sent = await send();
                expect(sent).toMatchObject({ structuredContent: { status: 'sent' } });
                expect((await send()).structuredContent).toEqual(sent.structuredContent);
                const badges = await incoming();
                expect(badges).toHaveLength(1);
                const badge = badges[0];
                if (!badge) throw new Error('Expected an incoming personal badge');
                await recipient.invoke.acceptCredential(badge.uri);
                expect(await recipient.invoke.getReceivedCredentials()).toEqual(
                    expect.arrayContaining([expect.objectContaining({ uri: badge.uri })])
                );
                if (environment.NODE_ENV !== 'test')
                    expect(personalSigner.successfulIssues).toBe(1);

                const recipientEmail = `taylor-${randomUUID()}@example.test`;
                const emailPreview = await personal.callTool({
                    name: 'prepare_personal_badge',
                    arguments: {
                        recipientEmail,
                        name: 'Post-Quantum Cryptography Guide',
                        description: 'Thanks for helping me learn about post-quantum cryptography.',
                    },
                });
                expect(emailPreview).toMatchObject({
                    structuredContent: {
                        confirmInChat: true,
                        proposal: {
                            senderProfileId: 'recognition-test-owner',
                            recipientAddressedByEmail: true,
                        },
                    },
                });
                expect(JSON.stringify(emailPreview.structuredContent)).not.toContain(
                    recipientEmail
                );
                expect(await cache.get('e2e:last-delivery')).toBeNull();
                const card = emailPreview._meta?.['learncard/personalBadgeConfirmation'] as {
                    proposalId: string;
                    confirmationToken: string;
                    recipientEmail: string;
                };
                expect(card).toMatchObject({ recipientEmail });
                const sendEmail = () =>
                    personal.callTool({
                        name: 'send_personal_badge',
                        arguments: {
                            proposalId: card.proposalId,
                            confirmationToken: card.confirmationToken,
                        },
                    });
                const emailSent = await sendEmail();
                expect(emailSent).toMatchObject({ structuredContent: { status: 'emailPending' } });
                expect(JSON.stringify(emailSent)).not.toContain(recipientEmail);
                const logged = await cache.get('e2e:last-delivery');
                if (!logged)
                    throw new Error('Expected a claim email in the local delivery adapter');
                expect((await sendEmail()).structuredContent).toEqual(emailSent.structuredContent);
                expect(await cache.get('e2e:last-delivery')).toBe(logged);
                const notification = JSON.parse(logged) as {
                    contactMethod: { type: string; value: string };
                    templateModel: { claimUrl: string };
                };
                expect(notification.contactMethod).toEqual({
                    type: 'email',
                    value: recipientEmail,
                });

                // Simulate opening the emailed link with a wallet that has no LearnCard profile.
                const anonymous = await initLearnCard({
                    didkit,
                    seed: randomBytes(32).toString('hex'),
                });
                const claim = new URL(notification.templateModel.claimUrl);
                const exchange = {
                    localWorkflowId: 'inbox-claim',
                    localExchangeId: claim.pathname.split('/').at(-1)!,
                };
                const { verifiablePresentationRequest: challenge } =
                    await learnerClient.workflows.participateInExchange.mutate(exchange);
                if (!challenge) throw new Error('Expected an email claim challenge');
                const proof = await anonymous.invoke.getDidAuthVp({
                    challenge: challenge.challenge,
                    domain: challenge.domain,
                });
                if (typeof proof === 'string') throw new Error('Expected a signed presentation');
                const claimed = await learnerClient.workflows.participateInExchange.mutate({
                    ...exchange,
                    verifiablePresentation: proof,
                });
                expect(claimed.inboxDeliveries).toEqual([
                    expect.objectContaining({
                        credential: expect.objectContaining({
                            name: 'Post-Quantum Cryptography Guide',
                        }),
                    }),
                ]);
                expect(JSON.stringify(claimed.inboxDeliveries)).toContain(anonymous.id.did());
                if (environment.NODE_ENV !== 'test')
                    expect(personalSigner.successfulIssues).toBe(2);
            } finally {
                await Promise.all([personal.close(), personalSigner.close()]);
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
            environment.RECOGNITION_APPROVAL_DELEGATES = originalDelegates;
            environment.RECOGNITION_SESSION_AWARD_GRANT_ID = originalSessionGrant;
            environment.RECOGNITION_SESSION_DESIGN_GRANT_ID = originalSessionDesignGrant;
            environment.RECOGNITION_SESSION_DESIGN_RECIPIENT_DID = originalSessionDesignRecipient;
            vi.unstubAllEnvs();
            vi.unstubAllGlobals();
        }
    },
    MANUAL_PROOF ? 21 * 60_000 : 120_000
);
