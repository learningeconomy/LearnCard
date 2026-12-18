import React, { useState } from 'react';
import { Brain, ChevronDown, Eye, PenLine, X } from 'lucide-react';
import { ModalTypes, useModal, useWallet } from 'learn-card-base';
import { useHcpChange } from 'learn-card-base/hcp/useHcp';
import { useQueryClient } from '@tanstack/react-query';

import { ContractRequest } from '../../components/contract-requests/ContractRequest';
import { AREA_CATEGORY, type AreaId } from '../hcp/your-info/areas';
import { entryText } from '../hcp/hcpModel';
import { addEntryChange } from '../hcp/MyInfoSection';
import {
    formatActivityTime,
    memoryAreaMeta,
    type ActivityItem,
    type ConnectedApp,
    type RequestDirection,
    type RequestStatus,
} from './dataSharingModel';
import { AreaSharingDialog } from './AreaSharingDialog';
import { useAppPermissionsMutations } from './useAppPermissionsMutations';
import type { RemovedMemorySnapshot } from './PortableMemoryView';

type ActivityDetailDialogProps = {
    item: ActivityItem;
    apps: readonly ConnectedApp[];
    removedMemories: ReadonlyMap<string, RemovedMemorySnapshot>;
    onMemoryRestored?: (entryId: string) => void;
    onClose: () => void;
    onOpenAppDetail: (appId: string) => void;
};

export const RequestStatusPill: React.FC<{ status: RequestStatus }> = ({ status }) => {
    const styles: Record<RequestStatus, { bg: string; label: string }> = {
        pending: { bg: 'bg-amber-100 text-amber-800', label: 'Pending request' },
        approved: { bg: 'bg-emerald-100 text-emerald-800', label: 'Approved' },
        declined: { bg: 'bg-slate-200 text-slate-700', label: 'Declined' },
        expired: { bg: 'bg-slate-100 text-slate-500', label: 'Expired' },
    };
    const spec = styles[status];
    return (
        <span
            className={`inline-flex items-center h-[22px] rounded-full px-2 text-[11px] font-semibold ${spec.bg}`}
        >
            {spec.label}
        </span>
    );
};

export const RequestDirectionPill: React.FC<{ direction: RequestDirection }> = ({ direction }) => {
    if (direction === 'read') {
        return (
            <span className="inline-flex items-center gap-1 h-[22px] rounded-full bg-blue-50 px-2 text-[11px] font-semibold text-blue-700">
                <Eye className="w-3 h-3" aria-hidden="true" />
                Read only
            </span>
        );
    }
    if (direction === 'write') {
        return (
            <span className="inline-flex items-center gap-1 h-[22px] rounded-full bg-teal-50 px-2 text-[11px] font-semibold text-teal-700">
                <PenLine className="w-3 h-3" aria-hidden="true" />
                Write only
            </span>
        );
    }
    return (
        <span className="inline-flex items-center gap-1 h-[22px] rounded-full bg-indigo-50 px-2 text-[11px] font-semibold text-indigo-700">
            <Eye className="w-3 h-3 text-blue-600" aria-hidden="true" />
            <PenLine className="w-3 h-3 text-teal-600" aria-hidden="true" />
            Read and Write
        </span>
    );
};

