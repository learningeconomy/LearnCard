import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { initLearnCard } from '@learncard/init';
import { getApiTokenClient, getClient } from '@learncard/network-brain-client';
import { unwrapBoostCredential } from '@learncard/helpers';
import {
    JWEValidator,
    LCNNotificationValidator,
    RecognitionDraftReceiptValidator,
    type RecognitionDraftReceipt,
    VCValidator,
} from '@learncard/types';
import Redis from 'ioredis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brain } from '../../brain-service/src/dids';
import { getRecognitionDraft } from '../../brain-service/src/recognition/drafts';
import { testUnsignedBoost } from '../../brain-service/test/helpers/send';
import { createRecognitionBrain, createRecognitionMcpApp, RECOGNITION_DRAFT_SCOPE } from '../src';
import { runFridayRecognition, type FridayRunnerOptions } from '../src/friday-nominations';
import { createFridayFileStore } from '../src/friday-store';
import { runCodexRecognitionDemo } from './codex-demo';
import { startRecognitionClaimSigner } from './claim-signing-fixture';

const codexDemo = process.env.LEARNCARD_RECOGNITION_CODEX_DEMO === '1';
const claimDemo = process.env.LEARNCARD_RECOGNITION_CLAIM_DEMO === '1';
const mcpServer = createServer();
const configDomain = environment.DOMAIN_NAME;
const configDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
const configFridayNotificationGrant = environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID;
let redis: Redis | undefined;
let redisContainer: StartedTestContainer | undefined;
let brainUrl: string;
let mcpUrl: URL;

beforeAll(async () => {
    redisContainer = await new GenericContainer('redis:7-alpine').withExposedPorts(6379).start();
    redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
    await redis.ping();
    cache.redis = redis;

    await brain.register(fastifyTRPCPlugin, {
        prefix: '/trpc',
        trpcOptions: { router: appRouter, createContext, allowMethodOverride: true },
    });
    await brain.listen({ host: '127.0.0.1', port: 0 });
    const brainPort = (brain.server.address() as AddressInfo).port;
    environment.DOMAIN_NAME = `localhost%3A${brainPort}`;
    brainUrl = `http://localhost:${brainPort}/trpc`;

    await new Promise<void>(resolve => mcpServer.listen(0, '127.0.0.1', resolve));
    mcpUrl = new URL(`http://127.0.0.1:${(mcpServer.address() as AddressInfo).port}/`);
}, 60_000);

afterAll(async () => {
    await Promise.all([
        brain.close(),
        new Promise<void>(resolve => mcpServer.close(() => resolve())),
    ]);
    delete cache.redis;
    await redis?.quit();
    await redisContainer?.stop();
    environment.DOMAIN_NAME = configDomain;
    environment.RECOGNITION_APPROVAL_DELEGATES = configDelegates;
    environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = configFridayNotificationGrant;
    vi.unstubAllEnvs();
}, 30_000);

const readRecognitionNotifications = async () => {
    if (!redis) throw new Error('The test notification queue is unavailable.');
    const keys = await redis.keys('e2e:notification-queue:*');
    if (!keys.length) return [];
    return (await redis.mget(...keys))
        .map(value => LCNNotificationValidator.parse(JSON.parse(value ?? 'null')))
        .filter(
            item =>
                item.type === 'RECOGNITION_REVIEW_PENDING' ||
                item.type === 'RECOGNITION_CLAIM_READY'
        );
};

