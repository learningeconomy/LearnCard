import { describe, expect, it, vi } from 'vitest';

import { deleteAccount, type AccountDeletionDeps, type PendingDeletion } from './deleteAccount';

const setup = (overrides: Partial<AccountDeletionDeps> = {}) => {
    let stored: PendingDeletion | null = null;
    const deps: AccountDeletionDeps = {
        resumeAccountDeletion: vi.fn(async () => null),
        getCurrentUid: () => 'uid-1',
        getCurrentUserCreatedAt: () => undefined,
        getJournal: async () => ({
            read: async () => stored,
            write: async pending => {
                stored = pending;
            },
            clear: async () => {
                stored = null;
            },
        }),
        authProvider: {
            getIdToken: vi.fn(async () => 'id-token'),
            getProviderType: () => 'firebase',
        },
        deleteServerAccount: vi.fn(async () => ({ success: true, firebaseUserDeleted: true })),
        deleteFirebaseUser: vi.fn(async () => ({ success: true, message: null })),
        deleteMyClassLinkData: vi.fn(async () => ({ deleted: 1 })),
        removeAllCredentials: vi.fn(async () => true),
        deleteNetworkProfile: vi.fn(async () => true),
        log: { error: vi.fn() },
        ...overrides,
    };
    return deps;
};

