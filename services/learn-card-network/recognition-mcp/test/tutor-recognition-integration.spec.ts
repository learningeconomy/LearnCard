import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { initLearnCard } from '@learncard/init';
import { unwrapBoostCredential } from '@learncard/helpers';
import { JWEValidator, LCNNotificationValidator, VCValidator } from '@learncard/types';
import Redis from 'ioredis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

import {
    getTutorRecognitionPilot,
    submitTutorRecognition,
} from '../../../ai-passport-backend/src/services/tutorRecognition';
import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brain } from '../../brain-service/src/dids';
import { statusListsFastifyPlugin } from '../../brain-service/src/status-lists';
import { createRecognitionAuthorBrain } from '../src/brain';
import { startRecognitionClaimSigner } from './claim-signing-fixture';

const realClaim = process.env.LEARNCARD_RECOGNITION_CLAIM_DEMO === '1';
const initialDomain = environment.DOMAIN_NAME;
const initialDelegates = environment.RECOGNITION_APPROVAL_DELEGATES;
const initialNotificationGrant = environment.RECOGNITION_NOTIFICATION_GRANT_ID;
const initialNotificationLearner = environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID;
let brainUrl: string;
let redis: Redis | undefined;
let redisContainer: StartedTestContainer | undefined;

beforeAll(async () => {
    if (!realClaim) return;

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
    const port = (brain.server.address() as AddressInfo).port;
    environment.DOMAIN_NAME = `localhost%3A${port}`;
    brainUrl = `http://localhost:${port}/trpc`;
    vi.stubEnv('DOMAIN_NAME', environment.DOMAIN_NAME);
    // The runtime notification transport records the queue entry before skipping delivery.
    // The already loaded development config keeps the real signing path enabled.
    vi.stubEnv('NODE_ENV', 'test');
}, 60_000);

afterAll(async () => {
    if (!realClaim) return;

    try {
        await brain.close();
    } finally {
        delete cache.redis;
        environment.DOMAIN_NAME = initialDomain;
        environment.RECOGNITION_APPROVAL_DELEGATES = initialDelegates;
        environment.RECOGNITION_NOTIFICATION_GRANT_ID = initialNotificationGrant;
        environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID = initialNotificationLearner;
        vi.unstubAllEnvs();
        await redis?.quit();
        await redisContainer?.stop();
    }
}, 30_000);

const readTutorNotifications = async () => {
    if (!redis) throw new Error('The test notification queue is unavailable');
    const keys = await redis.keys('e2e:notification-queue:*');
    if (keys.length === 0) return [];

    return (await redis.mget(...keys))
        .map(value => LCNNotificationValidator.parse(JSON.parse(value ?? 'null')))
        .filter(
            item =>
                item.type === 'RECOGNITION_REVIEW_PENDING' ||
                item.type === 'RECOGNITION_CLAIM_READY'
        );
};

