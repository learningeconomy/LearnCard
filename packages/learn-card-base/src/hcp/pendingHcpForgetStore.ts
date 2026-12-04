/**
 * LC-2419: withdrawals of My info entries for credentials the person deleted, kept until the
 * brain confirms them. localStorage is synchronous, so an entry is on disk before the first
 * request goes out and survives a reload or app restart (Capacitor's webview keeps it too).
 */
const STORAGE_KEY = 'learn-card-pending-hcp-forget';

/** Failed attempts before the learner is told what is still shared. */
export const FORGET_NOTICE_AFTER_ATTEMPTS = 3;

const BASE_RETRY_DELAY_MS = 30_000;
const MAX_RETRY_DELAY_MS = 30 * 60_000;

/**
 * Saved before the wallet's remote delete is sent. It's removed in only two ways:
 * - the owning delete settles: success promotes `withdrawUris` to `uris`; a failure the
 *   owner confirmed (the record is still in the wallet) drops it;
 * - a later check finds the record gone from the wallet, which promotes it.
 * A check that still sees the record never drops it: another tab may be mid-delete.
 * Intents saved by older builds have no `id`; they're matched by their URIs.
 */
export type HcpForgetIntent = {
    /** Unique per delete operation, so two deletes of the same credential don't share one. */
    id?: string;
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
    /** Deletes started but not yet confirmed (older saved queues have none). */
    intents?: HcpForgetIntent[];
    attempts: number;
    nextAttemptAt: number;
};

type State = Record<string, PendingHcpForget>;

const listeners = new Set<() => void>();
let memoryFallback: State | undefined;
let snapshot: State | undefined;

const readStorage = (): State => {
    if (memoryFallback) return memoryFallback;
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === 'object' ? (parsed as State) : {};
    } catch {
        // Storage blocked (private mode) or corrupt: keep the queue for this session only.
        memoryFallback = {};
        return memoryFallback;
    }
};

/** Writes the state and reports whether it reached localStorage (not just the memory copy). */
const writeStorage = (state: State): boolean => {
    snapshot = state;
    let durable = false;
    try {
        const serialized = JSON.stringify(state);
        window.localStorage.setItem(STORAGE_KEY, serialized);
        // Read back: some webviews accept the call but don't keep the value.
        durable = window.localStorage.getItem(STORAGE_KEY) === serialized;
    } catch {
        // Quota exceeded or storage blocked.
    }
    if (durable) {
        // An earlier failed read may have pinned the memory copy; disk is good again.
        if (memoryFallback) memoryFallback = undefined;
    } else {
        memoryFallback = state;
    }
    listeners.forEach(listener => listener());
    return durable;
};

/**
 * Always re-reads localStorage (synchronously) so a change another tab made is never
 * overwritten by this tab's stale copy. Only when storage is unusable does the memory copy win.
 */
const getState = (): State => {
    if (memoryFallback) return memoryFallback;
    snapshot = readStorage();
    return snapshot;
};

/** Another tab changed the queue. */
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', event => {
        if (event.key !== STORAGE_KEY) return;
        snapshot = undefined;
        listeners.forEach(listener => listener());
    });
}

export const subscribePendingHcpForget = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const getPendingHcpForget = (profileDid: string): PendingHcpForget | undefined =>
    getState()[profileDid];

export const listPendingHcpForgets = (): PendingHcpForget[] => Object.values(getState());

/**
 * Adds URIs to the profile's queue. They're due at once unless the queue is backing off
 * after a failure; then they ride the next retry, so a burst of deletes while the service
 * is down counts as one failed attempt, not one per delete.
 */
export const enqueuePendingHcpForget = (profileDid: string, uris: readonly string[]): void => {
    const state = getState();
    const existing = state[profileDid];
    const merged = [...new Set([...(existing?.uris ?? []), ...uris])];
    writeStorage({
        ...state,
        [profileDid]: {
            ...existing,
            profileDid,
            uris: merged,
            attempts: existing?.attempts ?? 0,
            nextAttemptAt: existing?.nextAttemptAt ?? 0,
        },
    });
};

const intentKey = (intent: HcpForgetIntent): string =>
    intent.id ?? JSON.stringify([intent.recordUri, [...intent.withdrawUris].sort()]);

