/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReferralProgram } from '@learncard/types';

import { useReferralProgramSetup } from './useReferralProgramSetup';

const mock = vi.hoisted(() => ({
    initWallet: vi.fn(),
    network: 'https://staging.network.learncard.com/trpc',
    testers: true,
}));

vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: mock.initWallet }) }));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useTenantConfig: () => ({ tenantId: 'learncard' }),
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    currentUserStore: { use: { currentUser: () => ({ uid: 'learner-account' }) } },
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: { use: { networkUrl: () => mock.network } },
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { use: { switchedDid: () => 'did:web:partner' } },
}));
vi.mock('../../../../../hooks/useContractRequestsEnabled', () => ({
    useContractRequestsEnabled: () => mock.testers,
}));

const contractUri = 'lc:network:staging:contract:123';
const program: ReferralProgram = {
    name: 'Career support',
    partner: 'career-partner',
    referrers: ['career-referrer'],
    asks: { personal: ['name'] },
    outcomes: { issuer: 'career-partner', category: 'Work History' },
};

const outcomeScope = { 'Work History': { required: false } };
const contract = {
    referralProgram: program.name,
    owner: { profileId: program.partner },
    status: 'active',
    uri: contractUri,
    name: program.name,
    version: 3,
    recipients: [{ profileId: 'career-referrer' }],
    readableDeliveryRecipients: [
        { profileId: 'career-referrer', enabled: true, disclosureVersion: '2' },
    ],
    contract: {
        read: {
            personal: { name: { required: false } },
            credentials: { categories: outcomeScope },
        },
        write: { personal: {}, credentials: { categories: outcomeScope } },
    },
};

const owner = {
    invoke: {
        getProfile: vi.fn(),
        getContracts: vi.fn(),
        getContract: vi.fn(),
        createContract: vi.fn(),
        updateContract: vi.fn(),
        reconcileReferralAudience: vi.fn(),
        getRegisteredSigningAuthorities: vi.fn(),
    },
};
const administrator = {
    invoke: {
        getProfile: vi.fn(),
        getManagedServiceProfiles: vi.fn(),
    },
};
const recipient = {
    invoke: {
        getIntegrations: vi.fn(),
        getIntegrationWebhook: vi.fn(),
        sendContractRequest: vi.fn(),
        sendIntegrationTestEvent: vi.fn(),
    },
};

const findExistingProgram = () => {
    owner.invoke.getContracts.mockResolvedValue({ hasMore: false, records: [contract] });
    owner.invoke.getContract.mockResolvedValue(contract);
};

beforeEach(() => {
    vi.resetAllMocks();
    mock.network = 'https://staging.network.learncard.com/trpc';
    mock.testers = true;
    mock.initWallet.mockImplementation(async (_seed, did) =>
        did === true ? administrator : did === 'did:web:referrer' ? recipient : owner
    );
    owner.invoke.getProfile.mockResolvedValue({
        profileId: program.partner,
        did: 'did:web:partner',
    });
    owner.invoke.getContracts.mockResolvedValue({ hasMore: false, records: [] });
    owner.invoke.getRegisteredSigningAuthorities.mockResolvedValue([
        { relationship: { name: 'test' } },
    ]);
    owner.invoke.createContract.mockResolvedValue(contractUri);
    owner.invoke.reconcileReferralAudience.mockResolvedValue({
        changed: false,
        frozen: false,
        writers: [],
    });
    administrator.invoke.getProfile.mockResolvedValue({ profileId: 'synthetic-learner' });
    administrator.invoke.getManagedServiceProfiles.mockResolvedValue({
        hasMore: false,
        records: [{ profileId: 'career-referrer', did: 'did:web:referrer', type: 'organization' }],
    });
    recipient.invoke.getIntegrations.mockResolvedValue({ hasMore: false, records: [] });
});

