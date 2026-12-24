import React from 'react';
import {
    Brain,
    ChartNoAxesColumn,
    ChevronDown,
    ChevronRight,
    FileCheck2,
    History,
    Inbox,
    Link2,
    Megaphone,
    Plug,
    Sparkles,
    UserRound,
} from 'lucide-react';

import {
    APP_GROUP_LABELS,
    APP_GROUP_ORDER,
    formatPendingCount,
    formatPermissionSummary,
    type ConnectedApp,
    type PendingRequest,
} from './dataSharingModel';
import { DataSharingShield } from './DataSharingShield';

export type PrivacySubviewKey =
    'shared-links' | 'verifiers' | 'announcements' | 'diagnostics' | 'profile-details';

export type HomeViewProps = {
    apps: readonly ConnectedApp[];
    pendingRequests: readonly PendingRequest[];
    memoryCount: number;
    areasWithMemoriesCount: number;
    unreadActivityCount: number;
    appsExpanded: boolean;
    onToggleAppsExpanded: () => void;
    onOpenMemory: () => void;
    onOpenActivity: (initialTab?: 'all' | 'requests') => void;
    onOpenSingleRequest: (request: PendingRequest) => void;
    onOpenAppDetail: (appId: string) => void;
    onOpenPrivacySubview: (key: PrivacySubviewKey) => void;
    publicProfile: {
        checked: boolean;
        disabled: boolean;
        onToggle: (next: boolean) => void;
    };
    aiFeatures: {
        checked: boolean;
        disabled: boolean;
        lockedNote?: string;
        onToggle: (next: boolean) => void;
    };
    isMinor: boolean;
    hcpEnabled?: boolean;
    contractRequestsEnabled?: boolean;
    /** Optional override slot for Unit 4's full AppsAccordion component. */
    renderAppsAccordion?: () => React.ReactNode;
};

