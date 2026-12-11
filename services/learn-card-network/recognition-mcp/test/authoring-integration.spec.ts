import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import { initLearnCard } from '@learncard/init';
import { getApiTokenClient } from '@learncard/network-brain-client';
import { getBitstringStatusListEntries, unwrapBoostCredential } from '@learncard/helpers';
import { JWEValidator, VCValidator } from '@learncard/types';
import Redis from 'ioredis';
import { GenericContainer, type StartedTestContainer } from 'testcontainers';

import { getBoostById } from '../../brain-service/src/accesslayer/boost/read';
import { appRouter, createContext } from '../../brain-service/src/app';
import cache from '../../brain-service/src/cache';
import { environment } from '../../brain-service/src/config/environment';
import { app as brain } from '../../brain-service/src/dids';
import { statusListsFastifyPlugin } from '../../brain-service/src/status-lists';
import { createRecognitionAuthorBrain, createRecognitionBrain } from '../src/brain';
import { startRecognitionClaimSigner } from './claim-signing-fixture';

const configDomain = environment.DOMAIN_NAME;
const realClaim = process.env.LEARNCARD_RECOGNITION_CLAIM_DEMO === '1';
const didkitUrl = new URL(
    '../../../../packages/plugins/didkit/src/didkit/pkg/didkit_wasm_bg.wasm',
    import.meta.url
);
let brainUrl: string;
let redis: Redis | undefined;
let redisContainer: StartedTestContainer | undefined;

beforeAll(async () => {
    if (realClaim) {
        redisContainer = await new GenericContainer('redis:7-alpine')
            .withExposedPorts(6379)
            .start();
        redis = new Redis(redisContainer.getHost(), redisContainer.getMappedPort(6379));
        await redis.ping();
        cache.redis = redis;
    }

    await brain.register(statusListsFastifyPlugin);
    await brain.register(fastifyTRPCPlugin, {
        prefix: '/trpc',
        trpcOptions: { router: appRouter, createContext, allowMethodOverride: true },
    });
    await brain.listen({ host: '127.0.0.1', port: 0 });
    const port = (brain.server.address() as AddressInfo).port;
    environment.DOMAIN_NAME = `localhost%3A${port}`;
    // Status-list allocation uses the route domain; credential storage reads the runtime env.
    vi.stubEnv('DOMAIN_NAME', environment.DOMAIN_NAME);
    brainUrl = `http://localhost:${port}/trpc`;
}, 60_000);

afterAll(async () => {
    await brain.close();
    if (redis) delete cache.redis;
    await redis?.quit();
    await redisContainer?.stop();
    environment.DOMAIN_NAME = configDomain;
    vi.unstubAllEnvs();
}, 30_000);

