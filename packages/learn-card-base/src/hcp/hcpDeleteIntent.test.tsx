// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../hooks/useWallet', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: {
        get: { switchedDid: () => undefined },
        use: { switchedDid: () => undefined },
    },
    walletStore: { use: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) } },
}));
vi.mock('../react-query/mutations/syncAllCredentials', () => ({
    useSyncAllCredentialsToContractsMutation: () => ({}),
}));
vi.mock('../react-query/mutations/ai-passport', () => ({
    queueAiInsightCredentialRefresh: vi.fn(),
}));
vi.mock('../react-query/mutations/pruneConsentFlowDeletedCredentials', () => ({
    deleteCredentialFromAllContracts: vi.fn(),
}));
vi.mock('../hooks/useToast', () => ({
    ToastTypeEnum: { Error: 'error' },
    useToast: () => ({ presentToast: vi.fn() }),
}));
vi.mock('../react-query/queries/queries', () => ({ invalidateBoostRecipientQueries: vi.fn() }));
vi.mock('../react-query/connectionPrompts', () => ({ connectionPromptKeys: {} }));
vi.mock('../logging/logger', () => ({
    getLogger: () => ({ debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
}));

import { useDeleteCredentialRecord } from '../react-query/mutations/mutations';
import { beginHcpDeleteIntent, forgetInFlightHcpDeletesForTests } from './forgetHcpCredentials';
import { getPendingHcpForget, resetPendingHcpForgetForTests } from './pendingHcpForgetStore';
import { usePendingHcpForgetRetry } from './usePendingHcpForget';

const DID = 'did:key:zProfile';
const RECORD = { id: 'r1', uri: 'lc:cred:1' };

/** A wallet whose remote index holds `walletUris`, with a SQLite cleanup we can stall. */
const setup = () => {
    const walletUris = new Set<string>([RECORD.uri]);
    const forget = vi.fn().mockResolvedValue({ withdrawn: [] });
    const remove = vi.fn(async () => {
        walletUris.delete(RECORD.uri);
        return true;
    });
    const get = vi.fn(async (query?: { uri?: string }) =>
        query?.uri && walletUris.has(query.uri) ? [{ ...RECORD }] : []
    );
    let releaseSqlite!: () => void;
    const sqliteGate = new Promise<unknown[]>(resolve => {
        releaseSqlite = () => resolve([]);
    });
    const sqliteGet = vi.fn(() => sqliteGate);
    const wallet = {
        id: { did: () => DID },
        cache: { flushIndex: vi.fn().mockResolvedValue(true) },
        invoke: { getHcpClient: async () => ({ credentials: { forget: { mutate: forget } } }) },
        index: {
            LearnCloud: { get, remove },
            SQLite: { get: sqliteGet, remove: vi.fn() },
        },
    };
    host.init.mockResolvedValue(wallet);
    return { wallet, walletUris, forget, remove, get, releaseSqlite };
};

const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider
        client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}
    >
        {children}
    </QueryClientProvider>
);

const RetryHarness: React.FC = () => {
    usePendingHcpForgetRetry();
    return null;
};

/** Simulates closing the app mid-delete and reopening it: in-memory state is gone. */
const restart = async () => {
    cleanup();
    forgetInFlightHcpDeletesForTests();
    const store = await import('./pendingHcpForgetStore');
    store.forgetInMemoryPendingHcpForgetForTests();
};

const stored = () => JSON.parse(localStorage.getItem('learn-card-pending-hcp-forget') ?? '{}')[DID];

beforeEach(() => {
    localStorage.clear();
    resetPendingHcpForgetForTests();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('withdrawal intent saved before the wallet delete', () => {
    it('resumes and completes the withdrawal after a stop between the remote delete and cleanup', async () => {
        const { remove, releaseSqlite, forget } = setup();
        const { result } = renderHook(() => useDeleteCredentialRecord(), { wrapper });

        act(() => {
            void result.current.mutateAsync({ ...RECORD, skipPostDeleteCleanup: true } as never);
        });
        await vi.waitFor(() => expect(remove).toHaveBeenCalledWith('r1'));
        // Remote delete has returned; the mutation is now stuck in SQLite cleanup.
        await vi.waitFor(() => expect(stored()?.intents ?? stored()?.uris).toBeTruthy());

        await restart();
        releaseSqlite();

        render(<RetryHarness />);
        await vi.waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
        expect(getPendingHcpForget(DID)).toBeUndefined();
    });

    it('reconciles an intent left unconfirmed when the app stops right after the remote delete', async () => {
        const { wallet, walletUris, forget, releaseSqlite } = setup();
        releaseSqlite();
        // Intent saved, remote delete committed, app stopped before the intent was settled.
        beginHcpDeleteIntent(wallet, RECORD.uri, [RECORD.uri]);
        walletUris.delete(RECORD.uri);
        expect(stored()?.intents).toHaveLength(1);
        expect(stored()?.uris).toEqual([]);

        await restart();
        render(<RetryHarness />);
        await vi.waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
        expect(getPendingHcpForget(DID)).toBeUndefined();
    });

    it('keeps an unconfirmed intent when the wallet cannot be checked, and retries later', async () => {
        const { wallet, get, forget, releaseSqlite } = setup();
        releaseSqlite();
        beginHcpDeleteIntent(wallet, RECORD.uri, [RECORD.uri]);
        get.mockRejectedValue(new Error('offline'));

        await restart();
        render(<RetryHarness />);
        await vi.waitFor(() => expect(get).toHaveBeenCalled());
        expect(forget).not.toHaveBeenCalled();
        expect(stored()?.intents).toHaveLength(1);
    });

    it('does not withdraw when the remote delete fails and the credential is still there', async () => {
        const { remove, walletUris, forget, releaseSqlite } = setup();
        remove.mockRejectedValue(new Error('network down'));
        releaseSqlite();
        const { result } = renderHook(() => useDeleteCredentialRecord(), { wrapper });

        await act(async () => {
            await result.current
                .mutateAsync({ ...RECORD, skipPostDeleteCleanup: true } as never)
                .catch(() => undefined);
        });
        expect(walletUris.has(RECORD.uri)).toBe(true);

        await restart();
        render(<RetryHarness />);
        await act(async () => {
            await new Promise(resolve => setTimeout(resolve, 50));
        });
        expect(forget).not.toHaveBeenCalled();
        expect(getPendingHcpForget(DID)).toBeUndefined();
    });

    it('refuses the delete when the intent cannot be saved to disk', async () => {
        const { remove, forget, releaseSqlite } = setup();
        releaseSqlite();
        vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
            throw new DOMException('quota', 'QuotaExceededError');
        });
        const { result } = renderHook(() => useDeleteCredentialRecord(), { wrapper });

        let error: unknown;
        await act(async () => {
            await result.current
                .mutateAsync({ ...RECORD, skipPostDeleteCleanup: true } as never)
                .catch(e => {
                    error = e;
                });
        });
        expect(String(error)).toContain("Couldn't save a record of this deletion");
        expect(remove).not.toHaveBeenCalled();
        expect(forget).not.toHaveBeenCalled();
    });
});
