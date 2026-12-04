import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@services/delivery/delivery.factory', () => ({
    getDeliveryService: () => ({ send: mocks.send }),
}));

import { IntegrationEventTypeValidator } from '@learncard/types';
import { getUser } from './helpers/getClient';
import { normalContract, normalFullTerms } from './helpers/contract';
import { neogma } from '@instance';
import {
    deliverContractRequestInvites,
    expireContractRequestInvites,
} from '@helpers/contract-request-invites.helpers';
import * as requestCap from '@helpers/contract-request-cap.helpers';
import { fanOutIntegrationEvents } from '@helpers/integration-events.helpers';
import * as notifications from '@helpers/notifications.helpers';
import { suspendExpiredConsentFlowTerms } from '@helpers/consentflow-deadline.helpers';
import { getStoredContractRequest } from '@accesslayer/consentflowcontract/read';
import { getContractTermsByUri } from '@accesslayer/consentflowcontract/relationships/read';
import { getIdFromUri } from '@helpers/uri.helpers';

const actor = async (role: string) => {
    const user = await getUser(randomBytes(32).toString('hex'));
    const profileId = `invite-events-${role}-${randomBytes(5).toString('hex')}`;
    await user.clients.fullAuth.profile.createProfile({ profileId });
    return { ...user, profileId };
};
type Actor = Awaited<ReturnType<typeof actor>>;
const randomEmail = (): string => `${randomBytes(6).toString('hex')}@example.com`;

const addEmail = (profileId: string, value: string) =>
    neogma.queryRunner.run(
        `MATCH (p:Profile {profileId: $profileId})
         CREATE (p)-[:HAS_CONTACT_METHOD]->(:ContactMethod {id: $id, type: 'email', value: $value,
             isVerified: true, verifiedAt: $now, isPrimary: false, createdAt: $now})`,
        { profileId, id: randomUUID(), value, now: new Date().toISOString() }
    );

/** Gives the profile an Integration that receives contract events. Returns its ID. */
const subscribe = async (profileId: string): Promise<string> => {
    const integrationId = `int-${randomBytes(6).toString('hex')}`;
    await neogma.queryRunner.run(
        `MATCH (p:Profile {profileId: $profileId})
         CREATE (:Integration {id: $integrationId, contractEventsEnabledAt: '2000-01-01T00:00:00.000Z'})
             -[:CREATED_BY]->(p)`,
        { profileId, integrationId }
    );
    return integrationId;
};

type FeedRecord = {
    type: string;
    eventId: string;
    requestId?: string;
    subjectProfileId?: string;
    externalReferenceId?: string;
    role: string;
};

vi.setConfig({ hookTimeout: 30_000 });

