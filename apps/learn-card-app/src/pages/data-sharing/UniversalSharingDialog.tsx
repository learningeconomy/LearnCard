import React, { useMemo, useState } from 'react';
import { Ban, Check, ChevronDown, X } from 'lucide-react';

import { AREA_IDS, isPrivateArea, type AreaId } from '../hcp/your-info/areas';
import {
    MEMORY_AREAS,
    computeUniversalSharingDiff,
    defaultUniversalAreaSelection,
    memoryAreaMeta,
    type ConnectedApp,
    type UniversalChoice,
} from './dataSharingModel';
import { useAreaSharingMutations } from './useAreaSharingMutations';

type UniversalSharingDialogProps = {
    apps: readonly ConnectedApp[];
    onClose: () => void;
    onApplied: (summary: string) => void;
};

const areaCountLabel = (n: number): string => `${n} area${n === 1 ? '' : 's'}`;

export const UniversalSharingDialog: React.FC<UniversalSharingDialogProps> = ({
    apps,
    onClose,
    onApplied,
}) => {
    const activeApps = useMemo(
        () => apps.filter(a => a.status === 'active' && a.eligibleMemoryReadAreas.length > 0),
        [apps]
    );
    const [included, setIncluded] = useState<Record<AreaId, boolean>>(() =>
        defaultUniversalAreaSelection()
    );
    const [choices, setChoices] = useState<Record<string, UniversalChoice>>({});
    const [step, setStep] = useState<'form' | 'review'>('form');
    const [scopeOpen, setScopeOpen] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const { applyUniversalDefaults } = useAreaSharingMutations();

    const selectedCount = useMemo(() => AREA_IDS.filter(id => included[id]).length, [included]);

    const updates = useMemo(
        () => computeUniversalSharingDiff(activeApps, included, choices),
        [activeApps, included, choices]
    );

    const impactSummary = useMemo(() => {
        if (updates.length === 0) return '';
        const distinctAreas = new Set(updates.flatMap(u => u.areaIds)).size;
        return `${updates.length} app${updates.length === 1 ? '' : 's'} · ${areaCountLabel(distinctAreas)}`;
    }, [updates]);

    const handleApply = async () => {
        if (updates.length === 0) return;
        setErrorMessage(null);
        try {
            await applyUniversalDefaults.mutateAsync(updates);
            onApplied(`Sharing updated · ${impactSummary}`);
            onClose();
        } catch (err) {
            setErrorMessage(
                err instanceof Error ? err.message : 'Something went wrong. Please try again.'
            );
        }
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Close dialog"
                tabIndex={-1}
                className="absolute inset-0 bg-slate-900/40 cursor-default"
                onClick={onClose}
            />
            <div role="dialog" aria-modal="true" aria-labelledby="universal-sharing-title">
                <div className="relative w-full max-w-[390px] max-h-[86vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl font-poppins">
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <h2
                            id="universal-sharing-title"
                            className="text-lg font-semibold text-slate-900"
                        >
                            {step === 'form' ? 'Sharing defaults' : 'Review changes'}
                        </h2>
                        <button
                            type="button"
                            aria-label="Close"
                            onClick={onClose}
                            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>

                    {errorMessage && (
                        <div
                            role="alert"
                            className="mb-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
                        >
                            {errorMessage}
                        </div>
                    )}

                    {step === 'form' ? (
                        <>
                            <p className="text-[13px] text-slate-600 mb-3">
                                Set who can read current and future memories across multiple areas.
                            </p>

                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 mb-4">
                                <button
                                    type="button"
                                    aria-expanded={scopeOpen}
                                    onClick={() => setScopeOpen(v => !v)}
                                    className="w-full flex items-center justify-between px-3.5 py-2.5 text-left"
                                >
                                    <span className="text-sm font-semibold text-blue-600">
                                        {selectedCount} of {AREA_IDS.length} memory areas selected
                                    </span>
                                    <ChevronDown
                                        className={`w-4 h-4 text-slate-500 transition-transform ${
                                            scopeOpen ? 'rotate-180' : ''
                                        }`}
                                    />
                                </button>
                                {scopeOpen && (
                                    <div className="border-t border-slate-200 divide-y divide-slate-100 px-3.5">
                                        {MEMORY_AREAS.map(area => {
                                            const on = included[area.id];
                                            const priv = isPrivateArea(area.id);
                                            return (
                                                <div
                                                    key={area.id}
                                                    className="flex items-center justify-between gap-2 py-2.5"
                                                >
                                                    <div className="min-w-0">
                                                        <p className="text-xs font-semibold text-slate-900">
                                                            {area.title}
                                                        </p>
                                                        {priv && (
                                                            <p className="text-[11px] text-slate-500">
                                                                Excluded by default. Turn on to
                                                                include in this update.
                                                            </p>
                                                        )}
                                                    </div>
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={on}
                                                        aria-label={area.title}
                                                        onClick={() =>
                                                            setIncluded(prev => ({
                                                                ...prev,
                                                                [area.id]: !prev[area.id],
                                                            }))
                                                        }
                                                        className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                                            on
                                                                ? 'bg-emerald-600 justify-end'
                                                                : 'bg-slate-300 justify-start'
                                                        }`}
                                                    >
                                                        <span className="h-4 w-4 rounded-full bg-white shadow" />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            <div className="space-y-3 mb-4">
                                {activeApps.length === 0 ? (
                                    <p className="text-sm text-slate-500">No connected apps.</p>
                                ) : (
                                    activeApps.map(app => {
                                        const choice = choices[app.id] ?? 'unchanged';
                                        const readSummary =
                                            app.memoryReadAreas.length > 0
                                                ? `Can read ${app.memoryReadAreas
                                                      .map(id => memoryAreaMeta(id).title)
                                                      .join(' · ')}`
                                                : 'No memory access';
                                        return (
                                            <div
                                                key={app.id}
                                                className="rounded-xl border border-slate-200 p-3"
                                            >
                                                <div className="flex items-center justify-between gap-2 mb-1">
                                                    <span className="text-sm font-semibold text-slate-900 truncate">
                                                        {app.name}
                                                    </span>
                                                    <div className="flex items-center gap-1.5 shrink-0">
                                                        {choice === 'share-all' && (
                                                            <Check
                                                                className="w-4 h-4 text-emerald-600"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        {choice === 'stop-sharing' && (
                                                            <Ban
                                                                className="w-4 h-4 text-rose-600"
                                                                aria-hidden="true"
                                                            />
                                                        )}
                                                        <select
                                                            aria-label={`${app.name} access`}
                                                            value={choice}
                                                            onChange={e =>
                                                                setChoices(prev => ({
                                                                    ...prev,
                                                                    [app.id]: e.target
                                                                        .value as UniversalChoice,
                                                                }))
                                                            }
                                                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                                                        >
                                                            <option value="unchanged">
                                                                No change
                                                            </option>
                                                            <option value="share-all">
                                                                Share all
                                                            </option>
                                                            <option value="stop-sharing">
                                                                Stop sharing
                                                            </option>
                                                        </select>
                                                    </div>
                                                </div>
                                                <p className="text-xs text-slate-500 leading-relaxed">
                                                    {readSummary}
                                                </p>
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            <div className="space-y-2">
                                <p role="status" className="text-xs text-slate-600">
                                    {updates.length > 0
                                        ? impactSummary
                                        : selectedCount === 0
                                          ? 'Select at least one memory area.'
                                          : Object.values(choices).some(c => c !== 'unchanged')
                                            ? 'These settings already match.'
                                            : 'Only apps you change will be updated.'}
                                </p>
                                <button
                                    type="button"
                                    disabled={updates.length === 0}
                                    onClick={() => setStep('review')}
                                    className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                                >
                                    Review changes
                                </button>
                            </div>
                        </>
                    ) : (
                        <>
                            <p className="text-[13px] text-slate-600 mb-3">
                                These changes apply to current and future memories. All other access
                                stays the same.
                            </p>

                            <div className="space-y-3 mb-4">
                                {updates.map(u => (
                                    <div
                                        key={u.app.id}
                                        className={`rounded-xl border p-3 ${
                                            u.allow
                                                ? 'border-emerald-200 bg-emerald-50/50'
                                                : 'border-rose-200 bg-rose-50/50'
                                        }`}
                                    >
                                        <p className="text-sm font-semibold text-slate-900 mb-1">
                                            {u.app.name}
                                        </p>
                                        <div
                                            className={`flex items-center gap-1.5 text-xs font-semibold mb-2 ${
                                                u.allow ? 'text-emerald-700' : 'text-rose-700'
                                            }`}
                                        >
                                            {u.allow ? (
                                                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                            ) : (
                                                <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                            )}
                                            <span>
                                                {u.allow ? 'Share' : 'Stop sharing'}{' '}
                                                {areaCountLabel(u.areaIds.length)}
                                            </span>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5">
                                            {u.areaIds.map(id => (
                                                <span
                                                    key={id}
                                                    className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 border border-slate-200"
                                                >
                                                    {memoryAreaMeta(id).title}
                                                </span>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={applyUniversalDefaults.isPending}
                                    onClick={() => setStep('form')}
                                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Back
                                </button>
                                <button
                                    type="button"
                                    disabled={applyUniversalDefaults.isPending}
                                    onClick={() => void handleApply()}
                                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    {applyUniversalDefaults.isPending ? 'Saving…' : 'Apply changes'}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