it('lists and stores a nomination through MCP and Brain until the grant is revoked', async () => {
    const didkit = await readFile(
        new URL(
            '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
            import.meta.url
        )
    );
    const issuer = await initLearnCard({
        seed: randomBytes(32).toString('hex'),
        didkit,
        network: brainUrl,
    });
    const recipient = await initLearnCard({
        seed: randomBytes(32).toString('hex'),
        didkit,
        network: brainUrl,
    });
    const issuerProfileId = `recognition-issuer-${randomUUID().slice(0, 8)}`;
    const recipientProfileId = `recognition-recipient-${randomUUID().slice(0, 8)}`;
    const issuerDid = await issuer.invoke.createServiceProfile({
        profileId: issuerProfileId,
        displayName: 'Recognition Test Issuer',
    });
    expect(issuer.id.did()).toBe(`did:web:${environment.DOMAIN_NAME}:users:${issuerProfileId}`);
    await recipient.invoke.createProfile({ profileId: recipientProfileId });
    const name = 'L4 Reliability Improvement';
    const evidenceUrl = 'https://example.com/recognition-demo/pull/42';
    const badgeSubject = testUnsignedBoost.credentialSubject;
    if (Array.isArray(badgeSubject)) throw new Error('The demo requires a single badge subject.');
    const uri = await issuer.invoke.createBoost(
        {
            ...testUnsignedBoost,
            issuer: issuerDid,
            name,
            credentialSubject: {
                ...badgeSubject,
                achievement: {
                    ...badgeSubject.achievement,
                    name,
                    description: 'Improved reliability through automated recovery.',
                    criteria: { narrative: 'Add automated recovery and a regression test.' },
                },
            },
        },
        { name, status: 'LIVE' }
    );
    const boostId = uri.split(':').at(-1)!;
    const unscopedUri = await issuer.invoke.createBoost(
        { ...testUnsignedBoost, issuer: issuerDid },
        { name: 'Unscoped test badge', status: 'LIVE' }
    );
    const grantId = await issuer.invoke.addAuthGrant({
        name: 'Recognition test grant',
        scope: `recognition:draft:${boostId}`,
    });
    const brainToken = await issuer.invoke.getAPITokenForAuthGrant(grantId);
    const directBrain = await getApiTokenClient(brainUrl, brainToken);
    const templatesForGrant = { records: [{ boostId, name, status: 'LIVE' }] };
    expect(await directBrain.recognition.listRecognitionTemplates.query()).toEqual(
        templatesForGrant
    );

    // The external OAuth exchange is a fixture. The app still verifies the exact
    // resource and binding and checks the real Brain grant on every tool request.
    const issuerUrl = 'https://recognition-issuer.example.test';
    const resourceUrl = mcpUrl.href;
    const clientId = 'recognition-test-client';
    const subject = 'recognition-test-user';
    const oauthToken = randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + 300;
    const secondGrantId = await issuer.invoke.addAuthGrant({
        name: 'Second test grant for the same badge',
        scope: `recognition:draft:${boostId}`,
    });
    const secondBrainToken = await issuer.invoke.getAPITokenForAuthGrant(secondGrantId);
    let brokerToken = brainToken;
    const brokerAdapter = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async () => brokerToken,
    });
    const binding = { grantId, clientId };
    await expect(brokerAdapter.resolveGrant(binding)).resolves.toBe(grantId);
    brokerToken = secondBrainToken;
    await expect(brokerAdapter.resolveGrant({ grantId: secondGrantId, clientId })).resolves.toBe(
        secondGrantId
    );
    await expect(
        brokerAdapter.listRecognitionTemplates(binding, { limit: 20 })
    ).rejects.toMatchObject({
        code: 'unauthorized',
    });
    await expect(
        brokerAdapter.draftRecognition(binding, {
            boostId,
            recipientProfileId,
            evidenceRefs: [evidenceUrl],
        })
    ).rejects.toMatchObject({ code: 'unauthorized' });

    const brainAdapter = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async binding =>
            binding.clientId === clientId && binding.grantId === grantId ? brainToken : null,
    });
    const createdDrafts: RecognitionDraftReceipt[] = [];
    const app = createRecognitionMcpApp({
        auth: {
            issuerUrl,
            resourceUrl,
            getClient: async () => undefined,
            verifyOAuthAccessToken: async token =>
                token === oauthToken
                    ? {
                          issuer: issuerUrl,
                          audience: resourceUrl,
                          subject,
                          clientId,
                          grantId,
                          scopes: [RECOGNITION_DRAFT_SCOPE],
                          expiresAt,
                      }
                    : null,
            resolveGrant: async binding => {
                if (
                    binding.subject !== subject ||
                    binding.clientId !== clientId ||
                    binding.grantId !== grantId
                ) {
                    return null;
                }

                return brainAdapter.resolveGrant(binding);
            },
        },
        batchReview: { brain: brainAdapter, siteOrigin: 'https://learncard.example.test' },
        brain: {
            ...brainAdapter,
            draftRecognition: async (...args) => {
                const receipt = await brainAdapter.draftRecognition(...args);
                createdDrafts.push(receipt);
                return receipt;
            },
        },
    });
    mcpServer.on('request', app);

    const headers = { Authorization: `Bearer ${oauthToken}` };
    const client = new Client({ name: 'recognition-integration', version: '1.0.0' });
    await client.connect(new StreamableHTTPClientTransport(mcpUrl, { requestInit: { headers } }));

    try {
        const templates = await client.callTool({ name: 'list_recognition_templates' });
        expect(templates).toMatchObject({ structuredContent: templatesForGrant });
        const missingFields = await client.callTool({ name: 'draft_recognition' });
        expect(missingFields).toMatchObject({ isError: true });

        const input = { boostId, recipientProfileId, evidenceRefs: [evidenceUrl] };
        const unscoped = await client.callTool({
            name: 'draft_recognition',
            arguments: { ...input, boostId: unscopedUri.split(':').at(-1)! },
        });
        expect(unscoped).toMatchObject({
            isError: true,
            structuredContent: { error: { code: 'forbidden' } },
        });

        if (codexDemo) {
            if (claimDemo) {
                process.stdout.write(
                    '\n1. Draft a nomination\nThe organization has published an L4 badge for improving reliability. Codex checks sample work against that standard.\n'
                );
            }
            process.stdout.write(
                'Local Recognition MCP is ready. Starting Codex with synthetic PR evidence and one eligible badge.\n'
            );
            const result = await runCodexRecognitionDemo({
                endpoint: mcpUrl,
                token: oauthToken,
                badge: name,
                recipientProfileId,
                evidenceUrl,
            });
            expect(result.skillRead).toBe(true);
            expect(result.calls).toEqual([
                { name: 'list_recognition_templates', succeeded: true },
                { name: 'draft_recognition', succeeded: true },
            ]);
            process.stdout.write(
                'Codex read the skill and called list_recognition_templates → draft_recognition.\n'
            );
            expect(result.digest).toContain(createdDrafts[0]?.draftId);
            process.stdout.write(`\n${result.digest}\n\n`);
        } else {
            const result = await client.callTool({
                name: 'draft_recognition',
                arguments: input,
            });
            expect(result.structuredContent).toEqual(createdDrafts[0]);
        }

        expect(createdDrafts).toHaveLength(1);
        const { draftId } = RecognitionDraftReceiptValidator.parse(createdDrafts[0]);
        expect(await getRecognitionDraft({ issuerProfileId, grantId }, draftId)).toMatchObject(
            input
        );
        const ttl = await redis!.ttl(`recognitionDraft|${draftId}`);
        expect(ttl).toBeGreaterThan(0);
        expect(ttl).toBeLessThanOrEqual(3600);
        expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);

        const fridayState = await mkdtemp(join(tmpdir(), 'learncard-recognition-friday-'));
        const fixtureEvidence = 'https://github.com/demo/engineering/pull/42';
        const delegate = claimDemo
            ? await initLearnCard({
                  seed: randomBytes(32).toString('hex'),
                  didkit,
                  network: brainUrl,
              })
            : undefined;
        const delegateProfileId = `recognition-delegate-${randomUUID().slice(0, 8)}`;
        if (delegate) {
            await delegate.invoke.createProfile({ profileId: delegateProfileId });
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [issuerProfileId]: delegateProfileId,
            });
            environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
            // Keep delivery inside the test queue. Brain's boot-time development
            // config still uses the registered loopback signing authority.
            vi.stubEnv('NODE_ENV', 'test');
        }
        let scheduledBatchId: string;
        let scheduledDraftId: string;
        let otherScheduledDraftId: string | undefined;
        try {
            const friday = new Date('2026-12-04T15:10:00Z');
            const scheduledReceipts: RecognitionDraftReceipt[] = [];
            const run = (source: FridayRunnerOptions['source']) =>
                runFridayRecognition(
                    {
                        schedule: {
                            id: 'engineering-recognition',
                            hourUTC: 15,
                            repository: 'demo/engineering',
                            boostId,
                            nominationLabel: 'recognition:l4',
                            contributorProfiles: delegate
                                ? { engineer: recipientProfileId, teammate: delegateProfileId }
                                : { engineer: recipientProfileId },
                            binding,
                        },
                        source,
                        store: createFridayFileStore(fridayState),
                        brain: {
                            ...brainAdapter,
                            draftRecognition: async (...args) => {
                                const receipt = await brainAdapter.draftRecognition(...args);
                                scheduledReceipts.push(receipt);
                                if (scheduledReceipts.length === 1) {
                                    throw new Error('Simulated lost draft response');
                                }
                                return receipt;
                            },
                        },
                    },
                    friday
                );

            await expect(
                run(async () => [
                    {
                        repository: 'demo/engineering',
                        number: 42,
                        mergedAt: '2026-12-03T15:00:00Z',
                        authorLogin: 'engineer',
                        labels: ['recognition:l4'],
                    },
                    ...(delegate
                        ? [
                              {
                                  repository: 'demo/engineering',
                                  number: 43,
                                  mergedAt: '2026-12-03T16:00:00Z',
                                  authorLogin: 'teammate',
                                  labels: ['recognition:l4'],
                              },
                          ]
                        : []),
                ])
            ).rejects.toThrow('Simulated lost draft response');

            const sourceUnavailable = async () => {
                throw new Error('A frozen occurrence must not scan the source again');
            };
            const fridayResult = await run(sourceUnavailable);
            if (fridayResult.status !== 'awaiting_approval') {
                throw new Error('The scheduled nominations did not reach the review queue');
            }
            expect(scheduledReceipts).toHaveLength(delegate ? 3 : 2);
            expect(scheduledReceipts.slice(1)).toContainEqual(scheduledReceipts[0]);
            const batch = await brainAdapter.getBatchStatus(binding, {
                batchId: fridayResult.batch.batchId,
            });
            expect(batch).toMatchObject({ draftCount: delegate ? 2 : 1 });
            scheduledBatchId = batch.batchId;
            const scheduled = batch.nominations.find(
                item => item.recipientProfileId === recipientProfileId
            );
            if (!scheduled) throw new Error('Expected a nomination for the fixture recipient.');
            scheduledDraftId = scheduled.draftId;
            otherScheduledDraftId = batch.nominations.find(
                item => item.draftId !== scheduledDraftId
            )?.draftId;
            const card = await client.callTool({
                name: 'get_recognition_batch_status',
                arguments: { batchId: scheduledBatchId },
            });
            expect(card.structuredContent).toMatchObject({
                batchId: scheduledBatchId,
                reviewUrl: 'https://learncard.example.test/recognition/review/' + scheduledBatchId,
            });
            expect(JSON.stringify(card)).not.toContain(fixtureEvidence);
            expect(
                await getRecognitionDraft({ issuerProfileId, grantId }, scheduledDraftId)
            ).toMatchObject({ recipientProfileId, evidenceRefs: [fixtureEvidence] });
            await expect(run(sourceUnavailable)).resolves.toEqual(fridayResult);
            expect(scheduledReceipts).toHaveLength(delegate ? 3 : 2);
            if (delegate) {
                const notices = await readRecognitionNotifications();
                expect(notices).toHaveLength(2);
                for (const profileId of [issuerProfileId, delegateProfileId]) {
                    expect(notices).toContainEqual(
                        expect.objectContaining({
                            type: 'RECOGNITION_REVIEW_PENDING',
                            to: expect.objectContaining({ profileId }),
                            data: { metadata: { recognitionBatchId: scheduledBatchId } },
                        })
                    );
                }
            }
            expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);
            process.stdout.write(
                `Friday fixture assembled ${fridayResult.batch.batchId} for human review. Retrying the draft kept its ID. No badge was issued.\n`
            );
        } finally {
            await rm(fridayState, { recursive: true, force: true });
        }

        if (delegate) {
            if (!otherScheduledDraftId)
                throw new Error('Expected a second nominee for the selection test.');
            const signer = await startRecognitionClaimSigner(issuerDid, didkit);
            try {
                await issuer.invoke.registerSigningAuthority(
                    signer.endpoint,
                    signer.name,
                    signer.did
                );
                const getProfileClient = (wallet: typeof issuer) =>
                    getClient(brainUrl, challenge =>
                        wallet.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
                    );
                const [ownerClient, delegateClient, recipientClient] = await Promise.all([
                    getProfileClient(issuer),
                    getProfileClient(delegate),
                    getProfileClient(recipient),
                ]);
                const draftReview = {
                    issuerProfileId,
                    grantId,
                    draftId,
                    signingAuthority: { endpoint: signer.endpoint, name: signer.name },
                };
                const review = await ownerClient.recognition.reviewDraft.query(draftReview);
                expect(review).toMatchObject({
                    badgeName: name,
                    recipientProfileId,
                    evidenceRefs: [evidenceUrl],
                    signerDid: signer.did,
                });
                await expect(
                    delegateClient.recognition.reviewDraft.query(draftReview)
                ).resolves.toEqual(review);
                const approvedInput = { ...draftReview, reviewDigest: review.reviewDigest };
                await expect(
                    recipientClient.recognition.approveDraft.mutate(approvedInput)
                ).rejects.toMatchObject({
                    data: { code: 'FORBIDDEN' },
                });
                await expect(
                    delegateClient.recognition.approveDraft.mutate({
                        ...approvedInput,
                        reviewDigest: '0'.repeat(64),
                    })
                ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });

                process.stdout.write('\n2. Review and approve\n');
                process.stdout.write(
                    `The authorized reviewer sees ${name}, the nominee, and the PR evidence.\n`
                );
                const batchInput = { batchId: scheduledBatchId };
                await expect(
                    directBrain.recognition.reviewBatch.query(batchInput)
                ).rejects.toMatchObject({
                    data: { code: 'UNAUTHORIZED' },
                });
                await expect(
                    recipientClient.recognition.reviewBatch.query(batchInput)
                ).rejects.toMatchObject({
                    data: { code: 'FORBIDDEN' },
                });
                const batchReview = await delegateClient.recognition.reviewBatch.query(batchInput);
                const nomination = batchReview.nominations.find(
                    item => item.draftId === scheduledDraftId
                );
                expect(nomination).toMatchObject({
                    status: 'pending',
                    draftId: scheduledDraftId,
                    evidenceRefs: [fixtureEvidence],
                    recipientProfileId,
                    signerDid: signer.did,
                });
                if (nomination?.status !== 'pending')
                    throw new Error('Nomination is not ready to review');
                const batchApproval = {
                    ...batchInput,
                    selected: [
                        { draftId: scheduledDraftId, reviewDigest: nomination.reviewDigest },
                    ],
                };
                await expect(
                    directBrain.recognition.approveBatch.mutate(batchApproval)
                ).rejects.toMatchObject({
                    data: { code: 'UNAUTHORIZED' },
                });
                const verifier = randomBytes(32).toString('hex');
                const authorization = {
                    ...batchApproval,
                    challenge: createHash('sha256').update(verifier).digest('hex'),
                };
                const approveInCard = (selectedDraftIds: string[] = [scheduledDraftId]) =>
                    client.callTool({
                        name: 'approve_recognition_batch',
                        arguments: { ...batchInput, verifier, selectedDraftIds },
                    });
                await expect(approveInCard()).resolves.toMatchObject({ isError: true });
                await expect(
                    recipientClient.recognition.authorizeCardApproval.mutate(authorization)
                ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
                await delegateClient.recognition.authorizeCardApproval.mutate(authorization);
                await expect(
                    recipientClient.recognition.getMyRecognitionClaim.query({
                        draftId: scheduledDraftId,
                    })
                ).resolves.toBeNull();
                await expect(approveInCard([otherScheduledDraftId])).resolves.toMatchObject({
                    isError: true,
                });
                const inCard = await approveInCard();
                expect(inCard.structuredContent).toMatchObject({
                    nominations: expect.arrayContaining([
                        expect.objectContaining({ draftId: scheduledDraftId, status: 'approved' }),
                        expect.objectContaining({
                            draftId: otherScheduledDraftId,
                            status: 'pending',
                        }),
                    ]),
                });
                await expect(approveInCard()).resolves.toMatchObject({
                    structuredContent: inCard.structuredContent,
                });
                const link = await recipientClient.recognition.getMyRecognitionClaim.query({
                    draftId: scheduledDraftId,
                });
                if (!link)
                    throw new Error('The selected recipient did not receive an approved claim.');
                const notices = await readRecognitionNotifications();
                const claims = notices.filter(item => item.type === 'RECOGNITION_CLAIM_READY');
                expect(claims).toEqual([
                    expect.objectContaining({
                        to: expect.objectContaining({ profileId: recipientProfileId }),
                        data: { metadata: { recognitionDraftId: scheduledDraftId } },
                    }),
                ]);
                expect(JSON.stringify(notices)).not.toContain(link.challenge);
                const status = await client.callTool({
                    name: 'get_recognition_batch_status',
                    arguments: batchInput,
                });
                expect(status.structuredContent).toMatchObject({
                    nominations: expect.arrayContaining([
                        expect.objectContaining({ draftId: scheduledDraftId, status: 'approved' }),
                        expect.objectContaining({
                            draftId: otherScheduledDraftId,
                            status: 'pending',
                        }),
                    ]),
                });
                expect(JSON.stringify(status)).not.toContain(link.challenge);
                await expect(
                    ownerClient.recognition.approveDraft.mutate({
                        ...draftReview,
                        draftId: scheduledDraftId,
                        reviewDigest: nomination.reviewDigest,
                    })
                ).resolves.toEqual(link);
                expect(signer.successfulIssues).toBe(0);
                expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);
                process.stdout.write(
                    'Approval created one claim link. The learner has not received a badge yet.\n'
                );

                const recipientRequest = { boostUri: link.boostUri, challenge: link.challenge };
                const previewRequest = { uri: link.boostUri, challenge: link.challenge };
                await expect(
                    recipientClient.storage.resolve.query(previewRequest)
                ).resolves.toMatchObject({ name });
                await expect(
                    ownerClient.storage.resolve.query(previewRequest)
                ).rejects.toMatchObject({
                    data: { code: 'NOT_FOUND' },
                });
                await expect(
                    ownerClient.boost.claimBoostWithLink.mutate(recipientRequest)
                ).rejects.toMatchObject({
                    data: { code: 'NOT_FOUND' },
                });

                process.stdout.write('\n3. Claim the badge\n');
                const credentialUri =
                    await recipientClient.boost.claimBoostWithLink.mutate(recipientRequest);
                await expect(
                    recipientClient.boost.claimBoostWithLink.mutate({
                        ...recipientRequest,
                        requestId: 'local-claim-retry',
                    })
                ).resolves.toBe(credentialUri);
                expect(signer.successfulIssues).toBe(1);
                await expect(
                    recipientClient.storage.resolve.query(previewRequest)
                ).resolves.toMatchObject({ name });
                const walletReceipts = await recipient.invoke.getReceivedCredentials();
                expect(walletReceipts.map(item => item.uri)).toEqual([credentialUri]);

                const resolved = await recipient.invoke.resolveFromLCN(credentialUri);
                const envelope = JWEValidator.safeParse(resolved);
                const credential = VCValidator.parse(
                    unwrapBoostCredential(
                        envelope.success
                            ? await recipient.invoke.decryptDagJwe(envelope.data)
                            : resolved
                    )
                );
                expect(credential.issuer).toBe(signer.did);
                expect(credential.name).toBe(name);
                expect(JSON.stringify(credential)).toContain('An AI assessed this recognition.');
                expect(JSON.stringify(credential)).not.toContain(evidenceUrl);
                expect(JSON.stringify(credential)).not.toContain(fixtureEvidence);
                expect(await recipient.invoke.verifyCredential(credential)).toMatchObject({
                    errors: [],
                });
                process.stdout.write(
                    `Recipient wallet: ${credential.name} · signature verified.\n`
                );
                process.stdout.write(
                    'Only the intended learner could claim. Retrying returned the same badge.\n'
                );
            } finally {
                await signer.close();
            }
        }

        await issuer.invoke.revokeAuthGrant(grantId);
        await expect(brainAdapter.resolveGrant({ grantId, clientId })).resolves.toBeNull();
        const denied = await fetch(mcpUrl, {
            method: 'POST',
            headers: {
                ...headers,
                'Content-Type': 'application/json',
                Accept: 'application/json, text/event-stream',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'tools/call',
                params: { name: 'list_recognition_templates' },
            }),
        });
        expect(denied.status).toBe(401);
        expect(await denied.json()).toMatchObject({ error: 'invalid_token' });
        await expect(
            directBrain.recognition.listRecognitionTemplates.query()
        ).rejects.toMatchObject({
            data: { code: 'UNAUTHORIZED' },
        });
        if (codexDemo) {
            process.stdout.write(
                claimDemo
                    ? '\nThe agent grant was revoked after the demo. Further draft access was denied.\n'
                    : 'Brain stored one expiring draft. The recipient received no badge. Revocation denied further access.\n'
            );
        }
    } finally {
        await client.close();
    }
});
