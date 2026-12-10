// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('learn-card-base/hooks/useWallet', () => ({
    useWallet: () => ({ initWallet: host.init }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: {
        use: { switchedDid: () => undefined },
        get: { switchedDid: () => undefined },
    },
    walletStore: {
        use: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
        get: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
    },
}));

import {
    useHcpCredentialChange,
    useHcpCredentialStatus,
    useHcpCredentialSuggestions,
} from 'learn-card-base/hcp/useHcpCredentials';
import { createQueryPersister } from '../../helpers/createQueryPersister';
import { setHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';

const ME = 'did:key:zMe';

/** A signed wallet credential; its description and subject number stand in for claims. */
const signed = (slug: string) => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: `urn:uuid:${slug}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: ME,
        studentNumber: `claim-number-${slug}`,
        achievement: { achievementType: 'Course', name: `Course ${slug}` },
    },
    proof: { type: 'Ed25519Signature2020', jws: `proof-value-${slug}` },
});

const WALLET: Record<string, ReturnType<typeof signed>> = {
    'lc:python': signed('python'),
    'lc:data': signed('data'),
    'lc:design': signed('design'),
    'lc:added': signed('added'),
};

const hcp = {
    credentials: {
        // Source keys in, states out: what the brain answers about each credential.
        lookup: {
            mutate: vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
                items: sourceKeys.map(sourceKey =>
                    sourceKey === 'urn:uuid:added'
                        ? { sourceKey, state: 'added', entryId: 'e1' }
                        : { sourceKey, state: 'new' }
                ),
            })),
        },
        // The earlier flow's server preview, answered the same way, so this test also runs on it.
        preview: {
            mutate: vi.fn(async ({ credentials }: { credentials: { uri: string }[] }) => ({
                items: credentials.map(({ uri }) =>
                    uri === 'lc:added'
                        ? { uri, state: 'added', entryId: 'e1', name: 'Course added' }
                        : {
                              uri,
                              state: 'new',
                              autoSuggest: true,
                              sourceKey: `urn:uuid:${uri.slice(3)}`,
                              statement: `Earned ${uri}`,
                          }
                ),
            })),
        },
        add: { mutate: vi.fn(async () => ({ status: 'added', entryId: 'e2' })) },
        status: { mutate: async () => ({ withdrawn: [], suspended: ['e1'] }) },
    },
};

const wallet = {
    id: { did: () => ME },
    index: {
        LearnCloud: {
            getPage: vi.fn(async ({ category }: { category: string }) => ({
                records:
                    category === 'Achievement' ? Object.keys(WALLET).map(uri => ({ uri })) : [],
            })),
        },
    },
    read: { get: vi.fn(async (uri: string) => WALLET[uri]) },
    invoke: {
        getHcpClient: async () => hcp,
        getProfile: async () => ({ did: 'did:web:network.example:users:me' }),
    },
};

const memoryStorage = () => {
    const data = new Map<string, string>();
    return {
        data,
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
    change: useHcpCredentialChange(),
});

setHcpHeldCredentialsEnabled(true);

afterEach(() => {
    cleanup();
    host.init.mockReset();
    vi.clearAllMocks();
});

describe('My info credential suggestions across a reload (LC-2419)', () => {
    it('persists no claims or proofs, restores the lookups, and Add sends just the picked credential', async () => {
        const storage = memoryStorage();
        const { persister, persistNow } = createQueryPersister(storage, () => undefined);

        // First session: open My info over a wallet with several credentials, then save the
        // cache the way the app does.
        host.init.mockResolvedValue(wallet);
        const before = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const first = renderHook(useMyInfoCredentialQueries, { wrapper: wrapperFor(before) });
        await waitFor(() => expect(first.result.current.status.isSuccess).toBe(true));
        await waitFor(() => expect(first.result.current.suggestions.isSuccess).toBe(true));
        expect(first.result.current.suggestions.data?.suggestions).toHaveLength(3);
        await persistNow(before);
        first.unmount();

        // Nothing from the credentials beyond what My info shows reached the saved blob.
        const blob = [...storage.data.values()].join('');
        expect(blob).toContain('lc:python');
        for (const slug of ['python', 'data', 'design', 'added']) {
            expect(blob).not.toContain(`proof-value-${slug}`);
            expect(blob).not.toContain(`claim-number-${slug}`);
        }
        expect(blob).not.toContain('credentialSubject');
        expect(blob).not.toContain('"proof"');

        // Reload: restore through the persister and render from the restored cache.
        const after = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        await persistQueryClientRestore({ queryClient: after, persister });
        const second = renderHook(useMyInfoCredentialQueries, { wrapper: wrapperFor(after) });

        const { status, suggestions } = second.result.current;
        expect(suggestions.data?.addedFrom.get('e1')).toMatchObject({ name: 'Course added' });
        expect(suggestions.data?.addedFrom.get('missing')).toBeUndefined();
        expect(status.data?.suspended.has('e1')).toBe(true);
        expect(status.data?.suspended.has('e2')).toBe(false);

        // Add the second suggestion: resolved from the wallet now, and the only one sent.
        const picked = suggestions.data!.suggestions.find(s => s.uri === 'lc:data')!;
        hcp.credentials.add.mutate.mockClear();
        wallet.read.get.mockClear();
        await act(async () => {
            await second.result.current.change.mutateAsync({ kind: 'add', uri: picked.uri });
        });
        expect(wallet.read.get).toHaveBeenCalledWith('lc:data');
        expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1);
        expect(hcp.credentials.add.mutate).toHaveBeenCalledWith({
            uri: 'lc:data',
            credential: WALLET['lc:data'],
        });
    });
});
