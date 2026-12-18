import * as Sentry from '@sentry/serverless';

import { countUnclaimedTranscriptDeliveries } from '../models/TranscriptRequest';

/**
 * A linked delivery the app has not acknowledged after this long is worth a look: the app
 * claims a linked transcript within seconds of opening, so this covers a student who has not
 * opened the app yet, a claim that keeps failing, or a link the app cannot act on.
 */
export const UNCLAIMED_DELIVERY_AGE_MS = 15 * 60_000;
/** How often the reconciler runs (`rate(15 minutes)` in serverless.yml). */
export const RECONCILER_INTERVAL_MS = 15 * 60_000;
export const UNCLAIMED_DELIVERY_MESSAGE =
    'Delivered transcripts not yet added to a wallet after 15 minutes';

/**
 * Counts transcript requests the server linked to a delivery (`deliveredAt`) that are still
 * not received after {@link UNCLAIMED_DELIVERY_AGE_MS}.
 *
 * Every run with any unclaimed delivery logs one structured warning,
 * `transcripts.delivery.unclaimed`, with the count and the oldest delivery's age only (no
 * request, account or student data): a gauge for log-based alerts. The Sentry warning fires
 * only when a delivery crossed the threshold since the previous run, so one student who
 * never opens the app does not raise the same alert every 15 minutes forever.
 */
export const runTranscriptDeliveryReconciler = async (
    now: Date = new Date()
): Promise<{ unclaimed: number; newlyUnclaimed?: boolean; oldestAgeMinutes?: number }> => {
    const cutoff = new Date(now.getTime() - UNCLAIMED_DELIVERY_AGE_MS);
    const { count, oldestDeliveredAt, newestDeliveredAt } =
        await countUnclaimedTranscriptDeliveries(cutoff);
    if (count === 0) return { unclaimed: 0 };
    const oldestAgeMinutes = oldestDeliveredAt
        ? Math.floor((now.getTime() - oldestDeliveredAt.getTime()) / 60_000)
        : undefined;
    const newlyUnclaimed =
        !newestDeliveredAt ||
        newestDeliveredAt.getTime() > cutoff.getTime() - RECONCILER_INTERVAL_MS;
    console.warn('transcripts.delivery.unclaimed', { count, oldestAgeMinutes, newlyUnclaimed });
    if (newlyUnclaimed) {
        try {
            Sentry.withScope(scope => {
                scope.clearBreadcrumbs();
                scope.setExtras({ count, oldestAgeMinutes });
                Sentry.captureMessage(UNCLAIMED_DELIVERY_MESSAGE, 'warning');
            });
        } catch {
            console.error('transcripts.delivery.unclaimed_alert_failed');
        }
    }
    return { unclaimed: count, newlyUnclaimed, oldestAgeMinutes };
};