export const HomeView: React.FC<HomeViewProps> = ({
    apps,
    pendingRequests,
    memoryCount,
    areasWithMemoriesCount,
    unreadActivityCount,
    appsExpanded,
    onToggleAppsExpanded,
    onOpenMemory,
    onOpenActivity,
    onOpenSingleRequest,
    onOpenAppDetail,
    onOpenPrivacySubview,
    publicProfile,
    aiFeatures,
    isMinor,
    hcpEnabled = true,
    contractRequestsEnabled = true,
    renderAppsAccordion,
}) => {
    const activeApps = apps.filter(a => a.status === 'active');
    const pendingCount = pendingRequests.length;

    const groupedApps = APP_GROUP_ORDER.map(group => ({
        group,
        label: APP_GROUP_LABELS[group],
        items: activeApps.filter(a => a.group === group),
    })).filter(g => g.items.length > 0);

    return (
        <div className="space-y-4 font-poppins">
            {/* Gradient overview header + conditional pending requests card */}
            <article
                className="rounded-2xl p-4 shadow-sm border border-white/80 space-y-3"
                style={{
                    background: 'linear-gradient(145deg, #d7fbf1 0%, #e5f3ff 55%, #edf0ff 100%)',
                }}
            >
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <h1 className="text-[22px] font-bold text-slate-900 leading-tight">
                            Data Sharing
                        </h1>
                        <p className="text-[13px] text-slate-700 mt-1 leading-snug">
                            Choose what LearnCard remembers and who can access your data.
                        </p>
                    </div>
                    <DataSharingShield />
                </div>

                {/* Conditional pending requests card (0 -> hidden, 1 -> direct review, 2+ -> Requests tab) */}
                {pendingCount > 0 && (
                    <button
                        type="button"
                        data-testid={
                            contractRequestsEnabled &&
                            pendingRequests.some(r => r.kind === 'invitation')
                                ? 'pending-contract-requests'
                                : undefined
                        }
                        onClick={() => {
                            if (pendingCount === 1) {
                                onOpenSingleRequest(pendingRequests[0]);
                            } else {
                                onOpenActivity('requests');
                            }
                        }}
                        className="w-full flex items-center gap-3 rounded-xl bg-white px-3.5 py-3 text-left shadow-sm hover:bg-amber-50/40 transition-colors"
                    >
                        <span className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                            <Inbox className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold text-slate-900 truncate">
                                {pendingCount === 1
                                    ? pendingRequests[0].appName
                                    : `${pendingCount} pending requests`}
                            </span>
                            <span className="block text-xs text-slate-500 truncate">
                                {pendingCount === 1
                                    ? pendingRequests[0].description
                                    : 'Review connection and memory requests'}
                            </span>
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>
                )}
            </article>

            {/* Primary menu: Apps & AI Access, My Portable Memory, Recent Activity */}
            <section className="rounded-2xl bg-white shadow-sm border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                {/* 1. Apps & AI Access (inline accordion) */}
                <div>
                    <button
                        type="button"
                        aria-expanded={appsExpanded}
                        data-testid="apps-ai-access-toggle"
                        onClick={onToggleAppsExpanded}
                        className="w-full flex items-center gap-3 px-3.5 py-3.5 text-left hover:bg-slate-50/70"
                    >
                        <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: '#ddfaf1', color: '#009b7a' }}
                        >
                            <Plug className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">
                                Apps &amp; AI Access
                            </span>
                            <span className="block text-xs text-slate-500">
                                {activeApps.length === 0
                                    ? 'No apps connected'
                                    : `${activeApps.length} connected`}
                            </span>
                        </span>
                        <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                                appsExpanded ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                        />
                    </button>

                    {appsExpanded && (
                        <div className="border-t border-slate-100 bg-slate-50/60 px-3 py-2.5">
                            {renderAppsAccordion ? (
                                renderAppsAccordion()
                            ) : groupedApps.length === 0 ? (
                                <p className="text-xs text-slate-500 px-1 py-2">
                                    No connected apps yet.
                                </p>
                            ) : (
                                <div className="space-y-3">
                                    {groupedApps.map(group => (
                                        <div key={group.group} className="space-y-1">
                                            <p className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                                {group.label}
                                            </p>
                                            <div className="rounded-xl bg-white border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                                                {group.items.map(app => (
                                                    <button
                                                        key={app.id}
                                                        type="button"
                                                        onClick={() => onOpenAppDetail(app.id)}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:bg-slate-50"
                                                    >
                                                        <span className="w-8 h-8 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden">
                                                            {app.image ? (
                                                                <img
                                                                    src={app.image}
                                                                    alt=""
                                                                    className="w-full h-full object-cover"
                                                                />
                                                            ) : (
                                                                app.name.slice(0, 1).toUpperCase()
                                                            )}
                                                        </span>
                                                        <span className="flex-1 min-w-0">
                                                            <span className="block text-xs font-semibold text-slate-900 truncate">
                                                                {app.name}
                                                            </span>
                                                            <span className="flex items-center flex-wrap gap-1 text-[11px] text-slate-500">
                                                                <span>
                                                                    {formatPermissionSummary(
                                                                        app.readCount,
                                                                        app.writeCount
                                                                    )}
                                                                </span>
                                                                {app.pendingCount > 0 && (
                                                                    <>
                                                                        <span>·</span>
                                                                        <span className="inline-flex items-center gap-1 ml-1 font-semibold text-slate-700">
                                                                            <span
                                                                                className="w-2 h-2 rounded-full bg-amber-500 inline-block"
                                                                                aria-hidden="true"
                                                                            />
                                                                            {formatPendingCount(
                                                                                app.pendingCount
                                                                            )}
                                                                        </span>
                                                                    </>
                                                                )}
                                                            </span>
                                                        </span>
                                                        <ChevronRight
                                                            className="w-4 h-4 text-slate-400 shrink-0"
                                                            aria-hidden="true"
                                                        />
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* 2. My Portable Memory (gated by LaunchDarkly enableHcp) */}
                {hcpEnabled && (
                    <button
                        type="button"
                        onClick={onOpenMemory}
                        className="w-full flex items-center gap-3 px-3.5 py-3.5 text-left hover:bg-slate-50/70"
                    >
                        <span
                            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                            style={{ backgroundColor: '#e2f2ff', color: '#2386e7' }}
                        >
                            <Brain className="w-5 h-5" aria-hidden="true" />
                        </span>
                        <span className="flex-1 min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">
                                My Portable Memory
                            </span>
                            <span className="block text-xs text-slate-500">
                                {memoryCount} {memoryCount === 1 ? 'memory' : 'memories'} across{' '}
                                {areasWithMemoriesCount}{' '}
                                {areasWithMemoriesCount === 1 ? 'area' : 'areas'}
                            </span>
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>
                )}

                {/* 3. Recent Activity */}
                <button
                    type="button"
                    onClick={() => onOpenActivity('all')}
                    className="w-full flex items-center gap-3 px-3.5 py-3.5 text-left hover:bg-slate-50/70"
                >
                    <span
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{ backgroundColor: '#eee9ff', color: '#7960d9' }}
                    >
                        <History className="w-5 h-5" aria-hidden="true" />
                    </span>
                    <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                            <span>Recent Activity</span>
                            {unreadActivityCount > 0 && (
                                <span
                                    role="img"
                                    aria-label={`${unreadActivityCount} new`}
                                    title={`${unreadActivityCount} new`}
                                    className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-emerald-100"
                                />
                            )}
                            {pendingCount > 0 && (
                                <span
                                    role="img"
                                    aria-label={`${pendingCount} pending requests`}
                                    title={`${pendingCount} pending requests`}
                                    className="inline-block w-2 h-2 rounded-full bg-amber-500"
                                />
                            )}
                        </span>
                        <span className="block text-xs text-slate-500">
                            Review changes to your data and sharing
                        </span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
            </section>

            {/* Privacy settings */}
            <div className="space-y-2">
                <h2 className="px-1 text-sm font-semibold text-slate-800">Privacy settings</h2>

                <section className="rounded-2xl bg-white shadow-sm border border-slate-100 divide-y divide-slate-100 overflow-hidden">
                    {/* Public Profile inline switch */}
                    <div className="px-3.5 py-3">
                        <button
                            type="button"
                            role="switch"
                            aria-checked={publicProfile.checked}
                            aria-label="Public Profile"
                            disabled={publicProfile.disabled}
                            onClick={() => publicProfile.onToggle(!publicProfile.checked)}
                            className="w-full flex items-center gap-3 text-left disabled:opacity-50"
                        >
                            <UserRound
                                className="w-4 h-4 text-slate-600 shrink-0"
                                aria-hidden="true"
                            />
                            <span className="flex-1 min-w-0 text-sm font-semibold text-slate-900">
                                Public Profile
                            </span>
                            <span
                                aria-hidden="true"
                                className={`text-xs font-semibold tracking-wide ${
                                    publicProfile.checked ? 'text-emerald-700' : 'text-slate-500'
                                }`}
                            >
                                {publicProfile.checked ? 'ON' : 'OFF'}
                            </span>
                            <span
                                aria-hidden="true"
                                className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                    publicProfile.checked
                                        ? 'bg-emerald-600 justify-end'
                                        : 'bg-slate-300 justify-start'
                                }`}
                            >
                                <span className="h-5 w-5 rounded-full bg-white shadow" />
                            </span>
                        </button>
                        <div className="mt-1 pl-7 flex items-center justify-between gap-2">
                            <p className="text-xs text-slate-500 leading-relaxed">
                                Let others find your LearnCard profile.
                            </p>
                            <button
                                type="button"
                                onClick={() => onOpenPrivacySubview('profile-details')}
                                className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0"
                            >
                                More
                            </button>
                        </div>
                    </div>

                    {/* AI Features inline switch */}
                    <div className="px-3.5 py-3">
                        <button
                            type="button"
                            role="switch"
                            aria-checked={aiFeatures.checked}
                            aria-label="AI Features"
                            disabled={aiFeatures.disabled}
                            onClick={() => aiFeatures.onToggle(!aiFeatures.checked)}
                            className="w-full flex items-center gap-3 text-left disabled:opacity-50"
                        >
                            <Sparkles
                                className="w-4 h-4 text-slate-600 shrink-0"
                                aria-hidden="true"
                            />
                            <span className="flex-1 min-w-0 text-sm font-semibold text-slate-900">
                                AI Features
                            </span>
                            <span
                                aria-hidden="true"
                                className={`text-xs font-semibold tracking-wide ${
                                    aiFeatures.checked ? 'text-emerald-700' : 'text-slate-500'
                                }`}
                            >
                                {aiFeatures.checked ? 'ON' : 'OFF'}
                            </span>
                            <span
                                aria-hidden="true"
                                className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                    aiFeatures.checked
                                        ? 'bg-emerald-600 justify-end'
                                        : 'bg-slate-300 justify-start'
                                }`}
                            >
                                <span className="h-5 w-5 rounded-full bg-white shadow" />
                            </span>
                        </button>
                        <p className="mt-1 pl-7 text-xs text-slate-500 leading-relaxed">
                            {aiFeatures.lockedNote ||
                                'Get personalized AI tutoring and insights. AI providers may receive relevant messages and records.'}
                        </p>
                    </div>

                    {/* Preserved settings rows */}
                    <button
                        type="button"
                        onClick={() => onOpenPrivacySubview('shared-links')}
                        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50"
                    >
                        <Link2 className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-sm font-medium text-slate-900">
                            Shared links
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>

                    <button
                        type="button"
                        onClick={() => onOpenPrivacySubview('verifiers')}
                        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50"
                    >
                        <FileCheck2
                            className="w-4 h-4 text-slate-600 shrink-0"
                            aria-hidden="true"
                        />
                        <span className="flex-1 text-sm font-medium text-slate-900">
                            Shared with verifiers
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>

                    <button
                        type="button"
                        onClick={() => onOpenPrivacySubview('announcements')}
                        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50"
                    >
                        <Megaphone className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-sm font-medium text-slate-900">
                            Product announcements
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>

                    <button
                        type="button"
                        onClick={() => onOpenPrivacySubview('diagnostics')}
                        className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50"
                    >
                        <ChartNoAxesColumn
                            className="w-4 h-4 text-slate-600 shrink-0"
                            aria-hidden="true"
                        />
                        <span className="flex-1 text-sm font-medium text-slate-900">
                            App diagnostics
                        </span>
                        <ChevronRight
                            className="w-4 h-4 text-slate-400 shrink-0"
                            aria-hidden="true"
                        />
                    </button>
                </section>

                {isMinor && (
                    <p className="px-2 text-xs text-slate-500">
                        Some settings are managed by a parent or guardian for minor accounts.
                    </p>
                )}
            </div>

            <p className="text-center text-xs text-slate-500 pb-2">
                You can change any of this anytime.
            </p>
        </div>
    );
};
