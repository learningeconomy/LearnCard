import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    CLASSLINK_TIMING_MAX_AGE_MS,
    beginClassLinkSignInTiming,
    finishClassLinkSignInTiming,
    hasClassLinkTimingMark,
    markClassLinkCallbackPageLoad,
    markClassLinkSignIn,
    summarizeClassLinkTiming,
} from './classlinkSignInTiming';

const setTimeOrigin = (value: number) =>
    vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(value);

describe('ClassLink sign-in timing', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.useFakeTimers();
        vi.setSystemTime(10_000);
        delete window.__classlinkSignInTiming;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('times a Launchpad sign-in from the page load to a ready wallet', () => {
        setTimeOrigin(8_000);
        beginClassLinkSignInTiming({ fromPageLoad: true });
        markClassLinkSignIn('signInStarted', 10_000);
        markClassLinkSignIn('redirectedToClassLink', 10_300);
        // The callback is a new document after ClassLink.
        setTimeOrigin(11_500);
        markClassLinkCallbackPageLoad();
        markClassLinkSignIn('codeExchanged', 14_000);
        markClassLinkSignIn('walletReady', 18_000);

        const summary = finishClassLinkSignInTiming('walletReady');

        expect(summary).toEqual({
            outcome: 'walletReady',
            totalMs: 10_000,
            steps: [
                { step: 'pageLoadStarted', ms: 0, sinceStartMs: 0 },
                { step: 'signInStarted', ms: 2_000, sinceStartMs: 2_000 },
                { step: 'redirectedToClassLink', ms: 300, sinceStartMs: 2_300 },
                { step: 'callbackPageLoadStarted', ms: 1_200, sinceStartMs: 3_500 },
                { step: 'codeExchanged', ms: 2_500, sinceStartMs: 6_000 },
                { step: 'walletReady', ms: 4_000, sinceStartMs: 10_000 },
            ],
        });
        expect(window.__classlinkSignInTiming).toEqual(summary);
        // Finishing ends the timing.
        expect(finishClassLinkSignInTiming('walletReady')).toBeNull();
    });

    it('keeps an in-progress sign-in when another caller begins', () => {
        setTimeOrigin(9_000);
        beginClassLinkSignInTiming({ fromPageLoad: true });
        markClassLinkSignIn('launchCodeRestarted');
        beginClassLinkSignInTiming();

        expect(hasClassLinkTimingMark('launchCodeRestarted')).toBe(true);
        expect(hasClassLinkTimingMark('pageLoadStarted')).toBe(true);
    });

    it('does not record a callback page load in the same document (native)', () => {
        setTimeOrigin(9_000);
        beginClassLinkSignInTiming({ fromPageLoad: true });
        markClassLinkSignIn('redirectedToClassLink', 10_000);
        markClassLinkCallbackPageLoad();

        expect(hasClassLinkTimingMark('callbackPageLoadStarted')).toBe(false);
    });

    it('keeps the first time of a repeated coordinator status', () => {
        beginClassLinkSignInTiming();
        markClassLinkSignIn('coordinator:deriving_key', 10_100);
        markClassLinkSignIn('coordinator:deriving_key', 10_900);

        const summary = finishClassLinkSignInTiming('walletReady');

        expect(summary?.steps).toEqual([
            { step: 'coordinator:deriving_key', ms: 100, sinceStartMs: 100 },
        ]);
    });

    it('ignores marks and finishes when no sign-in is being timed', () => {
        markClassLinkSignIn('walletReady');

        expect(hasClassLinkTimingMark('walletReady')).toBe(false);
        expect(finishClassLinkSignInTiming('walletReady')).toBeNull();
    });

    it('drops a sign-in older than the maximum age', () => {
        beginClassLinkSignInTiming();
        vi.setSystemTime(10_000 + CLASSLINK_TIMING_MAX_AGE_MS + 1);

        expect(finishClassLinkSignInTiming('walletReady')).toBeNull();
    });

    it('sorts marks by time when summarizing', () => {
        expect(
            summarizeClassLinkTiming(
                {
                    startedAt: 0,
                    marks: [
                        { name: 'codeExchanged', at: 30 },
                        { name: 'callbackStarted', at: 10 },
                    ],
                },
                'failed'
            ).steps.map(step => step.step)
        ).toEqual(['callbackStarted', 'codeExchanged']);
    });
});
