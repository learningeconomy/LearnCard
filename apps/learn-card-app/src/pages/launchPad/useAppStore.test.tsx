import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAppStore } from './useAppStore';

const mocks = vi.hoisted(() => ({
    authSettled: false,
    isLoggedIn: true,
    initWallet: vi.fn(),
    isAppInstalled: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    useWallet: () => ({ initWallet: mocks.initWallet }),
    useIsLoggedIn: () => mocks.isLoggedIn,
}));
vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => mocks.authSettled }));
vi.mock('learn-card-base/helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({ appStore: {} }),
}));

describe('useIsAppInstalled', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authSettled = false;
        mocks.isLoggedIn = true;
        mocks.isAppInstalled.mockResolvedValue(true);
        mocks.initWallet.mockResolvedValue({ invoke: { isAppInstalled: mocks.isAppInstalled } });
    });

    it('waits for the account to restore before starting the wallet', async () => {
        const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const wrapper = ({ children }: React.PropsWithChildren) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
        );
        const { result, rerender } = renderHook(() => useAppStore().useIsAppInstalled('library'), {
            wrapper,
        });

        // The persisted user says signed in, but the wallet is still restoring.
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(mocks.initWallet).not.toHaveBeenCalled();
        expect(result.current.fetchStatus).toBe('idle');

        mocks.authSettled = true;
        rerender();
        await waitFor(() => expect(result.current.data).toBe(true));
        expect(mocks.isAppInstalled).toHaveBeenCalledWith('library');
    });
});
