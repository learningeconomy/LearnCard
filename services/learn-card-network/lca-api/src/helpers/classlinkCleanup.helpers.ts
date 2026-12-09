import cache from '@cache';
import {
    clearExpiredStateStudentIds,
    countExpiredStateStudentIds,
    getClassLinkIdentitiesCollection,
} from '../models/ClassLinkIdentity';
import {
    ensureClassLinkSubjectCleanupIndexes,
    getClassLinkSubjectCleanupCollection,
} from '../models/ClassLinkSubjectCleanup';
import { getTranscriptRequestsCollection } from '../models/TranscriptRequest';
import { findUserKeyByAuthProvider, findUserKeyByDid } from '../models/UserKey';
import {
    discardClassLinkSubjectCleanup,
    finishClassLinkSubjectCleanup,
    postponeClassLinkSubjectCleanup,
    prepareClassLinkSubjectCleanup,
} from './classlinkDeletion.helpers';
import {
    demotePersonalEmail,
    getEmailChangeLockKey,
    withEmailChangeLockRetry,
} from './classlinkPrimaryEmail.helpers';
import { getAdminAuth } from './firebaseAdminAuth.helpers';

/** Minimum time between automatic expired-state-ID sweeps, per deployment. */
export const STATE_ID_SWEEP_INTERVAL_SECONDS = 15 * 60;
const STATE_ID_SWEEP_KEY = 'classlink:retention:state-id-sweep';
const CLAIM_SWEEP = `
local claimed = redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2], 'NX')
if claimed then return 'OK' end
return false
`;

/**
 * Automatic retention for state student IDs: at most once per
 * `STATE_ID_SWEEP_INTERVAL_SECONDS` (claimed with an atomic Redis `SET NX EX` script, so
 * concurrent Lambdas do not repeat it), remove every expired or legacy plaintext state ID. Triggered from
 * sign-in and context resolution so retention does not depend on a manual script.
 * Never throws: failures are logged without values and the next trigger retries after the
 * interval. Returns the number of records cleared, or null when skipped or failed.
 */
export const maybeClearExpiredStateStudentIds = async (): Promise<number | null> => {
    try {
        const redis = cache.redis ?? cache.node;
        // SET NX EX in one script: claims the interval without racing other instances.
        const claimed = await redis.eval(
            CLAIM_SWEEP,
            1,
            STATE_ID_SWEEP_KEY,
            String(Date.now()),
            STATE_ID_SWEEP_INTERVAL_SECONDS
        );
        if (claimed !== 'OK') return null;
        const cleared = await clearExpiredStateStudentIds();
        if (cleared > 0) console.info('classlink.retention.state_ids_cleared', { count: cleared });
        return cleared;
    } catch {
        console.warn('classlink.retention.sweep_failed');
        return null;
    }
};

/** Default minimum age before an unlinked identity counts as an orphan. */
export const DEFAULT_ORPHAN_MIN_AGE_DAYS = 30;

export interface OrphanCleanupOptions {
    /** Delete (true) or only report (false). */
    apply: boolean;
    /**
     * Only identities with no activity (created and last updated) for this many days, and
     * requests older than this, are considered. Every sign-in updates the identity, so a
     * student who signed in recently but has not finished wallet setup yet is never deleted,
     * even when the identity itself was first created long ago. Defaults to 30 days.
     */
    minAgeDays?: number;
    now?: Date;
}

/**
 * Whether any account still owns this data: a UserKey for a recorded DID, or, only when no
 * owning DID is recorded, a UserKey with the Firebase uid or a Keycloak provider whose id is
 * the identity's subject. Matches the access rules: a uid or subject alone never proves
 * ownership of data that records an account DID (see `ownerFilter` and `orphaned`).
 */
const hasOwner = async ({
    firebaseUid,
    dids,
    subject,
}: {
    firebaseUid?: string;
    dids: (string | undefined)[];
    subject?: string;
}): Promise<boolean> => {
    if (firebaseUid && (await findUserKeyByAuthProvider('firebase', firebaseUid))) return true;
    if (subject && (await findUserKeyByAuthProvider('keycloak', subject))) return true;
    for (const did of new Set(dids.filter((value): value is string => Boolean(value))))
        if (await findUserKeyByDid(did)) return true;
    return false;
};

/** Process a bounded batch of durable dependent-cleanup checkpoints, including those
 * whose account and identity are both gone. Safe to run from scheduled maintenance
 * without running the general orphan sweep.
 */
export const retryDueClassLinkSubjectCleanup = async (
    now = new Date(),
    { limit = 100, deadline = Infinity }: { limit?: number; deadline?: number } = {}
): Promise<{ authSubjects: number; processed: number; deferred: number }> => {
    await ensureClassLinkSubjectCleanupIndexes();
    const due = getClassLinkSubjectCleanupCollection()
        .find({ nextAttemptAt: { $lte: now } })
        .sort({ nextAttemptAt: 1 })
        .limit(Math.max(1, Math.min(100, Math.floor(limit))));
    let authSubjects = 0;
    let deferred = 0;
    let processed = 0;
    for await (const checkpoint of due) {
        if (Date.now() >= deadline) break;
        processed += 1;
        try {
            authSubjects += await withEmailChangeLockRetry(checkpoint.lockKey, lock =>
                finishClassLinkSubjectCleanup(checkpoint, lock)
            );
            if (
                await getClassLinkSubjectCleanupCollection().findOne({
                    _id: checkpoint._id,
                    generation: checkpoint.generation,
                })
            )
                deferred += 1;
        } catch {
            deferred += 1;
            await postponeClassLinkSubjectCleanup(checkpoint).catch(() => undefined);
            console.log('orphan subject cleanup deferred');
        }
    }
    return { authSubjects, processed, deferred };
};

