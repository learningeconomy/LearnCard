import React, { useState } from 'react';
import * as m from '../../paraglide/messages.js';
import { Brain, Clock, Eye, History, PenLine, Settings2, ShieldAlert } from 'lucide-react';

import { AddReferralOutcomeButton } from '../../components/contract-requests/AddReferralOutcomeButton';
import { ContractAudience } from '../../components/contract-requests/ContractAudience';
import {
    passportCategoryForContractKey,
    formatActivityTime,
    memoryAreaMeta,
    type ActivityItem,
    type ConnectedApp,
    type WriteMode,
} from './dataSharingModel';
import { PassportCategoryIcon } from './passportIcons';
import { localizeCategoryTitle } from '../../i18n/categoryTitle';
import { useAppPermissionsMutations } from './useAppPermissionsMutations';

type AppDetailViewProps = {
    app: ConnectedApp;
    activity: readonly ActivityItem[];
    onEdit: () => void;
    onSeeAllActivity: () => void;
    onRevoked: () => void;
};

const writeModeLabel = (mode: WriteMode): string =>
    mode === 'direct' ? 'Add directly' : mode === 'suggest' ? 'Suggest only' : 'Off';

export const AppDetailView: React.FC<AppDetailViewProps> = ({
    app,
    activity,
    onEdit,
    onSeeAllActivity,
    onRevoked,
}) => {
    const { revokeApp } = useAppPermissionsMutations();
    const [confirmRevoke, setConfirmRevoke] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    // Contract credential categories by their own key, so unmapped and custom ones show.
    // Direct apps have none.
    const readCredentials = app.credentialCategories.filter(c => c.readEnabled);
    const writeCredentials = app.credentialCategories.filter(
        c => c.writeOffered && c.writeMode !== 'off'
    );
    const latestTwo = activity.slice(0, 2);

    const expiryLabel = app.expiresAt
        ? `Until ${formatActivityTime(Date.parse(app.expiresAt))}`
        : 'Until revoked';

    const handleRevoke = async () => {
        setErrorMessage(null);
        try {
            await revokeApp.mutateAsync(app);
            setConfirmRevoke(false);
            onRevoked();
        } catch (err) {
            setErrorMessage(
                err instanceof Error ? err.message : 'Could not revoke access. Try again.'
            );
        }
    };

    return (
        <div className="space-y-4 font-poppins">
            {/* App identity card */}
            <article className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-3">
                <div className="flex items-start gap-3">
                    <span className="w-11 h-11 rounded-full bg-indigo-600 text-white text-base font-bold flex items-center justify-center shrink-0 overflow-hidden">
                        {app.image ? (
                            <img src={app.image} alt="" className="w-full h-full object-cover" />
                        ) : (
                            app.name.slice(0, 1).toUpperCase()
                        )}
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center flex-wrap gap-2">
                            <h1 className="text-lg font-bold text-slate-900 leading-tight">
                                {app.name}
                            </h1>
                            <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                    app.status === 'active'
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : 'bg-slate-100 text-slate-600'
                                }`}
                            >
                                {app.status === 'active' ? 'Connected' : 'Expired'}
                            </span>
                        </div>
                        {app.purpose && (
                            <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                                {app.purpose}
                            </p>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-2 text-xs text-slate-600 pt-1 border-t border-slate-100">
                    <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                    <span>Access duration:</span>
                    <span className="font-semibold text-slate-900">{expiryLabel}</span>
                </div>

                <button
                    type="button"
                    onClick={onEdit}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                    <Settings2 className="w-4 h-4" aria-hidden="true" />
                    <span>{m['dataSharing.editAccess']()}</span>
                </button>
            </article>

            {app.contract && (
                <ContractAudience contract={app.contract.contract} testId="contract-shared-with" />
            )}

            {errorMessage && (
                <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                >
                    {errorMessage}
                </div>
            )}

            {/* Read access summary */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2.5">
                <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-slate-900">Can read</h2>
                </div>

                {app.memoryReadAreas.length === 0 && readCredentials.length === 0 ? (
                    <p className="text-xs text-slate-500">No read access.</p>
                ) : (
                    <div className="space-y-2.5">
                        {app.memoryReadAreas.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                                    <Brain
                                        className="w-3.5 h-3.5 text-blue-600"
                                        aria-hidden="true"
                                    />
                                    Portable Memory
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {app.memoryReadAreas.map(areaId => (
                                        <span
                                            key={areaId}
                                            className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-slate-900"
                                        >
                                            {memoryAreaMeta(areaId).title}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {readCredentials.length > 0 && (
                            <div className="space-y-1.5">
                                <p className="text-[11px] font-semibold text-slate-500">
                                    LearnCard Passport
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {readCredentials.map(category => {
                                        const spec = passportCategoryForContractKey(category.key);
                                        if (!spec) {
                                            return (
                                                <span
                                                    key={category.key}
                                                    className="rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-900 [overflow-wrap:anywhere]"
                                                >
                                                    {localizeCategoryTitle(category.key)}
                                                </span>
                                            );
                                        }
                                        return (
                                            <span
                                                key={category.key}
                                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 ${spec.bgClass}`}
                                            >
                                                <PassportCategoryIcon
                                                    id={spec.id}
                                                    className={`w-3.5 h-3.5 ${spec.iconColorClass}`}
                                                />
                                                {localizeCategoryTitle(category.key)}
                                            </span>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* Write access summary */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2.5">
                <div className="flex items-center gap-2">
                    <PenLine className="w-4 h-4 text-teal-600 shrink-0" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-slate-900">Can write</h2>
                </div>

                {app.memoryWriteMode === 'off' && writeCredentials.length === 0 ? (
                    <p className="text-xs text-slate-500">No write access.</p>
                ) : (
                    <div className="space-y-2">
                        {app.memoryWriteMode !== 'off' && (
                            <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50/70 px-2.5 py-1.5 text-xs">
                                <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                                    <Brain
                                        className="w-3.5 h-3.5 text-blue-600"
                                        aria-hidden="true"
                                    />
                                    Portable Memory
                                </span>
                                <span className="text-[11px] font-medium text-teal-700">
                                    {writeModeLabel(app.memoryWriteMode)}
                                </span>
                            </div>
                        )}

                        {writeCredentials.map(category => {
                            const spec = passportCategoryForContractKey(category.key);
                            return (
                                <div
                                    key={category.key}
                                    className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                                        spec?.bgClass ?? 'bg-slate-50'
                                    }`}
                                >
                                    <span className="font-semibold text-slate-900 inline-flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
                                        {spec && (
                                            <PassportCategoryIcon
                                                id={spec.id}
                                                className={`w-3.5 h-3.5 shrink-0 ${spec.iconColorClass}`}
                                            />
                                        )}
                                        {localizeCategoryTitle(category.key)}
                                    </span>
                                    <span className="text-[11px] font-medium text-slate-700 shrink-0">
                                        {writeModeLabel(category.writeMode)}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </section>

            {/* Referral outcomes when supported */}
            {app.supportsOutcomes && app.contract && (
                <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2">
                    <h2 className="text-sm font-semibold text-slate-900">Outcomes</h2>
                    <p className="text-xs text-slate-500">
                        {app.outcomeCount > 0
                            ? `${app.outcomeCount} outcome${app.outcomeCount === 1 ? '' : 's'} shared`
                            : 'Share an outcome with this connection.'}
                    </p>
                    <AddReferralOutcomeButton contractUri={app.contract.contract.uri} />
                </section>
            )}

            {/* Inline latest 2 activity items + See all activity */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                        <History className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        Recent activity
                    </h2>
                    <button
                        type="button"
                        onClick={onSeeAllActivity}
                        className="text-xs font-semibold text-indigo-600 hover:underline"
                    >
                        See all activity
                    </button>
                </div>

                {latestTwo.length === 0 ? (
                    <p className="text-xs text-slate-500">No recent activity for this app.</p>
                ) : (
                    <div className="divide-y divide-slate-100">
                        {latestTwo.map(item => (
                            <div key={item.id} className="py-2">
                                <p className="text-xs font-medium text-slate-800">{item.message}</p>
                                <p className="text-[11px] text-slate-500 mt-0.5">
                                    {formatActivityTime(item.timestamp, item.dateOnly)}
                                </p>
                            </div>
                        ))}
                    </div>
                )}
            </section>

            {/* Revoke access */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100">
                <button
                    type="button"
                    onClick={() => setConfirmRevoke(true)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                >
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    <span>Revoke access</span>
                </button>
            </section>

            {/* Confirmed Revoke Access dialog */}
            {confirmRevoke && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="revoke-app-title"
                >
                    <div className="w-full max-w-[360px] rounded-2xl bg-white p-5 shadow-xl space-y-3">
                        <h2
                            id="revoke-app-title"
                            className="text-base font-semibold text-slate-900"
                        >
                            Revoke access?
                        </h2>
                        <p className="text-xs text-slate-600 leading-relaxed">
                            {app.name} will lose all read and write access. It may keep data it
                            already received.
                        </p>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={revokeApp.isPending}
                                onClick={() => setConfirmRevoke(false)}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={revokeApp.isPending}
                                onClick={() => void handleRevoke()}
                                className="flex-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                            >
                                {revokeApp.isPending ? 'Revoking…' : 'Revoke access'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
