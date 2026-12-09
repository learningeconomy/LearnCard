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

describe('referral production review link', () => {
    it('keeps a proposal through sign-in with the fragment removed from browser history', () => {
        vi.useFakeTimers();
        const spec = JSON.stringify({ referralPrograms: [{ name: 'Career support' }] });
        const href = makeReferralPromotionLink('learncard', spec)!;
        expect(new URL(href).origin).toBe('https://learncard.app');
        expect(arrive(href)).toHaveBeenCalledWith(null, '', REFERRALS_GUIDE_PATH);
        expect(readReferralPromotion()).toBe(spec);
        vi.advanceTimersByTime(30 * 60 * 1000);
        expect(readReferralPromotion()).toBeUndefined();
    });

    it('does not capture on a foreign host or accept oversized transfers', () => {
        const href = makeReferralPromotionLink('vetpass', '{}')!;
        expect(arrive(href.replace('vetpass.app', 'unrelated.example'))).toHaveBeenCalled();
        expect(readReferralPromotion()).toBeUndefined();
        expect(makeReferralPromotionLink('custom', '{}')).toBeUndefined();
        expect(makeReferralPromotionLink('learncard', 'a'.repeat(25_000))).toBeUndefined();
    });
});
