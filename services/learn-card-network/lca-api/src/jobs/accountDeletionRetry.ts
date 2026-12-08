import {
    ACCOUNT_DELETION_LEASE_MS,
    resumePendingDeletion,
} from '../helpers/accountDeletion.helpers';
import { listExpiredDeletionReceipts } from '../models/AccountDeletion';

/** Retry only persisted, already-authorized operations. No new authorization is inferred. */
export const runAccountDeletionRetry = async () => {
    const deadline = Date.now() + 20_000;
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
    return counts;
};
