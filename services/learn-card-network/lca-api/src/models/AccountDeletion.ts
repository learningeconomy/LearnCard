import { createHash } from 'node:crypto';

import mongodb from '@mongo';
import type { AuthProviderMapping, MongoUserKeyType } from './UserKey';

export interface DeletionOutcome {
    success: boolean;
    firebaseUserDeleted: boolean;
    classLinkCleanupPending?: boolean;
    legacyAccount?: boolean;
}

export interface PendingAccountDeletion {
    startedAt: Date;
    keyId?: string;
    provider: AuthProviderMapping;
    account: Pick<MongoUserKeyType, 'authProviders' | 'primaryDid' | 'linkedDids'>;
    /** Admin-only marker on the original user. Null means the user was already gone. */
    firebaseGeneration?: string | null;
}

interface DeletionReceipt {
    _id: string;
    /** Only present until the server has recorded the result. Never copy key material. */
    pending?: PendingAccountDeletion;
    outcome?: DeletionOutcome;
}

const receipts = () => mongodb.collection<DeletionReceipt>('accountDeletionReceipts');

export const deletionReceiptId = (tenant: string | undefined, did: string, requestId: string) =>
    createHash('sha256')
        .update(JSON.stringify([tenant, did, requestId]))
        .digest('hex');

export const readDeletionReceipt = (id: string) => receipts().findOne({ _id: id });

/** Only one request can start this operation, even if two copies arrive together. */
export const claimDeletionReceipt = async (
    id: string,
    pending: PendingAccountDeletion
): Promise<boolean> => {
    const result = await receipts().updateOne(
        { _id: id },
        { $setOnInsert: { pending } },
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
            { $set: { 'pending.startedAt': next } }
        )
    ).modifiedCount === 1;

/** A verified legacy account has no key to remove. Persist its handoff before responding. */
export const recordLegacyDeletion = async (id: string): Promise<DeletionOutcome | undefined> => {
    const outcome: DeletionOutcome = {
        success: true,
        firebaseUserDeleted: false,
        classLinkCleanupPending: true,
        legacyAccount: true,
    };
    const receipt = await receipts().findOneAndUpdate(
        { _id: id },
        { $setOnInsert: { outcome } },
        { upsert: true, returnDocument: 'after' }
    );
    return receipt?.outcome;
};
