import type { QueryClient } from '@tanstack/react-query';

import { getLogger } from 'learn-card-base';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';

const log = getLogger('credential-notification');

/**
 * Delays before each lookup of the credential's notification. A transcript is often
 * auto-accepted within seconds of delivery, before the network's CREDENTIAL_RECEIVED
 * notification is stored, so a first miss is retried a few times.
 */
export const NOTIFICATION_LOOKUP_DELAYS_MS = [0, 5_000, 15_000, 45_000] as const;

type NotificationQueryResult = { notifications?: Array<{ _id?: string; actionStatus?: string }> };

const findNotification = async (
    wallet: BespokeLearnCard,
    uri: string
): Promise<{ _id?: string; actionStatus?: string } | undefined> => {
    const result = (await wallet.invoke.queryNotifications(
        { 'data.vcUris': uri, archived: false },
        { limit: 1 }
    )) as NotificationQueryResult | boolean | undefined;
    if (!result || typeof result === 'boolean') return undefined;
    return result.notifications?.[0];
};

const sleep = (ms: number): Promise<void> =>
    new Promise(resolve => {
        setTimeout(resolve, ms);
    });

/**
 * Marks the notification for a credential that was accepted outside the notification card
 * (e.g. transcript auto-accept) as completed, so the card stops offering "Claim", and
 * refreshes the notification lists. Best effort: it never throws. Resolves `true` once the
 * notification is completed (or already was), `false` if it never appeared or failed.
 */
export const completeCredentialNotification = async ({
    wallet,
    uri,
    queryClient,
    delaysMs = NOTIFICATION_LOOKUP_DELAYS_MS,
}: {
    wallet: BespokeLearnCard;
    uri: string;
    queryClient: QueryClient;
    delaysMs?: readonly number[];
}): Promise<boolean> => {
    for (const delay of delaysMs) {
        if (delay > 0) await sleep(delay);
        try {
            const notification = await findNotification(wallet, uri);
            if (!notification?._id) continue;
            if (notification.actionStatus !== 'COMPLETED') {
                await wallet.invoke.updateNotificationMeta(notification._id, {
                    actionStatus: 'COMPLETED',
                    read: true,
                });
            }
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ['useGetUserNotifications'] }),
                queryClient.invalidateQueries({ queryKey: ['useGetUnreadUserNotifications'] }),
            ]);
            return true;
        } catch (error) {
            log.warn('credential-notification.complete.failed', error);
        }
    }
    return false;
};
