/**
 * LC-2419: withdrawals of My info entries for credentials the person deleted, kept until the
 * brain confirms them. localStorage is synchronous, so a record is on disk before the first
 * request goes out and survives a reload or app restart (Capacitor's webview keeps it too).
 *
 * Every withdrawal (a delete intent, or a confirmed withdrawal) is its own localStorage key,
 * written with one `setItem` and never read-modify-written. Two tabs working from stale
 * copies can't erase each other's records: localStorage gives no cross-tab transaction, so
 * a shared queue value could lose one tab's write. Only the retry backoff lives in a shared
 * value, and losing an update there only changes when the next retry runs.
 */
const STORAGE_KEY = 'learn-card-pending-hcp-forget';
const RECORD_PREFIX = `${STORAGE_KEY}:`;

/** Failed attempts before the learner is told what is still shared. */
export const FORGET_NOTICE_AFTER_ATTEMPTS = 3;

const BASE_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 30 * 60_000;

/**
 * Saved before the wallet's remote delete is sent. It's removed in only two ways:
 * - the owning delete settles: success confirms it (its `withdrawUris` are now owed); a
 *   delete that definitely didn't run drops it;
 * - a later check finds the record gone from the wallet, which confirms it.
 * A check that still sees the record never drops it: another tab may be mid-delete.
 */
export type HcpForgetIntent = {
    /** Unique per delete operation; also the intent's storage key. */
    id: string;
    /** The credential's index record URI, used to look it up in the wallet. */
    recordUri: string;
    /** URIs to withdraw once the record is confirmed gone (the record and its shared copies). */
    withdrawUris: string[];
};

export type PendingHcpForget = {
    /** The profile that deleted the credentials; only its own wallet may retry. */
    profileDid: string;
    /** Withdrawals for credentials confirmed deleted from the wallet. */
    uris: string[];
    /** Deletes started but not yet confirmed. */
    intents?: HcpForgetIntent[];
    attempts: number;
    nextAttemptAt: number;
};

/** One withdrawal on disk: an unconfirmed delete intent, or a confirmed withdrawal. */
type StoredRecord = {
    profileDid: string;
    id: string;
    recordUri: string | null;
    withdrawUris: string[];
    confirmed: boolean;
};

/** Per-profile retry state. `uris` is only read, from queues saved by earlier builds. */
type Backoff = { attempts: number; nextAttemptAt: number; uris?: string[] };
type BackoffState = Record<string, Backoff>;

/** Values that couldn't reach localStorage (blocked, full): kept for this session only. */
const memory = new Map<string, string>();
const removedInMemory = new Set<string>();

const storage = {
    get(key: string): string | null {
        if (memory.has(key)) return memory.get(key)!;
        if (removedInMemory.has(key)) return null;
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    },
    /** Writes `value` and reports whether it reached localStorage (not just memory). */
    set(key: string, value: string): boolean {
        removedInMemory.delete(key);
        try {
            window.localStorage.setItem(key, value);
            // Read back: some webviews accept the call but don't keep the value.
            if (window.localStorage.getItem(key) === value) {
                memory.delete(key);
                return true;
            }
        } catch {
            // Quota exceeded or storage blocked.
        }
        memory.set(key, value);
        return false;
    },
    remove(key: string): void {
        memory.delete(key);
        try {
            window.localStorage.removeItem(key);
        } catch {
            // Storage blocked: hide it for this session instead.
            removedInMemory.add(key);
        }
    },
    keys(): string[] {
        const keys = new Set(memory.keys());
        try {
            for (let i = 0; i < window.localStorage.length; i++) {
                const key = window.localStorage.key(i);
                if (key && !removedInMemory.has(key)) keys.add(key);
            }
        } catch {
            // Storage blocked: memory only.
        }
        return [...keys];
    },
};

const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

/** Another tab changed a record or the backoff. */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', event => {
        if (event.key === null || event.key.startsWith(STORAGE_KEY)) notify();
    });
}

export const subscribePendingHcpForget = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

const recordKey = (profileDid: string, id: string): string =>
    `${RECORD_PREFIX}${encodeURIComponent(profileDid)}:${encodeURIComponent(id)}`;