describe('deleteAccount', () => {
    it('deletes on lca-api only when the server removed the Firebase user', async () => {
        const deps = setup();
        await expect(deleteAccount(deps)).resolves.toEqual({ success: true, message: null });
        expect(deps.deleteServerAccount).toHaveBeenCalledWith({
            authToken: 'id-token',
            operationId: expect.any(String),
            providerType: 'firebase',
        });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(deps.deleteMyClassLinkData).not.toHaveBeenCalled();
    });

    it('resumes just Firebase when ClassLink finishes but the client delete needs a recent login', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => ({
                success: true,
                firebaseUserDeleted: false,
                classLinkCleanupPending: true,
            })),
        });
        vi.mocked(deps.deleteFirebaseUser).mockResolvedValueOnce({
            success: false,
            message: 'auth/requires-recent-login',
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            cleanupPending: true,
            message: 'auth/requires-recent-login',
        });
        expect(await (await deps.getJournal()).read()).toEqual({
            firebaseUid: 'uid-1',
            classLink: false,
        });
        // A different provider login on the same device cannot complete the original request.
        await expect(
            deleteAccount({ ...deps, getCurrentUid: () => 'uid-2' })
        ).resolves.toMatchObject({ success: false });
        expect(deps.deleteFirebaseUser).toHaveBeenCalledTimes(1);
        await expect(deleteAccount(deps)).resolves.toEqual({ success: true, message: null });
        expect(deps.deleteMyClassLinkData).toHaveBeenCalledTimes(1);
        expect(deps.deleteServerAccount).toHaveBeenCalledTimes(1);
        expect(deps.deleteFirebaseUser).toHaveBeenCalledTimes(2);
        expect(await (await deps.getJournal()).read()).toBeNull();
    });

    it('keeps the Firebase session available while ClassLink is still pending', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => ({
                success: true,
                firebaseUserDeleted: false,
                classLinkCleanupPending: true,
            })),
        });
        vi.mocked(deps.deleteMyClassLinkData).mockRejectedValueOnce(new Error('offline'));
        await expect(deleteAccount(deps)).resolves.toMatchObject({
            success: false,
            cleanupPending: true,
        });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        await expect(deleteAccount(deps)).resolves.toMatchObject({ success: true });
        expect(deps.deleteServerAccount).toHaveBeenCalledTimes(1);
        expect(deps.deleteMyClassLinkData).toHaveBeenCalledTimes(2);
        expect(deps.deleteFirebaseUser).toHaveBeenCalledTimes(1);
    });

    it('retries incomplete ClassLink cleanup before reporting success', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => ({
                success: true,
                firebaseUserDeleted: true,
                classLinkCleanupPending: true,
            })),
            deleteMyClassLinkData: vi.fn(async () => {
                throw new Error('Unavailable');
            }),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            message: null,
            cleanupPending: true,
        });
        expect(deps.deleteMyClassLinkData).toHaveBeenCalledTimes(1);
    });

    it('maps a stale sign-in to requires-recent-login and deletes nothing else', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => {
                throw { data: { code: 'PRECONDITION_FAILED' } };
            }),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            message: 'auth/requires-recent-login',
        });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(deps.deleteMyClassLinkData).not.toHaveBeenCalled();
    });

    it('never interprets a missing or unreachable receipt endpoint as permission to delete Firebase', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn().mockRejectedValue(new Error('Connection lost')),
            resumeAccountDeletion: vi.fn().mockRejectedValue({ data: { code: 'NOT_FOUND' } }),
        });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ cleanupPending: true });
        await expect(deleteAccount(deps)).resolves.toMatchObject({
            success: false,
            cleanupPending: true,
        });
        expect(deps.deleteServerAccount).toHaveBeenCalledOnce();
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(deps.deleteMyClassLinkData).not.toHaveBeenCalled();
    });

    it('reads the committed result with the device signer after losing the Firebase session', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn().mockRejectedValue(new Error('Response lost')),
        });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ cleanupPending: true });
        const resumeAccountDeletion = vi.fn(async () => ({
            success: true,
            firebaseUserDeleted: true,
        }));
        await expect(
            deleteAccount({
                ...deps,
                authProvider: null,
                getCurrentUid: () => undefined,
                resumeAccountDeletion,
            })
        ).resolves.toMatchObject({ success: true });
        expect(resumeAccountDeletion).toHaveBeenCalledWith(
            vi.mocked(deps.deleteServerAccount).mock.calls[0]![0].operationId
        );
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
    });

    it('clears an explicitly terminal receipt without silently submitting a new deletion', async () => {
        const deps = setup();
        vi.mocked(deps.deleteServerAccount).mockRejectedValueOnce(new Error('Connection lost'));
        await expect(deleteAccount(deps)).resolves.toMatchObject({ cleanupPending: true });
        vi.mocked(deps.resumeAccountDeletion).mockResolvedValueOnce({
            success: false,
            firebaseUserDeleted: false,
            requiresReauthorization: true,
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            message: 'auth/requires-recent-login',
        });
        expect(deps.deleteServerAccount).toHaveBeenCalledOnce();
        expect(deps.removeAllCredentials).not.toHaveBeenCalled();
        expect(deps.deleteNetworkProfile).not.toHaveBeenCalled();
        expect(await (await deps.getJournal()).read()).toBeNull();
    });

    it('resends the same operation when the first request never reached the server', async () => {
        const deps = setup();
        vi.mocked(deps.deleteServerAccount).mockRejectedValueOnce(new Error('Offline'));
        await expect(deleteAccount(deps)).resolves.toMatchObject({ cleanupPending: true });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ success: true });
        const [first, retry] = vi.mocked(deps.deleteServerAccount).mock.calls;
        expect(retry).toEqual(first);
    });

    it('sends no deletion request if saving the operation ID fails', async () => {
        const deps = setup();
        const journal = await deps.getJournal();
        deps.getJournal = async () => ({
            ...journal,
            write: async () => {
                throw new Error('storage full');
            },
        });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ success: false });
        expect(deps.deleteServerAccount).not.toHaveBeenCalled();
    });

    it('uses the client-side path for an account with no key record', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => ({
                success: true,
                legacyAccount: true,
                firebaseUserDeleted: false,
                classLinkCleanupPending: true,
            })),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({ success: true, message: null });
        expect(deps.deleteFirebaseUser).toHaveBeenCalled();
        expect(deps.deleteMyClassLinkData).toHaveBeenCalled();
    });

    it('keeps the ClassLink link when the client-side delete needs a recent login', async () => {
        const deps = setup({
            authProvider: null,
            deleteFirebaseUser: vi.fn(async () => ({
                success: false,
                message: 'auth/requires-recent-login',
            })),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            message: 'auth/requires-recent-login',
        });
        expect(deps.deleteMyClassLinkData).not.toHaveBeenCalled();
    });

    it('finishes school cleanup from an older legacy checkpoint even when Firebase already signed out', async () => {
        const deps = setup({ authProvider: null, getCurrentUid: () => undefined });
        const journal = await deps.getJournal();
        await journal.write({ classLink: true, firebaseUid: 'uid-1', legacyFirebaseFirst: true });
        await expect(deleteAccount(deps)).resolves.toMatchObject({
            success: false,
            cleanupPending: true,
        });
        expect(deps.deleteMyClassLinkData).toHaveBeenCalledOnce();
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(await journal.read()).toMatchObject({ classLink: false, firebaseUid: 'uid-1' });
    });

    it('does not delete a replacement provider account while finishing an older retry', async () => {
        const deps = setup({
            getCurrentUserCreatedAt: () => new Date(1000),
            deleteServerAccount: vi.fn(async () => ({ success: true, firebaseUserDeleted: false })),
        });
        vi.mocked(deps.deleteFirebaseUser).mockResolvedValueOnce({
            success: false,
            message: 'offline',
        });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ cleanupPending: true });
        await expect(
            deleteAccount({ ...deps, getCurrentUserCreatedAt: () => new Date(2000) })
        ).resolves.toMatchObject({ success: true });
        expect(deps.deleteFirebaseUser).toHaveBeenCalledTimes(1);
    });

    it('persists remote progress and retries only the unfinished cleanup', async () => {
        const deps = setup();
        vi.mocked(deps.removeAllCredentials).mockResolvedValueOnce(false);
        vi.mocked(deps.deleteNetworkProfile).mockRejectedValueOnce(
            new Error('Temporary network failure')
        );
        await expect(deleteAccount(deps)).resolves.toMatchObject({
            success: false,
            cleanupPending: true,
        });
        expect(deps.deleteNetworkProfile).not.toHaveBeenCalled();
        await expect(deleteAccount(deps)).resolves.toMatchObject({
            success: false,
            cleanupPending: true,
        });
        expect(await (await deps.getJournal()).read()).toMatchObject({ credentialsPending: false });
        await expect(deleteAccount(deps)).resolves.toMatchObject({ success: true });
        expect(deps.deleteServerAccount).toHaveBeenCalledOnce();
        expect(deps.removeAllCredentials).toHaveBeenCalledTimes(2);
        expect(deps.deleteNetworkProfile).toHaveBeenCalledTimes(2);
        expect(await (await deps.getJournal()).read()).toBeNull();
    });

    it('reports any other server failure without touching Firebase', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => {
                throw new Error('offline');
            }),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({
            success: false,
            cleanupPending: true,
            message: 'offline',
        });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
    });
});
