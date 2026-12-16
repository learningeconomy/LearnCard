/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReferralProgram } from '@learncard/types';

import { useReferralHandoff } from './useReferralHandoff';

const staging = 'https://staging.network.learncard.com/trpc';
const production = 'https://network.learncard.com/trpc';
const contractUri = 'lc:network:staging:contract:example';
const webhookUrl = 'https://staging.receiver.example/referral';
const enabledAt = '2026-12-10T12:00:00.000Z';
const name = 'Career pathways';
const program: ReferralProgram = {
    name,
    partner: 'partner',
    referrers: ['referrer-one', 'referrer-two'],
    outcomes: { issuer: 'partner', category: 'Work History' },
};
const ownerDid = 'did:web:owner';
const recipientDid = 'did:web:referrer-two';
const mock = vi.hoisted(() => ({
    initWallet: vi.fn(),
    userId: 'learner-account',
    activeDid: 'did:web:owner',
    network: 'https://staging.network.learncard.com/trpc',
}));

vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: mock.initWallet }) }));
vi.mock('learn-card-base/stores/currentUserStore', () => {
    const currentUser = () => ({ uid: mock.userId });
    return { currentUserStore: { get: { currentUser }, use: { currentUser } } };
});
vi.mock('learn-card-base/stores/NetworkStore', () => {
    const networkUrl = () => mock.network;
    return { networkStore: { get: { networkUrl }, use: { networkUrl } } };
});
vi.mock('learn-card-base/stores/walletStore', () => {
    const switchedDid = () => mock.activeDid;
    return { switchedProfileStore: { get: { switchedDid }, use: { switchedDid } } };
});
vi.mock('../../../../../helpers/externalLinkHelpers', () => ({
    DEVELOPER_DOCS: 'https://docs.learncard.com/',
}));

const owner = {
    invoke: { getProfile: vi.fn(), getContract: vi.fn() },
};
const administrator = {
    invoke: { getManagedServiceProfiles: vi.fn() },
};
const recipient = {
    invoke: {
        getProfile: vi.fn(),
        getIntegrations: vi.fn(),
        addIntegration: vi.fn(),
        getIntegrationWebhook: vi.fn(),
        setIntegrationWebhook: vi.fn(),
        rotateIntegrationWebhookSecret: vi.fn(),
        addAuthGrant: vi.fn(),
        getAuthGrants: vi.fn(),
        getAPITokenForAuthGrant: vi.fn(),
        revokeAuthGrant: vi.fn(),
    },
};

const emptyIntegrations = { hasMore: false, records: [] };
const namedIntegration = {
    hasMore: false,
    records: [{ id: 'integration-two', name: `Referral: ${name}` }],
};
const contract = {
    owner: { profileId: 'partner', did: ownerDid },
    uri: contractUri,
    status: 'active',
    referralProgram: name,
    recipients: [
        { profileId: 'referrer-one', did: 'did:web:referrer-one' },
        { profileId: 'referrer-two', did: recipientDid },
    ],
    readableDeliveryRecipients: [
        { profileId: 'referrer-two', enabled: true, disclosureVersion: '2' },
    ],
};

beforeEach(() => {
    vi.resetAllMocks();
    mock.userId = 'learner-account';
    mock.activeDid = ownerDid;
    mock.network = staging;
    mock.initWallet.mockImplementation(async (_seed, actor) =>
        actor === true ? administrator : actor === recipientDid ? recipient : owner
    );
    owner.invoke.getProfile.mockResolvedValue({ profileId: 'partner', did: ownerDid });
    owner.invoke.getContract.mockResolvedValue(contract);
    administrator.invoke.getManagedServiceProfiles.mockResolvedValue({
        hasMore: false,
        records: [{ profileId: 'referrer-two', did: recipientDid, type: 'organization' }],
    });
    recipient.invoke.getProfile.mockResolvedValue({ profileId: 'referrer-two', did: recipientDid });
    recipient.invoke.getIntegrations.mockResolvedValue(emptyIntegrations);
    recipient.invoke.addAuthGrant.mockResolvedValue('grant-two');
    recipient.invoke.getAPITokenForAuthGrant.mockResolvedValue('synthetic-api-token');
    recipient.invoke.revokeAuthGrant.mockResolvedValue(true);
});

const renderHandoff = (draft = program, onWebhookChanged?: () => void | Promise<void>) =>
    renderHook(() => useReferralHandoff({ program: draft, contractUri, onWebhookChanged }));

