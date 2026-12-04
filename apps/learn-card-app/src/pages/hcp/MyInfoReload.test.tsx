// @vitest-environment happy-dom
import React from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('learn-card-base/hooks/useWallet', () => ({
    useWallet: () => ({ initWallet: host.init }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { use: { switchedDid: () => undefined } },
}));

import {
    useHcpCredentialStatus,
    useHcpCredentialSuggestions,
} from 'learn-card-base/hcp/useHcpCredentials';
import { createQueryPersister } from '../../helpers/createQueryPersister';

const signed = { id: 'lc:added', type: ['VerifiableCredential'], proof: { jws: 'x' } };

const wallet = {
    index: {
        LearnCloud: {
            getPage: vi.fn(async ({ category }: { category: string }) => ({
                records: category === 'Achievement' ? [{ uri: 'lc:added' }] : [],
            })),
        },
    },
    read: { get: vi.fn(async () => signed) },
    invoke: {
        getHcpClient: async () => ({
            credentials: {
                preview: {
                    mutate: async () => ({
                        items: [{ uri: 'lc:added', state: 'added', entryId: 'e1', name: 'Added' }],
                    }),
                },
                status: { mutate: async () => ({ withdrawn: [], suspended: ['e1'] }) },
            },
        }),
    },
};

const memoryStorage = () => {
    const data = new Map<string, string>();
    return {
        getItem: async (key: string) => data.get(key) ?? null,
        setItem: async (key: string, value: string) => void data.set(key, value),
        removeItem: async (key: string) => void data.delete(key),
    };
};

const wrapperFor = (client: QueryClient) => {
    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return Wrapper;
};

const useMyInfoCredentialQueries = () => ({
    status: useHcpCredentialStatus(),
    suggestions: useHcpCredentialSuggestions(),
});

afterEach(() => {
    cleanup();
    host.init.mockReset();
});

describe('My info credential lookups after a reload (LC-2419)', () => {
    it('still finds the source credential and suspension from a cache restored by the app persister', async () => {
        const storage = memoryStorage();
        const { persister, persistNow } = createQueryPersister(storage, () => undefined);

        // First session: load both queries, then save the cache the way the app does.
        host.init.mockResolvedValue(wallet);
        const before = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const first = renderHook(useMyInfoCredentialQueries, { wrapper: wrapperFor(before) });
        await waitFor(() => expect(first.result.current.status.isSuccess).toBe(true));
        await waitFor(() => expect(first.result.current.suggestions.isSuccess).toBe(true));
        await persistNow(before);
        first.unmount();

        // Reload: restore through the persister. The wallet isn't ready yet, so the screen
        // renders from the restored cache alone.
        host.init.mockReturnValue(new Promise(() => undefined));
        const after = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        await persistQueryClientRestore({ queryClient: after, persister });
        const second = renderHook(useMyInfoCredentialQueries, { wrapper: wrapperFor(after) });

        const { status, suggestions } = second.result.current;
        expect(suggestions.data?.addedFrom.get('e1')).toMatchObject({ name: 'Added' });
        expect(suggestions.data?.addedFrom.get('missing')).toBeUndefined();
        expect(status.data?.suspended.has('e1')).toBe(true);
        expect(status.data?.suspended.has('e2')).toBe(false);
    });
});
