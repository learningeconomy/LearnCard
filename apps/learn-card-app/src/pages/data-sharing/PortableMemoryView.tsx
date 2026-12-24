import React, { useMemo, useState } from 'react';
import {
    ChevronDown,
    ChevronRight,
    History,
    Lock,
    Pencil,
    ShieldCheck,
    Trash2,
} from 'lucide-react';
import { useHcpChange, type HcpEntry } from 'learn-card-base/hcp/useHcp';

import {
    AREA_CATEGORY,
    AREA_IDS,
    buildYourInfo,
    type AreaId,
    type Suggestion,
} from '../hcp/your-info/areas';
import { entryText } from '../hcp/hcpModel';
import { addEntryChange } from '../hcp/MyInfoSection';
import {
    MAX_MEMORY_LENGTH,
    MEMORY_AREAS,
    hasDuplicateInArea,
    memoryAreaMeta,
    memoryProgressSegments,
    type ConnectedApp,
} from './dataSharingModel';
import { AreaSharingDialog } from './AreaSharingDialog';
import { BuildMemoryDialog } from './BuildMemoryDialog';
import { UniversalSharingDialog } from './UniversalSharingDialog';

export type RemovedMemorySnapshot = {
    entryId: string;
    areaId: AreaId;
    text: string;
};

type PortableMemoryViewProps = {
    entries: readonly HcpEntry[];
    apps: readonly ConnectedApp[];
    onOpenActivity: () => void;
    onMemoryRemoved?: (snapshot: RemovedMemorySnapshot) => void;
    /** Called with the withdrawn entry id after an undo restore succeeds. */
    onMemoryRestored?: (entryId: string) => void;
};

