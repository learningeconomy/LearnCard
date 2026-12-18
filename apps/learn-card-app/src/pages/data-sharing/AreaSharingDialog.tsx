import React, { useState } from 'react';
import { Brain, X } from 'lucide-react';

import type { AreaId } from '../hcp/your-info/areas';
import { memoryAreaMeta, type ConnectedApp } from './dataSharingModel';
import { useAreaSharingMutations } from './useAreaSharingMutations';

type AreaSharingDialogProps = {
    areaId: AreaId;
    apps: readonly ConnectedApp[];
    onClose: () => void;
};

export const AreaSharingDialog: React.FC<AreaSharingDialogProps> = ({ areaId, apps, onClose }) => {
    const meta = memoryAreaMeta(areaId);
    const { toggleAreaForApp } = useAreaSharingMutations();
    const [pendingAppId, setPendingAppId] = useState<string | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);

    const eligibleApps = apps.filter(
        app => app.status === 'active' && app.eligibleMemoryReadAreas.includes(areaId)
    );

    const handleToggle = async (app: ConnectedApp) => {
        const currentlyShared = app.memoryReadAreas.includes(areaId);
        setPendingAppId(app.id);
        setErrorMessage(null);
        try {
            await toggleAreaForApp.mutateAsync({
                app,
                areaId,
                allow: !currentlyShared,
            });
        } catch (err) {
            setErrorMessage(
                err instanceof Error ? err.message : 'Something went wrong. Please try again.'
            );
        } finally {
            setPendingAppId(null);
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
            <div role="dialog" aria-modal="true" aria-labelledby="area-sharing-title">
                <div className="relative w-full max-w-[380px] max-h-[85vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl font-poppins">
                    <div className="flex items-center gap-2.5 mb-2">
                        <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <Brain className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <h2
                            id="area-sharing-title"
                            className="text-[21px] font-semibold text-slate-900 leading-tight flex-1 min-w-0"
                        >
                            {meta.title}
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

                    <p className="text-[13px] text-slate-600 mb-4">
                        Choose who can use current and future memories in this area. Changes apply
                        immediately.
                    </p>

                    {errorMessage && (
                        <div
                            role="alert"
                            className="mb-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
                        >
                            {errorMessage}
                        </div>
                    )}

                    <div className="divide-y divide-slate-100">
                        {eligibleApps.length === 0 ? (
                            <p className="text-sm text-slate-500 py-3">
                                No connected apps can request this area yet.
                            </p>
                        ) : (
                            eligibleApps.map(app => {
                                const on = app.memoryReadAreas.includes(areaId);
                                const busy = pendingAppId === app.id;
                                return (
                                    <div
                                        key={app.id}
                                        className="flex items-center justify-between gap-3 py-3"
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-medium text-slate-900 truncate">
                                                {app.name}
                                            </p>
                                            <p className="text-xs text-slate-500">
                                                {on
                                                    ? 'Can read · Stop sharing to remove'
                                                    : 'Not shared'}
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            role="switch"
                                            aria-checked={on}
                                            aria-label={
                                                on
                                                    ? `Stop sharing ${meta.title} with ${app.name}`
                                                    : `Share ${meta.title} with ${app.name}`
                                            }
                                            disabled={busy}
                                            onClick={() => void handleToggle(app)}
                                            className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors disabled:opacity-50 ${
                                                on
                                                    ? 'bg-emerald-600 justify-end'
                                                    : 'bg-slate-300 justify-start'
                                            }`}
                                        >
                                            <span className="h-5 w-5 rounded-full bg-white shadow" />
                                        </button>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    <div className="mt-5">
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                        >
                            Done
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
