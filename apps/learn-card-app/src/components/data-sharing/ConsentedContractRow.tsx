import React from 'react';
import { useNavigate } from 'react-router';
import { ChevronRight, Shield } from 'lucide-react';
import type { PaginatedConsentFlowTerms } from '@learncard/types';
import { getLogger } from 'learn-card-base';
import { hasOpenNewOptionsWindow } from '@learncard/helpers';

import * as m from '../../paraglide/messages.js';
import { buildPermissionText } from './consentSummary';
import { appDetailPath } from '../../pages/privacy-settings/app-detail/appDetailRoute';

const log = getLogger('consented-contract-row');

export type ConsentedContract = PaginatedConsentFlowTerms['records'][number];

/**
 * One connected app in Privacy & Data. LC-2462: opens the app's detail page; a
 * contract with an update waiting opens its review instead.
 */
export const ConsentedContractRow: React.FC<{ contract: ConsentedContract }> = ({ contract }) => {
    const navigate = useNavigate();
    const contractDetails = contract.contract;

    const hasPendingUpdate =
        contract.status === 'needs_reconsent' || contract.status === 'suspended';
    const handleOpenDetails = () => {
        void (async () => {
            try {
                const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
                await Haptics.impact({ style: ImpactStyle.Light });
            } catch (e) {
                log.debug('haptics unavailable', e);
            }
        })();

        navigate(
            hasPendingUpdate
                ? `/consent-flow/review?uri=${encodeURIComponent(contractDetails.uri)}`
                : appDetailPath(contract.uri)
        );
    };

    const name = contractDetails?.name ?? m['dataSharing.unknownApp']();
    const image = contractDetails?.image;

    const permissionText = buildPermissionText(contract);

    return (
        <button
            onClick={handleOpenDetails}
            className="flex items-center gap-3 p-3 min-h-[64px] rounded-xl hover:bg-grayscale-10 transition-all duration-100 motion-safe:active:scale-[0.98] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-500 text-left w-full"
        >
            {image ? (
                <img src={image} alt={name} className="w-10 h-10 rounded-lg object-cover" />
            ) : (
                <div className="w-10 h-10 rounded-lg bg-grayscale-100 flex items-center justify-center">
                    <Shield className="w-5 h-5 text-grayscale-400" />
                </div>
            )}

            <div className="flex-1 min-w-0">
                <p className="font-medium text-grayscale-900 truncate">{name}</p>
                <p
                    className={`flex items-center gap-2 text-sm truncate ${hasPendingUpdate ? 'font-medium text-amber-700' : 'text-grayscale-500'}`}
                >
                    {hasPendingUpdate && (
                        <span
                            aria-label={m['consentUpdate.needsReview']()}
                            className="h-2 w-2 shrink-0 rounded-full bg-amber-500"
                        />
                    )}
                    {hasPendingUpdate
                        ? m['consentUpdate.needsReview']()
                        : hasOpenNewOptionsWindow(contract.newOptionsUntil)
                          ? m['consentUpdate.newOption']()
                          : permissionText}
                </p>
            </div>

            <ChevronRight className="w-5 h-5 text-grayscale-400 shrink-0" />
        </button>
    );
};
