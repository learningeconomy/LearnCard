import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildReferralConsentContract, type DirectReferralProgram } from '@learncard/types';

import {
    advanceReferralSelfTest,
    listReferralSelfTestTemplates,
    startReferralSelfTest,
    type ReferralSelfTestContext,
} from './referralSelfTest';

const domain = 'staging.network.learncard.com';
const did = (profileId: string) => `did:web:${domain}:users:${profileId}`;
const uri = (type: string, id: string) => `lc:network:${domain}/trpc:${type}:${id}`;

const contractUri = uri('contract', 'staged-referral');
const templateUri = uri('boost', 'test-outcome');
const outcomeUri = uri('credential', 'signed-outcome');
const termsUri = uri('terms', 'learner-consent');
const sharedUri = 'lc:cloud:staging.cloud.learncard.com/trpc:credential:test-outcome';
const reference = 'referral-self-test-fixture';
const versions = { contractVersion: 2, audienceVersion: 3 };

const outcome = {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    type: ['VerifiableCredential'],
    issuer: did('partner'),
    credentialSubject: { id: did('learner') },
    issuanceDate: '2026-12-03T10:00:00.000Z',
    proof: {
        type: 'Ed25519Signature2018',
        created: '2026-12-03T10:00:00.000Z',
        proofPurpose: 'assertionMethod',
        verificationMethod: `${did('partner')}#signer`,
        jws: 'illustrative-proof',
    },
};

const page = <T>(records: T[]) => ({ records, hasMore: false });

