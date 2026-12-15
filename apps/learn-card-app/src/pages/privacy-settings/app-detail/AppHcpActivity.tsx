import React from 'react';

import { useHcpActivity, useHcpGrants } from 'learn-card-base/hcp/useHcp';

import * as m from '../../../paraglide/messages.js';
import { activitySentence, appNames } from '../../hcp/hcpModel';
import { formatWhen, HcpError, HcpLoading } from '../../hcp/HcpStates';
import GlassCard from '../components/GlassCard';
import { appAuditEvents } from './appDetailModel';

/**
 * LC-2462: what this app did with Your info, from the HCP audit log (the same events as the
 * Your info Activity tab), kept to the grants issued under this app's contract. The xAPI
 * feed below it covers LearnCard data only, so HCP reads never show there.
 */
const AppHcpActivity: React.FC<{ contractUri: string; app: string }> = ({ contractUri, app }) => {
    const activity = useHcpActivity();
    const active = useHcpGrants('active');
    const revoked = useHcpGrants('revoked');
    const expired = useHcpGrants('expired');

    if (activity.isPending) return <HcpLoading />;
    if (activity.isError) return <HcpError onRetry={() => void activity.refetch()} />;

    const grants = [...(active.data ?? []), ...(revoked.data ?? []), ...(expired.data ?? [])];
    const all = activity.data.pages.flatMap(page => page.events);
    const events = appAuditEvents(all, grants, contractUri);
    const names = appNames(grants, all);

    return (
        <GlassCard className="flex flex-col gap-2 p-4" data-testid="app-detail-hcp-activity">
            <h3 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                {m['hcp.access.title']()}
            </h3>
            {events.length === 0 ? (
                <p className="text-xs leading-normal text-grayscale-600">
                    {m['appDetail.hcpActivityEmpty']({ app })}
                </p>
            ) : (
                <ul className="flex flex-col">
                    {events.map(event => (
                        <li
                            key={event.eventId}
                            className="border-b border-grayscale-200 py-2.5 last:border-b-0"
                        >
                            <p className="text-sm text-grayscale-900">
                                {activitySentence(event, names)}
                            </p>
                            <p className="text-xs text-grayscale-600">
                                {formatWhen(event.timestamp)}
                            </p>
                        </li>
                    ))}
                </ul>
            )}
            {/* The log is the person's whole history, newest first: older events for this
                app can be on a later page. */}
            {activity.hasNextPage && (
                <button
                    type="button"
                    disabled={activity.isFetchingNextPage}
                    onClick={() => void activity.fetchNextPage()}
                    className="min-h-11 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700"
                >
                    {activity.isFetchingNextPage ? m['common.loading']() : m['hcp.activity.more']()}
                </button>
            )}
        </GlassCard>
    );
};

export default AppHcpActivity;
