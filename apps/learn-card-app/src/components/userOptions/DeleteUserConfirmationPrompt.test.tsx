// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    calls: [] as string[],
    coordinatorAvailable: true,
    legacySdkSignedIn: false,
    signedOut: false,
    did: '',
    deleteFirebaseUser: vi.fn(),
    deleteMyClassLinkData: vi.fn(),
    deleteServerAccount: vi.fn(),
    resumeAccountDeletion: vi.fn(),
    forgetDevice: vi.fn(async () => undefined),
    removeAllVCsFromWallet: vi.fn(async () => true),
    queryProfile: vi.fn(),
    deleteNetworkProfile: vi.fn(),
    firebaseEmail: 'student@school.org' as string | undefined,
    log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

vi.mock('learn-card-base', async () => {
    const synthetic = await vi.importActual<
        typeof import('learn-card-base/helpers/syntheticEmail')
    >('learn-card-base/helpers/syntheticEmail');
    return {
        getContactEmail: synthetic.getContactEmail,
        getLogger: () => mocks.log,
        useAuthSessionProvider: () =>
            mocks.legacySdkSignedIn
                ? {
                      getProviderType: () => 'firebase',
                      getIdToken: async () => 'legacy-id-token',
                  }
                : null,
        useSignInAdapter: () => ({
            getCurrentUser: () =>
                mocks.signedOut
                    ? null
                    : { id: 'uid-1', email: mocks.firebaseEmail, phone: undefined },
        }),
        useDeleteMyClassLinkData: () => ({ mutateAsync: mocks.deleteMyClassLinkData }),
        useResumeAccountDeletion: () => ({ mutateAsync: mocks.resumeAccountDeletion }),
        useDeleteServerAccount: () => ({ mutateAsync: mocks.deleteServerAccount }),
        useWallet: () => ({
            removeAllVCsFromWallet: mocks.removeAllVCsFromWallet,
            initWallet: async () => ({
                invoke: { getProfile: async () => undefined, deleteProfile: vi.fn() },
            }),
        }),
        useCurrentUser: () => ({ email: '' }),
        useModal: () => ({ newModal: vi.fn() }),
    };
});
vi.mock('@learncard/network-brain-client', () => ({
    getClient: async () => ({
        profile: {
            getProfile: { query: mocks.queryProfile },
            deleteProfile: { mutate: mocks.deleteNetworkProfile },
        },
    }),
}));
vi.mock('learn-card-base/helpers/privateKeyHelpers', () => ({
    requireCurrentUserPrivateKey: async () => 'fixture',
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getSigningLearnCard: async () => ({ id: { did: () => mocks.did } }),
}));
vi.mock('learn-card-base/stores/NetworkStore', () => ({
    networkStore: {
        get: {
            apiEndpoint: () => 'local',
            tenantId: () => 'test',
            networkUrl: () => 'local-brain',
        },
    },
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { get: { isSwitchedProfile: () => false } },
}));
vi.mock('../../hooks/useFirebase', () => ({
    default: () => ({ deleteFirebaseUser: mocks.deleteFirebaseUser }),
}));
vi.mock('../../providers/AuthCoordinatorProvider', () => ({
    useAppAuth: () => ({
        authProvider: mocks.coordinatorAvailable
            ? {
                  getIdToken: async () => 'id-token',
                  getProviderType: () => 'firebase',
              }
            : null,
        forgetDevice: mocks.forgetDevice,
    }),
}));
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('learn-card-base/helpers/authHelpers', () => ({ getAuthToken: () => 'real-token' }));
vi.mock('learn-card-base/stores/confirmationStore', () => ({
    default: { set: { showConfirmation: vi.fn() } },
}));
vi.mock('learn-card-base/stores/deletingAccountStore', () => ({
    default: { set: { deletingAccount: vi.fn() } },
}));
vi.mock('./DeleteAccountModal', () => ({ default: () => null }));
vi.mock('../svgs/WarningIcon', () => ({ default: () => null }));