it('persists and publishes a badge template only with its separate live author grant', async () => {
    const didkit = await readFile(didkitUrl);
    const issuer = await initLearnCard({
        seed: randomBytes(32).toString('hex'),
        didkit,
        network: brainUrl,
    });
    const profileId = `recognition-author-${randomUUID().slice(0, 8)}`;
    await issuer.invoke.createServiceProfile({ profileId, displayName: 'Recognition Author' });
    const issuerDid = issuer.id.did();
    const grantId = await issuer.invoke.addAuthGrant({
        name: 'Author badges',
        scope: 'recognition:author',
    });
    const token = await issuer.invoke.getAPITokenForAuthGrant(grantId);
    const binding = { grantId, clientId: 'recognition-author-client' };
    const author = createRecognitionAuthorBrain({
        brainUrl,
        getBrainCredential: async () => token,
    });
    await expect(author.resolveGrant(binding)).resolves.toBe(grantId);
    await expect(author.resolveGrant({ ...binding, grantId: randomUUID() })).resolves.toBeNull();

    const input = {
        template: {
            name: 'Reliability L4',
            description: 'Build robust recovery paths.',
            criteria: { narrative: '/Literally record the operating guide/' },
            alignment: [{ targetName: 'Recovery', targetUrl: 'https://example.test/recovery' }],
        },
    };
    const draft = await author.draftRecognitionTemplate(binding, input);
    expect(draft).toMatchObject({ name: input.template.name, status: 'DRAFT' });
    const saved = await getBoostById(draft.boostId);
    expect(saved?.status).toBe('DRAFT');
    expect(JSON.parse(saved!.boost)).toMatchObject({
        issuer: issuerDid,
        credentialSubject: { achievement: { criteria: input.template.criteria } },
    });

    const nominationGrant = await issuer.invoke.addAuthGrant({
        name: 'Draft nominations',
        scope: `recognition:draft:${draft.boostId}`,
    });
    const nominationToken = await issuer.invoke.getAPITokenForAuthGrant(nominationGrant);
    const nomination = await getApiTokenClient(brainUrl, nominationToken);
    await expect(
        nomination.recognition.publishRecognitionTemplate.mutate({ boostId: draft.boostId })
    ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } });
    expect((await nomination.recognition.listRecognitionTemplates.query()).records).toEqual([]);

    const authorClient = await getApiTokenClient(brainUrl, token);
    await expect(authorClient.recognition.getDraftGrantBinding.query()).rejects.toMatchObject({
        data: { code: 'UNAUTHORIZED' },
    });
    const published = await author.publishRecognitionTemplate(binding, { boostId: draft.boostId });
    expect(published).toEqual({ ...draft, status: 'PROVISIONAL' });
    await expect(
        author.publishRecognitionTemplate(binding, { boostId: draft.boostId })
    ).resolves.toEqual(published);
    expect((await nomination.recognition.listRecognitionTemplates.query()).records).toEqual([
        { boostId: draft.boostId, name: input.template.name, status: 'PROVISIONAL' },
    ]);
    const [locked] = await Promise.all([
        author.publishRecognitionTemplate(binding, { boostId: draft.boostId, lock: true }),
        author.publishRecognitionTemplate(binding, { boostId: draft.boostId }),
    ]);
    expect(locked).toEqual({ ...draft, status: 'LIVE' });
    await expect(
        author.publishRecognitionTemplate(binding, { boostId: draft.boostId })
    ).resolves.toEqual(locked);
    expect((await getBoostById(draft.boostId))?.status).toBe('LIVE');

    await issuer.invoke.revokeAuthGrant(grantId);
    await expect(author.resolveGrant(binding)).resolves.toBeNull();
});

