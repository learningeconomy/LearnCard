import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';

import { unwrapBoostCredential } from '@learncard/helpers';
import { initLearnCard } from '@learncard/init';
import { getClient } from '@learncard/network-brain-client';
import { JWEValidator, LCNNotificationValidator, VCValidator } from '@learncard/types';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import express from 'express';
import Redis from 'ioredis';
import { GenericContainer } from 'testcontainers';
import { expect, it, vi } from 'vitest';

import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brainServer } from '../../brain-service/src/dids';
import { getBoostUri } from '../../brain-service/src/helpers/boost.helpers';
import { statusListsFastifyPlugin } from '../../brain-service/src/status-lists';
import {
    createRecognitionAuthorBrain,
    createRecognitionBrain,
    createRecognitionMcpApp,
    createFridayFileStore,
    runFridayRecognition,
} from '../src';
import { createChatGptPilotBrowser } from './chatgpt-pilot-browser';
import { createChatGptPilotOAuth } from './chatgpt-pilot-oauth';
import { startRecognitionClaimSigner } from './claim-signing-fixture';

const publicUrl = process.env.LEARNCARD_RECOGNITION_PILOT_URL;
const pilotDirectory = process.env.LEARNCARD_RECOGNITION_PILOT_DIR;
const pilotPort = Number(process.env.LEARNCARD_RECOGNITION_PILOT_PORT);
// Matches the pilot's access-token lifetime, leaving room to set up a recording.
const waitLimit = 60 * 60 * 1000;
const getFile = async (path: string) =>
    readFile(path, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return undefined;
    });

const friday = new Date('2026-12-04T15:10:00Z');
const repository = 'demo/engineering-ladder';
const recipientName = 'Pilot learner';
const label = 'recognition:l4';

