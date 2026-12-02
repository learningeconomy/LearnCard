// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('../hooks/useWallet', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: { use: { switchedDid: () => undefined } },
}));

import { forgetHcpCredentials } from './forgetHcpCredentials';
import {
    useHcpCredentialChange,
    useHcpCredentialStatus,
    useHcpCredentialSuggestions,
} from './useHcpCredentials';

const signed = (id: string) => ({ id, type: ['VerifiableCredential'], proof: { jws: 'x' } });

const setup = () => {
    const hcp = {
        credentials: {
            preview: {
                mutate: vi.fn(async ({ credentials }: { credentials: { uri: string }[] }) => ({
                    items: credentials.map(({ uri }) =>
                        uri === 'lc:added'
                            ? { uri, state: 'added', entryId: 'urn:uuid:e1', name: 'Added' }
                            : uri === 'lc:social'
                              ? { uri, state: 'new', autoSuggest: false }
                              : { uri, state: 'new', autoSuggest: true, sourceKey: uri }
                    ),
                })),
            },
            add: { mutate: vi.fn().mockResolvedValue({ status: 'added', entryId: 'urn:uuid:e2' }) },
            dismiss: { mutate: vi.fn().mockResolvedValue({ status: 'dismissed' }) },
            status: {
                mutate: vi.fn().mockResolvedValue({ withdrawn: [], suspended: ['urn:uuid:e1'] }),
            },
            forget: { mutate: vi.fn().mockResolvedValue({ withdrawn: [] }) },
        },
    };
    const records: Record<string, { uri: string }[]> = {
        Achievement: [{ uri: 'lc:new' }, { uri: 'lc:added' }, { uri: 'lc:unsigned' }],
        'Work History': [{ uri: 'lc:social' }, { uri: 'lc:new' }],
    };
    const wallet = {
        invoke: { getHcpClient: vi.fn().mockResolvedValue(hcp) },
        index: {
            LearnCloud: {
                getPage: vi.fn(async ({ category }: { category: string }) => ({
                    records: records[category] ?? [],
                })),
                get: vi.fn(),
            },
        },
        read: {
            get: vi.fn(async (uri: string) =>
                uri === 'lc:unsigned' ? { id: uri, type: ['VerifiableCredential'] } : signed(uri)
            ),
        },
    };
    host.init.mockResolvedValue(wallet);
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { hcp, wallet, wrapper };
};

afterEach(() => {
    cleanup();
    host.init.mockReset();
});

describe('HCP credential hooks (LC-2419)', () => {
    it('stages only new, auto-suggested, signed credentials, once each', async () => {
        const { hcp, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialSuggestions(), { wrapper });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        expect(hcp.credentials.preview.mutate).toHaveBeenCalledWith({
            credentials: [
                { uri: 'lc:new', credential: signed('lc:new') },
                { uri: 'lc:added', credential: signed('lc:added') },
                { uri: 'lc:social', credential: signed('lc:social') },
            ],
        });
        expect(result.current.data?.suggestions.map(s => s.item.uri)).toEqual(['lc:new']);
        expect(result.current.data?.suggestions[0]?.held).toEqual({
            uri: 'lc:new',
            credential: signed('lc:new'),
        });
        expect(result.current.data?.addedFrom.get('urn:uuid:e1')).toMatchObject({ name: 'Added' });
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
    });

    it('reports suspended entries from status', async () => {
        const { wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialStatus(), { wrapper });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect([...(result.current.data?.suspended ?? [])]).toEqual(['urn:uuid:e1']);
    });

    it('adds with health confirmation only when asked, and dismisses', async () => {
        const { hcp, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        const held = { uri: 'lc:new', credential: signed('lc:new') };
        await act(() => result.current.mutateAsync({ kind: 'add', held }));
        await act(() => result.current.mutateAsync({ kind: 'add', held, confirmSensitive: true }));
        await act(() =>
            result.current.mutateAsync({ kind: 'dismiss', sourceKey: 'k', uri: 'lc:new' })
        );
        expect(hcp.credentials.add.mutate).toHaveBeenNthCalledWith(1, held);
        expect(hcp.credentials.add.mutate).toHaveBeenNthCalledWith(2, {
            ...held,
            confirmSensitive: true,
        });
        expect(hcp.credentials.dismiss.mutate).toHaveBeenCalledWith({
            sourceKey: 'k',
            uri: 'lc:new',
        });
    });
});

describe('forgetHcpCredentials', () => {
    it('withdraws entries for the deleted URIs, deduped', async () => {
        const { hcp, wallet } = setup();
        await forgetHcpCredentials(wallet, ['lc:a', 'lc:a', undefined, 'lc:b']);
        expect(hcp.credentials.forget.mutate).toHaveBeenCalledWith({ uris: ['lc:a', 'lc:b'] });
    });

    it('never throws: no client, or the brain fails', async () => {
        await expect(forgetHcpCredentials(undefined, ['lc:a'])).resolves.toBeUndefined();
        await expect(forgetHcpCredentials({ invoke: {} }, ['lc:a'])).resolves.toBeUndefined();
        const { hcp, wallet } = setup();
        hcp.credentials.forget.mutate.mockRejectedValue(new Error('offline'));
        await expect(forgetHcpCredentials(wallet, ['lc:a'])).resolves.toBeUndefined();
    });
});