describe('useReferralProgramSetup', () => {
    it('reviews without publishing and compiles the same scopes when explicitly applied', async () => {
        const { result } = renderHook(() => useReferralProgramSetup(program));

        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.preview?.kind).toBe('create');
        expect(owner.invoke.createContract).not.toHaveBeenCalled();
        expect(owner.invoke.updateContract).not.toHaveBeenCalled();

        owner.invoke.createContract.mockImplementationOnce(async () => {
            findExistingProgram();
            return contractUri;
        });
        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.createContract).toHaveBeenCalledExactlyOnceWith({
            referralProgram: program.name,
            name: program.name,
            contract: contract.contract,
            recipients: program.referrers,
            writers: [],
        });
        expect(result.current.preview?.uri).toBe(contractUri);
        expect(result.current.readiness).toMatchObject({
            contract: true,
            signing: true,
            readableDelivery: true,
            webhook: false,
            testers: true,
        });
    });

    it('rejects a review from an earlier draft and an uncertain write until reviewed again', async () => {
        const { result, rerender } = renderHook(({ draft }) => useReferralProgramSetup(draft), {
            initialProps: { draft: program },
        });

        await act(async () => {
            await result.current.preflight();
        });
        rerender({ draft: { ...program, name: 'Another referral' } });
        expect(result.current.preview).toBeUndefined();

        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.createContract).not.toHaveBeenCalled();

        await act(async () => {
            await result.current.preflight();
        });
        owner.invoke.createContract.mockRejectedValueOnce(new Error('The connection dropped'));
        await act(async () => {
            await result.current.apply();
        });
        expect(result.current.error).toBe('apply-failed');
        expect(result.current.preview).toBeUndefined();

        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.createContract).toHaveBeenCalledTimes(1);
    });

    it('pins the reviewed version and requires separate approval for re-consent', async () => {
        findExistingProgram();
        owner.invoke.reconcileReferralAudience.mockResolvedValue({
            changed: false,
            frozen: true,
            writers: [],
        });
        owner.invoke.updateContract.mockResolvedValue({
            kind: 'requires_consent',
            affectedUsers: 5,
        });
        const { result } = renderHook(() =>
            useReferralProgramSetup({
                ...program,
                asks: { personal: [{ key: 'name', required: true }] },
            })
        );
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.preview).toMatchObject({
            kind: 'update',
            recipientsFrozen: true,
            requiresConsent: true,
            affectedUsers: 5,
        });
        expect(owner.invoke.updateContract).toHaveBeenCalledTimes(1);
        expect(owner.invoke.updateContract.mock.calls[0]?.[2]).toMatchObject({
            dryRun: true,
            expectedVersion: 3,
        });

        await act(async () => {
            await result.current.apply(false);
        });
        expect(owner.invoke.updateContract).toHaveBeenCalledTimes(1);

        await act(async () => {
            await result.current.preflight();
        });
        await act(async () => {
            await result.current.apply(true);
        });
        expect(owner.invoke.updateContract.mock.calls[2]?.[2]).toMatchObject({
            expectedVersion: 3,
        });
        expect(owner.invoke.updateContract.mock.calls[2]?.[2]).not.toHaveProperty('dryRun');
    });

    it('sends a test through the managed referrer and separately verifies the signed webhook test', async () => {
        findExistingProgram();
        recipient.invoke.getIntegrations.mockResolvedValue({
            hasMore: false,
            records: [{ id: 'webhook-1', name: `Referral: ${program.name}` }],
        });
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl: 'https://example.test/referrals',
            contractEventsEnabledAt: '2026-12-03T00:00:00Z',
            hasSecret: true,
            state: 'active',
        });
        recipient.invoke.sendContractRequest.mockResolvedValue({
            requestId: 'invitation-1',
            status: 'pending',
        });
        recipient.invoke.sendIntegrationTestEvent.mockResolvedValue({
            delivered: true,
            httpStatus: 204,
        });

        const { result } = renderHook(() =>
            useReferralProgramSetup({
                ...program,
                delivery: { readable: true, webhookEnv: 'REFERRAL_WEBHOOK_URL' },
            })
        );
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canSendTestReferral).toBe(false);
        expect(result.current.readiness?.webhook).toBe(false);

        await act(async () => {
            await result.current.sendWebhookTest('career-referrer');
        });
        expect(result.current.canSendTestReferral).toBe(true);
        await act(async () => {
            await result.current.sendTestReferral();
        });
        expect(recipient.invoke.sendContractRequest).toHaveBeenCalledExactlyOnceWith({
            contractUri,
            targetProfileId: 'synthetic-learner',
        });
        expect(recipient.invoke.sendIntegrationTestEvent).toHaveBeenCalledExactlyOnceWith(
            'webhook-1'
        );
        expect(result.current.testRequest?.requestId).toBe('invitation-1');
        expect(result.current.readiness?.webhook).toBe(true);
    });

    it('does not send a real test invitation from production or without the tester flag', async () => {
        mock.network = 'https://network.learncard.com/trpc';
        findExistingProgram();
        const { result, rerender } = renderHook(() => useReferralProgramSetup(program));

        await act(async () => {
            await result.current.preflight();
        });
        await act(async () => {
            await result.current.sendTestReferral();
        });
        expect(result.current.canSendTestReferral).toBe(false);

        mock.network = 'https://staging.network.learncard.com/trpc';
        mock.testers = false;
        rerender();
        await act(async () => {
            await result.current.preflight();
        });
        await act(async () => {
            await result.current.sendTestReferral();
        });
        expect(result.current.canSendTestReferral).toBe(false);
        expect(recipient.invoke.sendContractRequest).not.toHaveBeenCalled();
    });
});
