// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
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
    walletStore: {
        use: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) },
        get: { wallet: () => ({ id: { did: () => 'did:key:zProfile' } }) },
    },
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
import { setHcpHeldCredentialsEnabled } from './hcpHeldCredentialsGate';
import {
    enqueuePendingHcpForget,
    getPendingHcpForget,
    hasHcpEntriesFromCredentials,
    resetPendingHcpForgetForTests,
} from './pendingHcpForgetStore';
import { pendingOnDisk } from './testing/pendingOnDisk';
import { usePendingHcpForgetRetry } from './usePendingHcpForget';
import { useHcpCredentialChange } from './useHcpCredentials';

const DID = 'did:key:zProfile';
const RECORD = { id: 'r1', uri: 'lc:cred:1' };

const credential = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: 'urn:uuid:course',
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: DID,
        achievement: { achievementType: 'Course', name: 'Intro to Python' },
    },
    proof: { type: 'Ed25519Signature2020', jws: 'proof-value' },
};

const setup = () => {
    const walletUris = new Set<string>([RECORD.uri]);
    // What the brain keeps for the account: entry links by wallet URI, across devices.
    const links = new Map<string, string>();
    const forget = vi.fn(async ({ uris }: { uris: string[] }) => ({
        withdrawn: uris.flatMap(uri => {
            const entryId = links.get(uri);
            links.delete(uri);
            return entryId ? [entryId] : [];
        }),
    }));
    const add = vi.fn().mockResolvedValue({ status: 'added', entryId: 'e1' });
    const lookup = vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
        items: sourceKeys.map(sourceKey => ({ sourceKey, state: 'new' })),
    }));
    const getHcpClient = vi.fn(async () => ({
        credentials: {
            forget: { mutate: forget },
            add: { mutate: add },
            lookup: { mutate: lookup },
        },
    }));
    const wallet = {
        id: { did: () => DID },
        cache: { flushIndex: vi.fn().mockResolvedValue(true) },
        invoke: { getHcpClient, getProfile: async () => ({ did: DID }) },
        index: {
            LearnCloud: {
                get: vi.fn(async (query?: { uri?: string }) =>
                    query?.uri && walletUris.has(query.uri) ? [{ ...RECORD }] : []
                ),
                remove: vi.fn(async () => {
                    walletUris.delete(RECORD.uri);
                    return true;
                }),
            },
            SQLite: { get: vi.fn(async () => []), remove: vi.fn() },
        },
        read: { get: vi.fn(async () => credential) },
    };
    host.init.mockResolvedValue(wallet);
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { wallet, forget, add, lookup, getHcpClient, wrapper, links };
};

const deleteRecord = async (wrapper: React.FC<{ children: React.ReactNode }>) => {
    const { result } = renderHook(() => useDeleteCredentialRecord(), { wrapper });
    let error: unknown;
    await act(async () => {
        await result.current.mutateAsync({ ...RECORD } as never).catch(e => {
            error = e;
        });
    });
    return error;
};

const RetryHarness: React.FC = () => {
    usePendingHcpForgetRetry();
    return null;
};

beforeEach(() => {
    localStorage.clear();
    resetPendingHcpForgetForTests();
    setHcpHeldCredentialsEnabled(false);
});

afterEach(() => {
    cleanup();
    setHcpHeldCredentialsEnabled(false);
    vi.restoreAllMocks();
});

