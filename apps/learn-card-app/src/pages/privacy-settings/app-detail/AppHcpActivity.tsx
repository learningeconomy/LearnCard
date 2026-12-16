import React, { useEffect } from 'react';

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
    const grantLookups = [active, revoked, expired];

    // Listing active grants settles the ones that ran out, moving them to expired. A revoked
    // or expired list fetched before that misses such a grant, as the active list now does,
    // and its events match no grant. Fetch those lists again once the active one is in.
    const all = activity.data?.pages.flatMap(page => page.events) ?? [];
    const known = new Set(grantLookups.flatMap(lookup => lookup.data ?? []).map(g => g.grantId));
    const unmatched = all.some(event => event.grantId !== null && !known.has(event.grantId));
    const { isSuccess: activeIn, dataUpdatedAt: activeAt } = active;
    const { dataUpdatedAt: revokedAt, refetch: refetchRevoked } = revoked;
    const { dataUpdatedAt: expiredAt, refetch: refetchExpired } = expired;
    useEffect(() => {
        if (!unmatched || !activeIn) return;
        if (revokedAt < activeAt) void refetchRevoked();
        if (expiredAt < activeAt) void refetchExpired();
    }, [unmatched, activeIn, activeAt, revokedAt, expiredAt, refetchRevoked, refetchExpired]);

    const body = (() => {
        // Events are tied to this app through its grants, so until every grant list is in,
        // nothing can be said about what it did.
        if (activity.isPending || grantLookups.some(lookup => lookup.isPending))
            return <HcpLoading />;
        if (activity.isError) return <HcpError onRetry={() => void activity.refetch()} />;

        const failed = grantLookups.filter(lookup => lookup.isError);
        const grants = grantLookups.flatMap(lookup => lookup.data ?? []);
        const events = appAuditEvents(all, grants, contractUri);
        const names = appNames(grants, all);

        return (
            <>
                {events.length > 0 && (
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
                {/* A grant list that failed hides that grant's events: say the list may be
                    short rather than that the app did nothing. */}
                {failed.length > 0 ? (
                    <div role="status" className="flex flex-col items-start gap-1">
                        <p className="text-xs leading-normal text-grayscale-600">
                            {m['appDetail.hcpActivityIncomplete']({ app })}
                        </p>
                        <button
                            type="button"
                            onClick={() => failed.forEach(lookup => void lookup.refetch())}
                            className="min-h-11 text-sm font-medium text-grayscale-900 underline"
                        >
                            {m['common.tryAgain']()}
                        </button>
                    </div>
                ) : (
                    events.length === 0 && (
                        <p className="text-xs leading-normal text-grayscale-600">
                            {/* Older pages, or events whose grant has not loaded, may hold
                                this app's: only the whole history can say it did nothing. */}
                            {activity.hasNextPage || unmatched
                                ? m['appDetail.hcpActivityNoneLoaded']({ app })
                                : m['appDetail.hcpActivityEmpty']({ app })}
                        </p>
                    )
                )}
                {/* The log is the person's whole history, newest first: older events for
                    this app can be on a later page. */}
                {activity.hasNextPage && (
                    <button
                        type="button"
                        disabled={activity.isFetchingNextPage}
                        onClick={() => void activity.fetchNextPage()}
                        className="min-h-11 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700"
                    >
                        {activity.isFetchingNextPage
                            ? m['common.loading']()
                            : m['hcp.activity.more']()}
                    </button>
                )}
            </>
        );
    })();

    return (
        <GlassCard className="flex flex-col gap-2 p-4" data-testid="app-detail-hcp-activity">
            <h3 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                {m['hcp.access.title']()}
            </h3>
            {body}
        </GlassCard>
    );
};

export default AppHcpActivity;
