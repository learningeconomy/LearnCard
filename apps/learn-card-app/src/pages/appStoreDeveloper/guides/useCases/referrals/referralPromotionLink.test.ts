import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    captureReferralPromotionLink,
    clearReferralPromotion,
    makeReferralPromotionLink,
    readReferralPromotion,
    REFERRALS_GUIDE_PATH,
} from './referralPromotionLink';

afterEach(() => {
    clearReferralPromotion();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

const arrive = (href: string) => {
    const replaceState = vi.fn();
    vi.stubGlobal('window', {
        location: new URL(href),
        history: { replaceState, state: null },
    });
    captureReferralPromotionLink();
    return replaceState;
};

const receipt = 'a'.repeat(64);

describe('referral production review link', () => {
    it('keeps a proposal through sign-in with the fragment removed from browser history', () => {
        vi.useFakeTimers();
        const spec = JSON.stringify({ referralPrograms: [{ name: 'Career support' }] });
        const href = makeReferralPromotionLink('learncard', spec, receipt)!;
        expect(new URL(href).origin).toBe('https://learncard.app');
        expect(arrive(href)).toHaveBeenCalledWith(null, '', REFERRALS_GUIDE_PATH);
        expect(readReferralPromotion()).toEqual({ spec, receipt });
        vi.advanceTimersByTime(30 * 60 * 1000);
        expect(readReferralPromotion()).toBeUndefined();
    });

    it('does not capture on a foreign host or accept oversized transfers', () => {
        const href = makeReferralPromotionLink('vetpass', '{}', receipt)!;
        expect(arrive(href.replace('vetpass.app', 'unrelated.example'))).toHaveBeenCalled();
        expect(readReferralPromotion()).toBeUndefined();
        expect(makeReferralPromotionLink('custom', '{}', receipt)).toBeUndefined();
        expect(makeReferralPromotionLink('learncard', 'a'.repeat(25_000), receipt)).toBeUndefined();
    });

    it('drops legacy or malformed review links', () => {
        expect(makeReferralPromotionLink('learncard', '{}', 'local-state')).toBeUndefined();
        for (const value of [{ referralPrograms: [] }, { spec: '{}', receipt: 'local-state' }]) {
            const hash = encodeURIComponent(JSON.stringify(value));
            expect(
                arrive(`https://learncard.app${REFERRALS_GUIDE_PATH}#referral-promotion=${hash}`)
            ).toHaveBeenCalled();
            expect(readReferralPromotion()).toBeUndefined();
        }
    });
});
