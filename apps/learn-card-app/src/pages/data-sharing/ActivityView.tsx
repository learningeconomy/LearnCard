import React, { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useGetCurrentLCNUser } from 'learn-card-base';

import {
    filterActivityItems,
    formatActivityTime,
    hasPendingRequestsForSource,
    type ActivityItem,
    type ActivityTabKey,
    type ConnectedApp,
} from './dataSharingModel';
import {
    ActivityDetailDialog,
    RequestDirectionPill,
    RequestStatusPill,
} from './ActivityDetailDialog';
import type { RemovedMemorySnapshot } from './PortableMemoryView';

type ActivityViewProps = {
    items: readonly ActivityItem[];
    apps: readonly ConnectedApp[];
    initialTab?: ActivityTabKey;
    initialSource?: string;
    newlyViewedIds?: ReadonlySet<string>;
    removedMemories: ReadonlyMap<string, RemovedMemorySnapshot>;
    onMemoryRestored?: (entryId: string) => void;
    hasMoreActivity?: boolean;
    isLoadingMoreActivity?: boolean;
    onLoadMoreActivity?: () => void;
    onOpenAppDetail: (appId: string) => void;
};

export const ActivityView: React.FC<ActivityViewProps> = ({
    items,
    apps,
    initialTab = 'all',
    initialSource = 'all',
    newlyViewedIds,
    removedMemories,
    onMemoryRestored,
    hasMoreActivity = false,
    isLoadingMoreActivity = false,
    onLoadMoreActivity,
    onOpenAppDetail,
}) => {
    const { currentLCNUser } = useGetCurrentLCNUser();
    const [tab, setTab] = useState<ActivityTabKey>(initialTab);
    const [sourceFilter, setSourceFilter] = useState<string>(initialSource);
    const [selectedItem, setSelectedItem] = useState<ActivityItem | null>(null);

    const visibleItems = useMemo(
        () => filterActivityItems(items, tab, sourceFilter),
        [items, tab, sourceFilter]
    );

    const hasPending = useMemo(
        () => hasPendingRequestsForSource(items, sourceFilter),
        [items, sourceFilter]
    );

    const appSources = useMemo(() => {
        const seen = new Map<string, string>();
        for (const app of apps) seen.set(app.id, app.name);
        for (const item of items) {
            if (item.appId && item.appName && !seen.has(item.appId)) {
                seen.set(item.appId, item.appName);
            }
        }
        return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [apps, items]);

    const userThumb = currentLCNUser?.image;
    const userInitial = (currentLCNUser?.displayName || 'Y').slice(0, 1).toUpperCase();

    return (
        <div className="space-y-4 font-poppins">
            <div>
                <h1 className="text-xl font-bold text-slate-900">Recent Activity</h1>
                <p className="text-xs text-slate-600 mt-0.5">
                    Review incoming requests and changes to your data and sharing.
                </p>
            </div>

            {/* Tabs: All / Actions / Requests with persistent 8px amber dot */}
            <div
                role="tablist"
                aria-label="Activity filter"
                className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1"
            >
                {(
                    [
                        { id: 'all', label: 'All' },
                        { id: 'actions', label: 'Actions' },
                        { id: 'requests', label: 'Requests' },
                    ] as const
                ).map(({ id, label }) => {
                    const active = tab === id;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setTab(id)}
                            className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
                                active
                                    ? 'bg-white text-indigo-700 shadow-sm'
                                    : 'text-slate-700 hover:bg-white/60'
                            }`}
                        >
                            {id === 'requests' && hasPending && (
                                <span
                                    className="w-2 h-2 rounded-full bg-amber-500 inline-block shrink-0"
                                    aria-label="Pending requests"
                                />
                            )}
                            <span>{label}</span>
                        </button>
                    );
                })}
            </div>

            {/* Source filter dropdown */}
            <div>
                <select
                    aria-label="Filter by source"
                    value={sourceFilter}
                    onChange={e => setSourceFilter(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm"
                >
                    <option value="all">All sources</option>
                    <option value="you">You</option>
                    {appSources.map(([id, name]) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
            </div>

            {/* Feed list */}
            {visibleItems.length === 0 ? (
                <div className="rounded-2xl bg-white p-6 text-center text-xs text-slate-500 shadow-sm border border-slate-100">
                    {tab === 'requests'
                        ? 'No requests to show.'
                        : 'No activity matches this filter yet.'}
                </div>
            ) : (
                <section className="rounded-2xl bg-white shadow-sm border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                    {visibleItems.map(item => {
                        const isNew = newlyViewedIds?.has(item.id);
                        const linkedApp = item.appId
                            ? apps.find(a => a.id === item.appId)
                            : undefined;

                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setSelectedItem(item)}
                                className="w-full flex items-start gap-3 px-3.5 py-3 text-left hover:bg-slate-50 transition-colors"
                            >
                                {/* Actor-based thumbnail: user profile thumbnail for user actions, app icon for app actions */}
                                {item.initiator === 'user' ? (
                                    <span className="w-9 h-9 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                                        {userThumb ? (
                                            <img
                                                src={userThumb}
                                                alt=""
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            userInitial
                                        )}
                                    </span>
                                ) : (
                                    <span className="w-9 h-9 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden mt-0.5">
                                        {linkedApp?.image ? (
                                            <img
                                                src={linkedApp.image}
                                                alt=""
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            item.actorName.slice(0, 1).toUpperCase()
                                        )}
                                    </span>
                                )}

                                <span className="flex-1 min-w-0 space-y-1">
                                    {(item.requestStatus || item.requestDirection) && (
                                        <span className="flex items-center flex-wrap gap-1.5">
                                            {item.requestStatus && (
                                                <RequestStatusPill status={item.requestStatus} />
                                            )}
                                            {item.requestDirection && (
                                                <RequestDirectionPill
                                                    direction={item.requestDirection}
                                                />
                                            )}
                                        </span>
                                    )}
                                    <span className="block text-[13px] font-medium text-slate-900 leading-snug">
                                        {item.message}
                                    </span>
                                    <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                        {isNew && (
                                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                                New
                                            </span>
                                        )}
                                        <span>
                                            {formatActivityTime(item.timestamp, item.dateOnly)}
                                        </span>
                                    </span>
                                </span>

                                <ChevronRight
                                    className="w-4 h-4 text-slate-400 shrink-0 mt-1"
                                    aria-hidden="true"
                                />
                            </button>
                        );
                    })}
                </section>
            )}

            {hasMoreActivity && onLoadMoreActivity && (
                <button
                    type="button"
                    disabled={isLoadingMoreActivity}
                    onClick={onLoadMoreActivity}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50"
                >
                    {isLoadingMoreActivity ? 'Loading…' : 'Load older activity'}
                </button>
            )}

            {selectedItem && (
                <ActivityDetailDialog
                    item={selectedItem}
                    apps={apps}
                    removedMemories={removedMemories}
                    onMemoryRestored={onMemoryRestored}
                    onClose={() => setSelectedItem(null)}
                    onOpenAppDetail={onOpenAppDetail}
                />
            )}
        </div>
    );
};
