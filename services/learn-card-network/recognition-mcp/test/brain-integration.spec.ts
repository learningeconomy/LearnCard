import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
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
    type RecognitionScheduleApprovalPolicy,
    VCValidator,
} from '@learncard/types';
import Redis from 'ioredis';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';
import { neogma } from '@instance';

import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brain } from '../../brain-service/src/dids';
import { getRecognitionApproval } from '../../brain-service/src/recognition/approvals';
import { getRecognitionDraft } from '../../brain-service/src/recognition/drafts';
import { getRecognitionApprovalKey } from '../../brain-service/src/recognition/keys';
import { statusListsFastifyPlugin } from '../../brain-service/src/status-lists';
import { testUnsignedBoost } from '../../brain-service/test/helpers/send';
import {
    createRecognitionAuthorBrain,
    createRecognitionBrain,
    createRecognitionMcpApp,
    RECOGNITION_DRAFT_SCOPE,
} from '../src';
import { createFridayRecognitionBrain } from '../src/brain';
import { runFridayRecognition, type FridayRunnerOptions } from '../src/friday-nominations';
import { createFridayFileStore } from '../src/friday-store';
import { createRecognitionStagingApp } from '../src/staging';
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

    await brain.register(statusListsFastifyPlugin);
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
                item.type === 'RECOGNITION_CLAIM_READY' ||
                item.type === 'RECOGNITION_AUTOMATIC_APPROVALS'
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
    const issuerControllerDid = issuer.id.did();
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
    const status = claimDemo ? 'PROVISIONAL' : 'LIVE';
    const badge = {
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
    };
    const uri = await issuer.invoke.createBoost(badge, { name, status });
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
    const templatesForGrant = { records: [{ boostId, name, status }] };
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

    const getProfileClient = (wallet: typeof issuer) =>
        getClient(brainUrl, challenge =>
            wallet.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
        );
    let signer: Awaited<ReturnType<typeof startRecognitionClaimSigner>> | undefined;

    try {
        if (!codexDemo || claimDemo) {
            signer = await startRecognitionClaimSigner(issuerDid, didkit);
            await issuer.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);
        }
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
            expect(createdDrafts).toHaveLength(1);
            expect(result.digest).toContain(createdDrafts[0]!.draftId);
            process.stdout.write(`\n${result.digest}\n\n`);
        } else {
            const operationId = randomUUID();
            const runStandalone = (evidence = evidenceUrl, paddedEnvironment = false) => {
                const envValue = (value: string) => (paddedEnvironment ? ` ${value}\n` : value);
                return promisify(execFile)(
                    process.execPath,
                    [fileURLToPath(new URL('../examples/standalone-review.ts', import.meta.url))],
                    {
                        env: {
                            ...process.env,
                            RECOGNITION_MCP_URL: mcpUrl.href,
                            RECOGNITION_REVIEW_ORIGIN: 'https://learncard.example.test',
                            RECOGNITION_ACCESS_TOKEN: envValue(oauthToken),
                            RECOGNITION_BADGE_ID: envValue(boostId),
                            RECOGNITION_RECIPIENT_PROFILE_ID: recipientProfileId,
                            RECOGNITION_EVIDENCE_BASE_URL: 'https://example.com/recognition-demo/',
                            RECOGNITION_EVIDENCE_URL: evidence,
                            RECOGNITION_OPERATION_ID: envValue(operationId),
                        },
                        timeout: 30_000,
                    }
                );
            };

            for (const invalidEvidence of [
                'https://example.com/unapproved-fixture',
                'https://example.com/recognition-demo/unapproved%2Ffixture',
                evidenceUrl + '?fixture=private',
            ]) {
                await expect(runStandalone(invalidEvidence)).rejects.toMatchObject({
                    code: 1,
                    stdout: '',
                    stderr: 'Recognition pilot failed (evidence outside the approved public fixture).\n',
                });
            }
            expect(createdDrafts).toHaveLength(0);

            const { stdout } = await runStandalone();
            await expect(runStandalone(evidenceUrl, true)).resolves.toMatchObject({ stdout });
            expect(createdDrafts).toHaveLength(2);
            expect(createdDrafts[1]).toEqual(createdDrafts[0]);

            const reviewUrl = new URL(stdout.trim());
            expect(reviewUrl.origin).toBe('https://learncard.example.test');
            const batchId = /^\/recognition\/review\/([a-f0-9]{64})$/.exec(reviewUrl.pathname)?.[1];
            if (!batchId) throw new Error('Expected a LearnCard batch review link.');

            const ownerClient = await getProfileClient(issuer);
            const handoff = await ownerClient.recognition.reviewBatch.query({ batchId });
            expect(handoff).toMatchObject({
                batchId,
                nominations: [
                    {
                        draftId: createdDrafts[0]?.draftId,
                        status: 'pending',
                        badgeName: name,
                        recipientProfileId,
                        evidenceRefs: [evidenceUrl],
                        signerDid: signer?.did,
                    },
                ],
            });
            expect(signer?.successfulIssues).toBe(0);
        }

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
            const delegateControllerDid = delegate.id.did();
            await delegate.invoke.createProfile({ profileId: delegateProfileId });
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [issuerControllerDid]: delegateControllerDid,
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
            if (!otherScheduledDraftId || !signer)
                throw new Error('Expected a second nominee and a signing authority.');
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
            expect(review).not.toHaveProperty('recipientDid');
            expect(review).not.toHaveProperty('issuerDid');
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
            expect(nomination).not.toHaveProperty('recipientDid');
            expect(batchReview).not.toHaveProperty('issuerDid');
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
                selected: [{ draftId: scheduledDraftId, reviewDigest: nomination.reviewDigest }],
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
            if (!link) throw new Error('The selected recipient did not receive an approved claim.');
            expect(link).not.toHaveProperty('recipientDid');
            expect(link).not.toHaveProperty('issuerDid');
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
            await expect(ownerClient.storage.resolve.query(previewRequest)).rejects.toMatchObject({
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
            expect(JSON.stringify(credential)).toContain(
                'An authorized human approved this nomination.'
            );
            expect(JSON.stringify(credential)).not.toContain(evidenceUrl);
            expect(JSON.stringify(credential)).not.toContain(fixtureEvidence);
            expect(await recipient.invoke.verifyCredential(credential)).toMatchObject({
                errors: [],
            });
            process.stdout.write(`Recipient wallet: ${credential.name} · signature verified.\n`);
            process.stdout.write(
                'Only the intended learner could claim. Retrying returned the same badge.\n'
            );

            const nextDraft = await directBrain.recognition.draftRecognition.mutate(input);
            const nextReviewInput = { ...draftReview, draftId: nextDraft.draftId };
            const nextReview = await ownerClient.recognition.reviewDraft.query(nextReviewInput);
            const nextLink = await delegateClient.recognition.approveDraft.mutate({
                ...nextReviewInput,
                reviewDigest: nextReview.reviewDigest,
            });
            const nextPreview = { uri: nextLink.boostUri, challenge: nextLink.challenge };
            await expect(recipientClient.storage.resolve.query(nextPreview)).resolves.toMatchObject(
                { name }
            );
            await issuer.invoke.updateBoost(
                uri,
                {},
                { ...badge, description: 'Edited after approval.' }
            );
            await expect(recipientClient.storage.resolve.query(nextPreview)).rejects.toMatchObject({
                data: { code: 'NOT_FOUND' },
            });
            await expect(
                recipientClient.boost.claimBoostWithLink.mutate({
                    boostUri: nextLink.boostUri,
                    challenge: nextLink.challenge,
                })
            ).rejects.toMatchObject({ data: { code: 'PRECONDITION_FAILED' } });
            expect(signer.successfulIssues).toBe(1);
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
        await Promise.all([client.close(), signer?.close()]);
    }
});