describe('enableHcpHeldCredentials off: the brain and the delete queue (LC-2419)', () => {
    it('withdraws the entry on a second device: flag off, no local marker, the entry exists account-wide', async () => {
        const { wallet, forget, links, wrapper } = setup();
        // Added on another device; this device never sent an Add and has no marker.
        links.set(RECORD.uri, 'entry-from-device-1');
        expect(hasHcpEntriesFromCredentials(DID)).toBe(false);

        await deleteRecord(wrapper);

        expect(wallet.index.LearnCloud.remove).toHaveBeenCalledWith('r1');
        await waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
        await waitFor(() => expect(links.has(RECORD.uri)).toBe(false));
        // Sent and confirmed: nothing left queued.
        await waitFor(() => expect(pendingOnDisk(DID)).toBeUndefined());
    });

    it('a delete with no derived entry is a harmless no-op on the brain, flag off', async () => {
        const { wallet, forget, wrapper } = setup();
        await deleteRecord(wrapper);
        expect(wallet.index.LearnCloud.remove).toHaveBeenCalledWith('r1');
        await waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
        await expect(forget.mock.results[0]!.value).resolves.toEqual({ withdrawn: [] });
        await waitFor(() => expect(pendingOnDisk(DID)).toBeUndefined());
    });

    it('queues the withdrawal when the brain is down, flag off and no marker, and sends it later', async () => {
        const { forget, links, wrapper } = setup();
        links.set(RECORD.uri, 'entry-from-device-1');
        forget.mockRejectedValueOnce(new Error('offline'));
        await deleteRecord(wrapper);
        await waitFor(() => expect(pendingOnDisk(DID)?.uris).toEqual([RECORD.uri]));
        expect(links.has(RECORD.uri)).toBe(true);

        render(<RetryHarness />, { wrapper });
        await waitFor(() => expect(links.has(RECORD.uri)).toBe(false));
        await waitFor(() => expect(pendingOnDisk(DID)).toBeUndefined());
    });

    describe('storage unavailable: the intent cannot be saved', () => {
        const withBlockedStorage = async (run: () => Promise<void>) => {
            const blocked = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
                throw new DOMException('quota', 'QuotaExceededError');
            });
            try {
                await run();
            } finally {
                blocked.mockRestore();
            }
        };

        it('(a) forget succeeds first, so the delete proceeds and the entry is withdrawn', async () => {
            const { wallet, forget, links, wrapper } = setup();
            links.set(RECORD.uri, 'entry-from-device-1');
            let error: unknown;
            await withBlockedStorage(async () => {
                error = await deleteRecord(wrapper);
            });
            expect(error).toBeUndefined();
            expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] });
            expect(links.has(RECORD.uri)).toBe(false);
            expect(wallet.index.LearnCloud.remove).toHaveBeenCalledWith('r1');
            // Withdrawn before the source was deleted, so an interruption can't lose it.
            expect(forget.mock.invocationCallOrder[0]!).toBeLessThan(
                wallet.index.LearnCloud.remove.mock.invocationCallOrder[0]!
            );
        });

        it('(b) the brain says there is nothing to withdraw, so the delete proceeds', async () => {
            const { wallet, forget, wrapper } = setup();
            let error: unknown;
            await withBlockedStorage(async () => {
                error = await deleteRecord(wrapper);
            });
            expect(error).toBeUndefined();
            expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] });
            await expect(forget.mock.results[0]!.value).resolves.toEqual({ withdrawn: [] });
            expect(wallet.index.LearnCloud.remove).toHaveBeenCalledWith('r1');
        });

        it('(c) the brain is down, so the delete is refused and the source credential stays', async () => {
            const { wallet, forget, links, wrapper } = setup();
            links.set(RECORD.uri, 'entry-from-device-1');
            forget.mockRejectedValue(new Error('offline'));
            let error: unknown;
            await withBlockedStorage(async () => {
                error = await deleteRecord(wrapper);
            });
            expect(String(error)).toContain("Couldn't save a record of this deletion");
            expect(wallet.index.LearnCloud.remove).not.toHaveBeenCalled();
            expect(links.has(RECORD.uri)).toBe(true);
        });
    });

    it('does the same delete work on: queues, then withdraws', async () => {
        setHcpHeldCredentialsEnabled(true);
        const { forget, wrapper } = setup();
        await deleteRecord(wrapper);
        await waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
    });

    it('still withdraws the entry when this profile already added one, and nothing is dropped', async () => {
        setHcpHeldCredentialsEnabled(true);
        const first = setup();
        const change = renderHook(() => useHcpCredentialChange(), { wrapper: first.wrapper });
        await act(async () => {
            await change.result.current.mutateAsync({ kind: 'add', uri: 'lc:added' });
        });
        expect(first.add).toHaveBeenCalledTimes(1);
        expect(hasHcpEntriesFromCredentials(DID)).toBe(true);
        cleanup();

        // The flag is turned off later; the entry is still there to withdraw.
        setHcpHeldCredentialsEnabled(false);
        const { forget, wrapper } = setup();
        await deleteRecord(wrapper);
        await waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: [RECORD.uri] }));
        expect(pendingOnDisk(DID)?.uris ?? []).toEqual([]);
    });

    it('keeps queued withdrawals on disk, and retries them, while off', async () => {
        enqueuePendingHcpForget(DID, ['lc:old']);
        const { forget, wrapper } = setup();
        forget.mockRejectedValue(new Error('offline'));

        const view = render(<RetryHarness />, { wrapper });
        await waitFor(() => expect(forget).toHaveBeenCalledWith({ uris: ['lc:old'] }));
        // Failed: still saved, with a backoff, not discarded.
        await waitFor(() => expect(getPendingHcpForget(DID)?.attempts).toBe(1));
        expect(pendingOnDisk(DID)?.uris).toEqual(['lc:old']);
        view.unmount();

        // A later session, still off: it goes out and the record is cleared.
        forget.mockResolvedValue({ withdrawn: [] });
        render(<RetryHarness />, { wrapper });
        await waitFor(() => expect(pendingOnDisk(DID)).toBeUndefined());
        expect(forget).toHaveBeenLastCalledWith({ uris: ['lc:old'] });
    });

    it('sends nothing to the brain from check, add or dismiss', async () => {
        const { getHcpClient, add, lookup, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        for (const change of [
            { kind: 'check', uri: 'lc:added' },
            { kind: 'add', uri: 'lc:added' },
            { kind: 'dismiss', uri: 'lc:added', sourceKey: 'urn:uuid:course' },
        ] as const)
            await act(async () => {
                await expect(result.current.mutateAsync(change)).rejects.toThrow(/not turned on/);
            });
        expect(getHcpClient).not.toHaveBeenCalled();
        expect(add).not.toHaveBeenCalled();
        expect(lookup).not.toHaveBeenCalled();
        expect(hasHcpEntriesFromCredentials(DID)).toBe(false);
    });
});