/**
 * Saves a delete intent for the profile. Returns true only when it is on disk, so the caller
 * can refuse the delete when it isn't (the in-memory copy wouldn't survive a restart).
 */
export const addHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): boolean => {
    const state = getState();
    const existing = state[profileDid];
    const intents = existing?.intents ?? [];
    const next: PendingHcpForget = {
        profileDid,
        uris: existing?.uris ?? [],
        intents: [...intents, intent],
        attempts: existing?.attempts ?? 0,
        nextAttemptAt: existing?.nextAttemptAt ?? 0,
    };
    return writeStorage({ ...state, [profileDid]: next });
};

const withoutIntent = (
    state: State,
    profileDid: string,
    intent: HcpForgetIntent,
    promote: boolean
): State => {
    const key = intentKey(intent);
    const existing: PendingHcpForget = state[profileDid] ?? {
        profileDid,
        uris: [],
        attempts: 0,
        nextAttemptAt: 0,
    };
    const intents = (existing.intents ?? []).filter(i => intentKey(i) !== key);
    // Promoting recreates the withdrawal even if another tab removed the queue entry.
    const uris = promote ? [...new Set([...existing.uris, ...intent.withdrawUris])] : existing.uris;
    const next = { ...state };
    if (uris.length === 0 && intents.length === 0) delete next[profileDid];
    else next[profileDid] = { ...existing, uris, intents };
    return next;
};

/**
 * The delete is confirmed (its response came back, or a later check found the record gone):
 * its withdrawal is now owed. Idempotent; recreates the queue entry if it was removed.
 */
export const confirmHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): void => {
    writeStorage(withoutIntent(getState(), profileDid, intent, true));
};

/**
 * Only the owning delete calls this, after it failed and a fresh read still shows the record
 * in the wallet. Reconciliation never drops an intent.
 */
export const dropHcpForgetIntent = (profileDid: string, intent: HcpForgetIntent): void => {
    writeStorage(withoutIntent(getState(), profileDid, intent, false));
};

/** The brain confirmed `uris`: drop them; an empty queue clears the notice too. */
export const resolvePendingHcpForget = (profileDid: string, uris: readonly string[]): void => {
    const state = getState();
    const existing = state[profileDid];
    if (!existing) return;
    const done = new Set(uris);
    const rest = existing.uris.filter(uri => !done.has(uri));
    const next = { ...state };
    if (rest.length === 0 && (existing.intents?.length ?? 0) === 0) delete next[profileDid];
    else next[profileDid] = { ...existing, uris: rest };
    writeStorage(next);
};

/** An attempt failed: count it and back off exponentially, capped. */
export const recordPendingHcpForgetFailure = (profileDid: string, now = Date.now()): void => {
    const state = getState();
    const existing = state[profileDid];
    if (!existing) return;
    const attempts = existing.attempts + 1;
    const delay = Math.min(BASE_RETRY_DELAY_MS * 2 ** (attempts - 1), MAX_RETRY_DELAY_MS);
    writeStorage({
        ...state,
        [profileDid]: { ...existing, attempts, nextAttemptAt: now + delay },
    });
};

/** Clears a backoff so the next retry runs now (app start, back online). */
export const makePendingHcpForgetDue = (profileDid: string): void => {
    const state = getState();
    const existing = state[profileDid];
    if (!existing || existing.nextAttemptAt === 0) return;
    writeStorage({ ...state, [profileDid]: { ...existing, nextAttemptAt: 0 } });
};

export const isPendingHcpForgetDue = (pending: PendingHcpForget, now = Date.now()): boolean =>
    pending.nextAttemptAt <= now;

export const shouldShowForgetNotice = (pending: PendingHcpForget | undefined): boolean =>
    Boolean(pending && pending.uris.length > 0 && pending.attempts >= FORGET_NOTICE_AFTER_ATTEMPTS);

/** Test helper: forget everything, including the in-memory copy. */
export const resetPendingHcpForgetForTests = (): void => {
    memoryFallback = undefined;
    snapshot = undefined;
    try {
        window.localStorage.removeItem(STORAGE_KEY);
    } catch {
        // ignore
    }
};

/** Test helper: drop the in-memory copy but keep what is on disk, like an app restart. */
export const forgetInMemoryPendingHcpForgetForTests = (): void => {
    snapshot = undefined;
    memoryFallback = undefined;
};
