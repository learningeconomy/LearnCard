// @vitest-environment jsdom

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { VC } from '@learncard/types';

// The real wrapper, useGetVCInfo, and wallet queries run here. Only the wallet itself and the
// visual renderer are stubbed: the claim page renders this card before sign-in settles.
const mocks = vi.hoisted(() => ({ initWallet: vi.fn() }));

vi.mock('../../hooks/useWallet', async importOriginal => {
    const useWallet = () => ({ initWallet: mocks.initWallet });
    return {
        ...(await importOriginal<typeof import('../../hooks/useWallet')>()),
        useWallet,
        default: useWallet,
    };
});
vi.mock('@learncard/react', () => ({
    VCDisplayCard2: ({ titleOverride, issuerOverride }: Record<string, string>) => (
        <div>
            <p>{titleOverride}</p>
            <p>{issuerOverride}</p>
        </div>
    ),
}));
// Needs the modal provider; it only opens a popover on click.
vi.mock('../CredentialBadge/CredentialIssuerPopover', () => ({
    default: () => null,
    useCredentialIssuerPopover: () => ({
        credentialIssuerPopoverProps: {},
        openCredentialIssuerPopover: vi.fn(),
    }),
}));

import VCDisplayCardWrapper2 from './VCDisplayCardWrapper2';

const networkIssued = {
    '@context': ['https://www.w3.org/2018/credentials/v1'],
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    name: 'First Aid',
    issuer: { id: 'did:web:network.learncard.com:users:red-cross', name: 'Red Cross' },
    issuanceDate: '2026-09-18T00:00:00.000Z',
    credentialSubject: {
        id: 'did:key:learner',
        achievement: { name: 'First Aid', description: 'CPR and first aid' },
    },
} as unknown as VC;

const renderCard = (deferWalletQueries: boolean) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = (defer: boolean) => (
        <QueryClientProvider client={client}>
            <VCDisplayCardWrapper2
                credential={networkIssued}
                checkProof={false}
                titleOverride="First Aid"
                issuerOverride="Red Cross"
                deferWalletQueries={defer}
            />
        </QueryClientProvider>
    );
    const view = render(tree(deferWalletQueries));
    return { rerender: (defer: boolean) => view.rerender(tree(defer)) };
};

describe('VCDisplayCardWrapper2 with deferWalletQueries', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.initWallet.mockReturnValue(new Promise(() => {}));
    });

    it('renders a network-issued credential without building a wallet, then loads once released', async () => {
        const { rerender } = renderCard(true);

        expect(await screen.findByText('First Aid')).toBeTruthy();
        expect(screen.getByText('Red Cross')).toBeTruthy();
        // Let effects and enabled queries run.
        await new Promise(resolve => setTimeout(resolve, 50));
        expect(mocks.initWallet).not.toHaveBeenCalled();

        rerender(false);
        await waitFor(() => expect(mocks.initWallet).toHaveBeenCalled());
    });
});
