import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';

// `learn-card-base` cannot load under jsdom in this app's vitest config.
vi.mock('learn-card-base', () => ({
    getLogger: () => ({ warn: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

import { completeCredentialNotification } from './completeCredentialNotification';

const URI = 'lc:network:example:credential:abc';

const setup = (
    responses: Array<unknown>
): {
    wallet: BespokeLearnCard;
    queryNotifications: ReturnType<typeof vi.fn>;
    updateNotificationMeta: ReturnType<typeof vi.fn>;
    queryClient: QueryClient;
    invalidateQueries: ReturnType<typeof vi.fn>;
} => {
    const queryNotifications = vi.fn();
    for (const response of responses) {
        if (response instanceof Error) queryNotifications.mockRejectedValueOnce(response);
        else queryNotifications.mockResolvedValueOnce(response);
    }
    queryNotifications.mockResolvedValue({ notifications: [] });
    const updateNotificationMeta = vi.fn().mockResolvedValue(true);
    const invalidateQueries = vi.fn().mockResolvedValue(undefined);
    return {
        wallet: {
            invoke: { queryNotifications, updateNotificationMeta },
        } as unknown as BespokeLearnCard,
        queryNotifications,
        updateNotificationMeta,
        queryClient: { invalidateQueries } as unknown as QueryClient,
        invalidateQueries,
    };
};

describe('completeCredentialNotification', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('marks the credential notification completed and refreshes notification lists', async () => {
        const t = setup([{ notifications: [{ _id: 'n1' }] }]);

        await expect(
            completeCredentialNotification({
                wallet: t.wallet,
                uri: URI,
                queryClient: t.queryClient,
            })
        ).resolves.toBe(true);

        expect(t.queryNotifications).toHaveBeenCalledWith(
            { 'data.vcUris': URI, archived: false },
            { limit: 1 }
        );
        expect(t.updateNotificationMeta).toHaveBeenCalledWith('n1', {
            actionStatus: 'COMPLETED',
            read: true,
        });
        expect(t.invalidateQueries).toHaveBeenCalledWith({
            queryKey: ['useGetUserNotifications'],
        });
        expect(t.invalidateQueries).toHaveBeenCalledWith({
            queryKey: ['useGetUnreadUserNotifications'],
        });
    });

    it('retries until the notification is stored (auto-accept beat its delivery)', async () => {
        const t = setup([
            { notifications: [] },
            new Error('network'),
            { notifications: [{ _id: 'n1' }] },
        ]);

        const done = completeCredentialNotification({
            wallet: t.wallet,
            uri: URI,
            queryClient: t.queryClient,
        });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(t.updateNotificationMeta).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(15_000);

        await expect(done).resolves.toBe(true);
        expect(t.queryNotifications).toHaveBeenCalledTimes(3);
        expect(t.updateNotificationMeta).toHaveBeenCalledTimes(1);
    });

    it('does not rewrite an already completed notification, but still refreshes', async () => {
        const t = setup([{ notifications: [{ _id: 'n1', actionStatus: 'COMPLETED' }] }]);

        await expect(
            completeCredentialNotification({
                wallet: t.wallet,
                uri: URI,
                queryClient: t.queryClient,
            })
        ).resolves.toBe(true);

        expect(t.updateNotificationMeta).not.toHaveBeenCalled();
        expect(t.invalidateQueries).toHaveBeenCalledTimes(2);
    });

    it('gives up quietly when the notification never appears', async () => {
        const t = setup([]);

        const done = completeCredentialNotification({
            wallet: t.wallet,
            uri: URI,
            queryClient: t.queryClient,
        });
        await vi.advanceTimersByTimeAsync(5_000 + 15_000 + 45_000);

        await expect(done).resolves.toBe(false);
        expect(t.queryNotifications).toHaveBeenCalledTimes(4);
        expect(t.updateNotificationMeta).not.toHaveBeenCalled();
    });
});