import DeleteUserConfirmationPrompt from './DeleteUserConfirmationPrompt';

const confirmAndDelete = (phrase: string): void => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: phrase } });
    fireEvent.click(screen.getByRole('button', { name: /delete account|try again/i }));
};

describe('DeleteUserConfirmationPrompt', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.calls = [];
        mocks.legacySdkSignedIn = false;
        mocks.signedOut = false;
        mocks.coordinatorAvailable = true;
        mocks.did = crypto.randomUUID();
        mocks.firebaseEmail = 'student@school.org';
        mocks.deleteFirebaseUser.mockImplementation(async () => {
            mocks.calls.push('firebase');
            return { success: true };
        });
        mocks.deleteMyClassLinkData.mockImplementation(async () => {
            mocks.calls.push('classlink');
            return { deleted: 1 };
        });
        mocks.deleteServerAccount.mockImplementation(async () => {
            mocks.calls.push('server');
            return { success: true, firebaseUserDeleted: true };
        });
        mocks.removeAllVCsFromWallet.mockImplementation(async () => {
            mocks.calls.push('vcs');
            return true;
        });
        mocks.queryProfile.mockResolvedValue(undefined);
        mocks.deleteNetworkProfile.mockResolvedValue(true);
        mocks.forgetDevice.mockImplementation(async () => {
            mocks.calls.push('forget-device');
        });
    });
    afterEach(cleanup);

    it('keeps deletion disabled until an exact match and cancels without deleting', () => {
        const close = vi.fn();
        render(<DeleteUserConfirmationPrompt handleCloseModal={close} handleLogout={vi.fn()} />);

        const input = screen.getByRole('textbox', { name: /confirm your email/i });
        const remove = screen.getByRole('button', { name: /delete account/i });
        expect((remove as HTMLButtonElement).disabled).toBe(true);

        fireEvent.change(input, { target: { value: 'student@school.org ' } });
        expect((remove as HTMLButtonElement).disabled).toBe(true);

        fireEvent.change(input, { target: { value: 'student@school.org' } });
        expect((remove as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
        expect(close).toHaveBeenCalledOnce();
        expect(mocks.deleteServerAccount).not.toHaveBeenCalled();
    });

    it('announces pending deletion and disables repeat submission', () => {
        mocks.deleteServerAccount.mockImplementationOnce(() => new Promise(() => {}));
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);

        confirmAndDelete('student@school.org');
        const pending = screen.getByRole('button', { name: /deleting account/i });
        expect((pending as HTMLButtonElement).disabled).toBe(true);
        expect(pending.getAttribute('aria-busy')).toBe('true');
        expect(screen.getByRole('status').textContent).toMatch(/deleting account/i);
    });

    it('preserves caller-owned dismissal in the mobile layout', () => {
        render(
            <DeleteUserConfirmationPrompt
                handleCloseModal={vi.fn()}
                handleLogout={vi.fn()}
                showFixedFooter
                showCloseButton={false}
            />
        );
        expect(screen.queryByRole('button', { name: /cancel/i })).toBeNull();
        expect(screen.getByRole('button', { name: /delete account/i })).toBeTruthy();
    });

    it('deletes the account on lca-api, then clears the wallet and forgets this device', async () => {
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);
        confirmAndDelete('student@school.org');

        await waitFor(() => expect(mocks.calls).toEqual(['server', 'vcs', 'forget-device']));
        expect(mocks.deleteServerAccount).toHaveBeenCalledWith({
            authToken: 'id-token',
            operationId: expect.any(String),
            providerType: 'firebase',
        });
    });

    it.each([true, false])(
        'recovers the dropped server response after reopening (school cleanup pending: %s)',
        async schoolPending => {
            let operationId: string | undefined;
            mocks.deleteServerAccount.mockImplementationOnce(async request => {
                operationId = request.operationId;
                throw new TypeError('Connection lost before response');
            });
            mocks.resumeAccountDeletion.mockImplementationOnce(async id => {
                expect(id).toBe(operationId);
                return {
                    success: true,
                    firebaseUserDeleted: !schoolPending,
                    classLinkCleanupPending: schoolPending,
                };
            });
            const open = () =>
                render(
                    <DeleteUserConfirmationPrompt
                        handleCloseModal={vi.fn()}
                        handleLogout={vi.fn()}
                    />
                );
            const first = open();
            confirmAndDelete('student@school.org');
            expect((await screen.findByRole('alert')).textContent).toMatch(
                /deletion is incomplete/i
            );
            expect(mocks.forgetDevice).not.toHaveBeenCalled();
            first.unmount();
            open();
            await screen.findByRole('button', { name: /try again/i });
            confirmAndDelete('student@school.org');
            await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledOnce());
            expect(mocks.deleteServerAccount).toHaveBeenCalledTimes(1);
            expect(mocks.resumeAccountDeletion).toHaveBeenCalledTimes(1);
            expect(mocks.calls).toEqual(
                schoolPending
                    ? ['classlink', 'firebase', 'vcs', 'forget-device']
                    : ['vcs', 'forget-device']
            );
        }
    );

    it('resumes a legacy SDK sign-in after the delete response is lost and the user is signed out', async () => {
        mocks.coordinatorAvailable = false;
        mocks.legacySdkSignedIn = true;
        mocks.deleteServerAccount.mockImplementationOnce(async () => {
            mocks.legacySdkSignedIn = false;
            mocks.signedOut = true;
            throw new Error('Response lost after Firebase deletion');
        });
        mocks.resumeAccountDeletion.mockResolvedValueOnce({
            success: true,
            firebaseUserDeleted: true,
        });
        const open = () =>
            render(
                <DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />
            );
        const first = open();
        confirmAndDelete('student@school.org');
        await screen.findByRole('alert');
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
        first.unmount();
        open();
        await screen.findByRole('button', { name: /try again/i });
        confirmAndDelete('DELETE');
        await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledOnce());
        const request = mocks.deleteServerAccount.mock.calls[0]![0];
        expect(request.authToken).toBe('legacy-id-token');
        expect(mocks.resumeAccountDeletion).toHaveBeenCalledWith(request.operationId);
        expect(mocks.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(mocks.deleteServerAccount).toHaveBeenCalledOnce();
    });

    it('retains the device key until a failed ClassLink cleanup is retried', async () => {
        mocks.deleteServerAccount.mockResolvedValue({
            success: true,
            firebaseUserDeleted: true,
            classLinkCleanupPending: true,
        });
        mocks.deleteMyClassLinkData.mockRejectedValueOnce(new Error('Unavailable'));
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);
        confirmAndDelete('student@school.org');
        expect((await screen.findByRole('alert')).textContent).toMatch(/deletion is incomplete/i);
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /try again/i }));
        await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledTimes(1));
        expect(mocks.deleteServerAccount).toHaveBeenCalledTimes(1);
        expect(mocks.deleteMyClassLinkData).toHaveBeenCalledTimes(2);
    });

    it('resumes a Firebase-only retry after reopening, isolated from another account with the same UID', async () => {
        const originalDid = mocks.did;
        mocks.deleteServerAccount.mockResolvedValueOnce({
            success: true,
            firebaseUserDeleted: false,
            classLinkCleanupPending: true,
        });
        mocks.deleteFirebaseUser.mockResolvedValueOnce({
            success: false,
            message: 'auth/network-request-failed',
        });
        const open = () =>
            render(
                <DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />
            );
        const first = open();
        confirmAndDelete('student@school.org');
        expect((await screen.findByRole('alert')).textContent).toMatch(/deletion is incomplete/i);
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
        first.unmount();

        mocks.did = 'different-account';
        const other = open();
        confirmAndDelete('student@school.org');
        await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledTimes(1));
        expect(mocks.deleteServerAccount).toHaveBeenCalledTimes(2);
        expect(mocks.deleteFirebaseUser).toHaveBeenCalledTimes(1);
        other.unmount();

        mocks.did = originalDid;
        open();
        expect(await screen.findByRole('button', { name: /try again/i })).toBeTruthy();
        expect(mocks.deleteFirebaseUser).toHaveBeenCalledTimes(1);
        confirmAndDelete('student@school.org');
        await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledTimes(2));
        expect(mocks.deleteServerAccount).toHaveBeenCalledTimes(2);
        expect(mocks.deleteMyClassLinkData).toHaveBeenCalledTimes(1);
        expect(mocks.deleteFirebaseUser).toHaveBeenCalledTimes(2);
    });

    it('asks for a recent sign-in and keeps everything when lca-api refuses a stale one', async () => {
        mocks.deleteServerAccount.mockRejectedValue({ data: { code: 'PRECONDITION_FAILED' } });
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);
        confirmAndDelete('student@school.org');

        expect(await screen.findByRole('button', { name: /reauthenticate here/i })).toBeTruthy();
        expect(mocks.removeAllVCsFromWallet).not.toHaveBeenCalled();
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
    });

    it('keeps the account and shows a friendly error without offering reauthentication for an ownership failure', async () => {
        const rawMessage = 'The authenticated DID does not own this key record.';
        mocks.deleteServerAccount.mockRejectedValue(
            Object.assign(new Error(rawMessage), { data: { code: 'FORBIDDEN' } })
        );
        const logout = vi.fn();
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={logout} />);
        confirmAndDelete('student@school.org');

        expect((await screen.findByRole('alert')).textContent).toMatch(/something went wrong/i);
        expect(screen.queryByText(rawMessage)).toBeNull();
        expect(screen.queryByRole('button', { name: /reauthenticate/i })).toBeNull();
        expect(mocks.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(mocks.removeAllVCsFromWallet).not.toHaveBeenCalled();
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
        expect(logout).not.toHaveBeenCalled();
    });

    it('falls back to the Firebase delete and ClassLink cleanup for an account with no key record', async () => {
        mocks.deleteServerAccount.mockResolvedValue({
            success: true,
            legacyAccount: true,
            firebaseUserDeleted: false,
            classLinkCleanupPending: true,
        });
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);
        confirmAndDelete('student@school.org');

        await waitFor(() =>
            expect(mocks.calls).toEqual(['classlink', 'firebase', 'vcs', 'forget-device'])
        );
    });

    it('retains the signer and resumes remote profile cleanup after a transient failure', async () => {
        mocks.queryProfile.mockResolvedValue({ profileId: 'fixture' });
        mocks.deleteNetworkProfile.mockRejectedValueOnce(new Error('Temporary network failure'));
        const logout = vi.fn();
        const open = () =>
            render(
                <DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={logout} />
            );
        const first = open();
        confirmAndDelete('student@school.org');
        expect((await screen.findByRole('alert')).textContent).toMatch(/deletion is incomplete/i);
        expect(mocks.forgetDevice).not.toHaveBeenCalled();
        expect(logout).not.toHaveBeenCalled();
        first.unmount();
        open();
        await screen.findByRole('button', { name: /try again/i });
        confirmAndDelete('student@school.org');
        await waitFor(() => expect(mocks.forgetDevice).toHaveBeenCalledOnce());
        expect(mocks.deleteServerAccount).toHaveBeenCalledOnce();
        expect(mocks.removeAllVCsFromWallet).toHaveBeenCalledOnce();
        expect(mocks.deleteNetworkProfile).toHaveBeenCalledTimes(2);
    });

    it('never shows a synthetic ClassLink email as the confirmation phrase', () => {
        mocks.firebaseEmail = 'uid-1@users.classlink.invalid';
        render(<DeleteUserConfirmationPrompt handleCloseModal={vi.fn()} handleLogout={vi.fn()} />);

        expect(screen.queryByText(/users\.classlink\.invalid/)).toBeNull();
        expect(screen.getByText('DELETE')).toBeTruthy();
    });
});
