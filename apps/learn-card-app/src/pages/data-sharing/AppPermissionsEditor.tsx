import React, { useMemo, useState } from 'react';
import { Brain, Clock, Eye, PenLine } from 'lucide-react';

import {
    MEMORY_AREAS,
    PASSPORT_CATEGORIES,
    type ConnectedApp,
    type GrantDurationOption,
    type PassportCategoryId,
    type WriteMode,
} from './dataSharingModel';
import { PassportCategoryIcon } from './passportIcons';
import { ContractAudience } from '../../components/contract-requests/ContractAudience';
import {
    canEditDuration,
    initialDraftForApp,
    isDraftDirty,
    useAppPermissionsMutations,
    type AppPermissionsDraft,
} from './useAppPermissionsMutations';

type EditorTab = 'read' | 'write' | 'duration';

type AppPermissionsEditorProps = {
    app: ConnectedApp;
    onDone: () => void;
    onCancel: () => void;
};

const DURATION_OPTIONS: readonly { value: GrantDurationOption; label: string; hint: string }[] = [
    { value: '1h', label: '1 hour', hint: 'Short session access' },
    { value: '4h', label: '4 hours', hint: 'Standard temporary access' },
    { value: '24h', label: '24 hours', hint: 'One-day temporary access' },
    {
        value: 'ongoing',
        label: 'Until revoked',
        hint: 'Stays active until you change or revoke it',
    },
];

