// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    switchedDid: 'did:web:parent' as string | undefined,
    init: vi.fn(),
}));
vi.mock('learn-card-base', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../../stores/walletStore', () => ({
    switchedProfileStore: {
        get: { switchedDid: () => host.switchedDid },
        use: { switchedDid: () => host.switchedDid },
    },
}));
vi.mock('./syncAllCredentials', () => ({ useSyncAllCredentialsToContractsMutation: () => ({}) }));
vi.mock('./ai-passport', () => ({ queueAiInsightCredentialRefresh: vi.fn() }));
vi.mock('./pruneConsentFlowDeletedCredentials', () => ({
    deleteCredentialFromAllContracts: vi.fn(),
}));
vi.mock('../../hooks/useToast', () => ({
    ToastTypeEnum: { Error: 'error' },
    useToast: () => ({ presentToast: vi.fn() }),
}));
vi.mock('../queries/queries', () => ({ invalidateBoostRecipientQueries: vi.fn() }));
vi.mock('../connectionPrompts', () => ({ connectionPromptKeys: {} }));
vi.mock('../../logging/logger', () => ({
    getLogger: () => ({ debug: vi.fn(), error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
}));

import { useDeleteCredentialRecord } from './mutations';
import { setHcpHeldCredentialsEnabled } from '../../hcp/hcpHeldCredentialsGate';
import {
    enqueuePendingHcpForget,
    getPendingHcpForget,
    resetPendingHcpForgetForTests,
} from '../../hcp/pendingHcpForgetStore';

afterEach(() => {
    cleanup();
    host.switchedDid = 'did:web:parent';
    resetPendingHcpForgetForTests();
});

setHcpHeldCredentialsEnabled(true);

describe('useDeleteCredentialRecord My info withdrawal owner (LC-2419)', () => {
    it("withdraws under the profile that started the delete and leaves the switched-to profile's queue alone", async () => {
        const PARENT = 'did:web:parent';
        const CHILD = 'did:web:child';
        resetPendingHcpForgetForTests();
        // The child profile has its own withdrawal waiting for its own wallet.
        enqueuePendingHcpForget(CHILD, ['lc:child:1']);

        let finishRemove!: () => void;
        const forget = vi.fn(async (_input: { uris: string[] }) => ({ withdrawn: [] }));
        const parentWallet = {
            id: { did: () => 'did:key:reader' },
            cache: { flushIndex: vi.fn(async () => undefined) },
            invoke: {
                getHcpClient: async () => ({ credentials: { forget: { mutate: forget } } }),
            },
            index: {
                LearnCloud: {
                    get: vi.fn(async () => []),
                    remove: vi.fn(
                        () =>
                            new Promise<boolean>(resolve => {
                                finishRemove = () => resolve(true);
                            })
                    ),
                },
            },
        };
        host.init.mockResolvedValue(parentWallet);

        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
        });
        const record = { id: 'r1', uri: 'lc:uri:1', category: 'Achievement' } as never;
        const wrapper = ({ children }: { children: React.ReactNode }) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        );
        const { result } = renderHook(() => useDeleteCredentialRecord(), { wrapper });

        let settled!: Promise<unknown>;
        act(() => {
            settled = result.current.mutateAsync(record).catch(() => undefined);
        });
        await vi.waitFor(() => expect(parentWallet.index.LearnCloud.remove).toHaveBeenCalled());
        expect(getPendingHcpForget(PARENT)?.intents).toHaveLength(1);

        // The person switches to the child profile while the parent's delete is in flight.
        host.switchedDid = CHILD;
        finishRemove();
        await act(async () => {
            await settled;
        });
        await vi.waitFor(() => expect(getPendingHcpForget(PARENT)).toBeUndefined());

        // Only the parent's withdrawal went out, through the parent's wallet.
        const sent = forget.mock.calls.flatMap(([input]) => input.uris);
        expect(sent).toEqual(['lc:uri:1']);
        expect(getPendingHcpForget(CHILD)?.uris).toEqual(['lc:child:1']);
        queryClient.clear();
    });
});