const fixture = ({ readable = true, webhook = true } = {}) => {
    const program: DirectReferralProgram = {
        name: 'Staging referral',
        partner: 'partner',
        referrers: ['referrer-one', 'referrer-two'],
        outcomes: { issuer: 'partner', category: 'Achievement' },
        delivery: {
            readable,
            ...(webhook && { webhookEnv: 'REFERRAL_WEBHOOK_URL' }),
        },
    };
    const compiledContract = buildReferralConsentContract(program, {});
    const reviewedContract = {
        owner: { profileId: 'partner', did: did('partner') },
        referralProgram: program.name,
        contract: compiledContract,
        uri: contractUri,
        status: 'active',
        version: versions.contractVersion,
        audienceVersion: versions.audienceVersion,
        recipients: program.referrers.map(profileId => ({ profileId, did: did(profileId) })),
        readableDeliveryRecipients: program.referrers.map(profileId => ({
            profileId,
            enabled: true,
            disclosureVersion: '2',
        })),
    };
    const input = {
        program,
        contractUri,
        compiledContract,
        reviewedContract: reviewedContract as NonNullable<
            Parameters<typeof startReferralSelfTest>[1]['reviewedContract']
        >,
    };
    const issue = vi.fn().mockResolvedValue(outcomeUri);
    const boost = {
        uri: templateUri,
        status: 'LIVE',
        category: 'Achievement',
        name: 'Test outcome',
    };
    const owner = {
        id: { did: () => did('partner') },
        invoke: {
            getContract: vi.fn().mockResolvedValue(reviewedContract),
            reconcileReferralAudience: vi.fn().mockResolvedValue({ changed: false, writers: [] }),
            getBoost: vi.fn().mockResolvedValue(boost),
            getPaginatedBoosts: vi.fn().mockResolvedValue(page([boost])),
            getRegisteredSigningAuthorities: vi.fn().mockResolvedValue([
                {
                    signingAuthority: { endpoint: 'https://staging.signer.example.org' },
                    relationship: { name: 'outcomes', did: 'did:key:signer', isPrimary: true },
                },
            ]),
            getConsentStatus: vi.fn().mockResolvedValue({
                status: 'not_consented',
                currentVersion: versions.contractVersion,
            }),
            getContractRequest: vi.fn().mockResolvedValue({
                requestId: 'request-id',
                externalReferenceId: reference,
                target: { profile: { profileId: 'learner' } },
                status: 'pending',
            }),
            getLCNClient: () => ({
                contracts: { writeCredentialToContractViaSigningAuthority: { mutate: issue } },
            }),
        },
    };
    const learner = {
        id: { did: () => did('learner') },
        read: { get: vi.fn().mockResolvedValue(outcome) },
        invoke: {
            getProfile: vi.fn().mockResolvedValue({ profileId: 'learner', type: 'person' }),
            getManagedServiceProfiles: vi.fn(({ id }) =>
                Promise.resolve(page([{ profileId: id, did: did(id), type: 'organization' }]))
            ),
            getConsentedContracts: vi.fn().mockResolvedValue(
                page([
                    {
                        contract: { uri: contractUri },
                        referral: {
                            requestId: 'request-id',
                            requestedBy: 'referrer-one',
                            externalReferenceId: reference,
                        },
                        terms: { write: { credentials: { categories: { Achievement: true } } } },
                        status: 'live',
                        consentedVersion: versions.contractVersion,
                        uri: termsUri,
                    },
                ])
            ),
            getConsentFlowTransactions: vi.fn().mockResolvedValue(
                page([
                    {
                        id: 'outcome-sync-event',
                        terms: {
                            read: {
                                credentials: {
                                    categories: { Achievement: { shared: [sharedUri] } },
                                },
                            },
                        },
                    },
                ])
            ),
            consentToContract: vi.fn(),
            withdrawConsent: vi.fn(),
        },
    };
    const makeRecipient = (profileId: string) => ({
        id: { did: () => did(profileId) },
        read: { get: vi.fn().mockResolvedValue(outcome) },
        invoke: {
            getContractRequest: owner.invoke.getContractRequest,
            sendContractRequest: vi
                .fn()
                .mockResolvedValue({ requestId: 'request-id', status: 'pending' }),
            getReadableDeliveryData: vi.fn().mockResolvedValue(
                page([
                    {
                        uri: sharedUri,
                        category: 'Achievement',
                        status: 'readable',
                        fullCredential: outcome,
                    },
                ])
            ),
            getConsentFlowDataForDid: vi.fn().mockResolvedValue(
                page([
                    {
                        termsUri,
                        contractUri,
                        status: 'live',
                        credentials: [{ uri: sharedUri, category: 'Achievement' }],
                    },
                ])
            ),
            getIntegrations: vi.fn().mockResolvedValue(
                page([
                    {
                        id: profileId,
                        name: `Referral: ${program.name}`,
                    },
                ])
            ),
            getIntegrationWebhook: vi.fn().mockResolvedValue({
                webhookUrl: `https://${profileId}.example.org/receiver`,
                state: 'active',
                hasSecret: true,
                secretVersion: 1,
                contractEventsEnabledAt: '2026-12-03T00:00:00Z',
                lastSuccessAt: '2026-12-03T01:00:00Z',
            }),
        },
    });
    const first = makeRecipient('referrer-one');
    const second = makeRecipient('referrer-two');
    const initWallet = vi.fn(async (_seed, which?: string | true) => {
        if (which === true) return learner;
        if (which === did('referrer-one')) return first;
        if (which === did('referrer-two')) return second;
        return owner;
    });
    const getWebhookDelivery = vi.fn<ReferralSelfTestContext['getWebhookDelivery']>(
        async (_wallet, integrationId, eventId) => ({
            type: 'credentials_synced',
            deliveryKey: `${eventId}:${integrationId}`,
            requestId: 'request-id',
            state: 'delivered',
            contractUri,
            termsUri,
        })
    );
    const ctx: ReferralSelfTestContext = {
        initWallet: initWallet as unknown as ReferralSelfTestContext['initWallet'],
        assertCurrent: vi.fn(),
        getWebhookDelivery,
    };
    const acceptThroughLearnerApp = () => {
        owner.invoke.getContractRequest.mockResolvedValue({
            requestId: 'request-id',
            externalReferenceId: reference,
            target: { profile: { profileId: 'learner' } },
            status: 'accepted',
        });
        owner.invoke.getConsentStatus.mockResolvedValue({
            status: 'live',
            needsReconsent: false,
            currentVersion: versions.contractVersion,
            consentedVersion: versions.contractVersion,
        });
    };
    return {
        ctx,
        input,
        owner,
        reviewedContract,
        learner,
        initWallet,
        first,
        second,
        issue,
        getWebhookDelivery,
        acceptThroughLearnerApp,
    };
};

