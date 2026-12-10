import { ReferralPromotionReceiptValidator } from '@learncard/types';

export const REFERRALS_GUIDE_PATH = '/app-store/developer/guides/referrals';

const productionOrigins: Record<string, string> = {
    learncard: 'https://learncard.app',
    vetpass: 'https://vetpass.app',
};
const fragment = '#referral-promotion=';
const promotionKey = 'learncard.referral-promotion';
const transferLimit = 24_000;
const transferLifetime = 30 * 60 * 1000;

/** Transfer the public program configuration. Each environment resolves its own resources. */
export const makeReferralPromotionLink = (
    tenantId: string,
    specJson: string,
    receipt: string
): string | undefined => {
    if (!Object.hasOwn(productionOrigins, tenantId)) return;
    if (!ReferralPromotionReceiptValidator.safeParse(receipt).success) return;
    const encoded = encodeURIComponent(JSON.stringify({ spec: specJson, receipt }));
    if (encoded.length > transferLimit) return;
    return `${productionOrigins[tenantId]}${REFERRALS_GUIDE_PATH}${fragment}${encoded}`;
};

/** Keep the draft through sign-in and remove it from the URL before analytics initialize. */
export const captureReferralPromotionLink = (): void => {
    const { origin, pathname, search, hash } = window.location;
    if (pathname !== REFERRALS_GUIDE_PATH || !hash.startsWith(fragment)) return;
    window.history.replaceState(window.history.state, '', pathname + search);
    if (!Object.values(productionOrigins).includes(origin)) return;
    try {
        sessionStorage.removeItem(promotionKey);
        const value = hash.slice(fragment.length);
        if (value.length > transferLimit) return;
        const { spec, receipt } = JSON.parse(decodeURIComponent(value));
        if (
            typeof spec !== 'string' ||
            !ReferralPromotionReceiptValidator.safeParse(receipt).success
        )
            return;
        sessionStorage.setItem(
            promotionKey,
            JSON.stringify({
                expires: Date.now() + transferLifetime,
                spec,
                receipt,
            })
        );
    } catch {
        // A blocked storage API or malformed link leaves the ordinary guide available.
    }
};

export const readReferralPromotion = (): { spec: string; receipt: string } | undefined => {
    try {
        const value = sessionStorage.getItem(promotionKey);
        if (!value) return;
        const { expires, spec, receipt } = JSON.parse(value);
        if (
            typeof spec === 'string' &&
            typeof expires === 'number' &&
            expires > Date.now() &&
            ReferralPromotionReceiptValidator.safeParse(receipt).success
        )
            return { spec, receipt };
        sessionStorage.removeItem(promotionKey);
    } catch {
        // A missing or invalid transfer is equivalent to opening the guide normally.
    }
};

export const clearReferralPromotion = (): void => {
    try {
        sessionStorage.removeItem(promotionKey);
    } catch {
        // The current guide owns its draft even when browser storage is unavailable.
    }
};