it.skipIf(!claimDemo)(
    'applies owner-approved limits to future Friday nominations and only signs when a recipient claims',
    async () => {
        const didkit = await readFile(
            new URL(
                '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
                import.meta.url
            )
        );
        const wallet = () =>
            initLearnCard({ seed: randomBytes(32).toString('hex'), didkit, network: brainUrl });
        const [issuer, delegate, approvedLearner, cappedLearner] = await Promise.all([
            wallet(),
            wallet(),
            wallet(),
            wallet(),
        ]);
        const suffix = randomUUID().slice(0, 8);
        const issuerProfileId = `friday-issuer-${suffix}`;
        const delegateProfileId = `friday-delegate-${suffix}`;
        const approvedProfileId = `friday-approved-${suffix}`;
        const cappedProfileId = `friday-capped-${suffix}`;
        const issuerControllerDid = issuer.id.did();
        const delegateControllerDid = delegate.id.did();
        const issuerDid = await issuer.invoke.createServiceProfile({
            profileId: issuerProfileId,
            displayName: 'Friday Recognition Policy Test',
        });
        await Promise.all([
            delegate.invoke.createProfile({ profileId: delegateProfileId }),
            approvedLearner.invoke.createProfile({ profileId: approvedProfileId }),
            cappedLearner.invoke.createProfile({ profileId: cappedProfileId }),
        ]);

        const signer = await startRecognitionClaimSigner(issuerDid, didkit);
        const stateDirectory = await mkdtemp(join(tmpdir(), 'learncard-friday-policy-'));
        const priorDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
        const priorFridayGrant = environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID;
        const priorFridayRunSecret = environment.RECOGNITION_FRIDAY_RUN_SECRET;

        try {
            vi.stubEnv('NODE_ENV', 'test');
            vi.stubEnv('DOMAIN_NAME', environment.DOMAIN_NAME);
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [issuerControllerDid]: delegateControllerDid,
            });
            await issuer.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);

            const authorGrantId = await issuer.invoke.addAuthGrant({
                name: 'Author the Friday Reliability badge',
                scope: 'recognition:author',
            });
            const authorToken = await issuer.invoke.getAPITokenForAuthGrant(authorGrantId);
            const authorBinding = { grantId: authorGrantId, clientId: 'friday-author-fixture' };
            const author = createRecognitionAuthorBrain({
                brainUrl,
                getBrainCredential: async () => authorToken,
            });
            const badgeName = 'Friday Reliability';
            const { boostId, boostUri } = await author.draftRecognitionTemplate(authorBinding, {
                template: {
                    name: badgeName,
                    description: 'Adds a reliable recovery path.',
                    criteria: { narrative: 'Show automated recovery and an accompanying test.' },
                },
            });
            await expect(
                author.publishRecognitionTemplate(authorBinding, { boostId, lock: true })
            ).resolves.toMatchObject({ status: 'LIVE' });

            const createDraftAccess = async (name: string) => {
                const grantId = await issuer.invoke.addAuthGrant({
                    name,
                    scope: `recognition:draft:${boostId}`,
                });
                const token = await issuer.invoke.getAPITokenForAuthGrant(grantId);
                return { grantId, token };
            };
            const scheduled = await createDraftAccess('Exact Friday schedule');
            const unrelated = await createDraftAccess('Other badge nominations');
            const runSecret = randomBytes(32).toString('hex');
            environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = scheduled.grantId;
            environment.RECOGNITION_FRIDAY_RUN_SECRET = runSecret;
            const fridayBinding = { grantId: scheduled.grantId, clientId: 'friday-runner' };
            const friday = createFridayRecognitionBrain({
                brainUrl,
                binding: fridayBinding,
                draftToken: scheduled.token,
                runSecret,
            });
            const unrelatedBinding = { ...fridayBinding, grantId: unrelated.grantId };
            const adapter = createRecognitionBrain({
                brainUrl,
                getBrainCredential: async ({ grantId }) =>
                    [scheduled, unrelated].find(grant => grant.grantId === grantId)?.token ?? null,
            });
            const getProfileClient = (actor: typeof issuer) =>
                getClient(brainUrl, challenge =>
                    actor.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
                );
            const [ownerClient, delegateClient, approvedClient, draftClient] = await Promise.all([
                getProfileClient(issuer),
                getProfileClient(delegate),
                getProfileClient(approvedLearner),
                getApiTokenClient(brainUrl, scheduled.token),
            ]);
            const schedule = {
                id: 'friday-approval-policy',
                hourUTC: 15,
                repository: 'demo/engineering',
                boostId,
                nominationLabel: 'recognition:l4',
                contributorProfiles: {
                    engineer: approvedProfileId,
                    teammate: cappedProfileId,
                    reviewer: delegateProfileId,
                },
                binding: fridayBinding,
            };
            const run = (
                now: string,
                mergeTime: string,
                contributors: readonly [login: string, prNumber: number][]
            ) =>
                runFridayRecognition(
                    {
                        schedule,
                        source: async () =>
                            contributors.map(([authorLogin, number]) => ({
                                repository: schedule.repository,
                                number,
                                mergedAt: mergeTime,
                                authorLogin,
                                labels: [schedule.nominationLabel],
                            })),
                        store: createFridayFileStore(stateDirectory),
                        brain: friday,
                    },
                    new Date(now)
                );
            const initial = await run('2026-12-04T15:10:00Z', '2026-12-03T15:00:00Z', [
                ['engineer', 41],
                ['teammate', 42],
            ]);
            if (initial.status !== 'awaiting_approval') {
                throw new Error('The first Friday batch must default to human review.');
            }

            const settingsInput = { batchId: initial.batch.batchId };
            const policy: RecognitionScheduleApprovalPolicy = {
                mode: 'automatic',
                templateUris: [boostUri],
                recipientProfileIds: [approvedProfileId, cappedProfileId],
                weeklyLimit: 1,
            };
            const initialSettings =
                await issuer.invoke.getRecognitionScheduleApprovalSettings(settingsInput);
            expect(initialSettings.policy?.mode ?? 'manual').toBe('manual');
            expect(initialSettings).toMatchObject({
                canManage: true,
                revision: null,
                eligibleTemplates: [{ uri: boostUri, name: badgeName }],
            });
            const templateReview = initialSettings.eligibleTemplates.find(
                template => template.uri === boostUri
            );
            if (!templateReview) throw new Error('Expected the published badge for policy review.');
            const recipientReviews = policy.recipientProfileIds.map(profileId => {
                const reviewed = initialSettings.eligibleRecipients.find(
                    recipient => recipient.profileId === profileId
                );
                if (!reviewed?.reviewDigest)
                    throw new Error('Expected the recipient review digest.');
                return { profileId, reviewDigest: reviewed.reviewDigest };
            });
            const update = {
                ...settingsInput,
                policy,
                expectedRevision: initialSettings.revision,
                templateReviews: [{ uri: boostUri, reviewDigest: templateReview.reviewDigest }],
                recipientReviews,
            };
            await expect(
                draftClient.recognition.setScheduleApprovalPolicy.mutate(update)
            ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } });
            await expect(
                delegateClient.recognition.setScheduleApprovalPolicy.mutate(update)
            ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } });
            const waitForFutureDraftTime = async () => {
                const settingsSavedAt = Date.now();
                await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(settingsSavedAt), {
                    interval: 1,
                    timeout: 200,
                });
            };
            const enabled = await issuer.invoke.setRecognitionScheduleApprovalPolicy(update);
            await waitForFutureDraftTime();
            await expect(
                issuer.invoke.getRecognitionScheduleApprovalSettings()
            ).resolves.toMatchObject({ canManage: true, policy, revision: enabled.revision });
            const original = await adapter.getBatchStatus(fridayBinding, settingsInput);
            await expect(
                adapter.assembleBatch(fridayBinding, {
                    draftIds: original.nominations.map(nomination => nomination.draftId),
                })
            ).resolves.toEqual(original);
            expect(original.nominations.map(nomination => nomination.status)).toEqual([
                'pending',
                'pending',
            ]);

            const extraNomination = (recipientProfileId: string) => ({
                boostId,
                recipientProfileId,
                evidenceRefs: ['https://github.com/demo/engineering/pull/46'],
            });
            const unrelatedDraft = await adapter.draftRecognition(
                unrelatedBinding,
                extraNomination(approvedProfileId)
            );
            const unrelatedBatch = await adapter.assembleBatch(unrelatedBinding, {
                draftIds: [unrelatedDraft.draftId],
            });
            expect(unrelatedBatch.nominations).toMatchObject([{ status: 'pending' }]);

            const interactiveNomination = extraNomination(approvedProfileId);
            const interactiveDraft = await adapter.draftRecognition(
                fridayBinding,
                interactiveNomination
            );
            await expect(
                adapter.assembleBatch(fridayBinding, { draftIds: [interactiveDraft.draftId] })
            ).resolves.toMatchObject({ nominations: [{ status: 'pending' }] });

            const interactiveSecond = await adapter.draftRecognition(
                fridayBinding,
                interactiveNomination
            );
            await expect(
                friday.assembleBatch(fridayBinding, { draftIds: [interactiveSecond.draftId] })
            ).resolves.toMatchObject({ nominations: [{ status: 'pending' }] });

            const scheduleDraft = await friday.draftRecognition(
                fridayBinding,
                interactiveNomination
            );
            await expect(
                adapter.assembleBatch(fridayBinding, { draftIds: [scheduleDraft.draftId] })
            ).resolves.toMatchObject({ nominations: [{ status: 'pending' }] });

            const next = await run('2026-12-11T15:10:00Z', '2026-12-10T15:00:00Z', [
                ['engineer', 43],
                ['reviewer', 44],
            ]);
            expect(next).toMatchObject({
                status: 'awaiting_approval',
                batch: { draftCount: 2, approvedCount: 1 },
            });
            if (next.status !== 'awaiting_approval') throw new Error('Expected a mixed batch.');
            const nextInput = { batchId: next.batch.batchId };
            const mixed = await adapter.getBatchStatus(fridayBinding, nextInput);
            const approved = mixed.nominations.find(
                item => item.recipientProfileId === approvedProfileId
            );
            const manual = mixed.nominations.find(
                item => item.recipientProfileId === delegateProfileId
            );
            if (approved?.status !== 'approved' || manual?.status !== 'pending') {
                throw new Error('Expected the allowlisted nominee approved and the other pending.');
            }
            const approvedReceipt = await getRecognitionApproval(approved.draftId);
            expect(approvedReceipt).toMatchObject({
                approverProfileId: issuerProfileId,
                recipientProfileId: approvedProfileId,
                automaticApproval: {
                    policyId: expect.any(String),
                    policyVersion: enabled.revision,
                    batchId: nextInput.batchId,
                    approvedAt: expect.any(String),
                },
            });
            await expect(
                friday.assembleBatch(fridayBinding, {
                    draftIds: mixed.nominations.map(item => item.draftId),
                })
            ).resolves.toEqual(mixed);
            const expectWeeklyCapApplies = async () => {
                const capped = await friday.draftRecognition(
                    fridayBinding,
                    extraNomination(cappedProfileId)
                );
                await expect(
                    friday.assembleBatch(fridayBinding, { draftIds: [capped.draftId] })
                ).resolves.toMatchObject({
                    nominations: [{ draftId: capped.draftId, status: 'pending' }],
                });
            };
            await expectWeeklyCapApplies();
            const revised = await ownerClient.recognition.setScheduleApprovalPolicy.mutate({
                policy: { ...policy, recipientProfileIds: [cappedProfileId] },
                expectedRevision: enabled.revision,
            });
            await waitForFutureDraftTime();
            await expectWeeklyCapApplies();

            const increased = await ownerClient.recognition.setScheduleApprovalPolicy.mutate({
                policy: { ...policy, recipientProfileIds: [cappedProfileId], weeklyLimit: 2 },
                expectedRevision: revised.revision,
            });
            await waitForFutureDraftTime();
            const fullyAutomaticDraft = await friday.draftRecognition(
                fridayBinding,
                extraNomination(cappedProfileId)
            );
            const automaticInput = { draftIds: [fullyAutomaticDraft.draftId] };
            const fullyAutomatic = await friday.assembleBatch(fridayBinding, automaticInput);
            expect(fullyAutomatic.nominations).toMatchObject([
                { draftId: fullyAutomaticDraft.draftId, status: 'approved' },
            ]);
            await expect(friday.assembleBatch(fridayBinding, automaticInput)).resolves.toEqual(
                fullyAutomatic
            );
            const ownerReview = await ownerClient.recognition.reviewBatch.query({
                batchId: fullyAutomatic.batchId,
            });
            expect(ownerReview.nominations).toMatchObject([
                { draftId: fullyAutomaticDraft.draftId, status: 'approved', automatic: true },
            ]);

            const notices = await readRecognitionNotifications();
            expect(
                notices
                    .filter(
                        notice =>
                            notice.data?.metadata?.recognitionBatchId === fullyAutomatic.batchId
                    )
                    .map(notice => ({ type: notice.type, to: notice.to.profileId }))
            ).toEqual([{ type: 'RECOGNITION_AUTOMATIC_APPROVALS', to: issuerProfileId }]);
            const claimNotices = notices.filter(
                notice => notice.data?.metadata?.recognitionDraftId === approved.draftId
            );
            expect(claimNotices).toMatchObject([
                { type: 'RECOGNITION_CLAIM_READY', to: { profileId: approvedProfileId } },
            ]);
            expect(notices).toContainEqual(
                expect.objectContaining({
                    type: 'RECOGNITION_REVIEW_PENDING',
                    to: expect.objectContaining({ profileId: delegateProfileId }),
                    data: { metadata: { recognitionBatchId: nextInput.batchId } },
                })
            );
            expect(signer.successfulIssues).toBe(0);
            expect(await approvedLearner.invoke.getReceivedCredentials()).toEqual([]);
            const link = await approvedClient.recognition.getMyRecognitionClaim.query({
                draftId: approved.draftId,
            });
            if (!link)
                throw new Error('Expected a claim for the automatically approved recipient.');
            expect(JSON.stringify(mixed)).not.toContain(link.challenge);
            expect(JSON.stringify(claimNotices)).not.toContain(link.challenge);
            const claimInput = { boostUri: link.boostUri, challenge: link.challenge };
            await expect(
                ownerClient.boost.claimBoostWithLink.mutate(claimInput)
            ).rejects.toMatchObject({
                data: { code: 'NOT_FOUND' },
            });
            const credentialUri = await approvedClient.boost.claimBoostWithLink.mutate(claimInput);
            await expect(
                approvedClient.boost.claimBoostWithLink.mutate({
                    ...claimInput,
                    requestId: 'friday-policy-claim-retry',
                })
            ).resolves.toBe(credentialUri);
            expect(signer.successfulIssues).toBe(1);
            const walletRecords = await approvedLearner.invoke.getReceivedCredentials();
            expect(walletRecords.map(record => record.uri)).toEqual([credentialUri]);
            const resolved = await approvedLearner.invoke.resolveFromLCN(credentialUri);
            const envelope = JWEValidator.safeParse(resolved);
            const credential = VCValidator.parse(
                unwrapBoostCredential(
                    envelope.success
                        ? await approvedLearner.invoke.decryptDagJwe(envelope.data)
                        : resolved
                )
            );
            expect(credential).toMatchObject({
                name: badgeName,
                issuer: signer.did,
                evidence: [
                    {
                        name: 'Recognition approval',
                        narrative: expect.stringContaining(
                            'scheduled approval policy authorized this nomination'
                        ),
                    },
                ],
            });
            expect(await approvedLearner.invoke.verifyCredential(credential)).toMatchObject({
                errors: [],
            });

            const review = await delegateClient.recognition.reviewBatch.query(nextInput);
            const pending = review.nominations.find(item => item.draftId === manual.draftId);
            if (pending?.status !== 'pending') throw new Error('Expected a reviewable nomination.');
            await expect(
                delegateClient.recognition.approveBatch.mutate({
                    ...nextInput,
                    selected: [{ draftId: pending.draftId, reviewDigest: pending.reviewDigest }],
                })
            ).resolves.toMatchObject({
                results: [{ draftId: pending.draftId, status: 'approved' }],
            });

            const disabled = await ownerClient.recognition.setScheduleApprovalPolicy.mutate({
                policy: { mode: 'manual' },
                expectedRevision: increased.revision,
            });
            await expect(
                ownerClient.recognition.setScheduleApprovalPolicy.mutate({
                    ...update,
                    expectedRevision: enabled.revision,
                })
            ).rejects.toMatchObject({ data: { code: 'CONFLICT' } });
            await expect(
                ownerClient.recognition.getScheduleApprovalPolicy.query({})
            ).resolves.toMatchObject({
                canManage: true,
                policy: { mode: 'manual' },
                revision: disabled.revision,
            });
            const manualDraft = await friday.draftRecognition(
                fridayBinding,
                extraNomination(cappedProfileId)
            );
            await expect(
                friday.assembleBatch(fridayBinding, { draftIds: [manualDraft.draftId] })
            ).resolves.toMatchObject({ nominations: [{ status: 'pending' }] });

            // Expire the authorization cache early to prove the audit has its own lifetime.
            if (!redis || !approvedReceipt?.automaticApproval) {
                throw new Error('Expected the original automatic approval receipt.');
            }
            await redis.del(
                getRecognitionApprovalKey(approved.draftId),
                `recognitionApproval:v1:challenge|${approvedReceipt.challenge}`
            );
            expect(await getRecognitionApproval(approved.draftId)).toBeNull();
            const audit = await neogma.queryRunner.run(
                'MATCH (a:RecognitionApprovalAudit { draftId: $draftId }) RETURN properties(a) AS entry',
                { draftId: approved.draftId }
            );
            expect(audit.records.map(record => record.get('entry'))).toEqual([
                {
                    draftId: approved.draftId,
                    batchId: nextInput.batchId,
                    issuerProfileId,
                    policyId: approvedReceipt.automaticApproval.policyId,
                    policyVersion: enabled.revision,
                    policySavedByDid: issuerControllerDid,
                    approvedAt: approvedReceipt.automaticApproval.approvedAt,
                },
            ]);
        } finally {
            environment.RECOGNITION_APPROVAL_DELEGATES = priorDelegates;
            environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = priorFridayGrant;
            environment.RECOGNITION_FRIDAY_RUN_SECRET = priorFridayRunSecret;
            await Promise.all([
                signer.close(),
                rm(stateDirectory, { recursive: true, force: true }),
            ]);
        }
    },
    120_000
);

