import React from 'react';
import { ChevronRight } from 'lucide-react';

import {
    APP_GROUP_LABELS,
    APP_GROUP_ORDER,
    formatPendingCount,
    formatPermissionSummary,
    type ConnectedApp,
} from './dataSharingModel';

type AppsAccordionProps = {
    apps: readonly ConnectedApp[];
    onOpenAppDetail: (appId: string) => void;
};

export const AppsAccordion: React.FC<AppsAccordionProps> = ({ apps, onOpenAppDetail }) => {
    const activeApps = apps.filter(a => a.status === 'active');
    const expiredApps = apps.filter(a => a.status === 'expired');

    const grouped = APP_GROUP_ORDER.map(group => ({
        group,
        label: APP_GROUP_LABELS[group],
        items: activeApps.filter(a => a.group === group),
    })).filter(g => g.items.length > 0);

    if (activeApps.length === 0 && expiredApps.length === 0) {
        return (
            <p className="text-xs text-slate-500 px-1 py-2">
                No apps connected yet. When you connect an app or AI assistant, it will appear here.
            </p>
        );
    }

    const renderRow = (app: ConnectedApp) => (
        <button
            key={app.id}
            type="button"
            onClick={() => onOpenAppDetail(app.id)}
            className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-slate-50 transition-colors"
        >
            <span className="w-8 h-8 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden">
                {app.image ? (
                    <img src={app.image} alt="" className="w-full h-full object-cover" />
                ) : (
                    app.name.slice(0, 1).toUpperCase()
                )}
            </span>
            <span className="flex-1 min-w-0">
                <span className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                        {app.name}
                    </span>
                    {app.status === 'expired' && (
                        <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            Expired
                        </span>
                    )}
                </span>
                <span className="flex items-center flex-wrap gap-1 text-[11px] text-slate-500 mt-0.5">
                    <span>{formatPermissionSummary(app.readCount, app.writeCount)}</span>
                    {app.pendingCount > 0 && (
                        <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 ml-1 font-semibold text-slate-700">
                                <span
                                    className="w-2 h-2 rounded-full bg-amber-500 inline-block"
                                    aria-hidden="true"
                                />
                                {formatPendingCount(app.pendingCount)}
                            </span>
                        </>
                    )}
                </span>
            </span>
            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
        </button>
    );

    return (
        <div className="space-y-3">
            {grouped.map(group => (
                <div key={group.group} className="space-y-1">
                    <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {group.label}
                    </p>
                    <div className="rounded-xl bg-white border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                        {group.items.map(renderRow)}
                    </div>
                </div>
            ))}

            {expiredApps.length > 0 && (
                <div className="space-y-1">
                    <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Expired
                    </p>
                    <div className="rounded-xl bg-white border border-slate-100 divide-y divide-slate-100 overflow-hidden opacity-80">
                        {expiredApps.map(renderRow)}
                    </div>
                </div>
            )}
        </div>
    );
};
