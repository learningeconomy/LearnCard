import { describe, expect, it, vi } from 'vitest';
import type { DirectReferralProgram } from '@learncard/types';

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
    const input = { program, contractUri };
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
            getContract: vi.fn().mockResolvedValue({
                owner: { profileId: 'partner' },
                referralProgram: program.name,
                contract: {
                    write: { credentials: { categories: { Achievement: { required: false } } } },
                },
                uri: contractUri,
                status: 'active',
                recipients: program.referrers.map(profileId => ({ profileId })),
            }),
            getBoost: vi.fn().mockResolvedValue(boost),
            getPaginatedBoosts: vi.fn().mockResolvedValue(page([boost])),
            getRegisteredSigningAuthorities: vi.fn().mockResolvedValue([
                {
                    signingAuthority: { endpoint: 'https://staging.signer.example.org' },
                    relationship: { name: 'outcomes', isPrimary: true },
                },
            ]),
            getConsentStatus: vi.fn().mockResolvedValue({ status: 'not_consented' }),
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
        owner.invoke.getConsentStatus.mockResolvedValue({ status: 'live', needsReconsent: false });
    };
    return {
        ctx,
        input,
        owner,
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
            webhookDeliveryKeys: [
                'outcome-sync-event:referrer-one',
                'outcome-sync-event:referrer-two',
            ],
        });
        expect(f.issue).toHaveBeenCalledTimes(1);
    });

    it('checks consented content without claiming webhook success when webhook is optional', async () => {
        const f = fixture({ webhook: false, readable: false });
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        const issued = await advanceReferralSelfTest(f.ctx, f.input, invited, vi.fn());
        const done = await advanceReferralSelfTest(f.ctx, f.input, issued, vi.fn());
        expect(done).toMatchObject({ phase: 'complete', webhookDeliveryKeys: [] });
        expect(f.first.read.get).toHaveBeenCalledWith(sharedUri);
        expect(f.getWebhookDelivery).not.toHaveBeenCalled();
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
        f.owner.invoke.getConsentStatus.mockResolvedValue({ status: 'live' });
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, reference)
        ).rejects.toMatchObject({ code: 'existing-consent' });
        expect(f.first.invoke.sendContractRequest).not.toHaveBeenCalled();
        expect(f.learner.invoke.withdrawConsent).not.toHaveBeenCalled();

        f.owner.invoke.getConsentStatus.mockResolvedValue({ status: 'withdrawn' });
        expect((await startReferralSelfTest(f.ctx, f.input, templateUri, reference)).phase).toBe(
            'awaiting-consent'
        );
    });

    it('does not issue twice after losing a write acknowledgement', async () => {
        const f = fixture();
        const invited = await startReferralSelfTest(f.ctx, f.input, templateUri, reference);
        f.acceptThroughLearnerApp();
        f.issue.mockRejectedValueOnce(new Error('connection lost'));
        const persist = vi.fn();
        const outcome = await advanceReferralSelfTest(f.ctx, f.input, invited, persist);
        const pending = persist.mock.calls[0]![0];
        expect(pending.phase).toBe('outcome-unconfirmed');
        expect(outcome).toEqual(pending);
        expect(await advanceReferralSelfTest(f.ctx, f.input, pending, vi.fn())).toEqual(pending);
        await expect(
            startReferralSelfTest(f.ctx, f.input, templateUri, 'next-test')
        ).rejects.toMatchObject({ code: 'existing-consent' });
        expect(f.first.invoke.sendContractRequest).toHaveBeenCalledTimes(1);
        expect(f.issue).toHaveBeenCalledTimes(1);
    });
});
