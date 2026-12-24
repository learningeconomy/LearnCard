// @vitest-environment jsdom
import React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    wallet: null as object | null,
    initWallet: vi.fn(),
    newModal: vi.fn(),
    ownProfile: {
        profileId: 'teen',
        displayName: 'Teen',
        dob: `${new Date().getFullYear() - 14}-01-01`,
        country: 'DE',
    },
}));

// Stands in for learn-card-base's useGetProfile: the own profile comes from the persisted cache,
// and a read by profile ID goes through initWallet(), as the real query does.
vi.mock('learn-card-base', () => ({
    ModalTypes: { FullScreen: 'FullScreen' },
    useModal: () => ({ newModal: mocks.newModal, closeModal: vi.fn() }),
    useIsLoggedIn: () => true,
    useGetProfile: (profileId?: string, enabled = true) =>
        useQuery({
            queryKey: ['getProfile', profileId],
            enabled,
            queryFn: async () => {
                if (!profileId) return mocks.ownProfile;
                await mocks.initWallet();
                return { ...mocks.ownProfile, approved: false };
            },
        }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    walletStore: { use: { wallet: () => mocks.wallet } },
}));
vi.mock(
    'apps/learn-card-app/src/components/onboarding/onboardingNetworkForm/components/EUParentalConsentModalContent',
    () => ({ default: () => null })
);

import { useEUParentalConsentModal } from './useEUParentalConsentModal';

const renderConsent = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return renderHook(() => useEUParentalConsentModal(), {
        wrapper: ({ children }: React.PropsWithChildren) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
    });
};

describe('useEUParentalConsentModal during account restoration', () => {
    beforeEach(() => {
        mocks.wallet = null;
        mocks.initWallet.mockReset().mockResolvedValue({});
        mocks.newModal.mockReset();
    });
    afterEach(cleanup);

    it('does not start the wallet from the cached own profile, then checks once it is back', async () => {
        const { result, rerender } = renderConsent();

        // The cached own profile is there; neither the fresh read nor its mount refetch runs.
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(mocks.initWallet).not.toHaveBeenCalled();
        await expect(result.current.handlePresentEUParentalConsentModal()).resolves.toEqual({
            prompted: false,
        });
        expect(mocks.initWallet).not.toHaveBeenCalled();

        mocks.wallet = {};
        rerender();

        await waitFor(() => expect(mocks.initWallet).toHaveBeenCalled());
        await waitFor(async () =>
            expect(await result.current.handlePresentEUParentalConsentModal()).toEqual({
                prompted: true,
            })
        );
        expect(mocks.newModal).toHaveBeenCalledOnce();
    });
});
