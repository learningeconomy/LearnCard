import { ObjectId } from 'mongodb';
import type { JWE } from '@learncard/types';

import { Credentials } from '.';

/**
 * Conditional compare-and-swap for lazy X-Wing re-encryption: replaces `jwe` only if the
 * stored `jwe.ciphertext` still matches `expectedOldCiphertext`.
 */
export const compareAndSwapCredentialJwe = async (
    _id: string,
    expectedOldCiphertext: string,
    nextJwe: JWE
): Promise<boolean> => {
    try {
        const result = await Credentials.updateOne(
            { _id: new ObjectId(_id), 'jwe.ciphertext': expectedOldCiphertext },
            { $set: { jwe: nextJwe } }
        );

        return result.modifiedCount > 0;
    } catch (error) {
        console.error(error);

        return false;
    }
};
