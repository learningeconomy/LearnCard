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

export type PendingHcpForget = {
    /** The profile that deleted the credentials; only its own wallet may retry. */
    profileDid: string;
    uris: string[];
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

const writeStorage = (state: State): void => {
    snapshot = state;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        memoryFallback = state;
    }
    listeners.forEach(listener => listener());
};

const getState = (): State => {
    snapshot ??= readStorage();
    return snapshot;
};

/** Another tab changed the queue. */
if (typeof window !== 'undefined') {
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
            profileDid,
            uris: merged,
            attempts: existing?.attempts ?? 0,
            nextAttemptAt: existing?.nextAttemptAt ?? 0,
        },
    });
};

/** The brain confirmed `uris`: drop them; an empty queue clears the notice too. */
export const resolvePendingHcpForget = (profileDid: string, uris: readonly string[]): void => {
    const state = getState();
    const existing = state[profileDid];
    if (!existing) return;
    const done = new Set(uris);
    const rest = existing.uris.filter(uri => !done.has(uri));
    const next = { ...state };
    if (rest.length === 0) delete next[profileDid];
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
