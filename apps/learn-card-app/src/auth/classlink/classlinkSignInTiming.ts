import { getLogger } from 'learn-card-base';

/**
 * Diagnostic timing for a ClassLink sign-in, from the first page load to a ready wallet.
 *
 * On the web a sign-in spans several documents (the start page, ClassLink, then the callback
 * page), so marks are kept in sessionStorage as epoch milliseconds rather than as
 * `performance` marks, which do not survive a navigation. Marks hold only step names and
 * times, never codes, tokens or identities.
 *
 * Only sign-ins are timed, not School Connect. When the sign-in finishes, the step-by-step breakdown is logged under the `classlink-timing`
 * scope and left on `window.__classlinkSignInTiming` for DevTools.
 */

const log = getLogger('classlink-timing');

const STORAGE_KEY = 'classlink-signin-timing';

/** A sign-in older than this is treated as abandoned, so a new one starts fresh. */
export const CLASSLINK_TIMING_MAX_AGE_MS = 5 * 60 * 1000;

export type ClassLinkTimingMark =
    /** The document that started the sign-in began loading (`performance.timeOrigin`). */
    | 'pageLoadStarted'
    /** ClassLink sent a launch code we did not request; the app restarts its own sign-in. */
    | 'launchCodeRestarted'
    /** runClassLinkLogin is requesting the authorize URL. */
    | 'signInStarted'
    | 'authorizeUrlReceived'
    /** Leaving the app for ClassLink's authorize page (or opening the native sheet). */
    | 'redirectedToClassLink'
    /** The callback document began loading (web only: a new document after ClassLink). */
    | 'callbackPageLoadStarted'
    | 'callbackStarted'
    | 'codeExchanged'
    | 'previousSessionSignedOut'
    | 'firebaseSignedIn'
    | `coordinator:${string}`
    | 'walletReady';

export interface ClassLinkTimingRecord {
    startedAt: number;
    marks: Array<{ name: ClassLinkTimingMark; at: number }>;
}

/**
 * How the sign-in ended: a ready wallet, a hand-off to recovery (where the loading screen
 * gives way to that UI), or an error.
 */
export type ClassLinkTimingOutcome = 'walletReady' | 'needsRecovery' | 'failed';

export interface ClassLinkTimingSummary {
    outcome: ClassLinkTimingOutcome;
    totalMs: number;
    /** Each step with the time since the previous step, in order. */
    steps: Array<{ step: ClassLinkTimingMark; ms: number; sinceStartMs: number }>;
}

declare global {
    interface Window {
        __classlinkSignInTiming?: ClassLinkTimingSummary;
    }
}

const read = (): ClassLinkTimingRecord | null => {
    try {
        const raw = sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const record = JSON.parse(raw) as ClassLinkTimingRecord;
        if (!Array.isArray(record?.marks) || typeof record.startedAt !== 'number') return null;
        if (Date.now() - record.startedAt > CLASSLINK_TIMING_MAX_AGE_MS) return null;
        return record;
    } catch {
        return null;
    }
};

const write = (record: ClassLinkTimingRecord | null): void => {
    try {
        if (record) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(record));
        else sessionStorage.removeItem(STORAGE_KEY);
    } catch {
        // Timing is best-effort; storage may be unavailable (private mode, quota).
    }
};

const documentStartedAt = (): number | null => {
    const origin = typeof performance !== 'undefined' ? performance.timeOrigin : undefined;
    return typeof origin === 'number' && origin > 0 ? Math.round(origin) : null;
};

/**
 * Starts timing a sign-in, unless one is already being timed (a Launchpad code restart, or
 * ClassLinkStart followed by runClassLinkLogin). With `fromPageLoad`, the sign-in is timed
 * from when this document began loading, so the app's own boot time is included.
 */
export const beginClassLinkSignInTiming = (options: { fromPageLoad?: boolean } = {}): void => {
    if (read()) return;
    const now = Date.now();
    const pageStart = options.fromPageLoad ? documentStartedAt() : null;
    const startedAt = pageStart !== null && pageStart <= now ? pageStart : now;
    write({
        startedAt,
        marks:
            pageStart !== null && pageStart <= now
                ? [{ name: 'pageLoadStarted', at: pageStart }]
                : [],
    });
};

/** Records a step of the sign-in being timed. Does nothing when no sign-in is being timed. */
export const markClassLinkSignIn = (name: ClassLinkTimingMark, at: number = Date.now()): void => {
    const record = read();
    if (!record) return;
    // A repeated coordinator status keeps its first time, so a flicker does not hide the
    // step's real start.
    if (name.startsWith('coordinator:') && record.marks.some(mark => mark.name === name)) return;
    record.marks.push({ name, at });
    write(record);
};

/**
 * Marks the callback document's load, when the callback is a new document (web). In the
 * native app the callback is handled in the same document, so nothing is recorded.
 */
export const markClassLinkCallbackPageLoad = (): void => {
    const record = read();
    const pageStart = documentStartedAt();
    if (!record || pageStart === null) return;
    const last = record.marks[record.marks.length - 1];
    if (last && pageStart <= last.at) return;
    markClassLinkSignIn('callbackPageLoadStarted', pageStart);
};

/** Whether the sign-in being timed has reached a step. */
export const hasClassLinkTimingMark = (name: ClassLinkTimingMark): boolean =>
    Boolean(read()?.marks.some(mark => mark.name === name));

/** Builds the step-by-step breakdown of a timing record. */
export const summarizeClassLinkTiming = (
    record: ClassLinkTimingRecord,
    outcome: ClassLinkTimingOutcome
): ClassLinkTimingSummary => {
    const marks = [...record.marks].sort((a, b) => a.at - b.at);
    let previous = record.startedAt;
    const steps = marks.map(mark => {
        const step = {
            step: mark.name,
            ms: mark.at - previous,
            sinceStartMs: mark.at - record.startedAt,
        };
        previous = mark.at;
        return step;
    });
    return { outcome, totalMs: previous - record.startedAt, steps };
};

/**
 * Ends the sign-in being timed and logs the breakdown. Returns the summary, or `null` when no
 * sign-in was being timed (for example a wallet that became ready without a ClassLink sign-in).
 */
export const finishClassLinkSignInTiming = (
    outcome: ClassLinkTimingOutcome
): ClassLinkTimingSummary | null => {
    const record = read();
    write(null);
    if (!record) return null;
    const summary = summarizeClassLinkTiming(record, outcome);
    if (typeof window !== 'undefined') window.__classlinkSignInTiming = summary;
    try {
        log.info(`ClassLink sign-in ${outcome} in ${summary.totalMs} ms`, {
            outcome,
            totalMs: summary.totalMs,
            steps: summary.steps.map(step => `${step.step}: +${step.ms} ms`),
        });
    } catch {
        // Diagnostic only: a logging failure must never affect sign-in.
    }
    return summary;
};
