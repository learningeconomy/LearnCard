/** @vitest-environment jsdom */

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectReferralProgram } from '@learncard/types';

import { useReferralProgramSetup } from './useReferralProgramSetup';

const mock = vi.hoisted(() => ({
    initWallet: vi.fn(),
    network: 'https://staging.network.learncard.com/trpc',
    stage: 'staging',
    testers: true,
}));

vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: mock.initWallet }) }));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useTenantConfig: () => ({ tenantId: 'learncard', stage: mock.stage }),
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    currentUserStore: { use: { currentUser: () => ({ uid: 'learner-account' }) } },
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        use: { networkUrl: () => mock.network },
        get: { networkUrl: () => mock.network },
    },
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { use: { switchedDid: () => 'did:web:partner' } },
}));
vi.mock('../../../../../hooks/useContractRequestsEnabled', () => ({
    useContractRequestsEnabled: () => mock.testers,
}));

const contractUri = 'lc:network:staging:contract:123';
const program: DirectReferralProgram = {
    name: 'Career support',
    partner: 'career-partner',
    referrers: ['career-referrer'],
    asks: { personal: ['name'] },
    outcomes: { issuer: 'career-partner', category: 'Work History' },
    delivery: { readable: true },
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
        getSigningAuthorities: vi.fn(),
        createSigningAuthority: vi.fn(),
        registerSigningAuthority: vi.fn(),
        verifyReferralPromotionReceipt: vi.fn(),
    },
};
const administrator = {
    invoke: {
        getManagedServiceProfiles: vi.fn(),
        createReadableDeliveryRecipient: vi.fn(),
    },
};
const recipient = {
    invoke: {
        getIntegrations: vi.fn(),
        getIntegrationWebhook: vi.fn(),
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
    mock.stage = 'staging';
    mock.testers = true;
    mock.initWallet.mockImplementation(async (_seed, did) =>
        did === true ? administrator : did === 'did:web:referrer' ? recipient : owner
    );
    owner.invoke.getProfile.mockResolvedValue({
        profileId: program.partner,
        did: 'did:web:partner',
        type: 'organization',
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
    administrator.invoke.getManagedServiceProfiles.mockResolvedValue({
        hasMore: false,
        records: [
            {
                profileId: 'career-referrer',
                displayName: 'Career Referrer',
                did: 'did:web:referrer',
                type: 'organization',
            },
        ],
    });
    recipient.invoke.getIntegrations.mockResolvedValue({ hasMore: false, records: [] });
});

describe('useReferralProgramSetup', () => {
    it('reads the locked recipients and outcome issuer before the rest of a draft is valid', async () => {
        findExistingProgram();
        owner.invoke.reconcileReferralAudience.mockResolvedValue({
            changed: false,
            frozen: true,
            writers: ['existing-outcome-issuer'],
        });
        const { result } = renderHook(() =>
            useReferralProgramSetup(undefined, {
                partner: program.partner,
                programName: program.name,
            })
        );

        await waitFor(() => expect(result.current.lockStatus).toBe('ready'));
        expect(result.current.locks).toEqual({
            uri: contractUri,
            recipients: program.referrers,
            currentOutcomeIssuer: 'existing-outcome-issuer',
            recipientsFrozen: true,
            outcomeIssuerFrozen: true,
        });
        expect(owner.invoke.reconcileReferralAudience).toHaveBeenCalledWith({
            contractUri,
            recipients: program.referrers,
            expectedRecipients: program.referrers,
            dryRun: true,
        });
        expect(owner.invoke.updateContract).not.toHaveBeenCalled();
    });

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

    it('keeps production review read-only without verification and rechecks before publishing', async () => {
        mock.stage = 'production';
        mock.network = 'https://network.learncard.com/trpc';
        const productionProgram = {
            ...program,
            delivery: { readable: true, webhookEnv: 'REFERRAL_WEBHOOK_URL' },
        };
        const receipt = 'a'.repeat(64);
        const { result, rerender } = renderHook(
            ({ proof }) => useReferralProgramSetup(productionProgram, undefined, proof),
            { initialProps: { proof: undefined as string | undefined } }
        );

        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.preview?.kind).toBe('create');
        expect(owner.invoke.verifyReferralPromotionReceipt).not.toHaveBeenCalled();
        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.createContract).not.toHaveBeenCalled();

        owner.invoke.verifyReferralPromotionReceipt
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);
        rerender({ proof: receipt });
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.productionVerified).toBe(true);
        expect(owner.invoke.verifyReferralPromotionReceipt).toHaveBeenCalledWith({
            receipt,
            target: {
                tenantId: 'learncard',
                program: productionProgram,
                contract: contract.contract,
            },
        });
        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.verifyReferralPromotionReceipt).toHaveBeenCalledTimes(2);
        expect(result.current.error).toBe('promotion-unverified');
        expect(owner.invoke.createContract).not.toHaveBeenCalled();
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

    it('does not show stale readiness when the network acknowledges an apply but cannot reread it', async () => {
        const { result } = renderHook(() => useReferralProgramSetup(program));
        await act(async () => {
            await result.current.preflight();
        });
        owner.invoke.createContract.mockImplementationOnce(async () => {
            owner.invoke.getContracts.mockRejectedValue(new Error('The connection dropped'));
            return contractUri;
        });

        await act(async () => {
            await result.current.apply();
        });
        expect(result.current.publishedUri).toBe(contractUri);
        expect(result.current.readiness).toBeUndefined();
        expect(result.current.canSendTestReferral).toBe(false);
        expect(result.current.error).toBe('preflight-failed');
    });

    it('requires explicit authorization and verifies v2 readable delivery with the CLI request ID', async () => {
        findExistingProgram();
        owner.invoke.getContract.mockResolvedValue({ ...contract, readableDeliveryRecipients: [] });
        const { result } = renderHook(() =>
            useReferralProgramSetup({ ...program, delivery: { readable: true } })
        );
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canEnableReadableDelivery).toBe(true);
        expect(result.current.readiness?.readableDelivery).toBe(false);
        await act(async () => {
            await result.current.enableReadableDelivery(false);
        });
        expect(administrator.invoke.createReadableDeliveryRecipient).not.toHaveBeenCalled();

        await act(async () => {
            await result.current.preflight();
        });
        administrator.invoke.createReadableDeliveryRecipient.mockImplementationOnce(async () => {
            owner.invoke.getContract.mockResolvedValue(contract);
            return contract.readableDeliveryRecipients[0];
        });
        const hash = Uint8Array.from(
            'b337e40ff57f4e6962c51889475a8379eaf8accd3850d66422f1e5b71dd62701'.match(/../g) ?? [],
            byte => Number.parseInt(byte, 16)
        );
        const digest = vi.fn().mockResolvedValue(hash.buffer);
        vi.stubGlobal('crypto', { subtle: { digest } });
        try {
            await act(async () => {
                await result.current.enableReadableDelivery(true);
            });
        } finally {
            vi.unstubAllGlobals();
        }
        expect(
            administrator.invoke.createReadableDeliveryRecipient
        ).toHaveBeenCalledExactlyOnceWith({
            profileId: 'career-referrer',
            displayName: 'Career Referrer',
            requestId: 'b337e40f-f57f-8e69-a2c5-1889475a8379',
            acceptDelegatedAuthority: true,
            disclosureVersion: '2',
        });
        expect(result.current.readiness?.readableDelivery).toBe(true);
        expect(digest).toHaveBeenCalledWith(
            'SHA-256',
            new TextEncoder().encode(
                JSON.stringify(['readable-delivery-v2', mock.network, 'career-referrer'])
            )
        );
        expect(result.current.canEnableReadableDelivery).toBe(false);
    });

    it('requires a new recipient when an earlier readable delivery version was enabled', async () => {
        findExistingProgram();
        owner.invoke.getContract.mockResolvedValue({
            ...contract,
            readableDeliveryRecipients: [
                { profileId: 'career-referrer', enabled: true, disclosureVersion: '1' },
            ],
        });
        const { result } = renderHook(() =>
            useReferralProgramSetup({ ...program, delivery: { readable: true } })
        );
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.readiness?.readableDelivery).toBe(false);
        expect(result.current.readiness?.readableDeliveryBlock).toBe('replacement-required');
        expect(result.current.canEnableReadableDelivery).toBe(false);
        await act(async () => {
            await result.current.enableReadableDelivery(true);
        });
        expect(administrator.invoke.createReadableDeliveryRecipient).not.toHaveBeenCalled();
    });

    it('recovers a profile-scoped hosted signer after an uncertain creation without replacing it', async () => {
        const authority = {
            name: 'outcomes',
            did: 'did:key:synthetic-signing-key',
            endpoint: 'https://signing.example.test/referrals',
        };
        owner.invoke.getRegisteredSigningAuthorities.mockResolvedValue([]);
        owner.invoke.getSigningAuthorities.mockResolvedValue([]);
        owner.invoke.createSigningAuthority.mockImplementationOnce(async () => {
            owner.invoke.getSigningAuthorities.mockResolvedValue([authority]);
            throw new Error('The response was lost');
        });
        owner.invoke.registerSigningAuthority.mockImplementationOnce(async () => {
            owner.invoke.getRegisteredSigningAuthorities.mockResolvedValue([
                { relationship: authority },
            ]);
            return true;
        });

        const { result } = renderHook(() => useReferralProgramSetup(program));
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canEnableSigning).toBe(true);
        expect(owner.invoke.createSigningAuthority).not.toHaveBeenCalled();
        await act(async () => {
            await result.current.enableSigning();
        });

        expect(owner.invoke.createSigningAuthority).toHaveBeenCalledExactlyOnceWith(authority.name);
        expect(owner.invoke.registerSigningAuthority).toHaveBeenCalledExactlyOnceWith(
            authority.endpoint,
            authority.name,
            authority.did
        );
        expect(result.current.readiness?.signing).toBe(true);
        expect(result.current.canEnableSigning).toBe(false);
    });

    it('leaves a signing registration added since preflight untouched', async () => {
        owner.invoke.getRegisteredSigningAuthorities.mockResolvedValue([]);
        const { result } = renderHook(() => useReferralProgramSetup(program));
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canEnableSigning).toBe(true);

        owner.invoke.getRegisteredSigningAuthorities.mockResolvedValue([
            { relationship: { name: 'existing-signer' } },
        ]);
        await act(async () => {
            await result.current.enableSigning();
        });
        expect(result.current.readiness?.signing).toBe(true);
        expect(owner.invoke.createSigningAuthority).not.toHaveBeenCalled();
        expect(owner.invoke.registerSigningAuthority).not.toHaveBeenCalled();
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

    it('opens the staging test gate only after observing a successful webhook test', async () => {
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
        recipient.invoke.sendIntegrationTestEvent.mockImplementation(async () => {
            recipient.invoke.getIntegrationWebhook.mockResolvedValue({
                webhookUrl: 'https://example.test/referrals',
                contractEventsEnabledAt: '2026-12-03T00:00:00Z',
                hasSecret: true,
                state: 'active',
                lastSuccessAt: '2026-12-03T00:01:00Z',
            });
            return { delivered: true, httpStatus: 204 };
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
        expect(recipient.invoke.sendIntegrationTestEvent).toHaveBeenCalledExactlyOnceWith(
            'webhook-1'
        );
        expect(result.current.readiness?.webhook).toBe(true);
    });

    it('keeps the staging test unavailable from production or without the tester flag', async () => {
        mock.network = 'https://network.learncard.com/trpc';
        findExistingProgram();
        const { result, rerender } = renderHook(() => useReferralProgramSetup(program));

        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canSendTestReferral).toBe(false);

        mock.network = 'https://staging.network.learncard.com/trpc';
        mock.testers = false;
        rerender();
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.canSendTestReferral).toBe(false);
    });

    it('blocks a staging action after the active network switches to production', async () => {
        const { result } = renderHook(() => useReferralProgramSetup(program));
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.preview?.kind).toBe('create');

        mock.network = 'https://network.learncard.com/trpc';
        await act(async () => {
            await result.current.apply();
        });
        expect(owner.invoke.createContract).not.toHaveBeenCalled();
    });

    it('flags existing readable delivery when it is off in the draft', async () => {
        findExistingProgram();
        const { result } = renderHook(() =>
            useReferralProgramSetup({ ...program, delivery: undefined })
        );
        await act(async () => {
            await result.current.preflight();
        });
        expect(result.current.readiness?.readableDeliveryMismatch).toBe(true);
        expect(result.current.error).toBe('readable-delivery-mismatch');
        expect(result.current.canSendTestReferral).toBe(false);
    });
});
