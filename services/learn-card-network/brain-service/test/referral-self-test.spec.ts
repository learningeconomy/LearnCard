import { afterEach, describe, expect, it, vi } from 'vitest';
import { JWEValidator, VCValidator, type IssueReferralPromotion } from '@learncard/types';
import cache from '@cache';
import { environment } from '@environment';
import { neogma } from '@instance';
import { appRouter } from '../src/app';
import { readCompletedReferralSelfTestIssuance } from '@accesslayer/consentflowcontract/referral-self-test-issuance';
import { getIdFromUri } from '@helpers/uri.helpers';

import {
    dispatchIntegrationWebhooks,
    fanOutIntegrationEvents,
} from '@helpers/integration-events.helpers';
import { signIntegrationWebhookBody } from '@helpers/integration-webhook-signature.helpers';
import * as notificationTransport from '@helpers/notification-webhook-fetch.helpers';
import * as signing from '@helpers/signingAuthority.helpers';

import { getUser } from './helpers/getClient';
import { testUnsignedBoost } from './helpers/send';

const profileIds = {
    owner: 'referral-test-owner',
    learner: 'referral-test-learner',
    sender: 'referral-test-sender',
    recipient: 'referral-test-recipient',
};
const WEBHOOK_URL = 'https://hooks.example.com/learncard';
const STAGING = 'staging.network.learncard.com';
const signingAuthority = { endpoint: 'http://localhost:5000/api', name: 'outcomes' };
const category = 'Achievement';
const categoryPermissions = { [category]: { required: false } };
const contract = {
    read: { personal: {}, credentials: { categories: categoryPermissions } },
    write: { personal: {}, credentials: { categories: categoryPermissions } },
};
const terms = {
    read: {
        personal: {},
        credentials: { categories: { [category]: { sharing: true, shared: [] } } },
    },
    write: { personal: {}, credentials: { categories: { [category]: true } } },
};