describe('useReferralHandoff', () => {
    it('creates a scoped token only on request and only for the selected referrer', async () => {
        const { result } = renderHandoff({
            ...program,
            delivery: { readable: true },
        });
        expect(mock.initWallet).not.toHaveBeenCalled();
        await act(() => result.current.generate('referrer-two'));

        expect(administrator.invoke.getManagedServiceProfiles).toHaveBeenCalledExactlyOnceWith({
            id: 'referrer-two',
            limit: 2,
        });
        expect(mock.initWallet).toHaveBeenCalledWith(undefined, recipientDid);
        expect(recipient.invoke.addAuthGrant).toHaveBeenCalledExactlyOnceWith({
            name: expect.stringContaining(`Referral handoff: ${name}`),
            scope: 'contracts:read contracts:write contracts-data:read contracts-data:decrypt',
        });
        expect(result.current.credentials).toMatchObject({
            environment: 'staging',
            network: staging,
            referrerId: 'referrer-two',
            contractUri,
            apiToken: 'synthetic-api-token',
            grantId: 'grant-two',
        });

        act(() => result.current.clear());
        expect(result.current.credentials).toBeUndefined();
        expect(recipient.invoke.revokeAuthGrant).not.toHaveBeenCalled();
    });

    it('refuses a referrer no longer on the contract or a mismatched managed identity', async () => {
        const { result } = renderHandoff();
        owner.invoke.getContract.mockResolvedValueOnce({ ...contract, recipients: [] });
        await act(() => result.current.generate('referrer-two'));
        expect(result.current.error).toBe('create');
        expect(administrator.invoke.getManagedServiceProfiles).not.toHaveBeenCalled();

        administrator.invoke.getManagedServiceProfiles.mockResolvedValueOnce({
            hasMore: false,
            records: [{ profileId: 'referrer-two', did: 'did:web:other', type: 'organization' }],
        });
        await act(() => result.current.generate('referrer-two'));
        expect(result.current.error).toBe('create');
        expect(recipient.invoke.addAuthGrant).not.toHaveBeenCalled();
    });

    it('configures a new webhook only with an explicit valid HTTPS endpoint', async () => {
        recipient.invoke.getIntegrations
            .mockResolvedValueOnce(emptyIntegrations)
            .mockResolvedValue(namedIntegration);
        recipient.invoke.addIntegration.mockResolvedValue('integration-two');
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl: null,
            secretVersion: 0,
        });
        recipient.invoke.setIntegrationWebhook.mockResolvedValue({
            secret: 'synthetic-first-secret',
            webhookUrl,
            contractEventsEnabledAt: enabledAt,
        });
        const onWebhookChanged = vi.fn();
        const { result } = renderHandoff(program, onWebhookChanged);

        await act(() => result.current.generate('referrer-two', 'http://receiver.example'));
        expect(mock.initWallet).not.toHaveBeenCalled();
        expect(recipient.invoke.addIntegration).not.toHaveBeenCalled();
        await act(() => result.current.generate('referrer-two', webhookUrl));

        expect(recipient.invoke.addIntegration).toHaveBeenCalledExactlyOnceWith({
            name: `Referral: ${name}`,
            whitelistedDomains: [],
        });
        expect(recipient.invoke.setIntegrationWebhook).toHaveBeenCalledExactlyOnceWith(
            'integration-two',
            webhookUrl,
            { webhookUrl: null, secretVersion: 0 }
        );
        expect(recipient.invoke.addAuthGrant).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                scope: 'contracts:read contracts:write contracts-data:read integrations:read',
            })
        );
        expect(result.current.credentials).toMatchObject({
            integrationId: 'integration-two',
            apiToken: 'synthetic-api-token',
            webhookSecret: 'synthetic-first-secret',
        });
        expect(onWebhookChanged).toHaveBeenCalledOnce();
    });

    it('keeps configured endpoints and secrets and rotates only after explicit confirmation', async () => {
        recipient.invoke.getIntegrations.mockResolvedValue(namedIntegration);
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl,
            hasSecret: true,
            secretVersion: 4,
            contractEventsEnabledAt: enabledAt,
        });
        recipient.invoke.rotateIntegrationWebhookSecret.mockResolvedValue({
            secret: 'synthetic-rotated-secret',
        });
        const { result } = renderHandoff();

        await act(() => result.current.generate('referrer-two', 'https://other.example/webhook'));
        expect(result.current.credentials?.webhookSecret).toBeUndefined();
        expect(recipient.invoke.setIntegrationWebhook).not.toHaveBeenCalled();
        expect(recipient.invoke.rotateIntegrationWebhookSecret).not.toHaveBeenCalled();
        await act(() => result.current.rotateWebhook(false));
        expect(recipient.invoke.rotateIntegrationWebhookSecret).not.toHaveBeenCalled();

        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl,
            hasSecret: true,
            secretVersion: 5,
            contractEventsEnabledAt: enabledAt,
        });
        await act(() => result.current.rotateWebhook(true));
        expect(result.current.error).toBe('rotation');
        expect(recipient.invoke.rotateIntegrationWebhookSecret).not.toHaveBeenCalled();
        await act(() => result.current.rotateWebhook(true));
        expect(recipient.invoke.rotateIntegrationWebhookSecret).toHaveBeenCalledExactlyOnceWith(
            'integration-two',
            { webhookUrl, secretVersion: 5 }
        );
        expect(result.current.credentials?.webhookSecret).toBe('synthetic-rotated-secret');
    });

    it('only re-enables a paused webhook on request and refreshes readiness without replacing the secret', async () => {
        recipient.invoke.getIntegrations.mockResolvedValue(namedIntegration);
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl,
            hasSecret: true,
            secretVersion: 4,
        });
        recipient.invoke.setIntegrationWebhook.mockResolvedValue({
            webhookUrl,
            contractEventsEnabledAt: enabledAt,
        });
        const onWebhookChanged = vi.fn().mockRejectedValue(new Error('refresh failed'));
        const { result } = renderHandoff(program, onWebhookChanged);

        await act(() => result.current.generate('referrer-two', 'https://different.example/hooks'));
        expect(result.current.webhook).toMatchObject({ kind: 'configured', enabledAt: undefined });
        expect(recipient.invoke.setIntegrationWebhook).not.toHaveBeenCalled();
        expect(onWebhookChanged).not.toHaveBeenCalled();

        await act(() => result.current.enableWebhook());
        expect(recipient.invoke.setIntegrationWebhook).toHaveBeenCalledExactlyOnceWith(
            'integration-two',
            webhookUrl,
            { webhookUrl, secretVersion: 4, contractEventsEnabledAt: null }
        );
        expect(recipient.invoke.rotateIntegrationWebhookSecret).not.toHaveBeenCalled();
        expect(result.current.webhook).toMatchObject({ kind: 'configured', enabledAt, version: 4 });
        expect(result.current.credentials?.webhookSecret).toBeUndefined();
        expect(result.current.credentials?.apiToken).toBe('synthetic-api-token');
        expect(onWebhookChanged).toHaveBeenCalledOnce();
    });

    it('requires another click after the reviewed webhook address changes', async () => {
        recipient.invoke.getIntegrations.mockResolvedValue(namedIntegration);
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl,
            hasSecret: true,
            secretVersion: 4,
        });
        const onWebhookChanged = vi.fn();
        const { result } = renderHandoff(program, onWebhookChanged);
        await act(() => result.current.generate('referrer-two'));

        const updatedUrl = 'https://different.example/hooks';
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl: updatedUrl,
            hasSecret: true,
            secretVersion: 4,
        });
        await act(() => result.current.enableWebhook());
        expect(recipient.invoke.setIntegrationWebhook).not.toHaveBeenCalled();
        expect(onWebhookChanged).not.toHaveBeenCalled();
        expect(result.current.error).toBe('enable-webhook');
        expect(result.current.webhook).toMatchObject({ kind: 'configured', url: updatedUrl });
    });

    it('preserves the API token when webhook setup is interrupted and retries without a second grant', async () => {
        recipient.invoke.getIntegrations.mockResolvedValue(namedIntegration);
        recipient.invoke.getIntegrationWebhook.mockResolvedValue({
            webhookUrl: null,
            hasSecret: false,
            secretVersion: 3,
        });
        recipient.invoke.setIntegrationWebhook
            .mockRejectedValueOnce(new Error('Network interrupted'))
            .mockResolvedValueOnce({
                secret: 'synthetic-first-secret',
                webhookUrl,
                contractEventsEnabledAt: enabledAt,
            });
        const { result } = renderHandoff();

        await act(() => result.current.generate('referrer-two', webhookUrl));
        expect(result.current.webhook?.kind).toBe('failed');
        expect(result.current.credentials?.apiToken).toBe('synthetic-api-token');
        expect(result.current.credentials?.webhookSecret).toBeUndefined();

        await act(() => result.current.checkWebhook());
        expect(recipient.invoke.addAuthGrant).toHaveBeenCalledOnce();
        expect(recipient.invoke.setIntegrationWebhook).toHaveBeenNthCalledWith(
            2,
            'integration-two',
            webhookUrl,
            {
                webhookUrl: null,
                secretVersion: 3,
            }
        );
        expect(result.current.credentials?.apiToken).toBe('synthetic-api-token');
        expect(result.current.credentials?.webhookSecret).toBe('synthetic-first-secret');
    });

    it('reports a grant to revoke when token issuance and cleanup both fail', async () => {
        recipient.invoke.getAPITokenForAuthGrant.mockRejectedValue(new Error('Token failed'));
        recipient.invoke.revokeAuthGrant.mockRejectedValue(new Error('Revocation failed'));
        const { result } = renderHandoff();

        await act(() => result.current.generate('referrer-two'));
        expect(recipient.invoke.revokeAuthGrant).toHaveBeenCalledExactlyOnceWith('grant-two');
        expect(result.current.unresolvedGrant).toBe('grant-two');
        expect(result.current.credentials).toBeUndefined();

        await act(() => result.current.generate('referrer-two'));
        expect(recipient.invoke.addAuthGrant).toHaveBeenCalledOnce();
    });

    it('does not expose credentials after the network changes during token creation', async () => {
        const { result, rerender } = renderHandoff();
        recipient.invoke.getAPITokenForAuthGrant.mockImplementation(async () => {
            mock.network = production;
            return 'synthetic-api-token';
        });

        await act(() => result.current.generate('referrer-two'));
        rerender();

        expect(result.current.credentials).toBeUndefined();
        expect(recipient.invoke.revokeAuthGrant).toHaveBeenCalledExactlyOnceWith('grant-two');
        expect(result.current.environment).toBe('production');
    });
});
