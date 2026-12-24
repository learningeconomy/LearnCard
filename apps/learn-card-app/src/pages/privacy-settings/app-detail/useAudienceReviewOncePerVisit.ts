import { useRef } from 'react';
import type { ConsentFlowContractDetails } from '@learncard/types';
import { useConsentAudienceReview } from 'learn-card-base/hooks/useConsentAudienceReview';

export type AudienceReview = ReturnType<typeof useConsentAudienceReview>;

/** The person closed or cancelled the "Review who receives your data" step. */
export class AudienceReviewCancelled extends Error {
    constructor() {
        super('Sharing canceled.');
        this.name = 'AudienceReviewCancelled';
    }
}

/** Who can receive the data: a new owner, recipient or delivery reader means a new review. */
const audienceKey = (contract: ConsentFlowContractDetails): string =>
    JSON.stringify([
        contract.uri,
        contract.audienceVersion ?? 0,
        contract.owner?.did,
        (contract.recipients ?? []).map(profile => profile.did).sort(),
        (contract.readableDeliveryRecipients ?? [])
            .filter(recipient => recipient.enabled)
            .map(recipient => recipient.agentDid + ':' + recipient.disclosureVersion)
            .sort(),
    ]);

/**
 * LC-2462: on the app page every toggle saves, so the recipient review would show on each
 * one. Show it once per visit instead: after the person confirms an audience, later saves
 * to that same audience skip it until the page unmounts. A changed audience, or a review
 * of profile fields, still shows the step. Cancelling throws AudienceReviewCancelled.
 */
export const useAudienceReviewOncePerVisit = (): AudienceReview => {
    const review = useConsentAudienceReview();
    const confirmed = useRef(new Set<string>());
    return async (contract, fieldReview) => {
        const key = audienceKey(contract);
        if (!fieldReview && confirmed.current.has(key)) return undefined;
        let result: Awaited<ReturnType<AudienceReview>>;
        try {
            result = await review(contract, fieldReview);
        } catch {
            throw new AudienceReviewCancelled();
        }
        if (!fieldReview) confirmed.current.add(key);
        return result;
    };
};
