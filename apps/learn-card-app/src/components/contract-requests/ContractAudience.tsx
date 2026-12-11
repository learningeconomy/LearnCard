import React from 'react';
import { AppIcon } from 'learn-card-base/ui/icon';
import { businessOutline, shieldCheckmarkOutline } from 'learn-card-base/icons/ionicons';
import type { ConsentFlowContractDetails } from '@learncard/types';
import * as m from '../../paraglide/messages.js';

type AudienceProfile = { id: string; label: string };

export const ContractAudienceList: React.FC<{
    profiles: readonly AudienceProfile[];
    testId?: string;
}> = ({ profiles, testId }) => (
    <div
        data-testid={testId}
        className="font-poppins p-4 rounded-2xl border border-grayscale-200 bg-grayscale-10 text-grayscale-900"
    >
        <h4 className="flex items-center gap-2 text-xs font-medium text-grayscale-700">
            <AppIcon
                icon={shieldCheckmarkOutline}
                aria-hidden="true"
                className="text-base text-emerald-700"
            />
            {m['contractRequests.sharedWith']()}
        </h4>
        <ul className="mt-3 space-y-v3-2.5 text-sm text-grayscale-900">
            {profiles.map(profile => (
                <li key={profile.id} className="flex items-center gap-2.5 leading-relaxed min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white border border-grayscale-200">
                        <AppIcon
                            icon={businessOutline}
                            aria-hidden="true"
                            className="text-sm text-grayscale-500"
                        />
                    </span>
                    <span className="wrap-break-word min-w-0">{profile.label}</span>
                </li>
            ))}
        </ul>
    </div>
);

/** Owner-only legacy consent keeps its existing layout. */
export const ContractAudience: React.FC<{
    contract: ConsentFlowContractDetails;
    testId: string;
    alwaysShowOwner?: boolean;
}> = ({ contract, testId, alwaysShowOwner = false }) => {
    if (!alwaysShowOwner && !contract.recipients?.length) return null;
    const profiles = [contract.owner, ...(contract.recipients ?? [])].filter(
        (profile, index, all) => all.findIndex(candidate => candidate.did === profile.did) === index
    );
    return (
        <ContractAudienceList
            profiles={profiles.map(profile => ({
                id: profile.did,
                label: profile.displayName || profile.profileId,
            }))}
            testId={testId}
        />
    );
};