it.skipIf(!publicUrl || !pilotDirectory || !pilotPort)(
    'runs the interactive ChatGPT pilot against the disposable LearnCard network',
    async () => {
        if (!publicUrl || !pilotDirectory || !pilotPort)
            throw new Error('Set the pilot environment.');
        const origin = new URL(publicUrl);
        if (origin.protocol !== 'https:' || origin.href !== origin.origin + '/') {
            throw new Error('Set the pilot URL to the exact test-only HTTPS origin.');
        }
        if (environment.NODE_ENV !== 'development') {
            throw new Error('Set LEARNCARD_RECOGNITION_CLAIM_DEMO=1 to use the real signing path.');
        }
        const infoPath = `${pilotDirectory}/private-session.json`;
        const draftConfigPath = `${pilotDirectory}/published-l4.json`;
        const batchPath = `${pilotDirectory}/friday-batch.json`;
        const finishedPath = `${pilotDirectory}/finished.json`;
        const requestsPath = `${pilotDirectory}/requests.log`;
        const redisContainer = await new GenericContainer('redis:7-alpine')
            .withExposedPorts(6379)
            .start();
        const redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
        let signer: Awaited<ReturnType<typeof startRecognitionClaimSigner>> | undefined;
        let appServer: ReturnType<ReturnType<typeof express>['listen']> | undefined;
        const initialFridayGrant = environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID;
        let fridayDraftId: string | undefined;
        const readNotices = async () => {
            const keys = await redis.keys('e2e:notification-queue:*');
            if (!keys.length) return [];
            return (await redis.mget(...keys)).map(value =>
                LCNNotificationValidator.parse(JSON.parse(value ?? 'null'))
            );
        };
        try {
            await redis.ping();
            cache.redis = redis;
            await brainServer.register(statusListsFastifyPlugin);
            await brainServer.register(fastifyTRPCPlugin, {
                prefix: '/trpc',
                trpcOptions: { router: appRouter, createContext, allowMethodOverride: true },
            });
            await brainServer.listen({ host: '127.0.0.1', port: 0 });
            const port = (brainServer.server.address() as AddressInfo).port;
            environment.DOMAIN_NAME = `localhost%3A${port}`;
            // Status list storage reads the runtime environment as well as Brain's request domain.
            vi.stubEnv('DOMAIN_NAME', environment.DOMAIN_NAME);
            // The fixture exercises the real Brain queue on isolated test data.
            // Keep the notifications in the test queue, away from live push delivery.
            vi.stubEnv('NODE_ENV', 'test');
            const brainUrl = `http://localhost:${port}/trpc`;
            const didkit = await readFile(
                new URL(
                    '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
                    import.meta.url
                )
            );
            const makeWallet = () =>
                initLearnCard({ seed: randomBytes(32).toString('hex'), network: brainUrl, didkit });
            const [owner, recipient] = await Promise.all([makeWallet(), makeWallet()]);
            const ownerId = `pilot-engineering-${randomUUID().slice(0, 6)}`;
            const recipientId = `pilot-learner-${randomUUID().slice(0, 6)}`;
            const issuerDid = await owner.invoke.createServiceProfile({
                profileId: ownerId,
                displayName: 'Pilot Engineering',
            });
            await recipient.invoke.createProfile({
                profileId: recipientId,
                displayName: recipientName,
            });
            signer = await startRecognitionClaimSigner(issuerDid, didkit);
            await owner.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);
            await owner.invoke.setPrimaryRegisteredSigningAuthority(signer.endpoint, signer.name);
            const signerDid = signer.did;
            const authorGrantId = await owner.invoke.addAuthGrant({
                name: 'Pilot chat authoring',
                scope: 'recognition:author',
            });
            const authorToken = await owner.invoke.getAPITokenForAuthGrant(authorGrantId);
            const connect = (actor: typeof owner) =>
                getClient(brainUrl, challenge =>
                    actor.invoke.getDidAuthVp({ proofFormat: 'jwt', challenge })
                );
            const [reviewer, recipientClient] = await Promise.all([
                connect(owner),
                connect(recipient),
            ]);
            let draftGrant: { id: string; token: string } | undefined;
            const oauth = createChatGptPilotOAuth(origin, () => ({
                subject: issuerDid,
                authorGrantId,
                grantId: draftGrant?.id,
            }));
            const nominationBrain = createRecognitionBrain({
                brainUrl,
                getBrainCredential: async ({ grantId, clientId }) =>
                    grantId === draftGrant?.id &&
                    (clientId === 'pilot-friday-runner' || (await oauth.getClient(clientId)))
                        ? draftGrant.token
                        : null,
            });
            const authorBrain = createRecognitionAuthorBrain({
                brainUrl,
                getBrainCredential: async ({ grantId, clientId }) =>
                    grantId === authorGrantId && (await oauth.getClient(clientId))
                        ? authorToken
                        : null,
            });
            const recognition = createRecognitionMcpApp({
                brain: nominationBrain,
                authorBrain,
                batchReview: { brain: nominationBrain, siteOrigin: origin.href },
                auth: {
                    issuerUrl: origin.href,
                    resourceUrl: origin.href,
                    ...oauth,
                    resolveGrant: binding =>
                        binding.subject === issuerDid
                            ? nominationBrain.resolveGrant(binding)
                            : Promise.resolve(null),
                    resolveAuthorGrant: binding =>
                        binding.subject === issuerDid
                            ? authorBrain.resolveGrant(binding)
                            : Promise.resolve(null),
                },
            });
            let receipt: { name: string; uri: string } | undefined;
            const browser = createChatGptPilotBrowser({
                origin,
                reviewer,
                recipient: recipientClient,
                recipientName,
                readNotifications: async actor => {
                    const profileId = actor === 'reviewer' ? ownerId : recipientId;
                    return (await readNotices()).filter(
                        notice => notice.to.profileId === profileId
                    );
                },
                displayCredential: async uri => {
                    const raw = await recipient.invoke.resolveFromLCN(uri);
                    const encrypted = JWEValidator.safeParse(raw);
                    const badge = VCValidator.parse(
                        unwrapBoostCredential(
                            encrypted.success
                                ? await recipient.invoke.decryptDagJwe(encrypted.data)
                                : raw
                        )
                    );
                    const verification = await recipient.invoke.verifyCredential(badge);
                    if (badge.issuer !== signerDid || verification.errors.length > 0) {
                        throw new Error(
                            'The recipient badge failed signing-authority verification.'
                        );
                    }
                    const name = badge.name as string;
                    const stored = await recipient.invoke.getReceivedCredentials();
                    if (!stored.some(item => item.uri === uri))
                        throw new Error('Badge absent from wallet.');
                    receipt = { name, uri };
                    await writeFile(finishedPath, JSON.stringify({ name, verified: true }), {
                        mode: 0o600,
                    });
                    return { name, verified: true };
                },
            });
            const app = express();
            app.set('trust proxy', 'loopback');
            // Outcomes only: query strings, field values, codes, and tokens stay out of the log.
            app.use((req, res, next) => {
                let error: unknown;
                const json = res.json.bind(res);
                res.json = body => {
                    if (res.statusCode >= 400) error = body?.error_description ?? body?.error;
                    return json(body);
                };
                res.on('close', () => {
                    const body = req.body && typeof req.body === 'object' ? req.body : {};
                    const entry = {
                        at: new Date().toISOString(),
                        method: req.method,
                        path: req.originalUrl.split('?')[0],
                        status: res.writableFinished ? res.statusCode : 'aborted',
                        client: req.get('user-agent')?.slice(0, 80),
                        scope: req.query.scope,
                        resource: req.query.resource ?? body.resource,
                        fields: Object.keys(body),
                        rpc: body.method,
                        tool: body.params?.name,
                        error,
                    };
                    // A failed log write must not fail the pilot.
                    appendFile(requestsPath, JSON.stringify(entry) + '\n', {
                        mode: 0o600,
                    }).catch(() => undefined);
                });
                next();
            });
            app.use(oauth.router);
            app.use(browser.router);
            app.use(recognition);
            app.get('/pilot/health', (_req, res) => res.sendStatus(204));
            appServer = app.listen(pilotPort, '127.0.0.1');
            await once(appServer, 'listening');
            await writeFile(
                infoPath,
                JSON.stringify({
                    mcpUrl: origin.href,
                    consentCode: oauth.consentCode,
                    reviewerCode: browser.access.reviewer,
                    recipientCode: browser.access.recipient,
                }),
                { flag: 'wx', mode: 0o600 }
            );
            console.log(
                'Recognition pilot is ready. Private login codes are in the pilot directory.'
            );

            const stopAt = Date.now() + waitLimit - 30_000;
            while (!receipt && Date.now() < stopAt) {
                if (!draftGrant) {
                    const config = await getFile(draftConfigPath);
                    if (config) {
                        const { boostId } = JSON.parse(config) as { boostId: string };
                        const found = await owner.invoke.getBoost(
                            getBoostUri(boostId, environment.DOMAIN_NAME)
                        );
                        if (
                            (found.status !== 'PROVISIONAL' && found.status !== 'LIVE') ||
                            !found.name?.startsWith('L4')
                        )
                            throw new Error('Select the published L4 badge from the chat.');
                        const id = await owner.invoke.addAuthGrant({
                            name: 'Friday L4 nominations',
                            scope: `recognition:draft:${boostId}`,
                        });
                        draftGrant = { id, token: await owner.invoke.getAPITokenForAuthGrant(id) };
                        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = id;
                        const result = await runFridayRecognition(
                            {
                                schedule: {
                                    id: 'engineering-ladder',
                                    hourUTC: 15,
                                    repository,
                                    boostId,
                                    nominationLabel: label,
                                    contributorProfiles: { 'pilot-engineer': recipientId },
                                    binding: { grantId: id, clientId: 'pilot-friday-runner' },
                                },
                                source: async () => [
                                    {
                                        repository,
                                        number: 42,
                                        mergedAt: '2026-12-03T15:00:00Z',
                                        authorLogin: 'pilot-engineer',
                                        labels: [label],
                                    },
                                ],
                                store: createFridayFileStore(`${pilotDirectory}/friday-state`),
                                brain: nominationBrain,
                            },
                            friday
                        );
                        if (result.status !== 'awaiting_approval')
                            throw new Error('Friday nominations were empty.');
                        expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);
                        expect(await readNotices()).toContainEqual(
                            expect.objectContaining({
                                type: 'RECOGNITION_REVIEW_PENDING',
                                to: expect.objectContaining({ profileId: ownerId }),
                                data: { metadata: { recognitionBatchId: result.batch.batchId } },
                            })
                        );
                        const batch = await nominationBrain.getBatchStatus(
                            { grantId: id, clientId: 'pilot-friday-runner' },
                            { batchId: result.batch.batchId }
                        );
                        fridayDraftId = batch.nominations.find(
                            item => item.recipientProfileId === recipientId
                        )?.draftId;
                        if (!fridayDraftId)
                            throw new Error('The intended learner has no nomination.');
                        const claimEntry = new URL(`/recognition/claim/${fridayDraftId}`, origin)
                            .href;
                        await writeFile(
                            batchPath,
                            JSON.stringify({ ...result.batch, claimEntry }),
                            { mode: 0o600 }
                        );
                        console.log('Friday nomination batch is ready for human review.');
                    }
                }
                await wait(500);
            }
            expect(receipt).toBeDefined();
            expect(signer.successfulIssues).toBe(1);
            expect(await recipient.invoke.getReceivedCredentials()).toHaveLength(1);
            expect(await readNotices()).toContainEqual(
                expect.objectContaining({
                    type: 'RECOGNITION_CLAIM_READY',
                    to: expect.objectContaining({ profileId: recipientId }),
                    data: { metadata: { recognitionDraftId: fridayDraftId } },
                })
            );
        } finally {
            if (appServer) {
                appServer.closeAllConnections();
                await new Promise<void>(resolve => appServer?.close(() => resolve()));
            }
            await signer?.close();
            await brainServer.close();
            delete cache.redis;
            await redis.quit();
            await redisContainer.stop();
            environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = initialFridayGrant;
            vi.unstubAllEnvs();
        }
    },
    waitLimit
);