describe('staged referral self-test', () => {
    beforeEach(() => vi.stubGlobal('crypto', webcrypto));
    afterEach(() => vi.unstubAllGlobals());

    it('waits for learner consent, then sends a genuine signed suggestion and verifies every matching webhook', async () => {
        const f = fixture();
        const saveBeforeIssuing = vi.fn();
        expect(await listReferralSelfTestTemplates(f.ctx, f.input)).toEqual([
            { uri: templateUri, name: 'Test outcome' },
        ]);
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        expect(invited.phase).toBe('awaiting-consent');
        expect(f.first.invoke.sendContractRequest).toHaveBeenCalledWith({
            contractUri,
            targetProfileId: 'learner',
            externalReferenceId: reference,
        });
        expect(await advanceReferralSelfTest(f.ctx, f.input, invited, saveBeforeIssuing)).toEqual(
            invited
        );
        expect(f.issue).not.toHaveBeenCalled();

        f.acceptThroughLearnerApp();
        const issued = await advanceReferralSelfTest(f.ctx, f.input, invited, saveBeforeIssuing);
        expect(saveBeforeIssuing).toHaveBeenCalledWith(
            expect.objectContaining({ phase: 'outcome-unconfirmed' })
        );
        expect(f.issue).toHaveBeenCalledExactlyOnceWith({
            contractUri,
            did: did('learner'),
            boostUri: templateUri,
            mode: 'suggest',
            signingAuthority: { name: 'outcomes', endpoint: 'https://staging.signer.example.org' },
            referralSelfTest: { requestId: 'request-id', termsUri, ...versions },
        });
        expect(issued).toMatchObject({ phase: 'awaiting-outcome-share', outcomeUri });
        expect(f.learner.invoke.consentToContract).not.toHaveBeenCalled();
        expect(f.learner.invoke.withdrawConsent).not.toHaveBeenCalled();

        f.second.invoke.getReadableDeliveryData.mockResolvedValueOnce(
            page([
                {
                    uri: sharedUri,
                    category: 'Achievement',
                    status: 'readable',
                    fullCredential: {
                        ...outcome,
                        proof: { ...outcome.proof, jws: 'unrelated-outcome' },
                    },
                },
            ])
        );
        expect((await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn())).phase).toBe(
            'awaiting-outcome-share'
        );

        f.getWebhookDelivery.mockImplementationOnce(async () => null);
        expect((await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn())).phase).toBe(
            'awaiting-webhook'
        );
        const done = await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn());
        expect(done).toMatchObject({
            phase: 'complete',
            deliveries: ['referrer-one', 'referrer-two'].map(id => ({
                referrerProfileId: id,
                integrationId: id,
                eventId: 'outcome-sync-event',
                deliveryKey: `outcome-sync-event:${id}`,
                sharedOutcomeUri: sharedUri,
            })),
        });
        expect(f.issue).toHaveBeenCalledTimes(1);
    });

    it('requires configured webhooks for the full test', async () => {
        const f = fixture({ webhook: false, readable: false });
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, reference)
        ).rejects.toMatchObject({ code: 'not-available' });
        expect(f.first.invoke.sendContractRequest).not.toHaveBeenCalled();
    });

    it('can verify an encrypted outcome with a webhook configured', async () => {
        const f = fixture({ readable: false });
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        const issued = await advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn());
        const done = await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn());
        expect(done.phase).toBe('complete');
        expect(f.first.read.get).toHaveBeenCalledWith(sharedUri);
        expect(f.getWebhookDelivery).toHaveBeenCalledTimes(2);
    });

    it('refuses production and active prior consent, and allows a new invitation after learner withdrawal', async () => {
        const f = fixture();
        const productionUri = contractUri.replace('staging.', '');
        await expect(
            startReferralSelfTest(
                f.ctx,
                { ...f.input, contractUri: productionUri },
                templateUri,
                reference
            )
        ).rejects.toMatchObject({ code: 'not-available' });
        expect(f.initWallet).not.toHaveBeenCalled();
        f.owner.invoke.getConsentStatus.mockResolvedValue({
            status: 'live',
            currentVersion: versions.contractVersion,
        });
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, 'other-reference')
        ).rejects.toMatchObject({ code: 'existing-consent' });
        expect(f.first.invoke.sendContractRequest).not.toHaveBeenCalled();
        expect(f.learner.invoke.withdrawConsent).not.toHaveBeenCalled();

        f.owner.invoke.getConsentStatus.mockResolvedValue({
            status: 'withdrawn',
            currentVersion: versions.contractVersion,
        });
        expect((await startReferralSelfTest(f.ctx, f.input, templateUri, reference)).phase).toBe(
            'awaiting-consent'
        );
    });

    it('replays the exact durable issuance request after losing its acknowledgement', async () => {
        const f = fixture();
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        f.issue.mockRejectedValueOnce(new Error('connection lost'));
        const persist = vi.fn();
        const outcome = await advanceReferralSelfTest(f.ctx, f.input, invited, persist);
        const pending = persist.mock.calls[0]![0];
        expect(pending.phase).toBe('outcome-unconfirmed');
        expect(outcome).toEqual(pending);
        expect(await advanceReferralSelfTest(f.ctx, f.input, pending, vi.fn())).toMatchObject({
            phase: 'awaiting-outcome-share',
            outcomeUri,
        });
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, 'next-test')
        ).rejects.toMatchObject({ code: 'existing-consent' });
        expect(f.first.invoke.sendContractRequest).toHaveBeenCalledTimes(1);
        expect(f.issue).toHaveBeenCalledTimes(2);
        expect(f.issue.mock.calls[1]).toEqual(f.issue.mock.calls[0]);
    });

    it('resumes an accepted invitation using the same reference without resending it', async () => {
        const f = fixture();
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        expect(await startReferralSelfTest(f.ctx, f.input, templateUri, reference)).toEqual(
            invited
        );
        expect(f.first.invoke.sendContractRequest).toHaveBeenCalledTimes(1);
    });

    it('rejects permission, version, and issuer drift before inviting or issuing', async () => {
        const f = fixture();
        f.owner.invoke.getContract.mockResolvedValueOnce({
            ...f.reviewedContract,
            contract: buildReferralConsentContract(
                { ...f.input.program, asks: { personal: ['name'] } },
                {}
            ),
        });
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, reference)
        ).rejects.toMatchObject({ code: 'setup-changed' });
        expect(f.first.invoke.sendContractRequest).not.toHaveBeenCalled();

        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        f.owner.invoke.getContract.mockResolvedValueOnce({
            ...f.reviewedContract,
            version: versions.contractVersion + 1,
        });
        await expect(
            advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn())
        ).rejects.toMatchObject({ code: 'setup-changed' });
        f.owner.invoke.reconcileReferralAudience.mockResolvedValueOnce({
            changed: false,
            writers: ['unreviewed-writer'],
        });
        await expect(
            advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn())
        ).rejects.toMatchObject({ code: 'setup-changed' });
        expect(f.issue).not.toHaveBeenCalled();
    });

    it('requires the active partner and the same receiver configuration when resuming', async () => {
        const f = fixture();
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        f.initWallet.mockResolvedValueOnce(f.learner);
        await expect(
            advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn())
        ).rejects.toMatchObject({ code: 'not-available' });

        f.second.invoke.getIntegrationWebhook.mockResolvedValueOnce({
            webhookUrl: 'https://different.example.org/receiver',
            state: 'active',
            hasSecret: true,
            secretVersion: 1,
            contractEventsEnabledAt: '2026-12-03T00:00:00Z',
            lastSuccessAt: '2026-12-03T01:00:00Z',
        });
        await expect(
            advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn())
        ).rejects.toMatchObject({ code: 'setup-changed' });
        expect(f.issue).not.toHaveBeenCalled();
    });

    it('skips a matching sync without delivery and surfaces a later matching delivery failure', async () => {
        const f = fixture();
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        const issued = await advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn());
        const history = await f.learner.invoke.getConsentFlowTransactions();
        f.learner.invoke.getConsentFlowTransactions.mockResolvedValue(
            page([{ ...history.records[0]!, id: 'newer-sync' }, ...history.records])
        );
        const delivered = f.getWebhookDelivery.getMockImplementation()!;
        f.getWebhookDelivery.mockImplementation((wallet, id, eventId) =>
            eventId === 'newer-sync' ? Promise.resolve(null) : delivered(wallet, id, eventId)
        );
        const verified = await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn());
        expect(verified.phase).toBe('complete');
        expect(
            verified.deliveries?.every(receipt => receipt.eventId === 'outcome-sync-event')
        ).toBe(true);

        f.getWebhookDelivery.mockImplementation(async (wallet, id, eventId) => {
            const event = await delivered(wallet, id, eventId);
            return eventId === 'newer-sync' && event ? { ...event, state: 'failed' } : event;
        });
        await expect(
            advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn())
        ).rejects.toMatchObject({ code: 'webhook-failed' });
    });
});
