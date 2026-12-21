import { createHash } from 'node:crypto';

import mongodb from '@mongo';
import type { AuthProviderMapping, MongoUserKeyType } from './UserKey';

export interface DeletionOutcome {
    success: boolean;
    firebaseUserDeleted: boolean;
    classLinkCleanupPending?: boolean;
    legacyAccount?: boolean;
    /** Terminal conflict: client must obtain a fresh, explicit authorization. */
    requiresReauthorization?: boolean;
}

export interface PendingAccountDeletion {
    startedAt: Date;
    /** Original authorization time, independent of the renewable worker lease. */
    authorizedAt?: Date;
    keyId?: string;
    provider: AuthProviderMapping;
    account: Pick<MongoUserKeyType, 'authProviders' | 'primaryDid' | 'linkedDids'>;
    /** Server-written marker on the original user. Null means the user was already gone. */
    firebaseGeneration?: string | null;
}

interface DeletionReceipt {
    _id: string;
    /** Only present until the server has recorded the result. Never copy key material. */
    pending?: PendingAccountDeletion;
    outcome?: DeletionOutcome;
    /** One-way identifier for replaying a request from a client without operation IDs. */
    requestDigest?: string;
}

const receipts = () => mongodb.collection<DeletionReceipt>('accountDeletionReceipts');

export const deletionReceiptId = (
    tenant: string | undefined,
    did: string,
    requestId = 'legacy-client'
) =>
    createHash('sha256')
        .update(JSON.stringify([tenant, did, requestId]))
        .digest('hex');

export const readDeletionReceipt = (id: string) => receipts().findOne({ _id: id });

let pendingIndexes: Promise<void> | undefined;
const ensurePendingIndexes = (): Promise<void> => {
    if (!pendingIndexes) {
        pendingIndexes = Promise.all([
            receipts().createIndex(
                { 'pending.provider.type': 1, 'pending.provider.id': 1 },
                { name: 'pending_provider', sparse: true }
            ),
            receipts().createIndex({ 'pending.account.primaryDid': 1 }, { sparse: true }),
            receipts().createIndex({ 'pending.startedAt': 1 }, { sparse: true }),
            receipts().createIndex({ 'pending.authorizedAt': 1 }, { sparse: true }),
        ])
            .then(() => undefined)
            .catch(error => {
                pendingIndexes = undefined;
                throw error;
            });
    }
    return pendingIndexes;
};

/** Oldest expired leases first, with a bounded batch so abandoned receipts can converge. */
export const listExpiredDeletionReceipts = async (cutoff: Date, limit: number) => {
    await ensurePendingIndexes();
    return receipts()
        .find({ 'pending.startedAt': { $lte: cutoff }, outcome: { $exists: false } })
        .sort({ 'pending.startedAt': 1 })
        .limit(limit)
        .toArray();
};

/** Check the entire backlog without reading identifiable account data or scanning a batch. */
export const hasStalledDeletionReceipts = async (cutoff: Date): Promise<boolean> => {
    await ensurePendingIndexes();
    return Boolean(
        await receipts().findOne(
            {
                outcome: { $exists: false },
                $or: [
                    { 'pending.authorizedAt': { $lte: cutoff } },
                    {
                        'pending.authorizedAt': { $exists: false },
                        'pending.startedAt': { $lte: cutoff },
                    },
                ],
            },
            { projection: { _id: 1 } }
        )
    );
};

/** A pending receipt remains a durable barrier to enrollment until deletion completes. */
export const hasPendingAccountDeletion = async (
    provider: AuthProviderMapping,
    primaryDid: string
): Promise<boolean> => {
    await ensurePendingIndexes();
    return Boolean(
        await receipts().findOne(
            {
                $or: [
                    { 'pending.provider.type': provider.type, 'pending.provider.id': provider.id },
                    { 'pending.account.primaryDid': primaryDid },
                ],
            },
            { projection: { _id: 1 } }
        )
    );
};

/** Only one request can start this operation, even if two copies arrive together. */
export const claimDeletionReceipt = async (
    id: string,
    pending: PendingAccountDeletion,
    requestDigest?: string,
    previousDigest?: string,
    restartFailed = false
): Promise<boolean> => {
    const authorizedPending = { ...pending, authorizedAt: pending.startedAt };
    // A terminal conflict releases the enrollment barrier but is not a successful
    // deletion. Only a newly authorized request may replace that failed checkpoint.
    if (restartFailed) {
        const claimed = await receipts().replaceOne(
            { _id: id, 'outcome.success': false },
            { pending: authorizedPending, ...(requestDigest ? { requestDigest } : {}) }
        );
        return claimed.modifiedCount === 1;
    }
    // A newly enrolled account may use the same signing DID. Replace only the
    // completed legacy receipt observed before authorizing this new deletion.
    if (previousDigest && requestDigest) {
        const claimed = await receipts().replaceOne(
            { _id: id, requestDigest: previousDigest, outcome: { $exists: true } },
            { pending: authorizedPending, requestDigest }
        );
        return claimed.modifiedCount === 1;
    }
    const result = await receipts().updateOne(
        { _id: id },
        {
            $setOnInsert: {
                pending: authorizedPending,
                ...(requestDigest ? { requestDigest } : {}),
            },
        },
        { upsert: true }
    );
    return result.upsertedCount === 1;
};

export const completeDeletionReceipt = (id: string, startedAt: Date, outcome: DeletionOutcome) =>
    receipts().updateOne(
        { _id: id, 'pending.startedAt': startedAt },
        { $set: { outcome }, $unset: { pending: '' } }
    );

/** Only one worker takes over an expired lease. */
export const renewDeletionReceipt = async (id: string, previous: Date, next: Date) =>
    (
        await receipts().updateOne(
            { _id: id, 'pending.startedAt': previous, outcome: { $exists: false } },
            {
                $set: { 'pending.startedAt': next },
                // Backfill older receipts on their first renewal, without resetting their age.
                $min: { 'pending.authorizedAt': previous },
            }
        )
    ).modifiedCount === 1;

/** A verified legacy account has no key to remove. Persist its handoff before responding. */
export const recordLegacyDeletion = async (
    id: string,
    restartFailed = false
): Promise<DeletionOutcome | undefined> => {
    const outcome: DeletionOutcome = {
        success: true,
        firebaseUserDeleted: false,
        classLinkCleanupPending: true,
        legacyAccount: true,
    };
    if (restartFailed) {
        const result = await receipts().replaceOne(
            { _id: id, 'outcome.success': false },
            { outcome }
        );
        return result.modifiedCount === 1 ? outcome : undefined;
    }
    const receipt = await receipts().findOneAndUpdate(
        { _id: id },
        { $setOnInsert: { outcome } },
        { upsert: true, returnDocument: 'after' }
    );
    return receipt?.outcome;
};