export const PortableMemoryView: React.FC<PortableMemoryViewProps> = ({
    entries,
    apps,
    onOpenActivity,
    onMemoryRemoved,
    onMemoryRestored,
}) => {
    const change = useHcpChange();
    const model = useMemo(() => buildYourInfo(entries), [entries]);
    const progress = useMemo(
        () => memoryProgressSegments(model.areas.map(a => a.entries.length)),
        [model.areas]
    );

    const [openAreaId, setOpenAreaId] = useState<AreaId | null>(null);
    const [drafts, setDrafts] = useState<Partial<Record<AreaId, string>>>({});
    const [editing, setEditing] = useState<{
        entry: HcpEntry;
        sourceAreaId: AreaId;
        targetAreaId: AreaId;
        value: string;
    } | null>(null);
    const [confirmMove, setConfirmMove] = useState<{
        entry: HcpEntry;
        targetAreaId: AreaId;
        value: string;
    } | null>(null);
    const [confirmDelete, setConfirmDelete] = useState<{
        entry: HcpEntry;
        areaId: AreaId;
    } | null>(null);
    const [lastRemoved, setLastRemoved] = useState<RemovedMemorySnapshot | null>(null);
    const [undoConfirm, setUndoConfirm] = useState<RemovedMemorySnapshot | null>(null);
    const [areaError, setAreaError] = useState<string | null>(null);
    // Set once a move created the destination copy but failed to withdraw the original,
    // so a retry finishes the withdraw instead of tripping the duplicate check.
    const [partialMove, setPartialMove] = useState<{
        entryId: string;
        targetAreaId: AreaId;
        value: string;
    } | null>(null);
    const [defaultsBanner, setDefaultsBanner] = useState<string | null>(null);
    const [showBuildDialog, setShowBuildDialog] = useState(false);
    const [showDefaultsDialog, setShowDefaultsDialog] = useState(false);
    const [managingAreaId, setManagingAreaId] = useState<AreaId | null>(null);

    const readersForArea = (areaId: AreaId): ConnectedApp[] =>
        apps.filter(a => a.status === 'active' && a.memoryReadAreas.includes(areaId));

    const handleAdd = async (areaId: AreaId, e: React.FormEvent) => {
        e.preventDefault();
        const raw = (drafts[areaId] ?? '').trim();
        if (!raw) return;
        if (raw.length > MAX_MEMORY_LENGTH) {
            setAreaError(`Keep memories under ${MAX_MEMORY_LENGTH} characters.`);
            return;
        }
        const areaView = model.areas.find(a => a.id === areaId);
        if (hasDuplicateInArea(areaView?.entries ?? [], raw)) {
            setAreaError('That memory is already saved in this area.');
            return;
        }
        setAreaError(null);
        try {
            await change.mutateAsync(addEntryChange(AREA_CATEGORY[areaId], raw));
            setDrafts(prev => ({ ...prev, [areaId]: '' }));
        } catch (err) {
            setAreaError(err instanceof Error ? err.message : 'Could not save memory. Try again.');
        }
    };

    const commitEditOrMove = async (
        entry: HcpEntry,
        sourceAreaId: AreaId,
        targetAreaId: AreaId,
        value: string
    ) => {
        const trimmed = value.trim();
        if (!trimmed) return;
        if (trimmed.length > MAX_MEMORY_LENGTH) {
            setAreaError(`Keep memories under ${MAX_MEMORY_LENGTH} characters.`);
            return;
        }
        if (change.isPending) return;
        const resumingMove =
            sourceAreaId !== targetAreaId &&
            partialMove?.entryId === entry.id &&
            partialMove.targetAreaId === targetAreaId &&
            partialMove.value === trimmed;
        const destEntries = (model.areas.find(a => a.id === targetAreaId)?.entries ?? []).filter(
            e => e.id !== entry.id
        );
        if (!resumingMove && hasDuplicateInArea(destEntries, trimmed)) {
            setAreaError('That memory is already saved in the destination area.');
            return;
        }

        setAreaError(null);
        try {
            if (sourceAreaId === targetAreaId) {
                await change.mutateAsync({
                    kind: 'edit',
                    input: {
                        entryId: entry.id,
                        expectedVersion: entry.record.version,
                        content: { ...entry.content, value: trimmed },
                        reason: 'Edited by the person',
                        record: { provenance: { source: 'learncard-app' } },
                    },
                });
            } else {
                // Move: create in destination category, then withdraw original.
                if (!resumingMove) {
                    await change.mutateAsync(addEntryChange(AREA_CATEGORY[targetAreaId], trimmed));
                    setPartialMove({ entryId: entry.id, targetAreaId, value: trimmed });
                }
                try {
                    await change.mutateAsync({ kind: 'remove', entryId: entry.id });
                } catch (err) {
                    const detail = err instanceof Error ? ` ${err.message}` : '';
                    setAreaError(
                        `Copied to ${memoryAreaMeta(targetAreaId).title}, but could not remove the original.${detail} Try Move memory again to finish.`
                    );
                    return;
                }
                setPartialMove(null);
            }
            setEditing(null);
            setConfirmMove(null);
            setOpenAreaId(targetAreaId);
        } catch (err) {
            setAreaError(err instanceof Error ? err.message : 'Could not update memory.');
        }
    };

    const handleEditSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!editing) return;
        if (editing.sourceAreaId !== editing.targetAreaId) {
            setConfirmMove({
                entry: editing.entry,
                targetAreaId: editing.targetAreaId,
                value: editing.value,
            });
            return;
        }
        void commitEditOrMove(
            editing.entry,
            editing.sourceAreaId,
            editing.targetAreaId,
            editing.value
        );
    };

    const handleDeleteConfirmed = async () => {
        if (!confirmDelete) return;
        const snapshot: RemovedMemorySnapshot = {
            entryId: confirmDelete.entry.id,
            areaId: confirmDelete.areaId,
            text: entryText(confirmDelete.entry),
        };
        setAreaError(null);
        try {
            await change.mutateAsync({ kind: 'remove', entryId: confirmDelete.entry.id });
            setConfirmDelete(null);
            setLastRemoved(snapshot);
            onMemoryRemoved?.(snapshot);
        } catch (err) {
            setAreaError(err instanceof Error ? err.message : 'Could not delete memory.');
        }
    };

    const executeUndoRestore = async (snapshot: RemovedMemorySnapshot) => {
        setAreaError(null);
        try {
            await change.mutateAsync(addEntryChange(AREA_CATEGORY[snapshot.areaId], snapshot.text));
            setLastRemoved(null);
            setUndoConfirm(null);
            onMemoryRestored?.(snapshot.entryId);
        } catch (err) {
            setAreaError(err instanceof Error ? err.message : 'Could not restore memory.');
        }
    };

    const handleAreaSuggestion = async (suggestion: Suggestion, accept: boolean) => {
        setAreaError(null);
        try {
            if (accept) {
                await change.mutateAsync({
                    kind: 'accept',
                    entryId: suggestion.entry.id,
                    version: suggestion.entry.record.version,
                });
            } else {
                await change.mutateAsync({ kind: 'dismiss', entryId: suggestion.entry.id });
            }
        } catch (err) {
            setAreaError(err instanceof Error ? err.message : 'Could not update suggestion.');
        }
    };

    return (
        <div className="space-y-4 font-poppins">
            {/* Header & progress card */}
            <article className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-3">
                <div>
                    <h1 className="text-xl font-bold text-slate-900">My Portable Memory</h1>
                    <p className="text-[13px] text-slate-600 mt-0.5">
                        Choose what apps know about you. Nothing is shared until you allow it.
                    </p>
                </div>

                {progress.allFilled ? (
                    <p className="text-sm font-semibold text-slate-900">
                        {model.savedCount} {model.savedCount === 1 ? 'memory' : 'memories'}
                    </p>
                ) : (
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-900">
                                {progress.full} of {AREA_IDS.length} areas filled
                            </span>
                            <span className="text-slate-500">
                                {model.savedCount} {model.savedCount === 1 ? 'memory' : 'memories'}
                            </span>
                        </div>
                        <div
                            role="meter"
                            aria-label={`${progress.full} of ${AREA_IDS.length} areas filled`}
                            aria-valuemin={0}
                            aria-valuemax={AREA_IDS.length}
                            aria-valuenow={progress.full}
                            className="flex gap-1"
                        >
                            {AREA_IDS.map((id, idx) => (
                                <span
                                    key={id}
                                    aria-hidden="true"
                                    className={`h-2 flex-1 rounded-full ${
                                        idx < progress.full
                                            ? 'bg-emerald-500'
                                            : idx < progress.full + progress.partial
                                              ? 'bg-emerald-300'
                                              : 'bg-slate-200'
                                    }`}
                                />
                            ))}
                        </div>
                        <p className="text-xs text-slate-500">Two memories fill an area.</p>
                    </div>
                )}

                <button
                    type="button"
                    onClick={() => setShowBuildDialog(true)}
                    className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
                >
                    Build my memory
                </button>
            </article>

            {/* Immediate Undo banner */}
            {lastRemoved && (
                <div
                    role="status"
                    className="flex items-center justify-between gap-3 rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs text-white"
                >
                    <span>
                        Removed from <strong>{memoryAreaMeta(lastRemoved.areaId).title}</strong>.
                    </span>
                    <button
                        type="button"
                        onClick={() => {
                            const readers = readersForArea(lastRemoved.areaId);
                            if (readers.length > 0) setUndoConfirm(lastRemoved);
                            else void executeUndoRestore(lastRemoved);
                        }}
                        className="font-semibold text-emerald-300 hover:underline shrink-0"
                    >
                        Undo
                    </button>
                </div>
            )}

            {/* Area heading + Sharing defaults */}
            <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold text-slate-800">Memory by area</h2>
                <button
                    type="button"
                    onClick={() => setShowDefaultsDialog(true)}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                    Sharing defaults
                </button>
            </div>

            {defaultsBanner && (
                <div
                    role="status"
                    className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 text-xs font-medium text-emerald-800"
                >
                    {defaultsBanner}
                </div>
            )}

            {areaError && !confirmMove && !confirmDelete && !undoConfirm && (
                <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                >
                    {areaError}
                </div>
            )}

            {/* Eight expandable memory area cards */}
            <div className="space-y-2.5">
                {MEMORY_AREAS.map(meta => {
                    const view = model.areas.find(a => a.id === meta.id);
                    const saved = view?.entries ?? [];
                    const areaSuggestions = model.suggestions.filter(s => s.area === meta.id);
                    const readers = readersForArea(meta.id);
                    const isPrivate = readers.length === 0;
                    const isOpen = openAreaId === meta.id;
                    const subtitle =
                        !isPrivate && meta.sharedSubtitle ? meta.sharedSubtitle : meta.subtitle;

                    return (
                        <section
                            key={meta.id}
                            className="rounded-2xl bg-white shadow-sm border border-slate-100 overflow-hidden"
                        >
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                onClick={() => {
                                    setOpenAreaId(prev => (prev === meta.id ? null : meta.id));
                                    setEditing(null);
                                    setAreaError(null);
                                }}
                                className="w-full flex items-center gap-3 px-3.5 py-3 text-left hover:bg-slate-50/70"
                            >
                                <span
                                    className="w-10 h-10 rounded-xl flex items-center justify-center text-sm font-bold shrink-0"
                                    style={{ backgroundColor: meta.badgeBg, color: meta.badgeFg }}
                                    aria-label={`${saved.length} saved`}
                                >
                                    {saved.length}
                                </span>
                                <span className="flex-1 min-w-0">
                                    <span className="flex items-center flex-wrap gap-1.5">
                                        <span className="text-sm font-semibold text-slate-900">
                                            {meta.title}
                                        </span>
                                        {isPrivate && (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                                <Lock
                                                    className="w-3 h-3 fill-current"
                                                    aria-hidden="true"
                                                />
                                                Private
                                            </span>
                                        )}
                                    </span>
                                    <span className="block text-xs text-slate-500 mt-0.5">
                                        {subtitle}
                                    </span>
                                </span>
                                <ChevronDown
                                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                                        isOpen ? 'rotate-180' : ''
                                    }`}
                                    aria-hidden="true"
                                />
                            </button>

                            {isOpen && (
                                <>
                                    <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-slate-100">
                                        {/* Saved memories */}
                                        {saved.length > 0 && (
                                            <div className="divide-y divide-slate-100">
                                                {saved.map(entry => (
                                                    <div
                                                        key={entry.id}
                                                        className="flex items-start gap-2 py-2"
                                                    >
                                                        <span className="flex-1 min-w-0 text-[13px] text-slate-800 leading-snug">
                                                            {entryText(entry)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            aria-label="Edit memory"
                                                            onClick={() => {
                                                                setEditing({
                                                                    entry,
                                                                    sourceAreaId: meta.id,
                                                                    targetAreaId: meta.id,
                                                                    value: entryText(entry),
                                                                });
                                                                setAreaError(null);
                                                            }}
                                                            className="p-1 text-slate-400 hover:text-slate-700"
                                                        >
                                                            <Pencil className="w-3.5 h-3.5" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Delete memory"
                                                            onClick={() =>
                                                                setConfirmDelete({
                                                                    entry,
                                                                    areaId: meta.id,
                                                                })
                                                            }
                                                            className="p-1 text-slate-400 hover:text-rose-600"
                                                        >
                                                            <Trash2 className="w-3.5 h-3.5" />
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Pending app suggestions for this area */}
                                        {areaSuggestions.length > 0 && (
                                            <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2.5 space-y-2">
                                                <p className="text-[11px] font-semibold text-amber-900">
                                                    Suggested memories
                                                </p>
                                                {areaSuggestions.map(s => (
                                                    <div
                                                        key={s.entry.id}
                                                        className="flex items-center gap-2 text-xs text-slate-800"
                                                    >
                                                        <span className="flex-1 min-w-0">
                                                            {entryText(s.entry)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                void handleAreaSuggestion(s, false)
                                                            }
                                                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600"
                                                        >
                                                            Dismiss
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() =>
                                                                void handleAreaSuggestion(s, true)
                                                            }
                                                            className="rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white"
                                                        >
                                                            Accept
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Edit form (with Topic dropdown) OR Add form */}
                                        {editing && editing.sourceAreaId === meta.id ? (
                                            <form onSubmit={handleEditSubmit} className="space-y-2">
                                                <label className="block text-xs font-medium text-slate-600">
                                                    Topic
                                                    <select
                                                        value={editing.targetAreaId}
                                                        onChange={e =>
                                                            setEditing(prev =>
                                                                prev
                                                                    ? {
                                                                          ...prev,
                                                                          targetAreaId: e.target
                                                                              .value as AreaId,
                                                                      }
                                                                    : null
                                                            )
                                                        }
                                                        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800"
                                                    >
                                                        {MEMORY_AREAS.map(a => (
                                                            <option key={a.id} value={a.id}>
                                                                {a.title}
                                                            </option>
                                                        ))}
                                                    </select>
                                                </label>
                                                <div className="flex gap-2">
                                                    <input
                                                        required
                                                        maxLength={MAX_MEMORY_LENGTH}
                                                        aria-label="Edit memory text"
                                                        value={editing.value}
                                                        onChange={e =>
                                                            setEditing(prev =>
                                                                prev
                                                                    ? {
                                                                          ...prev,
                                                                          value: e.target.value,
                                                                      }
                                                                    : null
                                                            )
                                                        }
                                                        className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900"
                                                    />
                                                    <button
                                                        type="submit"
                                                        disabled={change.isPending}
                                                        className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                                                    >
                                                        Save
                                                    </button>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditing(null)}
                                                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                                                >
                                                    Cancel edit
                                                </button>
                                            </form>
                                        ) : (
                                            <>
                                                <form
                                                    onSubmit={e => void handleAdd(meta.id, e)}
                                                    className="flex gap-2"
                                                >
                                                    <input
                                                        required
                                                        maxLength={MAX_MEMORY_LENGTH}
                                                        aria-label="Memory"
                                                        placeholder="Add to memory.."
                                                        value={drafts[meta.id] ?? ''}
                                                        onChange={e => {
                                                            setAreaError(null);
                                                            setDrafts(prev => ({
                                                                ...prev,
                                                                [meta.id]: e.target.value,
                                                            }));
                                                        }}
                                                        className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
                                                    />
                                                    <button
                                                        type="submit"
                                                        disabled={change.isPending}
                                                        className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 shrink-0"
                                                    >
                                                        + Add
                                                    </button>
                                                </form>

                                                <div className="flex flex-wrap gap-1.5">
                                                    {meta.chips.map(chip => {
                                                        const added = hasDuplicateInArea(
                                                            saved,
                                                            chip
                                                        );
                                                        return (
                                                            <button
                                                                key={chip}
                                                                type="button"
                                                                disabled={added}
                                                                onClick={() =>
                                                                    setDrafts(prev => ({
                                                                        ...prev,
                                                                        [meta.id]: chip.replace(
                                                                            '…',
                                                                            ' '
                                                                        ),
                                                                    }))
                                                                }
                                                                className={`rounded-full px-2.5 py-1 text-[11px] font-medium border ${
                                                                    added
                                                                        ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                                                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                                                                }`}
                                                            >
                                                                {added ? `${chip} · Added` : chip}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Manage sharing footer bar */}
                                    <button
                                        type="button"
                                        onClick={() => setManagingAreaId(meta.id)}
                                        className="w-full flex items-center gap-2 px-3.5 py-3 bg-slate-50 hover:bg-blue-50/60 border-t border-slate-100 text-xs font-medium text-slate-600"
                                    >
                                        {isPrivate ? (
                                            <Lock
                                                className="w-4 h-4 text-slate-500"
                                                aria-hidden="true"
                                            />
                                        ) : (
                                            <ShieldCheck
                                                className="w-4 h-4 text-emerald-600"
                                                aria-hidden="true"
                                            />
                                        )}
                                        <span className="flex-1 text-left">
                                            Who can use this area?
                                        </span>
                                        <span className="font-semibold text-blue-700">Manage</span>
                                        <ChevronRight
                                            className="w-4 h-4 text-blue-700"
                                            aria-hidden="true"
                                        />
                                    </button>
                                </>
                            )}
                        </section>
                    );
                })}
            </div>

            {/* Recent Activity shortcut */}
            <section className="rounded-2xl bg-white shadow-sm border border-slate-100 overflow-hidden">
                <button
                    type="button"
                    onClick={onOpenActivity}
                    className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50"
                >
                    <History className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                    <span className="flex-1 text-sm font-semibold text-slate-900">
                        Recent Activity
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-400" aria-hidden="true" />
                </button>
            </section>

            {/* Dialogs */}
            {showBuildDialog && (
                <BuildMemoryDialog model={model} onClose={() => setShowBuildDialog(false)} />
            )}

            {showDefaultsDialog && (
                <UniversalSharingDialog
                    apps={apps}
                    onClose={() => setShowDefaultsDialog(false)}
                    onApplied={msg => setDefaultsBanner(msg)}
                />
            )}

            {managingAreaId && (
                <AreaSharingDialog
                    areaId={managingAreaId}
                    apps={apps}
                    onClose={() => setManagingAreaId(null)}
                />
            )}

            {/* Confirm Topic move (destination audience review) */}
            {confirmMove && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="confirm-move-title"
                >
                    <div className="w-full max-w-[360px] rounded-2xl bg-white p-5 shadow-xl space-y-3">
                        <h2
                            id="confirm-move-title"
                            className="text-base font-semibold text-slate-900"
                        >
                            Move to {memoryAreaMeta(confirmMove.targetAreaId).title}?
                        </h2>
                        <p className="text-xs text-slate-600 leading-relaxed">
                            {(() => {
                                const destReaders = readersForArea(confirmMove.targetAreaId);
                                if (destReaders.length === 0) {
                                    return 'This area is currently Private. No connected apps will be able to read this memory.';
                                }
                                return `Apps that can read ${memoryAreaMeta(confirmMove.targetAreaId).title}: ${destReaders
                                    .map(r => r.name)
                                    .join(', ')}.`;
                            })()}
                        </p>
                        {areaError && (
                            <div
                                role="alert"
                                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                            >
                                {areaError}
                            </div>
                        )}
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => setConfirmMove(null)}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => {
                                    if (!editing) return;
                                    void commitEditOrMove(
                                        confirmMove.entry,
                                        editing.sourceAreaId,
                                        confirmMove.targetAreaId,
                                        confirmMove.value
                                    );
                                }}
                                className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white"
                            >
                                Move memory
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirm Delete */}
            {confirmDelete && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="confirm-delete-title"
                >
                    <div className="w-full max-w-[360px] rounded-2xl bg-white p-5 shadow-xl space-y-3">
                        <h2
                            id="confirm-delete-title"
                            className="text-base font-semibold text-slate-900"
                        >
                            Delete memory?
                        </h2>
                        <p className="text-xs text-slate-600">{entryText(confirmDelete.entry)}</p>
                        {areaError && (
                            <div
                                role="alert"
                                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                            >
                                {areaError}
                            </div>
                        )}
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => setConfirmDelete(null)}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => void handleDeleteConfirmed()}
                                className="flex-1 rounded-xl bg-rose-600 px-3 py-2 text-xs font-semibold text-white"
                            >
                                Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirm Undo restore when destination has active readers */}
            {undoConfirm && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="confirm-undo-title"
                >
                    <div className="w-full max-w-[360px] rounded-2xl bg-white p-5 shadow-xl space-y-3">
                        <h2
                            id="confirm-undo-title"
                            className="text-base font-semibold text-slate-900"
                        >
                            Restore memory?
                        </h2>
                        <p className="text-xs text-slate-600 leading-relaxed">
                            Restoring to <strong>{memoryAreaMeta(undoConfirm.areaId).title}</strong>{' '}
                            will make it readable by{' '}
                            {readersForArea(undoConfirm.areaId)
                                .map(r => r.name)
                                .join(', ')}
                            .
                        </p>
                        {areaError && (
                            <div
                                role="alert"
                                className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                            >
                                {areaError}
                            </div>
                        )}
                        <div className="flex gap-2">
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => setUndoConfirm(null)}
                                className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={change.isPending}
                                onClick={() => void executeUndoRestore(undoConfirm)}
                                className="flex-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white"
                            >
                                Restore
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