const parseRecord = (raw: string | null): StoredRecord | undefined => {
    if (!raw) return undefined;
    try {
        const value = JSON.parse(raw) as Partial<StoredRecord> | null;
        if (
            !value ||
            typeof value.profileDid !== 'string' ||
            typeof value.id !== 'string' ||
            !Array.isArray(value.withdrawUris)
        )
            return undefined;
        return {
            profileDid: value.profileDid,
            id: value.id,
            recordUri: typeof value.recordUri === 'string' ? value.recordUri : null,
            withdrawUris: value.withdrawUris.filter((u): u is string => typeof u === 'string'),
            confirmed: value.confirmed === true,
        };
    } catch {
        return undefined;
    }
};

const readRecords = (profileDid?: string): { key: string; record: StoredRecord }[] => {
    const prefix = profileDid
        ? `${RECORD_PREFIX}${encodeURIComponent(profileDid)}:`
        : RECORD_PREFIX;
    return storage
        .keys()
        .filter(key => key.startsWith(prefix))
        .flatMap(key => {
            const record = parseRecord(storage.get(key));
            return record ? [{ key, record }] : [];
        });
};

const writeRecord = (record: StoredRecord): boolean => {
    const durable = storage.set(recordKey(record.profileDid, record.id), JSON.stringify(record));
    notify();
    return durable;
};

const readBackoff = (): BackoffState => {
    try {
        const raw = storage.get(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? (parsed as BackoffState) : {};
    } catch {
        return {};
    }
};

const writeBackoff = (state: BackoffState): void => {
    storage.set(STORAGE_KEY, JSON.stringify(state));
    notify();
};

const unique = (uris: readonly string[]) => [...new Set(uris)];

let idCounter = 0;
const newRecordId = (): string => {
    idCounter += 1;
    const random =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : Math.random().toString(36).slice(2);
    return `${Date.now().toString(36)}-${idCounter}-${random}`;
};

export const getPendingHcpForget = (profileDid: string): PendingHcpForget | undefined => {
    const records = readRecords(profileDid).map(r => r.record);
    const backoff = readBackoff()[profileDid];
    const uris = unique([
        ...(backoff?.uris ?? []),
        ...records.filter(r => r.confirmed).flatMap(r => r.withdrawUris),
    ]);
    const intents = records
        .filter(r => !r.confirmed && r.recordUri)
        .map(r => ({ id: r.id, recordUri: r.recordUri!, withdrawUris: r.withdrawUris }));
    if (uris.length === 0 && intents.length === 0) return undefined;
    return {
        profileDid,
        uris,
        intents,
        attempts: backoff?.attempts ?? 0,
        nextAttemptAt: backoff?.nextAttemptAt ?? 0,
    };
};

export const listPendingHcpForgets = (): PendingHcpForget[] => {
    const profiles = new Set([
        ...Object.keys(readBackoff()),
        ...readRecords().map(r => r.record.profileDid),
    ]);
    return [...profiles].flatMap(did => {
        const pending = getPendingHcpForget(did);
        return pending ? [pending] : [];
    });
};

/**
 * Queues URIs to withdraw for the profile, as one new record. They're due at once unless the
 * queue is backing off after a failure; then they ride the next retry, so a burst of deletes
 * while the service is down counts as one failed attempt, not one per delete.
 */
export const enqueuePendingHcpForget = (profileDid: string, uris: readonly string[]): void => {
    if (uris.length === 0) return;
    writeRecord({
        profileDid,
        id: newRecordId(),
        recordUri: null,
        withdrawUris: unique(uris),
        confirmed: true,
    });
};

/**
 * Saves a delete intent for the profile under its own key. Returns true only when it is on
 * disk, so the caller can refuse the delete when it isn't (memory wouldn't survive a restart).
 */
export const addHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): boolean =>
    writeRecord({
        profileDid,
        id: intent.id,
        recordUri: intent.recordUri,
        withdrawUris: unique(intent.withdrawUris),
        confirmed: false,
    });

/**
 * The delete is confirmed (its response came back, or a later check found the record gone):
 * its withdrawal is now owed. Idempotent; recreates the record if it was removed.
 */
export const confirmHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): void => {
    writeRecord({
        profileDid,
        id: intent.id,
        recordUri: intent.recordUri,
        withdrawUris: unique(intent.withdrawUris),
        confirmed: true,
    });
};

