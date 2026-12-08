import * as Sentry from '@sentry/serverless';
import {
    ACCOUNT_DELETION_LEASE_MS,
    resumePendingDeletion,
} from '../helpers/accountDeletion.helpers';
import { retryDueClassLinkSubjectCleanup } from '../helpers/classlinkCleanup.helpers';
import { hasStalledDeletionReceipts, listExpiredDeletionReceipts } from '../models/AccountDeletion';

// Six scheduled opportunities is sufficient to distinguish ordinary transient failures
// from a durable backlog requiring operator attention.
export const STALLED_DELETION_AGE_MS = 30 * 60_000;
const stalledDeletionMessage = 'Authorized account deletion pending for at least 30 minutes';

const reportDeletionMaintenanceIssue = (message: string, level: 'warning' | 'error'): void => {
    // Fixed message only. Never attach a receipt, account identifier, or caught provider error.
    if (level === 'error') console.error('[account-deletion-retry]', message);
    else console.warn('[account-deletion-retry]', message);
    try {
        Sentry.withScope(scope => {
            // Database/provider breadcrumbs are not needed for this aggregate alert.
            scope.clearBreadcrumbs();
            Sentry.captureMessage(message, level);
        });
    } catch {
        console.error('[account-deletion-retry] maintenance alert delivery failed');
    }
};

/** Retry only persisted, already-authorized operations. No new authorization is inferred. */
export const runAccountDeletionRetry = async () => {
    const startedAt = Date.now();
    const deadline = startedAt + 20_000;
    // The Lambda has a 45-second hard limit. Reserve time for monitoring and Sentry flush.
    const subjectCleanupDeadline = startedAt + 30_000;
    const receipts = await listExpiredDeletionReceipts(
        new Date(Date.now() - ACCOUNT_DELETION_LEASE_MS),
        10
    );
    const counts = { completed: 0, requiresAuthorization: 0, deferred: 0 };
    for (const receipt of receipts) {
        if (Date.now() >= deadline) break;
        if (!receipt.pending?.account.primaryDid) continue;
        try {
            const outcome = await resumePendingDeletion(receipt._id, receipt.pending);
            if (outcome.success) counts.completed++;
            else counts.requiresAuthorization++;
        } catch {
            // A transient failure or another active worker leaves the receipt pending.
            counts.deferred++;
        }
    }
    // Check the whole backlog, including receipts outside this run's limited retry batch.
    if (await hasStalledDeletionReceipts(new Date(Date.now() - STALLED_DELETION_AGE_MS))) {
        reportDeletionMaintenanceIssue(stalledDeletionMessage, 'error');
    }
    // Keep account receipt retries first. Only process existing, authorized subject
    // cleanup checkpoints (never run the orphan scanner from scheduled maintenance).
    const subjectCleanup = { processed: 0, authSubjects: 0, deferred: 0, failed: false };
    if (Date.now() < subjectCleanupDeadline) {
        try {
            Object.assign(
                subjectCleanup,
                await retryDueClassLinkSubjectCleanup(new Date(), {
                    limit: 3,
                    deadline: subjectCleanupDeadline,
                })
            );
            if (subjectCleanup.deferred > 0)
                reportDeletionMaintenanceIssue(
                    'ClassLink subject cleanup pending retry',
                    'warning'
                );
        } catch {
            subjectCleanup.failed = true;
            reportDeletionMaintenanceIssue('ClassLink subject cleanup retry job failed', 'error');
        }
    }
    return { ...counts, subjectCleanup };
};