export const AppPermissionsEditor: React.FC<AppPermissionsEditorProps> = ({
    app,
    onDone,
    onCancel,
}) => {
    const [tab, setTab] = useState<EditorTab>('read');
    const [draft, setDraft] = useState<AppPermissionsDraft>(() => initialDraftForApp(app));
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const { savePermissions } = useAppPermissionsMutations();

    const dirty = useMemo(() => isDraftDirty(app, draft), [app, draft]);

    const eligiblePassportWriteSpecs = useMemo(
        () => PASSPORT_CATEGORIES.filter(spec => Boolean(app.eligiblePassportWrite[spec.id])),
        [app.eligiblePassportWrite]
    );

    const allPassportWriteSummary = useMemo<WriteMode | 'custom'>(() => {
        if (eligiblePassportWriteSpecs.length === 0) return 'off';
        const modes = eligiblePassportWriteSpecs.map(s => draft.passportWrite[s.id] ?? 'off');
        const first = modes[0];
        return modes.every(m => m === first) ? first : 'custom';
    }, [eligiblePassportWriteSpecs, draft.passportWrite]);

    const setAllPassportWrite = (mode: WriteMode) => {
        setDraft(prev => {
            const next = { ...prev.passportWrite };
            for (const spec of eligiblePassportWriteSpecs) {
                const canDirect = app.eligiblePassportWrite[spec.id]?.canDirectWrite ?? false;
                next[spec.id] = mode === 'direct' && !canDirect ? 'suggest' : mode;
            }
            return { ...prev, passportWrite: next };
        });
    };

    const toggleMemoryRead = (areaId: (typeof MEMORY_AREAS)[number]['id']) => {
        setDraft(prev => {
            const exists = prev.memoryReadAreas.includes(areaId);
            return {
                ...prev,
                memoryReadAreas: exists
                    ? prev.memoryReadAreas.filter(id => id !== areaId)
                    : [...prev.memoryReadAreas, areaId],
            };
        });
    };

    const togglePassportRead = (catId: PassportCategoryId) => {
        setDraft(prev => {
            const exists = prev.passportRead.includes(catId);
            return {
                ...prev,
                passportRead: exists
                    ? prev.passportRead.filter(id => id !== catId)
                    : [...prev.passportRead, catId],
            };
        });
    };

    const handleSave = async () => {
        setErrorMessage(null);
        try {
            await savePermissions.mutateAsync({ app, draft });
            onDone();
        } catch (err) {
            setErrorMessage(
                err instanceof Error ? err.message : 'Could not save permissions. Try again.'
            );
        }
    };

    const durationEditable = canEditDuration(app);

    return (
        <div className="space-y-4 font-poppins" data-testid="consent-privacy-and-data">
            <div>
                <h1 className="text-lg font-bold text-slate-900">{app.name}</h1>
                <p className="text-xs text-slate-600">
                    Review and update read, write, and access duration. Save to apply changes.
                </p>
            </div>
            {app.contract && (
                <ContractAudience contract={app.contract.contract} testId="consent-shared-with" />
            )}

            {/* Tab bar: Read / Write / Duration (white active tab with indigo text on 8% black bg) */}
            <div
                role="tablist"
                aria-label="Permission sections"
                className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1"
            >
                {(
                    [
                        { id: 'read', label: 'Read', Icon: Eye },
                        { id: 'write', label: 'Write', Icon: PenLine },
                        { id: 'duration', label: 'Duration', Icon: Clock },
                    ] as const
                ).map(({ id, label, Icon }) => {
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
                            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{label}</span>
                        </button>
                    );
                })}
            </div>

            {errorMessage && (
                <div
                    role="alert"
                    className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-700"
                >
                    {errorMessage}
                </div>
            )}

            {/* READ TAB */}
            {tab === 'read' && (
                <div className="space-y-4">
                    {app.eligibleMemoryReadAreas.length > 0 && (
                        <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2">
                            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                                <Brain className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                                Portable Memory
                            </h2>
                            <div className="divide-y divide-slate-100">
                                {MEMORY_AREAS.filter(a =>
                                    app.eligibleMemoryReadAreas.includes(a.id)
                                ).map(area => {
                                    const on = draft.memoryReadAreas.includes(area.id);
                                    return (
                                        <div
                                            key={area.id}
                                            className="flex items-center justify-between gap-3 py-2.5"
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs font-semibold text-slate-900">
                                                    {area.title}
                                                </p>
                                                <p className="text-[11px] text-slate-500">
                                                    {on
                                                        ? 'Shared · toggle off to stop sharing'
                                                        : 'Not shared'}
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={on}
                                                aria-label={`${on ? 'Stop sharing' : 'Share'} ${area.title}`}
                                                onClick={() => toggleMemoryRead(area.id)}
                                                className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                                    on
                                                        ? 'bg-emerald-600 justify-end'
                                                        : 'bg-slate-300 justify-start'
                                                }`}
                                            >
                                                <span className="h-5 w-5 rounded-full bg-white shadow" />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {app.eligiblePassportRead.length > 0 && (
                        <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2">
                            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                LearnCard Passport
                            </h2>
                            <div className="divide-y divide-slate-100">
                                {PASSPORT_CATEGORIES.filter(spec =>
                                    app.eligiblePassportRead.includes(spec.id)
                                ).map(spec => {
                                    const on = draft.passportRead.includes(spec.id);
                                    return (
                                        <div
                                            key={spec.id}
                                            className="flex items-center justify-between gap-3 py-2.5"
                                        >
                                            <span
                                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 ${spec.bgClass}`}
                                            >
                                                <PassportCategoryIcon
                                                    id={spec.id}
                                                    className={`w-3.5 h-3.5 ${spec.iconColorClass}`}
                                                />
                                                {spec.label}
                                            </span>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={on}
                                                aria-label={`Read ${spec.label}`}
                                                onClick={() => togglePassportRead(spec.id)}
                                                className={`inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                                    on
                                                        ? 'bg-emerald-600 justify-end'
                                                        : 'bg-slate-300 justify-start'
                                                }`}
                                            >
                                                <span className="h-5 w-5 rounded-full bg-white shadow" />
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {app.eligibleMemoryReadAreas.length === 0 &&
                        app.eligiblePassportRead.length === 0 && (
                            <p className="rounded-2xl bg-white p-4 text-xs text-slate-500 shadow-sm">
                                This app does not request any read permissions.
                            </p>
                        )}
                </div>
            )}

            {/* WRITE TAB */}
            {tab === 'write' && (
                <div className="space-y-4">
                    {app.supportsMemoryWrite && (
                        <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2.5">
                            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                                <Brain className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                                Portable Memory
                            </h2>
                            <p className="text-[11px] text-slate-500">
                                {app.canDirectWriteMemory
                                    ? 'Choose whether this app can suggest memories for review or add them directly.'
                                    : 'This connection can suggest memories for your review.'}
                            </p>
                            <div className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1">
                                {(
                                    (app.canDirectWriteMemory
                                        ? ['off', 'suggest', 'direct']
                                        : ['off', 'suggest']) as WriteMode[]
                                ).map(mode => {
                                    const active = draft.memoryWriteMode === mode;
                                    const label =
                                        mode === 'off'
                                            ? 'Off'
                                            : mode === 'suggest'
                                              ? 'Suggest only'
                                              : 'Add directly';
                                    return (
                                        <button
                                            key={mode}
                                            type="button"
                                            onClick={() =>
                                                setDraft(prev => ({
                                                    ...prev,
                                                    memoryWriteMode: mode,
                                                }))
                                            }
                                            className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                                active
                                                    ? 'bg-white text-indigo-700 shadow-sm'
                                                    : 'text-slate-700 hover:bg-white/60'
                                            }`}
                                        >
                                            {label}
                                        </button>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {eligiblePassportWriteSpecs.length > 0 && (
                        <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    LearnCard Passport
                                </h2>
                                <select
                                    aria-label="All Passport categories write mode"
                                    value={allPassportWriteSummary}
                                    onChange={e => {
                                        const val = e.target.value;
                                        if (
                                            val === 'off' ||
                                            val === 'suggest' ||
                                            val === 'direct'
                                        ) {
                                            setAllPassportWrite(val);
                                        }
                                    }}
                                    className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                    {allPassportWriteSummary === 'custom' && (
                                        <option value="custom">Custom</option>
                                    )}
                                    <option value="off">All: Off</option>
                                    <option value="suggest">All: Suggest only</option>
                                    <option value="direct">All: Add directly</option>
                                </select>
                            </div>

                            <div className="space-y-3">
                                {eligiblePassportWriteSpecs.map(spec => {
                                    const mode = draft.passportWrite[spec.id] ?? 'off';
                                    const canDirect =
                                        app.eligiblePassportWrite[spec.id]?.canDirectWrite ?? false;
                                    const options: WriteMode[] = canDirect
                                        ? ['off', 'suggest', 'direct']
                                        : ['off', 'suggest'];
                                    return (
                                        <div key={spec.id} className="space-y-1.5">
                                            <span
                                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 ${spec.bgClass}`}
                                            >
                                                <PassportCategoryIcon
                                                    id={spec.id}
                                                    className={`w-3.5 h-3.5 ${spec.iconColorClass}`}
                                                />
                                                {spec.label}
                                            </span>
                                            <div className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1">
                                                {options.map(opt => {
                                                    const active = mode === opt;
                                                    const label =
                                                        opt === 'off'
                                                            ? 'Off'
                                                            : opt === 'suggest'
                                                              ? 'Suggest only'
                                                              : 'Add directly';
                                                    return (
                                                        <button
                                                            key={opt}
                                                            type="button"
                                                            onClick={() =>
                                                                setDraft(prev => ({
                                                                    ...prev,
                                                                    passportWrite: {
                                                                        ...prev.passportWrite,
                                                                        [spec.id]: opt,
                                                                    },
                                                                }))
                                                            }
                                                            className={`flex-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                                                                active
                                                                    ? 'bg-white text-indigo-700 shadow-sm'
                                                                    : 'text-slate-700 hover:bg-white/60'
                                                            }`}
                                                        >
                                                            {label}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}

                    {!app.supportsMemoryWrite && eligiblePassportWriteSpecs.length === 0 && (
                        <p className="rounded-2xl bg-white p-4 text-xs text-slate-500 shadow-sm">
                            This app does not request any write permissions.
                        </p>
                    )}
                </div>
            )}

            {/* DURATION TAB */}
            {tab === 'duration' && (
                <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2">
                    <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Access duration
                    </h2>
                    {!durationEditable && (
                        <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                            {app.isOAuthClient
                                ? 'OAuth session duration is set when you sign in to this client.'
                                : "Access duration is set by this app's consent contract and cannot be changed here."}
                        </p>
                    )}
                    <div className="space-y-2">
                        {DURATION_OPTIONS.map(opt => {
                            const selected = draft.duration === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={selected}
                                    aria-label={opt.label + '. ' + opt.hint}
                                    disabled={!durationEditable}
                                    onClick={() =>
                                        setDraft(prev => ({
                                            ...prev,
                                            duration: opt.value,
                                            durationEdited: true,
                                        }))
                                    }
                                    className={`w-full flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:opacity-50 ${
                                        selected
                                            ? 'border-indigo-500 bg-indigo-50/70'
                                            : 'border-slate-200 bg-white hover:bg-slate-50'
                                    }`}
                                >
                                    <span>
                                        <span className="block text-xs font-semibold text-slate-900">
                                            {opt.label}
                                        </span>
                                        <span className="block text-[11px] text-slate-500">
                                            {opt.hint}
                                        </span>
                                    </span>
                                    <span
                                        className={`w-4 h-4 rounded-full border-2 ${
                                            selected
                                                ? 'border-indigo-600 bg-indigo-600'
                                                : 'border-slate-300'
                                        }`}
                                    />
                                </button>
                            );
                        })}
                    </div>
                </section>
            )}

            {/* Save / Cancel actions above Close footer */}
            <div className="flex gap-2 pt-1">
                <button
                    type="button"
                    disabled={savePermissions.isPending}
                    onClick={onCancel}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    disabled={!dirty || savePermissions.isPending}
                    onClick={() => void handleSave()}
                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                    {savePermissions.isPending ? 'Saving…' : 'Save'}
                </button>
            </div>
        </div>
    );
};