/** Only the owning delete calls this, when its delete definitely didn't run. */
export const dropHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): void => {
    storage.remove(recordKey(profileDid, intent.id));
    notify();
};

/**
 * The brain confirmed `uris`: drop the confirmed records it covered (a record queued since
 * keeps the URIs it still owes). An empty queue clears the backoff and the notice too.
 */
export const resolvePendingHcpForget = (profileDid: string, uris: readonly string[]): void => {
    const done = new Set(uris);
    for (const { key, record } of readRecords(profileDid))
        if (record.confirmed && record.withdrawUris.every(uri => done.has(uri)))
            storage.remove(key);
    const state = readBackoff();
    const existing = state[profileDid];
    const rest = (existing?.uris ?? []).filter(uri => !done.has(uri));
    if (readRecords(profileDid).length === 0 && rest.length === 0) {
        if (existing) {
            const next = { ...state };
            delete next[profileDid];
            writeBackoff(next);
        } else notify();
    } else if (existing) writeBackoff({ ...state, [profileDid]: { ...existing, uris: rest } });
    else notify();
};

/** An attempt failed: count it and back off exponentially, capped. */
export const recordPendingHcpForgetFailure = (profileDid: string, now = Date.now()): void => {
    if (!getPendingHcpForget(profileDid)) return;
    const state = readBackoff();
    const attempts = (state[profileDid]?.attempts ?? 0) + 1;
    const delay = Math.min(BASE_RETRY_DELAY_MS * 2 ** (attempts - 1), MAX_RETRY_DELAY_MS);
    writeBackoff({
        ...state,
        [profileDid]: { ...state[profileDid], attempts, nextAttemptAt: now + delay },
    });
};

/** Clears a backoff so the next retry runs now (app start, back online). */
export const makePendingHcpForgetDue = (profileDid: string): void => {
    const state = readBackoff();
    const existing = state[profileDid];
    if (!existing || existing.nextAttemptAt === 0) return;
    writeBackoff({ ...state, [profileDid]: { ...existing, nextAttemptAt: 0 } });
};

export const isPendingHcpForgetDue = (pending: PendingHcpForget, now = Date.now()): boolean =>
    pending.nextAttemptAt <= now;

export const shouldShowForgetNotice = (pending: PendingHcpForget | undefined): boolean =>
    Boolean(pending && pending.uris.length > 0 && pending.attempts >= FORGET_NOTICE_AFTER_ATTEMPTS);

/**
 * Whether this profile has ever sent a credential to My info from this device. Set before the
 * Add request goes out (the brain may commit even if the answer is lost) and never cleared.
 * It keeps withdrawals running for entries that exist after the feature flag is turned off,
 * while a profile that never added one has nothing to withdraw and queues nothing.
 */
const ENTRIES_PREFIX = 'learn-card-hcp-credential-entries:';

export const markHcpEntriesFromCredentials = (profileDid: string): void => {
    storage.set(`${ENTRIES_PREFIX}${profileDid}`, '1');
};

export const hasHcpEntriesFromCredentials = (profileDid: string): boolean =>
    storage.get(`${ENTRIES_PREFIX}${profileDid}`) === '1';

/** Test helper: what's on disk for the profile, ignoring this tab's memory. */
export const readPendingHcpForgetFromDiskForTests = (
    profileDid: string
): PendingHcpForget | undefined => {
    const saved = new Map(memory);
    const removed = new Set(removedInMemory);
    memory.clear();
    removedInMemory.clear();
    try {
        return getPendingHcpForget(profileDid);
    } finally {
        saved.forEach((value, key) => memory.set(key, value));
        removed.forEach(key => removedInMemory.add(key));
    }
};

/** Test helper: forget everything, including the in-memory copy. */
export const resetPendingHcpForgetForTests = (): void => {
    memory.clear();
    removedInMemory.clear();
    try {
        for (const key of storage
            .keys()
            .filter(k => k.startsWith(STORAGE_KEY) || k.startsWith(ENTRIES_PREFIX)))
            window.localStorage.removeItem(key);
    } catch {
        // ignore
    }
};

/** Test helper: drop the in-memory copy but keep what is on disk, like an app restart. */
export const forgetInMemoryPendingHcpForgetForTests = (): void => {
    memory.clear();
    removedInMemory.clear();
};
