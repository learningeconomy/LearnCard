/**
 * @vitest-environment jsdom
 */

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager, useQuery } from '@tanstack/react-query';

import { walletStore } from '../stores/walletStore';
import { connectivityStore } from '../stores/connectivityStore';
import type { BespokeLearnCard } from '../types/learn-card';

// The own-profile query, uncached, whose request never comes back on its own.
vi.mock('../react-query/queries/queries', () => ({
    useGetProfile: () =>
        useQuery({
            queryKey: ['getProfile', '', undefined],
            queryFn: () => new Promise(() => {}),
        }),
}));

import { useAuthStatus } from './useAuthStatus';
import { useIsProfileRestoring } from './useIsProfileRestoring';

const renderWithQueryClient = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: React.PropsWithChildren) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => ({ status: useAuthStatus(), restoring: useIsProfileRestoring() }), {
        wrapper,
    });
};

describe('useIsProfileRestoring with a ready wallet and an uncached profile', () => {
    beforeEach(() => {
        walletStore.set.wallet({} as BespokeLearnCard);
        connectivityStore.set.status('unknown');
    });
    afterEach(() => {
        onlineManager.setOnline(true);
        walletStore.set.wallet(null);
        connectivityStore.set.status('unknown');
    });

    it('stops restoring when React Query pauses the profile request offline', async () => {
        onlineManager.setOnline(false);
        const { result } = renderWithQueryClient();

        // The gate still holds (loading), but the paused request isn't an active restore.
        await waitFor(() =>
            expect(result.current.status).toEqual({ tag: 'ready', profile: { tag: 'loading' } })
        );
        expect(result.current.restoring).toBe(false);
    });

    it('keeps restoring while the request is actually in flight online', async () => {
        onlineManager.setOnline(true);
        const { result } = renderWithQueryClient();

        await waitFor(() =>
            expect(result.current.status).toEqual({ tag: 'ready', profile: { tag: 'loading' } })
        );
        expect(result.current.restoring).toBe(true);
    });
});