describe('Staged referral self-test API path', () => {
    const defaultDomain = environment.DOMAIN_NAME;
    afterEach(() => {
        environment.DOMAIN_NAME = defaultDomain;
        vi.restoreAllMocks();
    });

    it('issues one test outcome across concurrent calls and tracks the exact sync delivery', async () => {
        environment.DOMAIN_NAME = STAGING;
        const [owner, learner, sender, recipient] = await Promise.all(
            ['51', '52', '53', '54'].map(seed => getUser(seed.repeat(32)))
        );
        const client = (actor: typeof owner) =>
            appRouter.createCaller({
                domain: STAGING,
                user: { did: actor!.learnCard.id.did(), isChallengeValid: true, scope: '*:*' },
            });
        const ownerApi = client(owner);
        const learnerApi = client(learner);
        const senderApi = client(sender);
        const recipientApi = client(recipient);

        await Promise.all([
            ownerApi.profile.createProfile({ profileId: profileIds.owner, type: 'organization' }),
            learnerApi.profile.createProfile({ profileId: profileIds.learner }),
            senderApi.profile.createProfile({ profileId: profileIds.sender, type: 'organization' }),
            recipientApi.profile.createProfile({ profileId: profileIds.recipient }),
        ]);
        await neogma.queryRunner.run(
            `MATCH (learner:Profile {profileId: $learner})
             MATCH (organization:Profile) WHERE organization.profileId IN $organizations
             MERGE (organization)-[:MANAGED_BY]->(learner)`,
            { learner: profileIds.learner, organizations: [profileIds.owner, profileIds.sender] }
        );
        const learnerDid = (await learnerApi.profile.getProfile())!.did;
        const integrations = await Promise.all(
            [senderApi, recipientApi].map(async ({ integrations }) => {
                const id = await integrations.addIntegration({
                    name: 'Referral test',
                    whitelistedDomains: [],
                });
                const { secret } = await integrations.setIntegrationWebhook({
                    id,
                    webhookUrl: WEBHOOK_URL,
                });
                return { id, secret: secret!, integrations };
            })
        );
        const outbound = vi
            .spyOn(notificationTransport, 'fetchNotificationWebhook')
            .mockResolvedValue({
                ok: true,
                status: 200,
                text: async () => '',
            });

        await ownerApi.profile.registerSigningAuthority({
            ...signingAuthority,
            did: owner!.learnCard.id.did(),
        });
        // The registered fixture signer returns a real VC encrypted to local keys. Its
        // transport is in-process because the synthetic did:web hosts have no HTTP service.
        const signerStarted = Promise.withResolvers<void>();
        const finishSigning = Promise.withResolvers<void>();
        let firstSigning = true;
        const signer = vi
            .spyOn(signing, 'issueCredentialWithSigningAuthority')
            .mockImplementation(async (_issuer, unsigned, registered) => {
                expect(registered.relationship.name).toBe(signingAuthority.name);
                if (firstSigning) {
                    firstSigning = false;
                    signerStarted.resolve();
                    await finishSigning.promise;
                }
                const signed = await owner!.learnCard.invoke.issueCredential({
                    ...unsigned,
                    issuer: owner!.learnCard.id.did(),
                });
                return learner!.learnCard.invoke.createDagJwe(signed, [owner!.learnCard.id.did()]);
            });
        const boostUri = await ownerApi.boost.createBoost({
            credential: testUnsignedBoost,
            category,
            name: 'Test outcome',
        });
        const contractUri = await ownerApi.contracts.createConsentFlowContract({
            name: 'Referral self-test',
            referralProgram: 'Referral self-test',
            contract,
            recipients: [profileIds.sender, profileIds.recipient],
        });
        const { audienceVersion, version: contractVersion } =
            await ownerApi.contracts.getConsentFlowContract({
                uri: contractUri,
            });
        const externalReferenceId = 'referral-self-test-8d82cd8c-30be-4fbb-8e3d-75ce65cf356a';
        const request = await senderApi.contracts.sendContractRequest({
            contractUri,
            targetProfileId: profileIds.learner,
            externalReferenceId,
        });
        expect(request.status).toBe('pending');
        const outcomeInput = {
            did: learnerDid,
            contractUri,
            boostUri,
            signingAuthority,
            mode: 'suggest',
        } as const;
        await expect(
            ownerApi.contracts.writeCredentialToContractViaSigningAuthority(outcomeInput)
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const { termsUri } = await learnerApi.contracts.consentToContract({
            contractUri,
            audienceVersion,
            expectedRequestId: request.requestId,
            terms,
        });
        const issueInput = {
            ...outcomeInput,
            referralSelfTest: {
                requestId: request.requestId,
                termsUri,
                contractVersion,
                audienceVersion: audienceVersion ?? 0,
            },
        };
        await expect(
            owner!.clients.fullAuth.contracts.writeCredentialToContractViaSigningAuthority(
                issueInput
            )
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
        await expect(
            ownerApi.contracts.writeCredentialToContractViaSigningAuthority({
                ...issueInput,
                referralSelfTest: {
                    ...issueInput.referralSelfTest,
                    audienceVersion: issueInput.referralSelfTest.audienceVersion + 1,
                },
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const first = ownerApi.contracts.writeCredentialToContractViaSigningAuthority(issueInput);
        try {
            // Observe a rejection if setup failed before the signer instead of hanging on the barrier.
            await Promise.race([signerStarted.promise, first]);
            await expect(
                client(owner).contracts.writeCredentialToContractViaSigningAuthority(issueInput)
            ).rejects.toMatchObject({ code: 'CONFLICT' });
        } finally {
            finishSigning.resolve();
        }
        const outcomeUri = await first;
        await expect(
            client(owner).contracts.writeCredentialToContractViaSigningAuthority(issueInput)
        ).resolves.toBe(outcomeUri);
        expect(signer).toHaveBeenCalledTimes(1);
        const receiptInput = {
            domain: STAGING,
            contractId: getIdFromUri(contractUri),
            requestId: request.requestId,
            termsId: getIdFromUri(termsUri),
            credentialId: getIdFromUri(outcomeUri),
        };
        await expect(readCompletedReferralSelfTestIssuance(receiptInput)).resolves.toMatchObject({
            issuerId: profileIds.owner,
            recipientId: profileIds.learner,
            requesterId: profileIds.sender,
            boostId: getIdFromUri(boostUri),
            contractVersion,
            audienceVersion,
            completedAt: expect.any(Number),
        });
        await expect(
            readCompletedReferralSelfTestIssuance({ ...receiptInput, requestId: 'different' })
        ).resolves.toBeNull();
        const decrypted: unknown = await learner!.learnCard.invoke.decryptDagJwe(
            JWEValidator.parse(await learnerApi.storage.resolve({ uri: outcomeUri }))
        );
        const signed = VCValidator.parse(
            typeof decrypted === 'string' ? JSON.parse(decrypted) : decrypted
        );
        expect(signed.proof).toBeDefined();

        await expect(learnerApi.credential.acceptCredential({ uri: outcomeUri })).resolves.toBe(
            true
        );
        const sharingCopy = await learner!.learnCard.invoke.createDagJwe(signed, [
            owner!.learnCard.id.did(),
            sender!.learnCard.id.did(),
            recipient!.learnCard.id.did(),
        ]);
        const sharedUri = await learnerApi.storage.store({ item: sharingCopy, type: 'credential' });
        expect(sharedUri).not.toBe(outcomeUri);
        await learnerApi.contracts.syncCredentialsToContract({
            termsUri,
            audienceVersion,
            categories: { [category]: [sharedUri] },
        });

        const history = await learnerApi.contracts.getTermsTransactionHistory({
            uri: termsUri,
            query: { action: 'sync' },
        });
        const sync = history.records.find(transaction =>
            transaction.terms?.read.credentials.categories[category]?.shared?.includes(sharedUri)
        );
        expect(sync?.referral?.requestId).toBe(request.requestId);
        expect(sync).toBeDefined();
        const eventId = sync!.id;

        await fanOutIntegrationEvents({ limit: 100 });
        for (const member of integrations)
            await expect(
                member.integrations.getIntegrationEventDelivery({ id: member.id, eventId })
            ).resolves.toMatchObject({
                state: 'pending',
                contractUri,
                termsUri,
                requestId: request.requestId,
            });

        await dispatchIntegrationWebhooks();
        for (const { id, secret, integrations: api } of integrations) {
            const deliveryKey = `${eventId}:${id}`;
            await expect(api.getIntegrationEventDelivery({ id, eventId })).resolves.toEqual({
                state: 'delivered',
                deliveryKey,
                contractUri,
                termsUri,
                requestId: request.requestId,
                type: 'credentials_synced',
            });
            const webhook = outbound.mock.calls.find(
                ([, attempt]) => attempt.headers['X-LearnCard-Delivery'] === deliveryKey
            );
            expect(webhook).toBeDefined();
            const [destination, attempt] = webhook!;
            expect(destination).toBe(WEBHOOK_URL);
            const signature = String(attempt.headers['X-LearnCard-Signature']);
            const timestamp = Number(signature.split(',')[0]!.slice(2));
            expect(signature).toBe(
                `t=${timestamp},v1=${signIntegrationWebhookBody({ secret, timestamp, body: attempt.body })}`
            );
            expect(JSON.parse(attempt.body)).toMatchObject({
                contractUri,
                termsUri,
                requestId: request.requestId,
            });
        }
        const unrelated = await recipientApi.integrations.getIntegrationEvents({
            id: integrations[1]!.id,
        });
        expect(
            unrelated.records.find(record => record.eventId === eventId)?.externalReferenceId
        ).toBeUndefined();
        const readable = JWEValidator.parse(await recipientApi.storage.resolve({ uri: sharedUri }));
        await expect(recipient!.learnCard.invoke.decryptDagJwe(readable)).resolves.toEqual(signed);

        const proofInput: IssueReferralPromotion = {
            target: {
                tenantId: 'learncard',
                program: {
                    name: 'Referral self-test',
                    partner: profileIds.owner,
                    referrers: [profileIds.sender, profileIds.recipient],
                    outcomes: { mode: 'direct', category, issuer: profileIds.owner },
                    delivery: { webhookEnv: 'REFERRAL_WEBHOOK_URL' },
                },
                contract,
            },
            evidence: {
                contractUri,
                termsUri,
                outcomeUri,
                requestId: request.requestId,
                contractVersion,
                audienceVersion: audienceVersion ?? 0,
                deliveries: integrations.map(({ id }, index) => ({
                    referrerProfileId: index === 0 ? profileIds.sender : profileIds.recipient,
                    integrationId: id,
                    eventId,
                    deliveryKey: `${eventId}:${id}`,
                    sharedOutcomeUri: sharedUri,
                })),
            },
        };

        // Preserve the real graph reads. Only the staging receipt cache uses a local double.
        const previousRedis = cache.redis;
        const entries = new Map<string, { value: string; expiresAt: number }>();
        const redis = {
            set: vi.fn(async (key: string, value: string, _operation: 'EX', seconds: number) => {
                entries.set(key, { value, expiresAt: Date.now() + seconds * 1_000 });
                return 'OK';
            }),
            get: vi.fn(async (key: string) => {
                const entry = entries.get(key);
                return entry && entry.expiresAt > Date.now() ? entry.value : null;
            }),
        } as unknown as NonNullable<typeof cache.redis>;
        const source = appRouter.createCaller({ domain: STAGING }).referralPromotion;
        try {
            cache.redis = redis;
            await expect(recipientApi.referralPromotion.issue(proofInput)).rejects.toMatchObject({
                code: 'FORBIDDEN',
            });
            await expect(
                ownerApi.referralPromotion.issue({
                    ...proofInput,
                    evidence: { ...proofInput.evidence, requestId: 'different-request' },
                })
            ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
            await expect(
                ownerApi.referralPromotion.issue({
                    ...proofInput,
                    evidence: {
                        ...proofInput.evidence,
                        deliveries: proofInput.evidence.deliveries.map(delivery => ({
                            ...delivery,
                            // The original URI identifies the same signed VC, but the sync used
                            // its separate encrypted copy. Only the synced URI proves delivery.
                            sharedOutcomeUri: outcomeUri,
                        })),
                    },
                })
            ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
            await expect(
                ownerApi.referralPromotion.issue({
                    ...proofInput,
                    evidence: { ...proofInput.evidence, contractVersion: contractVersion + 1 },
                })
            ).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
            expect(entries.size).toBe(0);

            const receipt = await ownerApi.referralPromotion.issue(proofInput);
            expect(receipt).toMatch(/^[a-f0-9]{64}$/);
            const entry = entries.get(`referral-promotion:${receipt}`)!;
            const { fingerprint } = JSON.parse(entry.value) as { fingerprint: string };
            await expect(source.checkAtSource({ receipt, fingerprint })).resolves.toBe(true);
            await expect(
                source.checkAtSource({
                    receipt,
                    fingerprint: `${fingerprint[0] === '0' ? '1' : '0'}${fingerprint.slice(1)}`,
                })
            ).resolves.toBe(false);
            expect(redis.set).toHaveBeenCalledWith(
                `referral-promotion:${receipt}`,
                entry.value,
                'EX',
                1_800
            );
            entry.expiresAt = Date.now() - 1;
            await expect(source.checkAtSource({ receipt, fingerprint })).resolves.toBe(false);

            const laterReceipt = await ownerApi.referralPromotion.issue(proofInput);
            await expect(
                source.checkAtSource({ receipt: laterReceipt, fingerprint })
            ).resolves.toBe(true);
            cache.redis = previousRedis;
            const referrerIntegrationId = integrations[0]!.id;
            await expect(
                senderApi.integrations.updateIntegration({
                    id: referrerIntegrationId,
                    updates: { contractEventsEnabled: false },
                })
            ).resolves.toBe(true);
            cache.redis = redis;
            await expect(
                source.checkAtSource({ receipt: laterReceipt, fingerprint })
            ).resolves.toBe(false);
            cache.redis = previousRedis;
            await expect(
                senderApi.integrations.updateIntegration({
                    id: referrerIntegrationId,
                    updates: { contractEventsEnabled: true },
                })
            ).resolves.toBe(true);
            cache.redis = redis;
            const resumedReceipt = await ownerApi.referralPromotion.issue(proofInput);
            await expect(
                source.checkAtSource({ receipt: resumedReceipt, fingerprint })
            ).resolves.toBe(true);
            cache.redis = previousRedis;
            await expect(learnerApi.contracts.withdrawConsent({ uri: termsUri })).resolves.toBe(
                true
            );
            cache.redis = redis;
            await expect(
                source.checkAtSource({ receipt: resumedReceipt, fingerprint })
            ).resolves.toBe(false);
        } finally {
            cache.redis = previousRedis;
        }
    }, 60_000);
});
