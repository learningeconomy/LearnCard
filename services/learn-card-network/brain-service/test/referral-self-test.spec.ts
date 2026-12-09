import { afterEach, describe, expect, it, vi } from 'vitest';
import { JWEValidator, VCValidator } from '@learncard/types';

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
    afterEach(() => vi.restoreAllMocks());

    it('acknowledges the exact outcome sync event for each referral recipient', async () => {
        const [owner, learner, sender, recipient] = await Promise.all(
            ['51', '52', '53', '54'].map(seed => getUser(seed.repeat(32)))
        );
        const ownerApi = owner!.clients.fullAuth;
        const learnerApi = learner!.clients.fullAuth;
        const senderApi = sender!.clients.fullAuth;
        const recipientApi = recipient!.clients.fullAuth;

        await Promise.all([
            ownerApi.profile.createProfile({ profileId: profileIds.owner }),
            learnerApi.profile.createProfile({ profileId: profileIds.learner }),
            senderApi.profile.createProfile({ profileId: profileIds.sender }),
            recipientApi.profile.createProfile({ profileId: profileIds.recipient }),
        ]);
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
        vi.spyOn(signing, 'issueCredentialWithSigningAuthority').mockImplementation(
            async (_issuer, unsigned, registered) => {
                expect(registered.relationship.name).toBe(signingAuthority.name);
                const signed = await owner!.learnCard.invoke.issueCredential({
                    ...unsigned,
                    issuer: owner!.learnCard.id.did(),
                });
                return learner!.learnCard.invoke.createDagJwe(signed, [owner!.learnCard.id.did()]);
            }
        );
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
        const { audienceVersion } = await ownerApi.contracts.getConsentFlowContract({
            uri: contractUri,
        });
        const externalReferenceId = 'test-referral-reference';
        const request = await senderApi.contracts.sendContractRequest({
            contractUri,
            targetProfileId: profileIds.learner,
            externalReferenceId,
        });
        expect(request.status).toBe('pending');
        const issue = () =>
            ownerApi.contracts.writeCredentialToContractViaSigningAuthority({
                did: learnerDid,
                contractUri,
                boostUri,
                signingAuthority,
                mode: 'suggest',
            });
        await expect(issue()).rejects.toMatchObject({ code: 'FORBIDDEN' });

        const { termsUri } = await learnerApi.contracts.consentToContract({
            contractUri,
            audienceVersion,
            expectedRequestId: request.requestId,
            terms,
        });
        const outcomeUri = await issue();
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
    }, 30_000);
});
