// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { persistQueryClientRestore } from '@tanstack/react-query-persist-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    init: vi.fn(),
    confirm: vi.fn(),
    toast: vi.fn(),
}));
vi.mock('learn-card-base', () => ({
    ToastTypeEnum: { Error: 'error', Success: 'success' },
    useConfirmation: () => host.confirm,
    useToast: () => ({ presentToast: host.toast }),
}));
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

import type { VC } from '@learncard/types';
import { setHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';
import { useAddCredentialToMyInfo } from './useAddCredentialToMyInfo';
import { createQueryPersister } from '../../helpers/createQueryPersister';

const ME = 'did:key:zMe';

/** A signed credential; the subject number and proof stand in for private claims. */
const signed = (slug: string, achievementType = 'Course') => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: `urn:uuid:${slug}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: ME,
        studentNumber: `claim-number-${slug}`,
        achievement: { achievementType, name: `Course ${slug}` },
    },
    proof: { type: 'Ed25519Signature2020', jws: `proof-value-${slug}` },
});

const WALLET: Record<string, ReturnType<typeof signed>> = {
    'lc:python': signed('python'),
    'lc:exam': signed('exam', 'ext:ExamAdjustments'),
};

const hcp = {
    credentials: {
        lookup: {
            mutate: vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
                items: sourceKeys.map(sourceKey => ({ sourceKey, state: 'new' })),
            })),
        },
        // The earlier flow's preview, so this test runs on it too.
        preview: {
            mutate: vi.fn(async ({ credentials }: { credentials: { uri: string }[] }) => ({
                items: credentials.map(({ uri }) => ({
                    uri,
                    state: 'new',
                    sensitive: uri === 'lc:exam',
                })),
            })),
        },
        add: { mutate: vi.fn(async () => ({ status: 'added', entryId: 'e1' })) },
    },
};

const wallet = {
    id: { did: () => ME },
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

const newClient = () =>
    new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });

const wrapperFor = (client: QueryClient) => {
    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return Wrapper;
};

const expectNoClaims = (blob: string) => {
    for (const slug of ['python', 'exam']) {
        expect(blob).not.toContain(`proof-value-${slug}`);
        expect(blob).not.toContain(`claim-number-${slug}`);
    }
    expect(blob).not.toContain('credentialSubject');
};

setHcpHeldCredentialsEnabled(true);

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.clearAllMocks();
});

describe('Add to My info while offline (LC-2419)', () => {
    it('persists no claims or proofs for paused check and add, and a restored one sends nothing', async () => {
        host.init.mockResolvedValue(wallet);
        const storage = memoryStorage();
        const { persister, persistNow } = createQueryPersister(storage, () => undefined);
        const client = newClient();
        const { result } = renderHook(() => useAddCredentialToMyInfo(), {
            wrapper: wrapperFor(client),
        });

        // Health information: the check runs online and asks the person to confirm.
        await act(async () => {
            await result.current(WALLET['lc:exam'] as unknown as VC, 'lc:exam');
        });
        expect(host.confirm).toHaveBeenCalledTimes(1);

        // Offline: the person confirms, so Add pauses, and a check for another credential
        // pauses before it runs.
        onlineManager.setOnline(false);
        await act(async () => {
            host.confirm.mock.calls[0]![0].onConfirm();
        });
        void result.current(WALLET['lc:python'] as unknown as VC, 'lc:python');
        await waitFor(() =>
            expect(
                client
                    .getMutationCache()
                    .getAll()
                    .filter(m => m.state.isPaused)
            ).toHaveLength(2)
        );
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();

        await persistNow(client);
        // The app closes before it comes back online.
        client.getMutationCache().clear();
        const blob = [...storage.data.values()].join('');
        expect(blob).toContain('"isPaused":true');
        expectNoClaims(blob);

        // Restart and come back online: the restored mutations have no function to run, so
        // they are dropped without sending anything. Add again works and sends one credential.
        const after = newClient();
        await persistQueryClientRestore({ queryClient: after, persister });
        expect(after.getMutationCache().getAll()).toHaveLength(2);
        expectNoClaims(
            JSON.stringify(
                after
                    .getMutationCache()
                    .getAll()
                    .map(m => m.state)
            )
        );
        onlineManager.setOnline(true);
        await act(async () => {
            await after.resumePausedMutations().catch(() => undefined);
        });
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();

        const again = renderHook(() => useAddCredentialToMyInfo(), { wrapper: wrapperFor(after) });
        await act(async () => {
            await again.result.current(WALLET['lc:python'] as unknown as VC, 'lc:python');
        });
        expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1);
        expect(hcp.credentials.add.mutate).toHaveBeenCalledWith({
            uri: 'lc:python',
            credential: WALLET['lc:python'],
        });
    });
});
