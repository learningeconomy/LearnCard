import React from 'react';
import { Link } from 'react-router';
import { ChevronRight } from 'lucide-react';

import { shouldPromptProfileOnboarding, useAuthStatus } from 'learn-card-base';
import { useHcpEntries } from 'learn-card-base/hcp/useHcp';

import * as m from '../../../paraglide/messages.js';
import GlassCard from '../../privacy-settings/components/GlassCard';
import { HcpError, HcpLoading } from '../HcpStates';
import { areaTitle, buildYourInfo, type YourInfoModel } from './areas';
import { AreasMeter } from './YourInfoParts';

const PATH = '/privacy-and-data/my-info';

const summary = (model: YourInfoModel): string => {
    const areas = model.areasWithEntries.length;
    if (model.savedCount === 1) return m['myInfo.hub.summaryOne']();
    if (areas === 1) return m['myInfo.hub.summaryOneArea']({ count: model.savedCount });
    return m['myInfo.hub.summary']({ count: model.savedCount, areas });
};

const CardShell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <GlassCard className="p-5 flex flex-col gap-3">
        <Link
            to={PATH}
            className="-my-2 min-h-11 flex items-center justify-between gap-2 text-grayscale-900"
        >
            <h2 className="text-[15px] font-semibold leading-normal">{m['hcp.access.title']()}</h2>
            <ChevronRight aria-hidden="true" className="w-[18px] h-[18px] text-grayscale-600" />
        </Link>
        {children}
    </GlassCard>
);

const CardBody: React.FC<{ model: YourInfoModel }> = ({ model }) => {
    const empty = model.savedCount === 0;
    const waiting = model.suggestions.length;
    return (
        <CardShell>
            <AreasMeter variant="inline" filled={model.filledCount} />
            {empty ? (
                <p className="text-sm leading-normal text-grayscale-700">
                    {m['hcp.info.emptyBody']()}
                </p>
            ) : (
                <div className="flex flex-col gap-1">
                    <p className="text-sm leading-normal text-grayscale-900">{summary(model)}</p>
                    <p className="text-xs leading-normal text-grayscale-600">
                        {model.areasWithEntries.map(areaTitle).join(' · ')}
                    </p>
                </div>
            )}
            {waiting > 0 && (
                <p className="p-2.5 rounded-xl bg-amber-50 text-xs leading-normal text-amber-700">
                    {waiting === 1
                        ? m['myInfo.hub.suggestionsWaitingOne']()
                        : m['myInfo.hub.suggestionsWaiting']({ count: waiting })}
                </p>
            )}
            {empty ? (
                <Link
                    to={`${PATH}?add=1`}
                    className="w-full py-3 rounded-[20px] bg-white border border-grayscale-300 text-center text-sm font-medium text-grayscale-700"
                >
                    {m['hcp.info.add']()}
                </Link>
            ) : (
                <Link
                    to={PATH}
                    className="w-full py-3 rounded-[20px] bg-grayscale-900 text-center text-sm font-medium text-white"
                >
                    {m['myInfo.hub.review']()}
                </Link>
            )}
        </CardShell>
    );
};

const LoadedCard: React.FC = () => {
    const entries = useHcpEntries();
    if (entries.isPending)
        return (
            <CardShell>
                <HcpLoading />
            </CardShell>
        );
    if (entries.isError)
        return (
            <CardShell>
                <HcpError onRetry={() => void entries.refetch()} />
            </CardShell>
        );
    return <CardBody model={buildYourInfo(entries.data.entries)} />;
};

/**
 * LC-2462 hub card for Your info. HCP data needs a network profile, so entries load
 * only once the profile is confirmed; without one the card shows its empty state and
 * Your info's own profile gate takes over.
 */
export const YourInfoCard: React.FC = () => {
    const status = useAuthStatus();
    if (status.tag === 'ready' && status.profile.tag === 'present') return <LoadedCard />;
    // No profile yet (or it failed to load): Your info's profile gate handles it.
    if (shouldPromptProfileOnboarding(status) || status.tag === 'ready')
        return <CardBody model={buildYourInfo([])} />;
    return (
        <CardShell>
            <HcpLoading />
        </CardShell>
    );
};

export default YourInfoCard;
