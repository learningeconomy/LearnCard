import {
    prepareReviewedFields,
    commitAcceptedFields,
    type ReviewedProfileFields,
} from './reviewedProfileFields';
import { ConsentFlowTerms, ConsentFlowContractDetails } from '@learncard/types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { switchedProfileStore, useWallet } from 'learn-card-base';
import { getTermsWithSharedUrisForWallet } from './useSharedUrisInTerms';
import { loadContractAudience } from './consentAudience';
import { useConsentAudienceReview } from './useConsentAudienceReview';

export const useUpdateTerms = (
    termsUri: string,
    _contractOwnerDid: string,
    contractUri?: string,
    options: {
        /** Replaces the recipient review step; the app detail page shows it once per visit. */
        reviewAudience?: ReturnType<typeof useConsentAudienceReview>;
    } = {}
) => {
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();

    const defaultReviewAudience = useConsentAudienceReview();
    const reviewAudience = options.reviewAudience ?? defaultReviewAudience;

    return useMutation({
        mutationFn: async (_terms: {
            terms: ConsentFlowTerms;
            expiresAt?: string;
            oneTime?: boolean;
            acceptVersion?: number;
            shareAllCategories?: readonly string[];
            /** Runs after credential preparation, immediately before submitting terms. */
            beforeSubmit?: () => Promise<void>;
            /**
             * Gets the terms as written once they are accepted: shared credential URIs
             * filled in and profile fields reviewed, which the input lacks.
             */
            onSubmitted?: (terms: ConsentFlowTerms) => void;
        }) => {
            const wallet = await initWallet();

            const {
                beforeSubmit,
                onSubmitted,
                acceptVersion,
                shareAllCategories = [],
                ...submission
            } = _terms;
            let resolvedContractUri = contractUri;
            // Older callers can still discover the contract through their consent records.
            if (!resolvedContractUri) {
                const records: {
                    records: { uri: string; contract: ConsentFlowContractDetails }[];
                    hasMore: boolean;
                    cursor?: string;
                } = await wallet.invoke.getConsentedContracts();
                let record = records.records.find(item => item.uri === termsUri);
                let page = records;
                while (!record && page.hasMore) {
                    page = await wallet.invoke.getConsentedContracts({ cursor: page.cursor });
                    record = page.records.find(item => item.uri === termsUri);
                }
                if (!record) throw new Error('Could not find sharing settings.');
                resolvedContractUri = record.contract.uri;
            }
            let changes: ReviewedProfileFields['changes'] = [];
            const audience = await loadContractAudience(wallet, resolvedContractUri);
            if (
                Object.keys(audience.contract.contract?.read.credentials.categories ?? {}).some(
                    category => category.startsWith('VerifiableData:')
                )
            ) {
                const reviewed = await reviewAudience(audience.contract, {
                    wallet,
                    terms: submission.terms,
                });
                if (!reviewed) throw new Error('Profile field review was interrupted.');
                submission.terms = reviewed.terms;
                changes = reviewed.changes;
            } else {
                await reviewAudience(audience.contract);
            }
            const terms = await getTermsWithSharedUrisForWallet(
                wallet,
                audience.recipients,
                queryClient,
                submission,
                shareAllCategories
            );

            const fields = await prepareReviewedFields(
                wallet,
                audience.recipients,
                terms.terms,
                changes
            );
            await beforeSubmit?.();
            const accepted =
                acceptVersion !== undefined
                    ? await wallet.invoke.acceptContractUpdate(termsUri, {
                          version: acceptVersion,
                          terms: terms.terms,
                          audienceVersion: audience.audienceVersion,
                      })
                    : await wallet.invoke.updateContractTerms(termsUri, {
                          ...terms,
                          audienceVersion: audience.audienceVersion,
                      });
            if (accepted) {
                await commitAcceptedFields(wallet, fields);
                onSubmitted?.(terms.terms);
            }
            return accepted;
        },
        onSuccess: data => {
            if (data) {
                const switchedDid = switchedProfileStore.get.switchedDid();
                return queryClient.invalidateQueries({
                    queryKey: ['useConsentedContracts', switchedDid ?? ''],
                });
            }
        },
    });
};