it.skipIf(!realClaim)(
    'round-trips an authored VC 2.0 badge through approval and the registered signer exactly once',
    async () => {
        expect(environment.NODE_ENV).toBe('development');
        const didkit = await readFile(didkitUrl);
        const createWallet = () =>
            initLearnCard({ seed: randomBytes(32).toString('hex'), didkit, network: brainUrl });
        const [issuer, recipient] = await Promise.all([createWallet(), createWallet()]);
        const issuerProfileId = 'vc2-author-' + randomUUID().slice(0, 8);
        const recipientProfileId = 'vc2-recipient-' + randomUUID().slice(0, 8);
        const issuerDid = await issuer.invoke.createServiceProfile({
            profileId: issuerProfileId,
            displayName: 'VC 2.0 organization',
        });
        await recipient.invoke.createProfile({ profileId: recipientProfileId });

        const signer = await startRecognitionClaimSigner(issuerDid, didkit);
        try {
            await issuer.invoke.registerSigningAuthority(signer.endpoint, signer.name, signer.did);
            const authorGrantId = await issuer.invoke.addAuthGrant({
                name: 'Author VC 2.0 badges',
                scope: 'recognition:author',
            });
            const authorToken = await issuer.invoke.getAPITokenForAuthGrant(authorGrantId);
            const author = createRecognitionAuthorBrain({
                brainUrl,
                getBrainCredential: async () => authorToken,
            });
            const authorBinding = { grantId: authorGrantId, clientId: 'vc2-author-client' };
            const name = 'Reliability Builder';
            const authored = await author.draftRecognitionTemplate(authorBinding, {
                template: {
                    name,
                    description: 'Restores a reliable workflow.',
                    criteria: { narrative: 'Find a recurring failure and test the fix.' },
                },
            });
            await expect(
                author.publishRecognitionTemplate(authorBinding, { boostId: authored.boostId })
            ).resolves.toMatchObject({ status: 'PROVISIONAL' });

            const grantId = await issuer.invoke.addAuthGrant({
                name: 'Draft VC 2.0 badge nominations',
                scope: 'recognition:draft:' + authored.boostId,
            });
            const draftToken = await issuer.invoke.getAPITokenForAuthGrant(grantId);
            const draftBrain = createRecognitionBrain({
                brainUrl,
                getBrainCredential: async () => draftToken,
            });
            const draftBinding = { grantId, clientId: 'vc2-draft-client' };
            const evidenceUrl = 'https://example.test/pr/42';
            const draft = await draftBrain.draftRecognition(draftBinding, {
                boostId: authored.boostId,
                recipientProfileId,
                evidenceRefs: [evidenceUrl],
            });
            const { batchId } = await draftBrain.assembleBatch(draftBinding, {
                draftIds: [draft.draftId],
            });
            const ownerClient = issuer.invoke.getLCNClient();
            const review = await ownerClient.recognition.reviewBatch.query({ batchId });
            const nomination = review.nominations[0];
            expect(nomination).toMatchObject({
                status: 'pending',
                recipientProfileId,
                badgeName: name,
                signerDid: signer.did,
            });
            if (nomination?.status !== 'pending')
                throw new Error('Expected a reviewable nomination');
            const approval = await ownerClient.recognition.approveBatch.mutate({
                batchId,
                selected: [{ draftId: draft.draftId, reviewDigest: nomination.reviewDigest }],
            });
            const approved = approval.results[0];
            if (approved?.status !== 'approved') throw new Error('Expected an approved nomination');
            expect(signer.successfulIssues).toBe(0);
            expect(await recipient.invoke.getReceivedCredentials()).toEqual([]);

            const request = {
                boostUri: approved.claim.boostUri,
                challenge: approved.claim.challenge,
            };
            const recipientClient = recipient.invoke.getLCNClient();
            const uri = await recipientClient.boost.claimBoostWithLink.mutate(request);
            await expect(
                recipientClient.boost.claimBoostWithLink.mutate({ ...request, requestId: 'retry' })
            ).resolves.toBe(uri);
            expect(signer.successfulIssues).toBe(1);
            expect(
                (await recipient.invoke.getReceivedCredentials()).map(record => record.uri)
            ).toEqual([uri]);

            const payload = await recipient.invoke.resolveFromLCN(uri);
            const credential = VCValidator.parse(
                unwrapBoostCredential(
                    await recipient.invoke.decryptDagJwe(JWEValidator.parse(payload))
                )
            );
            expect(credential['@context']).toContain('https://www.w3.org/ns/credentials/v2');
            expect(credential.issuer).toBe(signer.did);
            expect(credential).toMatchObject({
                name,
                evidence: [
                    {
                        type: ['Evidence'],
                        name: 'Recognition approval',
                        narrative: 'An authorized human approved this nomination.',
                    },
                ],
            });
            expect(JSON.stringify(credential)).not.toContain(evidenceUrl);

            const entries = getBitstringStatusListEntries(credential);
            expect(entries.map(entry => entry.statusPurpose).sort()).toEqual([
                'revocation',
                'suspension',
            ]);
            for (const entry of entries) {
                expect(new URL(entry.statusListCredential).origin).toBe(new URL(brainUrl).origin);
                expect((await fetch(entry.statusListCredential)).status).toBe(200);
            }
            expect(await recipient.invoke.verifyCredential(credential)).toMatchObject({
                errors: [],
            });
        } finally {
            await signer.close();
        }
    },
    60_000
);