describe('integration events for contract request invites', () => {
    let owner: Actor;
    let recipient: Actor;
    let learner: Actor;
    let contractUri: string;
    let ownerIntegration: string;
    let recipientIntegration: string;

    beforeEach(async () => {
        [owner, recipient, learner] = await Promise.all([
            actor('owner'),
            actor('recipient'),
            actor('learner'),
        ]);
        contractUri = await owner.clients.fullAuth.contracts.createConsentFlowContract({
            name: 'Synthetic referral',
            contract: normalContract,
            recipients: [recipient.profileId],
        });
        [ownerIntegration, recipientIntegration] = await Promise.all([
            subscribe(owner.profileId),
            subscribe(recipient.profileId),
        ]);
        mocks.send.mockReset();
        mocks.send.mockResolvedValue(undefined);
        vi.spyOn(notifications, 'addNotificationToQueue').mockImplementation(async () => undefined);
    });
    afterEach(() => vi.restoreAllMocks());

    /** Sends, then runs the delivery worker pass that attaches or emails the invite. */
    const send = async (targetEmail: string, externalReferenceId = 'synthetic-ref-1') => {
        const result = await recipient.clients.fullAuth.contracts.sendContractRequest({
            contractUri,
            targetEmail,
            externalReferenceId,
        });
        await deliverContractRequestInvites();
        return result;
    };

    /** Feed records of one integration for one request, after the worker has caught up. */
    const feed = async (integrationId: string, requestId: string): Promise<FeedRecord[]> => {
        await fanOutIntegrationEvents({ limit: 50, budgetMs: 20_000 });
        const result = await neogma.queryRunner.run(
            `MATCH (record:IntegrationEvent {integrationId: $integrationId})
             WHERE record.requestId = $requestId
             RETURN properties(record) AS record ORDER BY record.sequence`,
            { integrationId, requestId }
        );
        return result.records.map(row => {
            const { type, eventId, subjectProfileId, externalReferenceId, role } =
                row.get('record');
            return { type, eventId, requestId, subjectProfileId, externalReferenceId, role };
        });
    };

    it('publishes an email referral with a subject only after the learner accepts it', async () => {
        const audienceVersion = (
            await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
        ).audienceVersion;
        const args = { contractUri, terms: normalFullTerms, audienceVersion };
        const consents = learner.clients.fullAuth.contracts;
        const original = await consents.consentToContract(args);
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId, status } = await send(email);
        expect(status).toBe('pending');
        await expect(
            recipient.clients.fullAuth.contracts.getContractRequest({
                contractUri,
                requestId,
            })
        ).resolves.toMatchObject({ status: 'pending', target: { email } });
        await expect(
            consents.getRequestStatusForProfile({
                contractUri,
                targetProfileId: learner.profileId,
            })
        ).resolves.toMatchObject({ requestId, referralOnly: true, status: 'pending' });
        expect(await feed(ownerIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
        ]);

        await expect(
            consents.consentToContract({ ...args, expectedRequestId: 'stale-id' })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        const acceptArgs = { ...args, expectedRequestId: requestId };
        await expect(consents.consentToContract(acceptArgs)).resolves.toEqual(original);
        await expect(consents.consentToContract(acceptArgs)).resolves.toEqual(original);
        expect(await feed(ownerIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
            expect.objectContaining({
                type: 'referral_attached',
                eventId: `${requestId}:attached`,
                subjectProfileId: learner.profileId,
                externalReferenceId: 'synthetic-ref-1',
            }),
        ]);
        const history = await consents.getTermsTransactionHistory({ uri: original.termsUri });
        expect(history.records.map(transaction => transaction.action).sort()).toEqual([
            'consent',
            'referral',
        ]);
        await expect(
            recipient.clients.fullAuth.contracts.getContractRequest({
                contractUri,
                requestId,
            })
        ).resolves.toMatchObject({
            status: 'accepted',
            target: { profile: { profileId: learner.profileId } },
        });
    });

    it('uses the direct allowance for a live update with a pending email invitation', async () => {
        vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
        const consents = learner.clients.fullAuth.contracts;
        await consents.consentToContract({
            contractUri,
            terms: normalFullTerms,
            audienceVersion: (
                await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
            ).audienceVersion,
        });
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const invitation = await send(email);
        await expect(
            consents.getRequestStatusForProfile({ contractUri, targetProfileId: learner.profileId })
        ).resolves.toMatchObject({ ...invitation, referralOnly: true });

        const direct = (externalReferenceId: string) =>
            recipient.clients.fullAuth.contracts.sendContractRequest({
                contractUri,
                targetProfileId: learner.profileId,
                externalReferenceId,
            });
        await expect(direct('direct-referral')).resolves.toMatchObject({ status: 'accepted' });
        await expect(direct('another-direct-referral')).rejects.toMatchObject({
            code: 'TOO_MANY_REQUESTS',
        });
        expect(await feed(ownerIntegration, invitation.requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
        ]);
    });

    it.each([
        { directReference: 'direct-referral', removeSender: false },
        { directReference: 'emailed-referral', removeSender: false },
        { directReference: 'direct-referral', removeSender: true },
    ])(
        'checks the preserved email referral after live update $directReference and sender removal $removeSender',
        async ({ directReference, removeSender }) => {
            vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
            const manager = owner.clients.fullAuth.contracts;
            const sender = recipient.clients.fullAuth.contracts;
            const consents = learner.clients.fullAuth.contracts;
            const consent = {
                contractUri,
                terms: normalFullTerms,
                audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                    .audienceVersion,
            };
            const { termsUri } = await consents.consentToContract(consent);
            const email = randomEmail();
            await addEmail(learner.profileId, email);
            const invite = await send(email, 'emailed-referral');
            const profileInput = { contractUri, targetProfileId: learner.profileId };
            const directInput = { ...profileInput, externalReferenceId: directReference };
            const direct = await manager.sendContractRequest(directInput);
            expect(direct.status).toBe('accepted');
            await expect(manager.sendContractRequest(directInput)).resolves.toEqual(direct);
            await expect(
                manager.getRequestStatusForProfile({ ...profileInput, requestId: invite.requestId })
            ).resolves.toBeNull();
            const inviteInput = { contractUri, requestId: invite.requestId };
            await expect(sender.getContractRequest(inviteInput)).resolves.toMatchObject({
                ...invite,
                target: { email },
            });
            expect(await feed(recipientIntegration, invite.requestId)).toEqual([
                expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
            ]);
            await expect(
                consents.getRequestStatusForProfile({
                    ...profileInput,
                    requestId: invite.requestId,
                })
            ).resolves.toMatchObject({ ...invite, referralOnly: true });
            if (removeSender) {
                await manager.removeContractRecipient({
                    contractUri,
                    recipient: recipient.profileId,
                });
                const { audienceVersion } = await manager.getConsentFlowContract({
                    uri: contractUri,
                });
                await expect(
                    consents.consentToContract({
                        ...consent,
                        audienceVersion,
                        expectedRequestId: invite.requestId,
                    })
                ).rejects.toMatchObject({ code: 'CONFLICT' });
                return;
            }
            await expect(
                consents.consentToContract({ ...consent, expectedRequestId: invite.requestId })
            ).resolves.toEqual({ termsUri });
            await expect(
                consents.consentToContract({ ...consent, expectedRequestId: invite.requestId })
            ).resolves.toEqual({ termsUri });
            await expect(
                manager.getContractRequest({ contractUri, requestId: direct.requestId })
            ).resolves.toMatchObject({
                ...direct,
                target: { profile: { profileId: learner.profileId } },
            });
            expect(await manager.getContractSentRequests({ contractUri })).toContainEqual(
                expect.objectContaining(direct)
            );
            await expect(
                sender.getContractRequest({ contractUri, requestId: direct.requestId })
            ).rejects.toMatchObject({ code: 'NOT_FOUND' });
            await expect(manager.sendContractRequest(directInput)).resolves.toEqual(direct);
            await expect(
                manager.sendContractRequest({ ...directInput, externalReferenceId: 'new-referral' })
            ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
            await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toMatchObject({
                requestId: invite.requestId,
                status: 'accepted',
            });
            expect(await feed(recipientIntegration, invite.requestId)).toEqual([
                expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
                expect.objectContaining({
                    type: 'referral_attached',
                    subjectProfileId: learner.profileId,
                    externalReferenceId: 'emailed-referral',
                }),
            ]);
            const history = await consents.getTermsTransactionHistory({ uri: termsUri });
            expect(history.records.map(record => record.action).sort()).toEqual([
                'consent',
                'referral',
                'referral',
            ]);
        }
    );

    it('returns the same direct referral while the email invite is pending or accepted on the same consent', async () => {
        vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
        const manager = owner.clients.fullAuth.contracts;
        const consents = learner.clients.fullAuth.contracts;
        const sender = recipient.clients.fullAuth.contracts;
        const consent = {
            contractUri,
            terms: normalFullTerms,
            audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                .audienceVersion,
        };
        const { termsUri } = await consents.consentToContract(consent);
        const direct = {
            contractUri,
            targetProfileId: learner.profileId,
            externalReferenceId: 'direct-referral',
            message: 'Original referral',
        };
        const original = await sender.sendContractRequest(direct);
        expect(original.status).toBe('accepted');
        await expect(sender.sendContractRequest(direct)).resolves.toEqual(original);

        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const invite = await manager.sendContractRequest({
            contractUri,
            targetEmail: email,
            externalReferenceId: 'email-referral',
        });
        await deliverContractRequestInvites();
        await expect(
            consents.getRequestStatusForProfile({
                contractUri,
                targetProfileId: learner.profileId,
            })
        ).resolves.toMatchObject({ ...invite, referralOnly: true });

        await expect(sender.sendContractRequest(direct)).resolves.toEqual(original);
        await expect(
            manager.getContractRequest({ contractUri, requestId: invite.requestId })
        ).resolves.toMatchObject({ status: 'pending', target: { email } });
        const history = await consents.getTermsTransactionHistory({ uri: termsUri });
        expect(history.records.filter(record => record.action === 'referral')).toHaveLength(1);
        await expect(
            consents.consentToContract({ ...consent, expectedRequestId: invite.requestId })
        ).resolves.toEqual({ termsUri });
        await expect(sender.sendContractRequest(direct)).resolves.toEqual(original);
        await consents.withdrawConsent({ uri: termsUri });
        await consents.consentToContract(consent);
        await expect(sender.sendContractRequest(direct)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
    });

    it.each(['email acceptance', 'direct update'] as const)(
        'keeps the previous live referral visible until %s',
        async action => {
            const manager = owner.clients.fullAuth.contracts;
            const previousSender = recipient.clients.fullAuth.contracts;
            const consents = learner.clients.fullAuth.contracts;
            const consentInput = {
                contractUri,
                terms: normalFullTerms,
                audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                    .audienceVersion,
            };
            const profileInput = { contractUri, targetProfileId: learner.profileId };
            const email = randomEmail();
            await addEmail(learner.profileId, email);
            const { requestId: previousId } = await send(email);
            const terms = await consents.consentToContract({
                ...consentInput,
                expectedRequestId: previousId,
            });
            const previousInput = { contractUri, requestId: previousId };
            const externalReferenceId = 'new-live-referral';
            const { requestId } = await manager.sendContractRequest({
                contractUri,
                targetEmail: email,
                externalReferenceId,
            });
            const inviteInput = { contractUri, requestId };
            const externalView = (viewer: typeof manager) =>
                Promise.all([
                    viewer.getRequestStatusForProfile(profileInput),
                    viewer.getContractRequest(previousInput),
                    viewer.getContractSentRequests({ contractUri }),
                ]);
            const ownerView = await externalView(manager);
            const senderView = await externalView(previousSender);
            const pendingInvite = await manager.getContractRequest(inviteInput);
            expect(pendingInvite).toMatchObject({ status: 'pending', target: { email } });
            expect(senderView[1]).toMatchObject({
                requestId: previousId,
                status: 'accepted',
                target: { profile: { profileId: learner.profileId } },
            });
            await expect(previousSender.getContractRequest(inviteInput)).rejects.toMatchObject({
                code: 'NOT_FOUND',
            });

            await deliverContractRequestInvites();
            await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toMatchObject({
                referralOnly: true,
                status: 'pending',
                requestId,
            });
            await consents.markContractRequestAsSeen(profileInput);
            await expect(manager.getContractRequest(inviteInput)).resolves.toEqual(pendingInvite);
            await expect(externalView(manager)).resolves.toEqual(ownerView);
            await expect(externalView(previousSender)).resolves.toEqual(senderView);
            await expect(previousSender.getContractRequest(inviteInput)).rejects.toMatchObject({
                code: 'NOT_FOUND',
            });

            let visibleId = requestId;
            if (action === 'email acceptance') {
                await expect(
                    consents.consentToContract({ ...consentInput, expectedRequestId: requestId })
                ).resolves.toEqual(terms);
            } else {
                const direct = await manager.sendContractRequest({
                    ...profileInput,
                    externalReferenceId,
                });
                expect(direct.status).toBe('accepted');
                visibleId = direct.requestId;
                await expect(manager.getContractRequest(inviteInput)).resolves.toEqual(
                    pendingInvite
                );
            }
            await expect(manager.getRequestStatusForProfile(profileInput)).resolves.toMatchObject({
                requestId: visibleId,
                status: 'accepted',
                externalReferenceId,
            });
            await expect(manager.getContractRequest(previousInput)).rejects.toMatchObject({
                code: 'NOT_FOUND',
            });
            await expect(previousSender.getContractSentRequests({ contractUri })).resolves.toEqual(
                []
            );
        }
    );

    it('does not revive consent when a referral-only invitation outlives the connection', async () => {
        const audienceVersion = (
            await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
        ).audienceVersion;
        const args = { contractUri, terms: normalFullTerms, audienceVersion };
        const consents = learner.clients.fullAuth.contracts;
        const original = await consents.consentToContract(args);
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        await consents.withdrawConsent({ uri: original.termsUri });

        const target = { targetProfileId: learner.profileId };
        await expect(
            consents.getRequestStatusForProfile({ contractUri, ...target, requestId })
        ).resolves.toBeNull();
        expect(await consents.getAllContractRequestsForProfile(target)).not.toContainEqual(
            expect.objectContaining({ requestId })
        );
        const sender = recipient.clients.fullAuth.contracts;
        const senderView = await sender.getContractRequest({ contractUri, requestId });
        expect(senderView).toMatchObject({ status: 'pending' });
        expect(senderView.target).toEqual({ email });
        await expect(
            sender.getRequestStatusForProfile({ contractUri, ...target, requestId })
        ).resolves.toBeNull();
        await expect(
            consents.consentToContract({ ...args, expectedRequestId: requestId })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await feed(ownerIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
        ]);
        const history = await consents.getTermsTransactionHistory({ uri: original.termsUri });
        expect(history.records.map(transaction => transaction.action).sort()).toEqual([
            'consent',
            'withdraw',
        ]);
    });

    it('lets a new invitation replace a referral bound to legacy terms after re-consent', async () => {
        const audienceVersion = (
            await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
        ).audienceVersion;
        const args = { contractUri, terms: normalFullTerms, audienceVersion };
        const consents = learner.clients.fullAuth.contracts;
        const original = await consents.consentToContract(args);
        await neogma.queryRunner.run(
            `MATCH (terms:ConsentFlowTerms {id: $termsId}) REMOVE terms.lastConsentTransactionId`,
            { termsId: getIdFromUri(original.termsUri) }
        );
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        const requestInput = { contractUri, targetProfileId: learner.profileId, requestId };
        await expect(consents.getRequestStatusForProfile(requestInput)).resolves.toMatchObject({
            requestId,
            status: 'pending',
            referralOnly: true,
        });

        await consents.withdrawConsent({ uri: original.termsUri });
        await consents.consentToContract(args);
        await expect(consents.getRequestStatusForProfile(requestInput)).resolves.toBeNull();
        await expect(
            consents.consentToContract({ ...args, expectedRequestId: requestId })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await feed(ownerIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
        ]);
        const history = await consents.getTermsTransactionHistory({ uri: original.termsUri });
        expect(history.records.map(transaction => transaction.action).sort()).toEqual([
            'consent',
            'reconsent',
            'withdraw',
        ]);

        // A retry remains email-only and keeps its original ID.
        await expect(send(email)).resolves.toEqual({ requestId, status: 'pending' });
        const replacement = await send(email, 'synthetic-ref-2');
        expect(replacement.requestId).not.toBe(requestId);
        await expect(
            consents.consentToContract({ ...args, expectedRequestId: replacement.requestId })
        ).resolves.toEqual(original);
        expect(await feed(ownerIntegration, replacement.requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
            expect.objectContaining({
                type: 'referral_attached',
                subjectProfileId: learner.profileId,
                externalReferenceId: 'synthetic-ref-2',
            }),
        ]);
    });

    it('accepts request_expired as an integration event type', () => {
        expect(IntegrationEventTypeValidator.safeParse('request_expired').success).toBe(true);
    });

    it.each(['needs_reconsent', 'suspended'] as const)(
        'preserves accepted referrals and blocks new requests while terms are %s',
        async blockedStatus => {
            const manager = owner.clients.fullAuth.contracts;
            const sender = recipient.clients.fullAuth.contracts;
            const consents = learner.clients.fullAuth.contracts;
            const target = { targetProfileId: learner.profileId };
            const directInput = { contractUri, ...target, externalReferenceId: 'new-referral' };
            vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
            const original = await manager.sendContractRequest({ contractUri, ...target });
            const { termsUri } = await consents.consentToContract({
                contractUri,
                terms: normalFullTerms,
                expectedRequestId: original.requestId,
                audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                    .audienceVersion,
            });
            const deadline = new Date(Date.now() + 60 * 60 * 1000).toISOString();
            await manager.updateConsentFlowContract({
                uri: contractUri,
                changes: { name: 'Updated partner services' },
                reason: 'Review the new request identity.',
                reconsentDeadline: deadline,
            });
            if (blockedStatus === 'suspended') {
                await suspendExpiredConsentFlowTerms(deadline);
                await neogma.queryRunner.run(
                    'MATCH (t:ConsentFlowTerms {id: $id}) SET t.expiresAt = $past',
                    { id: getIdFromUri(termsUri), past: '2000-01-01T00:00:00.000Z' }
                );
            }
            expect((await getContractTermsByUri(termsUri))!.terms).toMatchObject({
                status: blockedStatus,
                referral: { requestId: original.requestId },
            });

            await expect(sender.sendContractRequest(directInput)).rejects.toMatchObject({
                code: 'CONFLICT',
            });
            const email = randomEmail();
            await addEmail(learner.profileId, email);
            const invitation = await send(email);
            const emailView = await sender.getContractRequest({
                contractUri,
                requestId: invitation.requestId,
            });
            expect(emailView).toMatchObject({ status: 'pending' });
            expect(emailView.target).toEqual({ email });
            expect(await consents.getAllContractRequestsForProfile(target)).toEqual([
                expect.objectContaining({ requestId: original.requestId, status: 'accepted' }),
            ]);
            await expect(
                manager.getContractRequest({ contractUri, requestId: original.requestId })
            ).resolves.toMatchObject({ status: 'accepted' });
            expect(await feed(recipientIntegration, invitation.requestId)).toEqual([
                expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
            ]);

            await consents.withdrawConsent({ uri: termsUri });
            await expect(sender.sendContractRequest(directInput)).resolves.toMatchObject({
                status: 'pending',
            });
        }
    );

    it('sends the same request_sent record whether or not the email has an account', async () => {
        const unknown = await send(randomEmail());
        const knownEmail = randomEmail();
        await addEmail(learner.profileId, knownEmail);
        const known = await send(knownEmail);

        for (const { requestId } of [unknown, known]) {
            expect(await feed(ownerIntegration, requestId)).toEqual([
                {
                    type: 'request_sent',
                    eventId: `${requestId}:invited`,
                    requestId,
                    subjectProfileId: undefined,
                    externalReferenceId: 'synthetic-ref-1',
                    role: 'owner',
                },
            ]);
            expect(await feed(recipientIntegration, requestId)).toEqual([
                expect.objectContaining({
                    type: 'request_sent',
                    eventId: `${requestId}:invited`,
                    subjectProfileId: undefined,
                    role: 'recipient',
                }),
            ]);
        }
    });

    it('hides the subject when the target of an email-addressed request denies it', async () => {
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        await learner.clients.fullAuth.contracts.denyContractRequest({ contractUri });

        const records = await feed(ownerIntegration, requestId);
        expect(records.map(record => record.type)).toEqual(['request_sent', 'request_denied']);
        expect(records.every(record => record.subjectProfileId === undefined)).toBe(true);
    });

    it('reveals the subject once an email-addressed request is accepted', async () => {
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        await learner.clients.fullAuth.contracts.consentToContract({
            contractUri,
            terms: normalFullTerms,
            expectedRequestId: requestId,
            audienceVersion: (
                await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
            ).audienceVersion,
        });

        const accepted = (await feed(ownerIntegration, requestId)).find(
            record => record.type === 'request_accepted'
        );
        expect(accepted).toMatchObject({ subjectProfileId: learner.profileId });
    });

    it.each(['first consent', 'renewal'] as const)(
        'keeps the email referral private during independent %s',
        async action => {
            vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
            const consents = learner.clients.fullAuth.contracts;
            const manager = owner.clients.fullAuth.contracts;
            const sender = recipient.clients.fullAuth.contracts;
            const consent = {
                contractUri,
                terms: normalFullTerms,
                audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                    .audienceVersion,
            };
            if (action === 'renewal') {
                const { termsUri } = await consents.consentToContract(consent);
                await consents.withdrawConsent({ uri: termsUri });
            }
            const email = randomEmail();
            await addEmail(learner.profileId, email);
            const invite = await send(email);
            const profileInput = { contractUri, targetProfileId: learner.profileId };
            await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toMatchObject(
                invite
            );

            const { termsUri } = await consents.consentToContract(consent);
            const inviteView = await sender.getContractRequest({
                contractUri,
                requestId: invite.requestId,
            });
            expect(inviteView).toMatchObject({ status: 'pending', target: { email } });
            expect(inviteView.target).not.toHaveProperty('profile');
            for (const integration of [ownerIntegration, recipientIntegration]) {
                expect(await feed(integration, invite.requestId)).toEqual([
                    expect.objectContaining({ type: 'request_sent', subjectProfileId: undefined }),
                ]);
            }
            const visible = await manager.getRequestStatusForProfile(profileInput);
            if (action === 'renewal') expect(visible).toBeNull();
            else expect(visible).toMatchObject({ status: 'accepted' });
            await expect(send(email)).resolves.toEqual(invite);
            await expect(
                consents.consentToContract({ ...consent, expectedRequestId: invite.requestId })
            ).rejects.toMatchObject({ code: 'CONFLICT' });

            await consents.withdrawConsent({ uri: termsUri });
            await sender.sendContractRequest({
                contractUri,
                targetEmail: email,
                externalReferenceId: 'new-email-invite',
            });
            await deliverContractRequestInvites();
            await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toBeNull();
            await expect(sender.sendContractRequest(profileInput)).resolves.toMatchObject({
                status: 'pending',
            });
        }
    );

    it('hides the subject when the sender cancels an attached email-addressed request', async () => {
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        await recipient.clients.fullAuth.contracts.cancelContractRequest({
            contractUri,
            requestId,
        });

        const records = await feed(ownerIntegration, requestId);
        expect(records.map(record => record.type)).toEqual(['request_sent', 'request_cancelled']);
        expect(records[1]).toMatchObject({
            eventId: `${requestId}:cancelled`,
            subjectProfileId: undefined,
        });
    });

    it('sends request_cancelled once for an unattached invite', async () => {
        const { requestId } = await send(randomEmail());
        await recipient.clients.fullAuth.contracts.cancelContractRequest({
            contractUri,
            requestId,
        });
        await recipient.clients.fullAuth.contracts.cancelContractRequest({
            contractUri,
            requestId,
        });

        expect(await feed(ownerIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent' }),
            expect.objectContaining({
                type: 'request_cancelled',
                eventId: `${requestId}:cancelled`,
                subjectProfileId: undefined,
            }),
        ]);
    });

    it('sends request_expired once when the maintenance job expires an invite', async () => {
        const { requestId } = await send(randomEmail());
        await neogma.queryRunner.run(
            `MATCH (i:ContractRequestInvite {id: $requestId}) SET i.expiresAt = $past`,
            { requestId, past: '2000-01-01T00:00:00.000Z' }
        );
        await expireContractRequestInvites();
        await expireContractRequestInvites();

        expect(await feed(recipientIntegration, requestId)).toEqual([
            expect.objectContaining({ type: 'request_sent' }),
            expect.objectContaining({
                type: 'request_expired',
                eventId: `${requestId}:expired`,
                subjectProfileId: undefined,
                externalReferenceId: 'synthetic-ref-1',
                role: 'recipient',
            }),
        ]);
    });

    /** Moves the invite (and its attached request, if any) past its expiry. */
    const age = (requestId: string) =>
        neogma.queryRunner.run(
            `MATCH (c:ConsentFlowContract)-[:HAS_REQUEST_INVITE]->(i:ContractRequestInvite {id: $requestId})
             SET i.expiresAt = $past
             WITH c, i
             OPTIONAL MATCH (c)-[r:REQUESTED_FOR|PENDING_EMAIL_REQUEST]->(:Profile) WHERE r.requestId = i.id
             FOREACH (_ IN CASE WHEN r IS NULL THEN [] ELSE [1] END | SET r.expiresAt = $past)`,
            { requestId, past: '2000-01-01T00:00:00.000Z' }
        );
    const outcome = (promise: Promise<unknown>) =>
        promise.then(
            () => 'ok',
            (error: { message?: string }) => error.message
        );

    it('expires an attached and an unattached request the same way', async () => {
        const knownEmail = randomEmail();
        await addEmail(learner.profileId, knownEmail);
        const known = await send(knownEmail);
        const unknown = await send(randomEmail());
        await Promise.all([age(known.requestId), age(unknown.requestId)]);

        for (const { requestId } of [known, unknown]) {
            expect(
                await recipient.clients.fullAuth.contracts.getContractRequest({
                    contractUri,
                    requestId,
                })
            ).toMatchObject({ status: 'expired' });
        }
        await expireContractRequestInvites();
        await expireContractRequestInvites();

        for (const { requestId } of [known, unknown]) {
            expect(
                await recipient.clients.fullAuth.contracts.getContractRequest({
                    contractUri,
                    requestId,
                })
            ).toMatchObject({ status: 'expired' });
            expect(
                (await feed(ownerIntegration, requestId)).map(record => [
                    record.type,
                    record.eventId,
                    record.subjectProfileId,
                ])
            ).toEqual([
                ['request_sent', `${requestId}:invited`, undefined],
                ['request_expired', `${requestId}:expired`, undefined],
            ]);
        }
        const sent = await recipient.clients.fullAuth.contracts.getContractSentRequests({
            contractUri,
        });
        expect(sent.map(row => row.status)).toEqual(['expired', 'expired']);
        expect(
            await learner.clients.fullAuth.contracts.getAllContractRequestsForProfile({
                targetProfileId: learner.profileId,
            })
        ).toEqual([]);
    });

    it('refuses to cancel an overdue request the same way whether or not it attached', async () => {
        const knownEmail = randomEmail();
        await addEmail(learner.profileId, knownEmail);
        const known = await send(knownEmail);
        const unknown = await send(randomEmail());
        await Promise.all([age(known.requestId), age(unknown.requestId)]);

        const cancel = (requestId: string) =>
            outcome(
                recipient.clients.fullAuth.contracts.cancelContractRequest({
                    contractUri,
                    requestId,
                })
            );
        expect(await cancel(known.requestId)).toBe(await cancel(unknown.requestId));
        expect(await cancel(unknown.requestId)).toBe(
            'Request already decided or permission changed'
        );
    });

    it('rejects an overdue invitation ID while allowing an independent consent', async () => {
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const { requestId } = await send(email);
        await age(requestId);
        const consent = {
            contractUri,
            terms: normalFullTerms,
            audienceVersion: (
                await owner.clients.fullAuth.contracts.getConsentFlowContract({ uri: contractUri })
            ).audienceVersion,
        };
        const consents = learner.clients.fullAuth.contracts;
        await expect(
            consents.consentToContract({ ...consent, expectedRequestId: requestId })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await consents.consentToContract(consent);

        expect((await feed(ownerIntegration, requestId)).map(record => record.type)).not.toContain(
            'request_accepted'
        );
        expect(
            await recipient.clients.fullAuth.contracts.getContractRequest({
                contractUri,
                requestId,
            })
        ).toMatchObject({ status: 'expired' });
    });

    it('notifies no profile when the sender cancels, whether or not the request attached', async () => {
        const knownEmail = randomEmail();
        await addEmail(learner.profileId, knownEmail);
        const known = await send(knownEmail);
        const unknown = await send(randomEmail());
        for (const { requestId } of [known, unknown])
            await recipient.clients.fullAuth.contracts.cancelContractRequest({
                contractUri,
                requestId,
            });

        const deliveries = await neogma.queryRunner.run(
            `MATCH (e:ConsentFlowEvent)-[:HAS_DELIVERY]->(d:ConsentFlowEventDelivery)
             WHERE e.id IN $eventIds
             RETURN count(d) AS count`,
            { eventIds: [known, unknown].map(({ requestId }) => `${requestId}:cancelled`) }
        );
        expect(deliveries.records[0]?.get('count').toNumber()).toBe(0);
    });

    it("replaces the sender's own email request when it sends to that profile, like a miss", async () => {
        const knownEmail = randomEmail();
        await addEmail(learner.profileId, knownEmail);
        const hit = await send(knownEmail);
        const other = await actor('other');
        const miss = await send(randomEmail());

        const profileSend = (target: Actor) =>
            recipient.clients.fullAuth.contracts.sendContractRequest({
                contractUri,
                targetProfileId: target.profileId,
                externalReferenceId: 'synthetic-ref-2',
            });
        const onHit = await profileSend(learner);
        const onMiss = await profileSend(other);
        expect(onHit).toEqual({ requestId: expect.any(String), status: 'pending' });
        expect(onHit.requestId).not.toBe(hit.requestId);
        expect(onMiss).toEqual({ requestId: expect.any(String), status: 'pending' });

        const read = (requestId: string) =>
            recipient.clients.fullAuth.contracts.getContractRequest({ contractUri, requestId });
        const shape = (request: Awaited<ReturnType<typeof read>>) => ({
            status: request.status,
            hasEmail: 'email' in request.target,
            hasProfile: 'profile' in request.target,
        });
        expect(shape(await read(hit.requestId))).toEqual(shape(await read(miss.requestId)));
        expect(shape(await read(hit.requestId))).toEqual({
            status: 'pending',
            hasEmail: true,
            hasProfile: false,
        });
        expect(await read(onHit.requestId)).toMatchObject({
            status: 'pending',
            target: { profile: { profileId: learner.profileId } },
        });

        await Promise.all([age(hit.requestId), age(miss.requestId)]);
        await expireContractRequestInvites();
        expect(shape(await read(hit.requestId))).toEqual(shape(await read(miss.requestId)));
        expect((await read(onHit.requestId)).status).toBe('pending');
        for (const { requestId } of [hit, miss])
            expect((await feed(ownerIntegration, requestId)).map(record => record.type)).toEqual([
                'request_sent',
                'request_expired',
            ]);
    });

    it.each([
        'accept email',
        'deny direct then accept email',
        'cancel direct then accept email',
        'deny email',
        'cancel email',
        'expire email',
        'accept direct',
    ] as const)('preserves overlapping request history when the outcome is %s', async decision => {
        const manager = owner.clients.fullAuth.contracts;
        const sender = recipient.clients.fullAuth.contracts;
        const consents = learner.clients.fullAuth.contracts;
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const invitation = await send(email);
        const inviteInput = { contractUri, requestId: invitation.requestId };
        const original = await sender.getContractRequest(inviteInput);
        const profileInput = { contractUri, targetProfileId: learner.profileId };
        vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
        const direct = await manager.sendContractRequest(profileInput);
        expect(direct.status).toBe('pending');
        await expect(manager.sendContractRequest(profileInput)).resolves.toEqual(direct);
        await expect(sender.getContractRequest(inviteInput)).resolves.toEqual(original);
        await expect(
            manager.getRequestStatusForProfile({ ...profileInput, ...inviteInput })
        ).resolves.toBeNull();
        const inbox = await consents.getAllContractRequestsForProfile({
            targetProfileId: learner.profileId,
        });
        expect(inbox.map(request => request.requestId)).toEqual(
            expect.arrayContaining([invitation.requestId, direct.requestId])
        );
        await expect(
            consents.markContractRequestAsSeen({ ...profileInput, ...inviteInput })
        ).resolves.toBe(true);
        await expect(
            consents.getRequestStatusForProfile({ ...profileInput, ...inviteInput })
        ).resolves.toMatchObject({ ...invitation, readStatus: 'seen' });
        await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toMatchObject({
            ...direct,
            readStatus: 'unseen',
        });
        await expect(send(email)).resolves.toEqual(invitation);

        if (decision.endsWith('accept email') || decision === 'accept direct') {
            const directInput = { contractUri, requestId: direct.requestId };
            const directDenied = decision === 'deny direct then accept email';
            const directCancelled = decision === 'cancel direct then accept email';
            if (directDenied) await consents.denyContractRequest(directInput);
            if (directCancelled) await manager.cancelContractRequest(directInput);
            const priorEvents = await feed(ownerIntegration, direct.requestId);
            await consents.consentToContract({
                contractUri,
                terms: normalFullTerms,
                expectedRequestId:
                    decision === 'accept direct' ? direct.requestId : invitation.requestId,
                audienceVersion: (await manager.getConsentFlowContract({ uri: contractUri }))
                    .audienceVersion,
            });
            if (decision === 'accept direct') {
                await expect(sender.getContractRequest(inviteInput)).resolves.toEqual(original);
                await expect(
                    consents.getRequestStatusForProfile({ ...profileInput, ...inviteInput })
                ).resolves.toBeNull();
                await expect(send(email)).resolves.toEqual(invitation);
                expect(await feed(recipientIntegration, invitation.requestId)).toEqual([
                    expect.objectContaining({
                        type: 'request_sent',
                        subjectProfileId: undefined,
                    }),
                ]);
                return;
            }
            const records = await feed(recipientIntegration, invitation.requestId);
            expect(records.find(record => record.type === 'request_accepted')).toMatchObject({
                subjectProfileId: learner.profileId,
            });
            await expect(sender.getContractRequest(inviteInput)).resolves.toMatchObject({
                status: 'accepted',
                target: { profile: { profileId: learner.profileId } },
            });
            const status = directDenied ? 'denied' : 'cancelled';
            await expect(manager.getContractRequest(directInput)).resolves.toMatchObject({
                requestId: direct.requestId,
                status,
                target: { profile: { profileId: learner.profileId } },
            });
            expect(await manager.getContractSentRequests({ contractUri })).toContainEqual(
                expect.objectContaining({ requestId: direct.requestId, status })
            );
            await expect(sender.getContractRequest(directInput)).rejects.toMatchObject({
                code: 'NOT_FOUND',
            });
            const closingEvents = await feed(ownerIntegration, direct.requestId);
            expect(closingEvents.map(record => [record.eventId, record.type])).toEqual([
                [direct.requestId, 'request_sent'],
                [direct.requestId + ':' + status, 'request_' + status],
            ]);
            if (directDenied || directCancelled) expect(closingEvents).toEqual(priorEvents);
            if (directDenied) {
                await expect(manager.cancelContractRequest(directInput)).rejects.toMatchObject({
                    code: 'CONFLICT',
                });
            } else {
                await expect(manager.cancelContractRequest(directInput)).resolves.toBe(true);
            }
            expect(await feed(ownerIntegration, direct.requestId)).toEqual(closingEvents);
            return;
        }
        let status: string;
        if (decision === 'deny email') {
            await consents.denyContractRequest(inviteInput);
            status = 'denied';
        } else if (decision === 'cancel email') {
            await sender.cancelContractRequest(inviteInput);
            status = 'cancelled';
        } else {
            await age(invitation.requestId);
            await expireContractRequestInvites();
            status = 'expired';
        }
        await expect(sender.getContractRequest(inviteInput)).resolves.toMatchObject({
            status,
            target: { email },
        });
        expect((await feed(recipientIntegration, invitation.requestId)).at(-1)).toMatchObject({
            type: `request_${status}`,
            subjectProfileId: undefined,
        });
        await expect(manager.getRequestStatusForProfile(profileInput)).resolves.toMatchObject(
            direct
        );
    });

    it('lets legacy AI requests proceed while keeping an existing email invite actionable', async () => {
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const invitation = await send(email);
        const profileInput = { contractUri, targetProfileId: learner.profileId };
        await expect(
            owner.clients.fullAuth.contracts.sendAiInsightsContractRequest({
                ...profileInput,
                shareLink: 'synthetic-share-link',
            })
        ).resolves.toBe(true);
        await expect(
            learner.clients.fullAuth.contracts.getRequestStatusForProfile({
                ...profileInput,
                requestId: invitation.requestId,
            })
        ).resolves.toMatchObject(invitation);
    });

    it('retains both referral allowances when a legacy request built on cap history is removed', async () => {
        vi.spyOn(requestCap, 'getContractRequestCap').mockReturnValue(1);
        const manager = owner.clients.fullAuth.contracts;
        const sender = recipient.clients.fullAuth.contracts;
        const consents = learner.clients.fullAuth.contracts;
        const targetProfileId = learner.profileId;
        const profileInput = { contractUri, targetProfileId };
        const direct = await sender.sendContractRequest(profileInput);
        await consents.denyContractRequest({ contractUri, requestId: direct.requestId });

        const email = randomEmail();
        await addEmail(targetProfileId, email);
        const invite = await send(email);
        await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toMatchObject(
            invite
        );
        await consents.denyContractRequest({ contractUri, requestId: invite.requestId });

        // Use the real send timestamps to seed the history-only shape that legacy send can reuse.
        const contractId = getIdFromUri(contractUri);
        const history = await neogma.queryRunner.run(
            `MATCH (:ConsentFlowContract {id:$contractId})-[request:REQUESTED_FOR]->(:Profile {profileId:$targetProfileId})
             SET request = request{.profileRequestTimes, .emailRequestTimes, requestHistoryOnly:true}
             RETURN request.profileRequestTimes AS direct, request.emailRequestTimes AS email`,
            { contractId, targetProfileId }
        );
        expect(history.records[0]?.get('direct')).toHaveLength(1);
        expect(history.records[0]?.get('email')).toHaveLength(1);
        await expect(manager.getRequestStatusForProfile(profileInput)).resolves.toBeNull();
        await expect(
            manager.sendAiInsightsContractRequest({ ...profileInput, shareLink: 'synthetic-link' })
        ).resolves.toBe(true);
        const legacy = await consents.getRequestStatusForProfile(profileInput);
        expect(legacy).toMatchObject({ status: 'pending' });
        expect(legacy?.requestId).toBeUndefined();
        await expect(consents.cancelContractRequest(profileInput)).resolves.toBe(true);
        await expect(consents.getRequestStatusForProfile(profileInput)).resolves.toBeNull();

        await expect(
            sender.sendContractRequest({ ...profileInput, externalReferenceId: 'new-direct' })
        ).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' });
        const cappedEmail = await sender.sendContractRequest({
            contractUri,
            targetEmail: email,
            externalReferenceId: 'new-email',
        });
        await deliverContractRequestInvites();
        expect(cappedEmail.status).toBe('pending');
        expect(cappedEmail.requestId).not.toBe(invite.requestId);
        expect(await consents.getAllContractRequestsForProfile({ targetProfileId })).toEqual([]);
        const cappedEmailView = await sender.getContractRequest({
            contractUri,
            requestId: cappedEmail.requestId,
        });
        expect(cappedEmailView.target).toEqual({ email });
    });

    it('selects current, previous and parked requests according to the viewer and read mode', async () => {
        const directSender = await actor('direct-sender');
        const outsider = await actor('outsider');
        const targetProfileId = learner.profileId;
        const contractId = getIdFromUri(contractUri);
        const profileInput = { contractUri, targetProfileId };
        const manager = owner.clients.fullAuth.contracts;
        const consents = learner.clients.fullAuth.contracts;
        const status = (viewer: Actor, requestId?: string) =>
            viewer.clients.fullAuth.contracts.getRequestStatusForProfile({
                ...profileInput,
                requestId,
            });
        const stored = (requestId?: string) =>
            getStoredContractRequest(contractId, targetProfileId, { mode: 'internal', requestId });
        const visible = (viewer: Actor, requestId?: string) =>
            getStoredContractRequest(contractId, targetProfileId, {
                mode: 'public',
                viewerProfileId: viewer.profileId,
                requestId,
            });

        await manager.addContractRecipient({ contractUri, recipient: directSender.profileId });
        const past =
            await directSender.clients.fullAuth.contracts.sendContractRequest(profileInput);
        await consents.denyContractRequest({ contractUri, requestId: past.requestId });
        const previous = { ...past, status: 'denied' };
        const email = randomEmail();
        await addEmail(learner.profileId, email);
        const invite = await send(email);

        await expect(stored()).resolves.toMatchObject(invite);
        await expect(stored(past.requestId)).resolves.toMatchObject(previous);
        await expect(status(learner)).resolves.toMatchObject(invite);
        await expect(status(learner, past.requestId)).resolves.toMatchObject(previous);
        await expect(status(owner, past.requestId)).resolves.toMatchObject(previous);
        await expect(status(directSender)).resolves.toMatchObject(previous);
        await expect(status(recipient)).resolves.toBeNull();
        await expect(status(owner, invite.requestId)).resolves.toBeNull();
        await expect(visible(owner)).resolves.toMatchObject(previous);
        await expect(visible(owner, invite.requestId)).resolves.toBeNull();
        await expect(status(outsider, invite.requestId)).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });

        const current = await manager.sendContractRequest(profileInput);
        await expect(stored()).resolves.toMatchObject(current);
        await expect(stored(invite.requestId)).resolves.toMatchObject(invite);
        await expect(status(learner, invite.requestId)).resolves.toMatchObject(invite);
        await expect(visible(learner, invite.requestId)).resolves.toMatchObject(invite);
        await expect(status(owner)).resolves.toMatchObject(current);
        await expect(status(owner, invite.requestId)).resolves.toBeNull();
        await expect(visible(owner, invite.requestId)).resolves.toBeNull();
        await expect(status(recipient, invite.requestId)).resolves.toBeNull();
        const senderView = await recipient.clients.fullAuth.contracts.getContractRequest({
            contractUri,
            requestId: invite.requestId,
        });
        expect(senderView).toMatchObject(invite);
        expect(senderView.target).toEqual({ email });
    });
});
