import { describe, expect, it, vi } from 'vitest';

import { deleteAccount, type AccountDeletionDeps } from './deleteAccount';

const setup = (overrides: Partial<AccountDeletionDeps> = {}) => {
    const deps: AccountDeletionDeps = {
        authProvider: {
            getIdToken: vi.fn(async () => 'id-token'),
            getProviderType: () => 'firebase',
        },
        deleteServerAccount: vi.fn(async () => ({ success: true, firebaseUserDeleted: true })),
        deleteFirebaseUser: vi.fn(async () => ({ success: true, message: null })),
        deleteMyClassLinkData: vi.fn(async () => ({ deleted: 1 })),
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
            providerType: 'firebase',
        });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
        expect(deps.deleteMyClassLinkData).not.toHaveBeenCalled();
    });

    it('deletes the Firebase user client-side when the server could not', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => ({ success: true, firebaseUserDeleted: false })),
            deleteFirebaseUser: vi.fn(async () => ({
                success: false,
                message: 'auth/network-request-failed',
            })),
        });
        // The key record is gone, so the deletion still succeeds.
        await expect(deleteAccount(deps)).resolves.toEqual({ success: true, message: null });
        expect(deps.deleteFirebaseUser).toHaveBeenCalled();
        expect(deps.log.error).toHaveBeenCalledWith(
            'account.deletion.firebase_user_kept',
            'auth/network-request-failed'
        );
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

    it('uses the client-side path for an account with no key record', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => {
                throw { data: { code: 'NOT_FOUND' } };
            }),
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

    it('reports any other server failure without touching Firebase', async () => {
        const deps = setup({
            deleteServerAccount: vi.fn(async () => {
                throw new Error('offline');
            }),
        });
        await expect(deleteAccount(deps)).resolves.toEqual({ success: false, message: 'offline' });
        expect(deps.deleteFirebaseUser).not.toHaveBeenCalled();
    });
});