it.skipIf(!claimDemo)(
    'awards an enrolled learner one badge through MCP and delivers a recipient-bound claim without Friday proof',
    async () => {
        const didkit = await readFile(
            new URL(
                '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
                import.meta.url
            )
        );
        const wallet = () =>
            initLearnCard({ seed: randomBytes(32).toString('hex'), didkit, network: brainUrl });
        const [issuer, learner] = await Promise.all([wallet(), wallet()]);
        const suffix = randomUUID().slice(0, 8);
        const issuerProfileId = `session-issuer-${suffix}`;
        const recipientProfileId = `session-learner-${suffix}`;
        const issuerDid = await issuer.invoke.createServiceProfile({
            profileId: issuerProfileId,
            displayName: 'Session Recognition Policy Test',
        });
        await learner.invoke.createProfile({ profileId: recipientProfileId });
        const signer = await startRecognitionClaimSigner(issuerDid, didkit);
        const priorSessionGrant = environment.RECOGNITION_SESSION_AWARD_GRANT_ID;
        const hostServer = createServer();
        const host = new Client({ name: 'session-recognition-integration', version: '1.0.0' });
        try {
            vi.stubEnv('NODE_ENV', 'test');
            vi.stubEnv('DOMAIN_NAME', environment.DOMAIN_NAME);
            await issuer.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);

            const authorGrantId = await issuer.invoke.addAuthGrant({
                name: 'Author the session badge',
                scope: 'recognition:author',
            });
            const authorToken = await issuer.invoke.getAPITokenForAuthGrant(authorGrantId);
            const author = createRecognitionAuthorBrain({
                brainUrl,
                getBrainCredential: async () => authorToken,
            });
            const authorBinding = { grantId: authorGrantId, clientId: 'session-author-fixture' };
            const badgeName = 'Explains a fraction';
            const { boostId, boostUri } = await author.draftRecognitionTemplate(authorBinding, {
                template: {
                    name: badgeName,
                    description: 'Explains how equal parts make a whole.',
                    criteria: { narrative: 'Use a new example to explain a fraction.' },
                },
            });
            await author.publishRecognitionTemplate(authorBinding, { boostId, lock: true });

            const grantId = await issuer.invoke.addAuthGrant({
                name: 'One session badge',
                scope: `recognition:draft:${boostId}`,
            });
            environment.RECOGNITION_SESSION_AWARD_GRANT_ID = grantId;
            const token = await issuer.invoke.getAPITokenForAuthGrant(grantId);
            const [ownerClient, learnerClient, sessionClient] = await Promise.all([
                getClient(brainUrl, challenge =>
                    issuer.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
                ),
                getClient(brainUrl, challenge =>
                    learner.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
                ),
                getApiTokenClient(brainUrl, token),
            ]);
            const nominate = (attempt: string) =>
                sessionClient.recognition.draftRecognition.mutate({
                    boostId,
                    recipientProfileId,
                    idempotencyKey: createHash('sha256').update(attempt).digest('hex'),
                    evidenceRefs: [`https://example.com/session/${attempt}`],
                });
            const assemble = (draftId: string) =>
                sessionClient.recognition.assembleBatch.mutate({ draftIds: [draftId] });
            const initial = await nominate('enrollment');
            const enrollment = await assemble(initial.draftId);
            expect(enrollment.nominations).toMatchObject([{ status: 'pending' }]);
            expect(enrollment.nominations[0]).not.toHaveProperty('approvalSource');
            const settings = await ownerClient.recognition.getScheduleApprovalPolicy.query({
                batchId: enrollment.batchId,
            });
            expect(settings).toMatchObject({ source: 'session', canManage: true, revision: null });
            const templateReview = settings.eligibleTemplates.find(
                template => template.uri === boostUri
            );
            const recipientReview = settings.eligibleRecipients.find(
                recipient => recipient.profileId === recipientProfileId
            );
            if (!templateReview?.reviewDigest || !recipientReview?.reviewDigest) {
                throw new Error(
                    'Expected the owner to be able to confirm the exact badge and learner.'
                );
            }
            await ownerClient.recognition.setScheduleApprovalPolicy.mutate({
                batchId: enrollment.batchId,
                expectedRevision: settings.revision,
                policy: {
                    mode: 'automatic',
                    templateUris: [boostUri],
                    recipientProfileIds: [recipientProfileId],
                    weeklyLimit: 1,
                },
                templateReviews: [{ uri: boostUri, reviewDigest: templateReview.reviewDigest }],
                recipientReviews: [
                    { profileId: recipientProfileId, reviewDigest: recipientReview.reviewDigest },
                ],
            });
            const settingsSavedAt = Date.now();
            await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(settingsSavedAt), {
                interval: 1,
                timeout: 200,
            });
            await expect(assemble(initial.draftId)).resolves.toEqual(enrollment);
            const brainAdapter = createRecognitionBrain({
                brainUrl,
                getBrainCredential: async binding => (binding.grantId === grantId ? token : null),
            });
            await new Promise<void>(resolve => hostServer.listen(0, '127.0.0.1', resolve));
            const resourceUrl = `http://127.0.0.1:${(hostServer.address() as AddressInfo).port}/`;
            const issuerUrl = 'https://issuer.example.test';
            const siteOrigin = 'https://learncard.example.test';
            const oauthToken = randomUUID();
            hostServer.on(
                'request',
                createRecognitionMcpApp({
                    auth: {
                        issuerUrl,
                        resourceUrl,
                        getClient: async () => undefined,
                        verifyOAuthAccessToken: async bearer =>
                            bearer === oauthToken
                                ? {
                                      issuer: issuerUrl,
                                      audience: resourceUrl,
                                      subject: 'session-pilot-learner',
                                      clientId: 'session-pilot',
                                      grantId,
                                      scopes: [RECOGNITION_DRAFT_SCOPE],
                                      expiresAt: Math.floor(Date.now() / 1000) + 300,
                                  }
                                : null,
                        resolveGrant: binding => brainAdapter.resolveGrant(binding),
                    },
                    brain: brainAdapter,
                    batchReview: { brain: brainAdapter, siteOrigin },
                    sessionAward: { grantId, boostId, recipientProfileId },
                })
            );
            await host.connect(
                new StreamableHTTPClientTransport(new URL(resourceUrl), {
                    requestInit: { headers: { Authorization: `Bearer ${oauthToken}` } },
                })
            );
            const awardBadge = (assessmentId: string, assessmentEvidence: string) =>
                host.callTool({
                    name: 'award_session_badge',
                    arguments: { assessmentId, assessmentEvidence },
                });
            const evidence = 'The learner explained why three equal parts represent thirds.';
            const assessmentId = randomUUID();
            const award = await awardBadge(assessmentId, evidence);
            expect(award).toMatchObject({
                structuredContent: {
                    nominations: [
                        {
                            draftId: expect.any(String),
                            recipientProfileId,
                            badgeName,
                            status: 'approved',
                            approvalSource: 'session',
                        },
                    ],
                },
            });
            const structuredContent = award.structuredContent as {
                nominations: Array<{ draftId: string }>;
                claimUrl: string;
            };
            const draftId = structuredContent.nominations[0]!.draftId;
            expect(structuredContent.claimUrl).toBe(siteOrigin + '/recognition/claim/' + draftId);
            expect(structuredContent).not.toHaveProperty('reviewUrl');
            await expect(
                awardBadge(assessmentId.toUpperCase(), '  ' + evidence + '  ')
            ).resolves.toMatchObject({ structuredContent });
            await expect(
                awardBadge(assessmentId, 'The learner explained what two fourths represent.')
            ).resolves.toMatchObject({
                isError: true,
                structuredContent: {
                    error: {
                        code: 'invalid_request',
                        message:
                            'This nomination identifier is already in use. Retry with the original details.',
                    },
                },
            });

            const overLimit = await awardBadge(randomUUID(), evidence);
            expect(overLimit).toMatchObject({
                structuredContent: {
                    nominations: [
                        { status: 'pending', draftId: expect.not.stringMatching(draftId) },
                    ],
                },
            });
            expect(overLimit.structuredContent).not.toHaveProperty('claimUrl');
            expect(signer.successfulIssues).toBe(0);
            expect(await learner.invoke.getReceivedCredentials()).toEqual([]);
            const claimNotices = (await readRecognitionNotifications()).filter(
                notice => notice.data?.metadata?.recognitionDraftId === draftId
            );
            expect(claimNotices).toMatchObject([
                { type: 'RECOGNITION_CLAIM_READY', to: { profileId: recipientProfileId } },
            ]);

            const claimId = { draftId };
            await expect(
                ownerClient.recognition.getMyRecognitionClaim.query(claimId)
            ).resolves.toBeNull();
            const claim = await learnerClient.recognition.getMyRecognitionClaim.query(claimId);
            if (!claim) throw new Error('The approved learner should have a claim link.');
            expect(JSON.stringify(award)).not.toContain(claim.challenge);
            expect(JSON.stringify(claimNotices)).not.toContain(claim.challenge);
            const credentialUri = await learnerClient.boost.claimBoostWithLink.mutate({
                boostUri: claim.boostUri,
                challenge: claim.challenge,
            });
            expect(signer.successfulIssues).toBe(1);
            expect(
                (await learner.invoke.getReceivedCredentials()).map(record => record.uri)
            ).toEqual([credentialUri]);
            const resolved = await learner.invoke.resolveFromLCN(credentialUri);
            const envelope = JWEValidator.safeParse(resolved);
            const credential = VCValidator.parse(
                unwrapBoostCredential(
                    envelope.success ? await learner.invoke.decryptDagJwe(envelope.data) : resolved
                )
            );
            expect(credential).toMatchObject({ name: badgeName, issuer: signer.did });
            expect(await learner.invoke.verifyCredential(credential)).toMatchObject({ errors: [] });
        } finally {
            environment.RECOGNITION_SESSION_AWARD_GRANT_ID = priorSessionGrant;
            await Promise.all([host.close(), signer.close()]);
            if (hostServer.listening) {
                await new Promise<void>(resolve => hostServer.close(() => resolve()));
            }
        }
    },
    120_000
);

