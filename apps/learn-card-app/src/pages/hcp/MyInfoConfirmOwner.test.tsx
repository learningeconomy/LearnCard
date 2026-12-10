// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    init: vi.fn(),
    confirm: vi.fn(),
    toast: vi.fn(),
    switched: undefined as string | undefined,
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
        use: { switchedDid: () => host.switched },
        get: { switchedDid: () => host.switched },
    },
    walletStore: {
        use: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
        get: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
    },
}));

import type { VC } from '@learncard/types';
import { setHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';
import { heldCredentialCountForMyInfo } from 'learn-card-base/hcp/useHcpCredentials';
import { useAddCredentialToMyInfo } from './useAddCredentialToMyInfo';

const A = 'did:web:network.example:users:a';
const B = 'did:web:network.example:users:b';
const ME = 'did:key:zMe';

/** Health information, so Add asks the person first. */
const exam = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: 'urn:uuid:exam',
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: ME,
        studentNumber: 'claim-number-exam',
        achievement: { achievementType: 'ext:ExamAdjustments', name: 'Exam adjustments' },
    },
    proof: { type: 'Ed25519Signature2020', jws: 'proof-value-exam' },
};

const hcp = {
    credentials: {
        lookup: {
            mutate: vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
                items: sourceKeys.map(sourceKey => ({ sourceKey, state: 'new' })),
            })),
        },
        add: { mutate: vi.fn(async () => ({ status: 'added', entryId: 'e1' })) },
    },
};

const wallet = {
    id: { did: () => ME },
    read: { get: vi.fn(async () => exam) },
    invoke: {
        getHcpClient: async () => hcp,
        getProfile: async () => ({ did: A }),
    },
};

const setup = () => {
    host.init.mockResolvedValue(wallet);
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return renderHook(() => useAddCredentialToMyInfo(), { wrapper: Wrapper });
};

/** Starts Add to My info on A and returns once the health confirmation is open. */
const openConfirmation = async (result: ReturnType<typeof setup>['result']) => {
    host.switched = A;
    await act(async () => {
        await result.current(exam as unknown as VC, 'lc:exam');
    });
    expect(host.confirm).toHaveBeenCalledTimes(1);
    expect(heldCredentialCountForMyInfo()).toBe(1);
    return host.confirm.mock.calls[0]![0] as { onConfirm: () => void; onCancel?: () => void };
};

setHcpHeldCredentialsEnabled(true);

afterEach(() => {
    cleanup();
    host.switched = undefined;
    vi.clearAllMocks();
});

describe('the health confirmation is bound to the profile that opened it (LC-2419)', () => {
    it('sends nothing when the profile switched while the dialog was open', async () => {
        const { result } = setup();
        const dialog = await openConfirmation(result);

        host.switched = B;
        await act(async () => {
            dialog.onConfirm();
        });
        await waitFor(() =>
            expect(host.toast).toHaveBeenCalledWith(
                expect.anything(),
                expect.objectContaining({ type: 'error' })
            )
        );

        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
        expect(wallet.read.get).not.toHaveBeenCalled();
        expect(heldCredentialCountForMyInfo()).toBe(0);
    });

    it('sends the one credential when the same profile confirms', async () => {
        const { result } = setup();
        const dialog = await openConfirmation(result);
        await act(async () => {
            dialog.onConfirm();
        });
        await waitFor(() => expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1));
        expect(hcp.credentials.add.mutate).toHaveBeenCalledWith({
            uri: 'lc:exam',
            credential: exam,
            confirmSensitive: true,
        });
        expect(heldCredentialCountForMyInfo()).toBe(0);
    });

    it('releases the held credential as soon as the dialog is declined', async () => {
        const { result } = setup();
        const dialog = await openConfirmation(result);
        act(() => dialog.onCancel?.());
        expect(heldCredentialCountForMyInfo()).toBe(0);
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
    });
});
