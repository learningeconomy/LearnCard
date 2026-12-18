import type { BespokeLearnCard } from '../types/learn-card';
import { getVerifiableDataIndexId } from './createVerifiableDataCredential';

/**
 * New answers use a server-reserved revision, not the VC issuance time. The
 * fixed-width decimal encoding sorts lexicographically after legacy ISO
 * generations. The digest never discloses the holder's private source URI.
 * Legacy records without a revision retain their existing generation.
 */
export const getProfileFieldGeneration = async (
    uri: string,
    issuanceDate: string | undefined,
    revision?: number
): Promise<string> => {
    let order: string;
    if (revision !== undefined) {
        if (!Number.isSafeInteger(revision) || revision < 1)
            throw new Error('Invalid profile answer revision.');
        order = `r:${String(revision).padStart(16, '0')}`;
    } else {
        const date = new Date(issuanceDate ?? '');
        if (!Number.isFinite(date.getTime())) throw new Error('Invalid profile answer timestamp.');
        order = date.toISOString();
    }
    const bytes = new TextEncoder().encode(uri);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), byte =>
        byte.toString(16).padStart(2, '0')
    ).join('');
    return `${order}:${hash}`;
};

/**
 * Read the revision from the holder's private current index record, never
 * from the recipient grant or a later answer. A superseded source is not
 * eligible for synchronization. Only legacy records need a VC date.
 */
export const getProfileFieldGenerationForUri = async (
    wallet: BespokeLearnCard,
    uri: string,
    category: string
): Promise<string> => {
    const records = await wallet.invoke.learnCloudGetIndexRecordForUpdate(
        getVerifiableDataIndexId(category)
    );
    if (records.length !== 1 || records[0]?.uri !== uri)
        throw new Error('The profile answer has been superseded.');
    const record = records[0];
    if (record.profileFieldRevision !== undefined)
        return getProfileFieldGeneration(uri, undefined, record.profileFieldRevision);
    const credential = await wallet.read.get(uri);
    if (!credential?.validFrom) throw new Error('Profile answer timestamp is unavailable.');
    return getProfileFieldGeneration(uri, credential.validFrom);
};
