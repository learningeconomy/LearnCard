// @vitest-environment jsdom

import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// Review 6416880479 (P2): a cold signed-out Claim Boost used to build a throwaway demo wallet to
// look up the issuer profile. Signed-out profile lookups must go through the anonymous client.
const host = vi.hoisted(() => ({
    loggedIn: false,
    initWallet: vi.fn(),
    generatePK: vi.fn(),
    getOtherProfile: vi.fn(),
    walletGetProfile: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    useWallet: () => ({ initWallet: host.initWallet }),
    useIsLoggedIn: () => host.loggedIn,
    useCurrentUser: () => null,
    switchedProfileStore: { use: { switchedDid: () => undefined } },
}));

vi.mock('../../stores/walletStore', () => ({
    walletStore: { use: { wallet: () => null } },
}));

vi.mock('../../helpers/walletHelpers', () => ({
    getBespokeLearnCard: vi.fn(),
    generatePK: host.generatePK,
}));

vi.mock('../../helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({
        profile: { getOtherProfile: { query: host.getOtherProfile } },
    }),
}));

vi.mock('../../logging/logger', () => ({
    getLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

import { useGetProfile } from './queries';

const createWrapper = () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return function Wrapper({ children }: { children: React.ReactNode }) {
        return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
    };
};

describe('useGetProfile signed-out issuer lookup', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        host.loggedIn = false;
    });

    it('reads another profile through the anonymous client without building a wallet', async () => {
        host.getOtherProfile.mockResolvedValue({
            profileId: 'issuer-profile',
            displayName: 'Issuer',
        });

        const { result } = renderHook(() => useGetProfile('issuer-profile'), {
            wrapper: createWrapper(),
        });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual({ profileId: 'issuer-profile', displayName: 'Issuer' });
        expect(host.getOtherProfile).toHaveBeenCalledWith({ profileId: 'issuer-profile' });
        expect(host.initWallet).not.toHaveBeenCalled();
        expect(host.generatePK).not.toHaveBeenCalled();
    });

    it('still reads through the signed-in wallet when logged in', async () => {
        host.loggedIn = true;
        host.initWallet.mockResolvedValue({ invoke: { getProfile: host.walletGetProfile } });
        host.walletGetProfile.mockResolvedValue({
            profileId: 'issuer-profile',
            displayName: 'Issuer',
        });

        const { result } = renderHook(() => useGetProfile('issuer-profile'), {
            wrapper: createWrapper(),
        });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(host.walletGetProfile).toHaveBeenCalledWith('issuer-profile');
        expect(host.getOtherProfile).not.toHaveBeenCalled();
    });
});
