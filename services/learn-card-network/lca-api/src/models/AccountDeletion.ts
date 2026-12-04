import { createHash } from 'node:crypto';

import mongodb from '@mongo';
import type { AuthProviderMapping, MongoUserKeyType } from './UserKey';

export interface DeletionOutcome {
    success: boolean;
    firebaseUserDeleted: boolean;
    classLinkCleanupPending?: boolean;
    legacyAccount?: boolean;
}

interface DeletionReceipt {
    _id: string;
    /** Only present until the server has recorded the result. Never copy key material. */
    pending?: {
        startedAt: Date;
        keyId: string;
        provider: AuthProviderMapping;
        account: Pick<MongoUserKeyType, 'authProviders' | 'primaryDid' | 'linkedDids'>;
    };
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
    key: MongoUserKeyType,
    provider: AuthProviderMapping
): Promise<boolean> => {
    if (!key._id) throw new Error('Account key has no record ID');
    const { primaryDid, linkedDids, authProviders } = key;
    const pending = {
        startedAt: new Date(),
        keyId: key._id,
        provider,
        account: { primaryDid, linkedDids, authProviders },
    };
    const result = await receipts().updateOne(
        { _id: id },
        { $setOnInsert: { pending } },
        { upsert: true }
    );
    return result.upsertedCount === 1;
};

export const completeDeletionReceipt = (id: string, outcome: DeletionOutcome) =>
    receipts().updateOne({ _id: id }, { $set: { outcome }, $unset: { pending: '' } });

export const releaseDeletionReceipt = (id: string, startedAt: Date) =>
    receipts().deleteOne({ _id: id, 'pending.startedAt': startedAt, outcome: { $exists: false } });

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
