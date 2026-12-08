import type { Collection, ObjectId } from 'mongodb';
import mongodb from '@mongo';

/** A minimal durable checkpoint for the dependent authentication rows of a deleted identity.
 * Use their Mongo IDs and login timestamps rather than keeping copies of their email addresses.
 */
export interface ClassLinkSubjectCleanup {
    _id: ObjectId;
    generation: string;
    identityKey: string;
    lockKey: string;
    accountDid?: string;
    nextAttemptAt: Date;
    identityUpdatedAt: Date;
    subjects: {
        id: ObjectId;
        subject: string;
        lastLoginAt: Date;
        schoolLinkVersion?: string;
        personalEmail: boolean;
        reservedBy?: string;
    }[];
}

export const getClassLinkSubjectCleanupCollection = (): Collection<ClassLinkSubjectCleanup> =>
    mongodb.collection<ClassLinkSubjectCleanup>('classlinksubjectcleanup');

let indexesReady: Promise<void> | undefined;

export const ensureClassLinkSubjectCleanupIndexes = (): Promise<void> => {
    if (!indexesReady) {
        const collection = getClassLinkSubjectCleanupCollection();
        indexesReady = Promise.all([
            collection.createIndex({ accountDid: 1 }, { sparse: true }),
            collection.createIndex({ nextAttemptAt: 1 }),
        ])
            .then(() => undefined)
            .catch(error => {
                indexesReady = undefined;
                throw error;
            });
    }
    return indexesReady;
};