it.skipIf(!realClaim)(
    'queues tutor Recognition for the named reviewers and notifies the learner after approval',
    async () => {
        expect(environment.NODE_ENV).toBe('development');
        const didkit = await readFile(
            new URL(
                '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
                import.meta.url
            )
        );
        const wallet = () =>
            initLearnCard({ seed: randomBytes(32).toString('hex'), didkit, network: brainUrl });
        const [issuer, reviewer, learner] = await Promise.all([wallet(), wallet(), wallet()]);
        const issuerControllerDid = issuer.id.did();
        const reviewerControllerDid = reviewer.id.did();
        const learnerControllerDid = learner.id.did();
        const suffix = randomUUID().slice(0, 8);
        const issuerProfileId = `tutor-org-${suffix}`;
        const reviewerProfileId = `tutor-reviewer-${suffix}`;
        const learnerProfileId = `tutor-learner-${suffix}`;
        const issuerDid = await issuer.invoke.createServiceProfile({
            profileId: issuerProfileId,
            displayName: 'Tutor Recognition Organization',
            bio: '',
            shortBio: '',
        });
        await reviewer.invoke.createProfile({ profileId: reviewerProfileId });
        await learner.invoke.createProfile({ profileId: learnerProfileId });

        const signer = await startRecognitionClaimSigner(issuerDid, didkit);
        try {
            await issuer.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);
            const authorGrantId = await issuer.invoke.addAuthGrant({
                name: 'Author the tutor badge',
                scope: 'recognition:author',
            });
            const authorToken = await issuer.invoke.getAPITokenForAuthGrant(authorGrantId);
            const author = createRecognitionAuthorBrain({
                brainUrl,
                getBrainCredential: async () => authorToken,
            });
            const authorBinding = { grantId: authorGrantId, clientId: 'tutor-author' };
            const badgeName = 'Mental Math Transfer';
            const { boostId } = await author.draftRecognitionTemplate(authorBinding, {
                template: {
                    name: badgeName,
                    description: 'Applies percentages to a new example.',
                    criteria: { narrative: 'Calculate a 15% tip on a new bill independently.' },
                },
            });
            await author.publishRecognitionTemplate(authorBinding, { boostId, lock: true });
            const grantId = await issuer.invoke.addAuthGrant({
                name: 'Draft the tutor skill-check badge',
                scope: `recognition:draft:${boostId}`,
            });
            const draftToken = await issuer.invoke.getAPITokenForAuthGrant(grantId);
            environment.RECOGNITION_NOTIFICATION_GRANT_ID = grantId;
            environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID = learnerProfileId;
            environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({
                [issuerControllerDid]: reviewerControllerDid,
            });

            const now = Date.now();
            const pilot = getTutorRecognitionPilot({
                NODE_ENV: 'test',
                DOMAIN: 'http://localhost:3001',
                LEARNCARD_NETWORK_URL: brainUrl,
                TUTOR_RECOGNITION_MODE: 'local',
                TUTOR_RECOGNITION_LEARNER_DID: learner.id.did(),
                TUTOR_RECOGNITION_LEARNER_PROFILE_ID: learnerProfileId,
                TUTOR_RECOGNITION_BOOST_ID: boostId,
                TUTOR_RECOGNITION_DRAFT_GRANT_ID: grantId,
                TUTOR_RECOGNITION_DRAFT_TOKEN: draftToken,
                TUTOR_RECOGNITION_STARTS_AT: new Date(now - 1000).toISOString(),
                TUTOR_RECOGNITION_EXPIRES_AT: new Date(now + 10 * 60_000).toISOString(),
            });
            if (!pilot) throw new Error('The isolated tutor Recognition pilot did not start');

            const nomination = await submitTutorRecognition(pilot);
            await expect(submitTutorRecognition(pilot)).resolves.toEqual(nomination);
            const { batchId, draftId } = nomination;
            const noticesBeforeApproval = await readTutorNotifications();
            expect(noticesBeforeApproval).toHaveLength(2);
            expect(
                noticesBeforeApproval
                    .map(item => (typeof item.to === 'object' ? item.to.profileId : item.to))
                    .sort()
            ).toEqual([issuerProfileId, reviewerProfileId].sort());
            for (const item of noticesBeforeApproval) {
                expect(item.type).toBe('RECOGNITION_REVIEW_PENDING');
                expect(item.from).toMatchObject({ profileId: issuerProfileId, did: issuerDid });
                expect(item.data).toEqual({ metadata: { recognitionBatchId: batchId } });
            }

            const reviewerClient = reviewer.invoke.getLCNClient();
            const learnerClient = learner.invoke.getLCNClient();
            const issuerClient = issuer.invoke.getLCNClient();
            await expect(
                learnerClient.recognition.getMyRecognitionClaim.query({ draftId })
            ).resolves.toBeNull();
            expect(await learner.invoke.getReceivedCredentials()).toEqual([]);
            const { nominations } = await reviewerClient.recognition.reviewBatch.query({ batchId });
            const pending = nominations[0];
            if (pending?.status !== 'pending')
                throw new Error('Expected a pending tutor nomination');
            expect(pending).toMatchObject({
                draftId,
                recipientProfileId: learnerProfileId,
                badgeName,
                evidenceRefs: ['Calculate a 15% tip on an $80 bill independently.'],
                signerDid: signer.did,
            });

            const selected = [{ draftId, reviewDigest: pending.reviewDigest }];
            const approved = await reviewerClient.recognition.approveBatch.mutate({
                batchId,
                selected,
            });
            await expect(
                issuerClient.recognition.approveBatch.mutate({ batchId, selected })
            ).resolves.toEqual(approved);
            const result = approved.results[0];
            if (result?.status !== 'approved')
                throw new Error('The tutor nomination was not approved');

            const noticesAfterApproval = await readTutorNotifications();
            expect(noticesAfterApproval).toHaveLength(3);
            const claimNotices = noticesAfterApproval.filter(
                item => item.type === 'RECOGNITION_CLAIM_READY'
            );
            expect(claimNotices).toHaveLength(1);
            expect(claimNotices[0]?.to).toMatchObject({
                profileId: learnerProfileId,
                did: `did:web:${environment.DOMAIN_NAME}:users:${learnerProfileId}`,
            });
            expect(claimNotices[0]?.data).toEqual({ metadata: { recognitionDraftId: draftId } });
            const serializedNotices = JSON.stringify(noticesAfterApproval);
            expect(serializedNotices).not.toContain(result.claim.challenge);
            expect(serializedNotices).not.toContain(pending.evidenceRefs[0]);
            expect(serializedNotices).not.toContain(issuerControllerDid);
            expect(serializedNotices).not.toContain(reviewerControllerDid);
            expect(serializedNotices).not.toContain(learnerControllerDid);
            await expect(
                reviewerClient.recognition.getMyRecognitionClaim.query({ draftId })
            ).resolves.toBeNull();
            await expect(
                issuerClient.recognition.getMyRecognitionClaim.query({ draftId })
            ).resolves.toBeNull();
            const claim = await learnerClient.recognition.getMyRecognitionClaim.query({ draftId });
            expect(claim).toEqual(result.claim);
            expect(signer.successfulIssues).toBe(0);
            expect(await learner.invoke.getReceivedCredentials()).toEqual([]);

            if (!claim) throw new Error('The recipient did not receive their claim receipt');
            const request = { boostUri: claim.boostUri, challenge: claim.challenge };
            const uri = await learnerClient.boost.claimBoostWithLink.mutate(request);
            await expect(learnerClient.boost.claimBoostWithLink.mutate(request)).resolves.toBe(uri);
            expect(signer.successfulIssues).toBe(1);
            expect((await learner.invoke.getReceivedCredentials()).map(item => item.uri)).toEqual([
                uri,
            ]);
            const payload = JWEValidator.parse(await learner.invoke.resolveFromLCN(uri));
            const credential = VCValidator.parse(
                unwrapBoostCredential(await learner.invoke.decryptDagJwe(payload))
            );
            expect(credential).toMatchObject({ name: badgeName, issuer: signer.did });
            expect(JSON.stringify(credential)).not.toContain(pending.evidenceRefs[0]);
            expect(await learner.invoke.verifyCredential(credential)).toMatchObject({ errors: [] });
        } finally {
            await signer.close();
        }
    },
    60_000
);