export const ActivityDetailDialog: React.FC<ActivityDetailDialogProps> = ({
    item,
    apps,
    removedMemories,
    onMemoryRestored,
    onClose,
    onOpenAppDetail,
}) => {
    const { newModal } = useModal();
    const { initWallet } = useWallet();
    const queryClient = useQueryClient();
    const hcpChange = useHcpChange();
    const { revokeApp, grantMissingCategory } = useAppPermissionsMutations();

    const [editingAreaId, setEditingAreaId] = useState<AreaId | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [confirmRevoke, setConfirmRevoke] = useState(false);
    const [confirmUndo, setConfirmUndo] = useState(false);
    const [busy, setBusy] = useState(false);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [successNote, setSuccessNote] = useState<string | null>(null);

    const linkedApp = item.appId ? apps.find(a => a.id === item.appId) : undefined;
    const req = item.pendingRequest;
    const removedSnapshot = item.withdrawnEntryId
        ? removedMemories.get(item.withdrawnEntryId)
        : undefined;

    const heading =
        req?.kind === 'memory-suggestion'
            ? 'Memory suggestion'
            : req?.kind === 'invitation'
              ? 'Connection request'
              : req?.kind === 'missing-access'
                ? 'Grant access'
                : req?.kind === 'scope-change'
                  ? 'Permission change'
                  : 'Activity details';

    const handleSuggestionAction = async (accept: boolean) => {
        if (!req || req.kind !== 'memory-suggestion') return;
        setBusy(true);
        setErrorMessage(null);
        try {
            if (accept) {
                await hcpChange.mutateAsync({
                    kind: 'accept',
                    entryId: req.entry.id,
                    version: req.entry.record.version,
                });
            } else {
                await hcpChange.mutateAsync({ kind: 'dismiss', entryId: req.entry.id });
            }
            onClose();
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Action failed. Try again.');
        } finally {
            setBusy(false);
        }
    };

    const handleDeclineInvitation = async () => {
        if (!req || req.kind !== 'invitation') return;
        setBusy(true);
        setErrorMessage(null);
        try {
            const wallet = await initWallet();
            await wallet.invoke.denyContractRequest(req.contractUri, req.requestId);
            await queryClient.invalidateQueries({ queryKey: ['useAllContractRequestsForProfile'] });
            onClose();
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not decline request.');
        } finally {
            setBusy(false);
        }
    };

    const handleReviewInvitation = () => {
        if (!req || req.kind !== 'invitation') return;
        onClose();
        newModal(
            <ContractRequest contractUri={req.contractUri} requestId={req.requestId} details />,
            {},
            { desktop: ModalTypes.Right, mobile: ModalTypes.FullScreen }
        );
    };

    const handleGrantMissingAccess = async () => {
        if (!req || req.kind !== 'missing-access') return;
        setBusy(true);
        setErrorMessage(null);
        try {
            await grantMissingCategory.mutateAsync({
                clientDid: req.event.participants.initiator.id,
                clientName: req.appName,
                category: req.category,
                app: linkedApp,
            });
            setSuccessNote(`Access granted. ${req.appName} can now retry reading this area.`);
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not grant access.');
        } finally {
            setBusy(false);
        }
    };

    const currentReadersForRemoved = removedSnapshot
        ? apps.filter(
              a => a.status === 'active' && a.memoryReadAreas.includes(removedSnapshot.areaId)
          )
        : [];

    const handleUndoRemoval = async () => {
        if (!removedSnapshot) return;
        setBusy(true);
        setErrorMessage(null);
        try {
            await hcpChange.mutateAsync(
                addEntryChange(AREA_CATEGORY[removedSnapshot.areaId], removedSnapshot.text)
            );
            onMemoryRestored?.(removedSnapshot.entryId);
            setConfirmUndo(false);
            onClose();
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not restore memory.');
        } finally {
            setBusy(false);
        }
    };

    const handleRevoke = async () => {
        if (!linkedApp) return;
        setBusy(true);
        setErrorMessage(null);
        try {
            await revokeApp.mutateAsync(linkedApp);
            setConfirmRevoke(false);
            onClose();
        } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : 'Could not revoke access.');
        } finally {
            setBusy(false);
        }
    };

    if (editingAreaId) {
        return (
            <AreaSharingDialog
                areaId={editingAreaId}
                apps={apps}
                onClose={() => setEditingAreaId(null)}
            />
        );
    }

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <button
                type="button"
                aria-label="Close dialog"
                tabIndex={-1}
                className="absolute inset-0 bg-slate-900/40 cursor-default"
                onClick={onClose}
            />
            <div role="dialog" aria-modal="true" aria-labelledby="activity-detail-title">
                <div className="relative w-full max-w-[390px] max-h-[86vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-xl font-poppins space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                        <h2
                            id="activity-detail-title"
                            className="text-lg font-semibold text-slate-900"
                        >
                            {heading}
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

                    {/* Status, direction & timestamp row */}
                    <div className="flex items-center flex-wrap gap-1.5">
                        {item.requestStatus && <RequestStatusPill status={item.requestStatus} />}
                        {item.requestDirection && (
                            <RequestDirectionPill direction={item.requestDirection} />
                        )}
                        <span className="text-xs text-slate-500">
                            {formatActivityTime(item.timestamp, item.dateOnly)}
                        </span>
                    </div>

                    {/* Actor line */}
                    <div className="flex items-center gap-2.5">
                        <span className="w-9 h-9 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden">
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
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-slate-900 truncate">
                                {item.actorName}
                            </p>
                            {req?.kind === 'invitation' ? (
                                <p className="text-xs text-slate-600">
                                    Wants to connect to LearnCard
                                </p>
                            ) : (
                                <p className="text-xs text-slate-600">{item.message}</p>
                            )}
                        </div>
                    </div>

                    {errorMessage && (
                        <div
                            role="alert"
                            className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700"
                        >
                            {errorMessage}
                        </div>
                    )}

                    {successNote && (
                        <div
                            role="status"
                            className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800"
                        >
                            {successNote}
                        </div>
                    )}

                    {/* Memory suggestion shaded preview card */}
                    {req?.kind === 'memory-suggestion' && (
                        <>
                            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3.5 space-y-2">
                                {req.areaId && (
                                    <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                                        <Brain
                                            className="w-3.5 h-3.5 text-blue-600 shrink-0"
                                            aria-hidden="true"
                                        />
                                        <span>{memoryAreaMeta(req.areaId).title}</span>
                                    </p>
                                )}
                                <p className="text-sm text-slate-800 leading-snug">
                                    {entryText(req.entry)}
                                </p>
                                {req.areaId && (
                                    <div className="flex items-center gap-1 text-xs text-slate-600 pt-1">
                                        <span>
                                            Sharing with{' '}
                                            {
                                                apps.filter(
                                                    a =>
                                                        a.status === 'active' &&
                                                        a.memoryReadAreas.includes(req.areaId!)
                                                ).length
                                            }
                                        </span>
                                        <span>·</span>
                                        <button
                                            type="button"
                                            onClick={() => setEditingAreaId(req.areaId!)}
                                            className="font-semibold text-indigo-600 hover:text-black bg-transparent"
                                        >
                                            Edit
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleSuggestionAction(false)}
                                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Dismiss
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleSuggestionAction(true)}
                                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    Accept
                                </button>
                            </div>
                        </>
                    )}

                    {/* Connection request actions */}
                    {req?.kind === 'invitation' && (
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeclineInvitation()}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Decline
                            </button>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={handleReviewInvitation}
                                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                            >
                                Review access
                            </button>
                        </div>
                    )}

                    {/* Scope-change actions */}
                    {req?.kind === 'scope-change' && linkedApp && (
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={onClose}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                            >
                                Not now
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    onOpenAppDetail(linkedApp.id);
                                }}
                                className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                            >
                                Review access
                            </button>
                        </div>
                    )}

                    {/* Missing-access (READ_DENIED_EVENT) Grant access overlay */}
                    {req?.kind === 'missing-access' && !successNote && (
                        <div className="space-y-2.5">
                            <p className="text-xs text-slate-600 leading-relaxed">
                                {req.appName} tried to read{' '}
                                <strong>
                                    {req.areaId ? memoryAreaMeta(req.areaId).title : req.category}
                                </strong>{' '}
                                but didn’t have permission. Allowing this grants read access so the
                                app can try again.
                            </p>
                            <div className="flex gap-2">
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={onClose}
                                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                    Not now
                                </button>
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleGrantMissingAccess()}
                                    className="flex-1 rounded-xl bg-indigo-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                    {busy ? 'Allowing…' : 'Allow and try again'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Undo removal action for withdrawn memories in this session (confirms current readers) */}
                    {removedSnapshot && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                            <p className="text-xs text-slate-700">
                                Removed from{' '}
                                <strong>{memoryAreaMeta(removedSnapshot.areaId).title}</strong>.
                            </p>
                            {!confirmUndo ? (
                                <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => setConfirmUndo(true)}
                                    className="w-full rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                                >
                                    Undo removal
                                </button>
                            ) : (
                                <div className="space-y-2 pt-1 border-t border-slate-200">
                                    <p className="text-xs text-slate-700 leading-relaxed">
                                        {currentReadersForRemoved.length > 0 ? (
                                            <>
                                                Restoring this memory will share it with:{' '}
                                                <strong>
                                                    {currentReadersForRemoved
                                                        .map(a => a.name)
                                                        .join(', ')}
                                                </strong>
                                                .
                                            </>
                                        ) : (
                                            'This area is currently private — no apps can read it.'
                                        )}
                                    </p>
                                    <div className="flex gap-2">
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => setConfirmUndo(false)}
                                            className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void handleUndoRemoval()}
                                            className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                        >
                                            {busy ? 'Restoring…' : 'Confirm restore'}
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Collapsed App settings disclosure */}
                    {linkedApp && (
                        <div className="border-t border-slate-100 pt-2">
                            <button
                                type="button"
                                aria-expanded={settingsOpen}
                                onClick={() => setSettingsOpen(v => !v)}
                                className="w-full flex items-center justify-between py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                            >
                                <span>App settings</span>
                                <ChevronDown
                                    className={`w-4 h-4 transition-transform ${
                                        settingsOpen ? 'rotate-180' : ''
                                    }`}
                                    aria-hidden="true"
                                />
                            </button>
                            {settingsOpen && (
                                <div className="mt-2 space-y-2">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            onOpenAppDetail(linkedApp.id);
                                        }}
                                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                                    >
                                        Manage app access
                                    </button>
                                    {!confirmRevoke ? (
                                        <button
                                            type="button"
                                            onClick={() => setConfirmRevoke(true)}
                                            className="w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                                        >
                                            Revoke access
                                        </button>
                                    ) : (
                                        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 space-y-2">
                                            <p className="text-xs text-rose-900">
                                                Revoke all access for {linkedApp.name}?
                                            </p>
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setConfirmRevoke(false)}
                                                    className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={busy}
                                                    onClick={() => void handleRevoke()}
                                                    className="flex-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white"
                                                >
                                                    Revoke access
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