/**
 * Remove ClassLink identities (and their `classlink:` AuthSubject) and transcript requests
 * that no account owns any more and that have had no activity for `minAgeDays`. Dry run unless
 * `apply`. Logs only counts and opaque identity keys, never emails or state IDs.
 *
 * LC-2409: a promoted personal email is demoted first (T gets its previous email back); an
 * identity whose demote fails is kept for the next run. The personal `email:` subject is
 * removed too unless another account uses the address.
 */
export const cleanupOrphanClassLinkData = async (
    options: OrphanCleanupOptions | boolean
): Promise<number> => {
    const {
        apply,
        minAgeDays = DEFAULT_ORPHAN_MIN_AGE_DAYS,
        now = new Date(),
    } = typeof options === 'boolean' ? { apply: options } : options;
    const cutoff = new Date(now.getTime() - minAgeDays * 86_400_000);
    let deleted = 0;

    // Interrupted dependent cleanup is independent of identity age or existence.
    if (apply) deleted += (await retryDueClassLinkSubjectCleanup(now)).authSubjects;

    const identities = getClassLinkIdentitiesCollection().find(
        { createdAt: { $lt: cutoff }, updatedAt: { $lt: cutoff } },
        {
            projection: {
                identityKey: 1,
                firebaseUid: 1,
                primaryDid: 1,
                subject: 1,
                personalEmail: 1,
                primaryEmail: 1,
                lastAuthTime: 1,
            },
        }
    );
    for await (const identity of identities) {
        if (
            await hasOwner({
                ...(identity.primaryDid
                    ? {}
                    : { firebaseUid: identity.firebaseUid, subject: identity.subject }),
                dids: [identity.primaryDid],
            })
        )
            continue;
        let count = 0;
        if (apply) {
            const lockKey = identity.primaryDid
                ? await getEmailChangeLockKey(identity.primaryDid)
                : identity.identityKey;
            try {
                await withEmailChangeLockRetry(lockKey, async lock => {
                    const fresh = await getClassLinkIdentitiesCollection().findOne({
                        identityKey: identity.identityKey,
                        createdAt: { $lt: cutoff },
                        updatedAt: { $lt: cutoff },
                    });
                    if (
                        !fresh ||
                        fresh.primaryDid !== identity.primaryDid ||
                        fresh.firebaseUid !== identity.firebaseUid ||
                        fresh.subject !== identity.subject
                    )
                        return;
                    const owned = () =>
                        hasOwner({
                            ...(fresh.primaryDid
                                ? {}
                                : { firebaseUid: fresh.firebaseUid, subject: fresh.subject }),
                            dids: [fresh.primaryDid],
                        });
                    if (await owned()) return;
                    if (fresh.primaryEmail)
                        await demotePersonalEmail({
                            auth: getAdminAuth(),
                            identity: fresh,
                            reason: 'orphan_cleanup',
                            lock,
                        });
                    const current = await getClassLinkIdentitiesCollection().findOne({
                        identityKey: fresh.identityKey,
                    });
                    if (
                        !current ||
                        current.primaryEmail ||
                        current.primaryDid !== fresh.primaryDid ||
                        current.firebaseUid !== fresh.firebaseUid ||
                        current.subject !== fresh.subject ||
                        current.lastAuthTime?.getTime() !== fresh.lastAuthTime?.getTime() ||
                        (!fresh.primaryEmail && current.updatedAt >= cutoff) ||
                        (await owned())
                    )
                        return;
                    await lock.assertHeld();
                    const checkpoint = await prepareClassLinkSubjectCleanup(
                        current,
                        lockKey,
                        current.primaryDid
                    );
                    await lock.assertHeld();
                    const removed = await getClassLinkIdentitiesCollection().deleteOne({
                        _id: current._id,
                        identityKey: current.identityKey,
                        primaryDid: current.primaryDid ?? { $exists: false },
                        firebaseUid: current.firebaseUid,
                        subject: current.subject,
                        updatedAt: current.updatedAt,
                        lastAuthTime: current.lastAuthTime,
                        primaryEmail: { $exists: false },
                    });
                    if (!removed.deletedCount) {
                        await discardClassLinkSubjectCleanup(checkpoint);
                        return;
                    }
                    count += removed.deletedCount;
                    count += await finishClassLinkSubjectCleanup(checkpoint, lock);
                });
            } catch {
                console.log('orphan identity kept: cleanup deferred');
            }
        }
        deleted += count;
        console.log(`${apply ? 'orphan identity deleted' : 'orphan identity found'} (${count})`);
    }

    const requests = getTranscriptRequestsCollection().find(
        { requestedAt: { $lt: cutoff } },
        { projection: { jti: 1, firebaseUid: 1, did: 1, primaryDid: 1 } }
    );
    for await (const request of requests) {
        if (
            await hasOwner({
                ...(request.primaryDid ? {} : { firebaseUid: request.firebaseUid }),
                dids: [request.did, request.primaryDid],
            })
        )
            continue;
        const count = apply
            ? (await getTranscriptRequestsCollection().deleteOne({ jti: request.jti })).deletedCount
            : 0;
        deleted += count;
        console.log(`${apply ? 'orphan request deleted' : 'orphan request found'} (${count})`);
    }
    return deleted;
};

/** Remove state student IDs past their sign-in window. Dry runs only count them. */
export const clearExpiredClassLinkStateIds = async (apply: boolean): Promise<number> => {
    const count = apply ? await clearExpiredStateStudentIds() : await countExpiredStateStudentIds();
    console.log(`${apply ? 'expired state IDs cleared' : 'expired state IDs found'}: ${count}`);
    return count;
};
