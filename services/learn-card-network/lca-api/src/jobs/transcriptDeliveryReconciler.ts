import * as Sentry from '@sentry/serverless';

import { countUnclaimedTranscriptDeliveries } from '../models/TranscriptRequest';

/**
 * A linked delivery the app has not acknowledged after this long is worth a look: the app
 * claims a linked transcript within seconds of opening, so this covers a student who has not
 * opened the app yet, a claim that keeps failing, or a link the app cannot act on.
 */
export const UNCLAIMED_DELIVERY_AGE_MS = 15 * 60_000;
export const UNCLAIMED_DELIVERY_MESSAGE =
    'Delivered transcripts not yet added to a wallet after 15 minutes';

/**
 * Counts transcript requests the server linked to a delivery (`deliveredAt`) that are still
 * not received after {@link UNCLAIMED_DELIVERY_AGE_MS}, and emits one structured warning
 * with the count and the oldest delivery's age only (no request, account or student data)
 * so an alert can be wired on `transcripts.delivery.unclaimed`.
 */
export const runTranscriptDeliveryReconciler = async (
    now: Date = new Date()
): Promise<{ unclaimed: number; oldestAgeMinutes?: number }> => {
    const { count, oldestDeliveredAt } = await countUnclaimedTranscriptDeliveries(
        new Date(now.getTime() - UNCLAIMED_DELIVERY_AGE_MS)
    );
    if (count === 0) return { unclaimed: 0 };
    const oldestAgeMinutes = oldestDeliveredAt
        ? Math.floor((now.getTime() - oldestDeliveredAt.getTime()) / 60_000)
        : undefined;
    console.warn('transcripts.delivery.unclaimed', { count, oldestAgeMinutes });
    try {
        Sentry.withScope(scope => {
            scope.clearBreadcrumbs();
            scope.setExtras({ count, oldestAgeMinutes });
            Sentry.captureMessage(UNCLAIMED_DELIVERY_MESSAGE, 'warning');
        });
    } catch {
        console.error('transcripts.delivery.unclaimed_alert_failed');
    }
    return { unclaimed: count, oldestAgeMinutes };
};