it('serves staging discovery and checks the exact live Brain grant over MCP HTTP', async () => {
    const didkit = await readFile(
        new URL(
            '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
            import.meta.url
        )
    );
    const initTestWallet = () =>
        initLearnCard({ seed: randomBytes(32).toString('hex'), didkit, network: brainUrl });
    const [issuer, recipient] = await Promise.all([initTestWallet(), initTestWallet()]);
    const issuerProfileId = `staging-recognition-issuer-${randomUUID().slice(0, 8)}`;
    const recipientProfileId = `staging-recognition-recipient-${randomUUID().slice(0, 8)}`;
    const name = 'Recognition Staging Integration Badge';
    const subject = issuer.id.did();
    const issuerDid = await issuer.invoke.createServiceProfile({
        profileId: issuerProfileId,
        displayName: 'Recognition Staging Test Issuer',
    });
    await recipient.invoke.createProfile({ profileId: recipientProfileId });
    const uri = await issuer.invoke.createBoost(
        { ...testUnsignedBoost, issuer: issuerDid, name },
        { name, status: 'LIVE' }
    );
    const boostId = uri.split(':').at(-1)!;
    const grantId = await issuer.invoke.addAuthGrant({
        name: 'Recognition staging test grant',
        scope: `recognition:draft:${boostId}`,
    });
    const brainToken = await issuer.invoke.getAPITokenForAuthGrant(grantId);
    const clientId = 'recognition-staging-test-client';
    const siteOrigin = 'https://learncard.example.test';

    const { privateKey, publicKey } = await generateKeyPair('ES256');
    const kid = 'recognition-staging-test-key';
    const jwk = { ...(await exportJWK(publicKey)), kid, alg: 'ES256', use: 'sig' };
    const issuerServer = createServer((req, res) => {
        if (req.url !== '/jwks') {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
            JSON.stringify({ keys: [jwk] })
        );
    });
    const stagingServer = createServer();
    const client = new Client({ name: 'recognition-staging-integration', version: '1.0.0' });

    const loopbackPort = async (server: typeof stagingServer): Promise<number> => {
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        return (server.address() as AddressInfo).port;
    };

    try {
        const [issuerPort, port] = await Promise.all([
            loopbackPort(issuerServer),
            loopbackPort(stagingServer),
        ]);
        const issuerUrl = `http://127.0.0.1:${issuerPort}`;
        const resourceUrl = `http://127.0.0.1:${port}/`;
        stagingServer.on(
            'request',
            createRecognitionStagingApp({
                resourceUrl,
                issuerUrl,
                jwksUrl: `${issuerUrl}/jwks`,
                brainUrl,
                siteOrigin,
                subject,
                clientId,
                redirectUri: 'https://chat.example.test/oauth/callback',
                grantId,
                brainToken,
                boostId,
            })
        );

        const metadataUrl = new URL('.well-known/oauth-protected-resource', resourceUrl);
        const discovery = await fetch(metadataUrl);
        expect(discovery.status).toBe(200);
        expect(await discovery.json()).toMatchObject({
            resource: resourceUrl,
            authorization_servers: [issuerUrl],
            scopes_supported: [RECOGNITION_DRAFT_SCOPE],
        });

        const listTool = (token?: string) =>
            fetch(resourceUrl, {
                method: 'POST',
                headers: {
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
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
        const unauthenticated = await listTool();
        expect(unauthenticated.status).toBe(401);
        expect(unauthenticated.headers.get('www-authenticate')).toContain(
            `resource_metadata="${metadataUrl.href}"`
        );
        await unauthenticated.text();

        const issueToken = (
            claims: { subject?: string; clientId?: string; grantId?: string; scope?: string } = {}
        ) =>
            new SignJWT({
                client_id: claims.clientId ?? clientId,
                grant_id: claims.grantId ?? grantId,
                scope: claims.scope ?? RECOGNITION_DRAFT_SCOPE,
            })
                .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid })
                .setIssuer(issuerUrl)
                .setAudience(resourceUrl)
                .setSubject(claims.subject ?? subject)
                .setIssuedAt()
                .setJti(randomUUID())
                .setExpirationTime('5m')
                .sign(privateKey);

        for (const mismatch of [
            { subject: recipient.id.did() },
            { clientId: 'other-client' },
            { grantId: randomUUID() },
            { scope: `${RECOGNITION_DRAFT_SCOPE} recognition:author` },
        ]) {
            const rejected = await listTool(await issueToken(mismatch));
            expect(rejected.status).toBe(401);
            expect(await rejected.json()).toMatchObject({ error: 'invalid_token' });
        }

        const token = await issueToken();
        await client.connect(
            new StreamableHTTPClientTransport(new URL(resourceUrl), {
                requestInit: { headers: { Authorization: `Bearer ${token}` } },
            })
        );

        const tools = await client.listTools();
        expect(tools.tools.map(tool => tool.name).sort()).toEqual([
            'approve_recognition_batch',
            'draft_recognition',
            'get_recognition_batch_status',
            'list_recognition_templates',
            'prepare_recognition_batch',
        ]);
        expect(tools.tools.find(tool => tool.name === 'approve_recognition_batch')).toMatchObject({
            _meta: { ui: { visibility: ['app'] } },
        });
        expect(await client.callTool({ name: 'list_recognition_templates' })).toMatchObject({
            structuredContent: { records: [{ boostId, name, status: 'LIVE' }] },
        });
        const input = {
            boostId,
            recipientProfileId,
            evidenceRefs: ['https://example.test/recognition/staging-proof'],
        };
        const draft = await client.callTool({ name: 'draft_recognition', arguments: input });
        const { draftId } = RecognitionDraftReceiptValidator.parse(draft.structuredContent);
        expect(await getRecognitionDraft({ issuerProfileId, grantId }, draftId)).toMatchObject(
            input
        );

        const card = await client.callTool({
            name: 'prepare_recognition_batch',
            arguments: { draftIds: [draftId] },
        });
        expect(card.structuredContent).toMatchObject({
            draftCount: 1,
            nominations: [{ draftId, recipientProfileId, status: 'pending' }],
            reviewUrl: expect.stringMatching(
                /^https:\/\/learncard\.example\.test\/recognition\/review\/[0-9a-f]{64}$/u
            ),
        });
        expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);

        await issuer.invoke.revokeAuthGrant(grantId);
        const denied = await listTool(token);
        expect(denied.status).toBe(401);
        expect(await denied.json()).toMatchObject({ error: 'invalid_token' });
    } finally {
        await client.close();
        await Promise.all([
            new Promise<void>(resolve => stagingServer.close(() => resolve())),
            new Promise<void>(resolve => issuerServer.close(() => resolve())),
        ]);
    }
});
