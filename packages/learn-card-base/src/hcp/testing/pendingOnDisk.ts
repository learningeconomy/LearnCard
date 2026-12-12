/** Test helpers: read the LC-2419 withdrawal records straight from localStorage. */
export const PENDING_HCP_FORGET_KEY = 'learn-card-pending-hcp-forget';

type DiskRecord = {
    profileDid: string;
    id: string;
    recordUri: string | null;
    withdrawUris: string[];
    confirmed: boolean;
};

export const pendingRecordKeysOnDisk = (): string[] => {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(`${PENDING_HCP_FORGET_KEY}:`)) keys.push(key);
    }
    return keys;
};

/** The profile's intents and confirmed withdrawals on disk, or undefined when there are none. */
export const pendingOnDisk = (profileDid: string) => {
    const records = pendingRecordKeysOnDisk()
        .map(key => JSON.parse(localStorage.getItem(key)!) as DiskRecord)
        .filter(record => record.profileDid === profileDid);
    if (records.length === 0) return undefined;
    return {
        intents: records.filter(r => !r.confirmed),
        uris: [...new Set(records.filter(r => r.confirmed).flatMap(r => r.withdrawUris))],
    };
};

/** Removes every withdrawal record, like another tab or the user clearing storage. */
export const clearPendingRecordsOnDisk = (): void =>
    pendingRecordKeysOnDisk().forEach(key => localStorage.removeItem(key));
