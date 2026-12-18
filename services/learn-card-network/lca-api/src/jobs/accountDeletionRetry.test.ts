import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAccountDeletionRetry, STALLED_DELETION_AGE_MS } from './accountDeletionRetry';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    stalled: vi.fn(),
    resume: vi.fn(),
    captureMessage: vi.fn(),
    clearBreadcrumbs: vi.fn(),
    retrySubjects: vi.fn(),
}));

vi.mock('@sentry/serverless', () => ({
    captureMessage: mocks.captureMessage,
    withScope: (callback: (scope: { clearBreadcrumbs: typeof mocks.clearBreadcrumbs }) => void) =>
        callback({ clearBreadcrumbs: mocks.clearBreadcrumbs }),
}));
vi.mock('../helpers/classlinkCleanup.helpers', () => ({
    retryDueClassLinkSubjectCleanup: mocks.retrySubjects,
}));
vi.mock('../models/AccountDeletion', () => ({
    listExpiredDeletionReceipts: mocks.list,
    hasStalledDeletionReceipts: mocks.stalled,
}));
vi.mock('../helpers/accountDeletion.helpers', () => ({
    ACCOUNT_DELETION_LEASE_MS: 60_000,
    resumePendingDeletion: mocks.resume,
}));

describe('scheduled account deletion monitoring', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
        mocks.list.mockResolvedValue([]);
        mocks.stalled.mockResolvedValue(false);
        mocks.retrySubjects.mockResolvedValue({ processed: 0, authSubjects: 0, deferred: 0 });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('does not alert on a healthy backlog', async () => {
        await expect(runAccountDeletionRetry()).resolves.toEqual({
            completed: 0,
            requiresAuthorization: 0,
            deferred: 0,
            subjectCleanup: { processed: 0, authSubjects: 0, deferred: 0, failed: false },
        });
        expect(mocks.list).toHaveBeenCalledWith(new Date(Date.now() - 60_000), 10);
        expect(mocks.stalled).toHaveBeenCalledWith(new Date(Date.now() - STALLED_DELETION_AGE_MS));
        expect(mocks.retrySubjects).toHaveBeenCalledExactlyOnceWith(new Date(Date.now()), {
            limit: 3,
            deadline: Date.now() + 30_000,
        });
        expect(mocks.captureMessage).not.toHaveBeenCalled();
    });

    it('alerts once per run about a stalled backlog outside the current retry batch', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.stalled.mockResolvedValue(true);
        await runAccountDeletionRetry();
        expect(mocks.captureMessage).toHaveBeenCalledExactlyOnceWith(
            'Authorized account deletion pending for at least 30 minutes',
            'error'
        );
        expect(mocks.clearBreadcrumbs).toHaveBeenCalledTimes(1);
        expect(error).toHaveBeenCalledExactlyOnceWith(
            '[account-deletion-retry]',
            'Authorized account deletion pending for at least 30 minutes'
        );
    });
    it('reports deferred checkpoint cleanup by aggregate counts only', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        mocks.retrySubjects.mockResolvedValue({ processed: 3, authSubjects: 1, deferred: 2 });
        await expect(runAccountDeletionRetry()).resolves.toMatchObject({
            subjectCleanup: { processed: 3, authSubjects: 1, deferred: 2, failed: false },
        });
        expect(mocks.captureMessage).toHaveBeenCalledExactlyOnceWith(
            'ClassLink subject cleanup pending retry',
            'warning'
        );
        expect(warn).toHaveBeenCalledExactlyOnceWith(
            '[account-deletion-retry]',
            'ClassLink subject cleanup pending retry'
        );
    });

    it('preserves receipt processing when the subject cleanup sweep is unavailable', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        mocks.retrySubjects.mockRejectedValue(new Error('synthetic failure'));
        await expect(runAccountDeletionRetry()).resolves.toMatchObject({
            subjectCleanup: { processed: 0, authSubjects: 0, deferred: 0, failed: true },
        });
        expect(mocks.captureMessage).toHaveBeenCalledExactlyOnceWith(
            'ClassLink subject cleanup retry job failed',
            'error'
        );
    });

    it('does not start subject cleanup when the receipt work consumes the start budget', async () => {
        mocks.list.mockResolvedValue([
            { _id: 'fixture', pending: { account: { primaryDid: 'fixture' } } },
        ]);
        mocks.resume.mockImplementation(async () => {
            vi.setSystemTime(Date.now() + 31_000);
            return { success: true };
        });
        await expect(runAccountDeletionRetry()).resolves.toMatchObject({ completed: 1 });
        expect(mocks.retrySubjects).not.toHaveBeenCalled();
    });
});
