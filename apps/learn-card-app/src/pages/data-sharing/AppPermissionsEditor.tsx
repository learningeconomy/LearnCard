import React, { useMemo, useState } from 'react';
import { Brain, Clock, Eye, PenLine } from 'lucide-react';

import {
    MEMORY_AREAS,
    passportCategoryForContractKey,
    type ConnectedApp,
    type GrantDurationOption,
    type WriteMode,
} from './dataSharingModel';
import { PassportCategoryIcon } from './passportIcons';
import { ContractAudience } from '../../components/contract-requests/ContractAudience';
import { localizeCategoryTitle } from '../../i18n/categoryTitle';
import * as m from '../../paraglide/messages.js';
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

const writeModeLabel = (mode: WriteMode): string =>
    mode === 'off'
        ? m['consentFlow.writeOff']()
        : mode === 'suggest'
          ? m['consentFlow.suggestOnly']()
          : m['consentFlow.addDirectly']();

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

    const readCategories = useMemo(
        () => app.credentialCategories.filter(category => category.readOffered),
        [app.credentialCategories]
    );
    const writeCategories = useMemo(
        () => app.credentialCategories.filter(category => category.writeOffered),
        [app.credentialCategories]
    );

    const allWriteSummary = useMemo<WriteMode | 'custom'>(() => {
        if (writeCategories.length === 0) return 'off';
        const modes = writeCategories.map(c => draft.credentialWrite[c.key] ?? 'off');
        const first = modes[0];
        return modes.every(mode => mode === first) ? first : 'custom';
    }, [writeCategories, draft.credentialWrite]);

    const setAllWrite = (mode: WriteMode) => {
        setDraft(prev => {
            const next = { ...prev.credentialWrite };
            for (const category of writeCategories) {
                next[category.key] =
                    mode === 'direct' && !category.canDirectWrite ? 'suggest' : mode;
            }
            return { ...prev, credentialWrite: next };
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

    const toggleCredentialRead = (key: string) => {
        setDraft(prev => ({
            ...prev,
            credentialRead: { ...prev.credentialRead, [key]: !prev.credentialRead[key] },
        }));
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

            {/* Tab bar: Read / Write / Duration */}
            <div
                role="tablist"
                aria-label="Permission sections"
                className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1"
            >
                {(
                    [
                        { id: 'read', label: m['dataSharing.readAccess'](), Icon: Eye },
                        { id: 'write', label: m['consentFlow.write'](), Icon: PenLine },
                        { id: 'duration', label: 'Duration', Icon: Clock },
                    ] as const
                ).map(({ id, label, Icon }) => {
                    const active = tab === id;
                    return (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            data-testid={`permissions-tab-${id}`}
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
                    {readCategories.length > 0 && (
                        <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-100 space-y-2">
                            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                LearnCard Passport
                            </h2>
                            <div className="divide-y divide-slate-100">
                                {readCategories.map(category => {
                                    const on = Boolean(draft.credentialRead[category.key]);
                                    const spec = passportCategoryForContractKey(category.key);
                                    const label = localizeCategoryTitle(category.key);
                                    return (
                                        <div
                                            key={category.key}
                                            className="flex items-center justify-between gap-3 py-2.5"
                                        >
                                            <span
                                                className={`inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-900 [overflow-wrap:anywhere] ${
                                                    spec?.bgClass ?? 'bg-slate-50'
                                                }`}
                                            >
                                                {spec && (
                                                    <PassportCategoryIcon
                                                        id={spec.id}
                                                        className={`w-3.5 h-3.5 shrink-0 ${spec.iconColorClass}`}
                                                    />
                                                )}
                                                {label}
                                            </span>
                                            <button
                                                type="button"
                                                role="switch"
                                                aria-checked={on}
                                                aria-label={`${m['dataSharing.readAccess']()}: ${label}`}
                                                onClick={() => toggleCredentialRead(category.key)}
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
                    {app.eligibleMemoryReadAreas.length === 0 && readCategories.length === 0 && (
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
                                {app.contract
                                    ? 'Set by the connection agreement. Portable Memory write cannot be changed here.'
                                    : app.canDirectWriteMemory
                                      ? 'Choose whether this app can suggest memories for review or add them directly.'
                                      : 'This connection can suggest memories for your review.'}
                            </p>
                            {app.contract ? (
                                <p
                                    data-testid="memory-write-readonly"
                                    className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
                                >
                                    {writeModeLabel(app.memoryWriteMode)}
                                </p>
                            ) : (
                                <div className="flex gap-1.5 rounded-xl bg-black/[0.08] p-1">
                                    {(
                                        (app.canDirectWriteMemory
                                            ? ['off', 'suggest', 'direct']
                                            : ['off', 'suggest']) as WriteMode[]
                                    ).map(mode => {
                                        const active = draft.memoryWriteMode === mode;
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
                                                {writeModeLabel(mode)}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    )}
                    {writeCategories.length > 0 && (
                        <section className="rounded-2xl bg-white shadow-sm border border-slate-100">
                            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-1">
                                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                                    LearnCard Passport
                                </h2>
                                <select
                                    aria-label="All Passport categories write mode"
                                    value={allWriteSummary}
                                    onChange={e => {
                                        const val = e.target.value;
                                        if (
                                            val === 'off' ||
                                            val === 'suggest' ||
                                            val === 'direct'
                                        ) {
                                            setAllWrite(val);
                                        }
                                    }}
                                    className="max-w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700"
                                >
                                    {allWriteSummary === 'custom' && (
                                        <option value="custom">Custom</option>
                                    )}
                                    <option value="off">{`All: ${writeModeLabel('off')}`}</option>
                                    <option value="suggest">{`All: ${writeModeLabel('suggest')}`}</option>
                                    <option value="direct">{`All: ${writeModeLabel('direct')}`}</option>
                                </select>
                            </div>
                            <ul className="divide-y divide-slate-100">
                                {writeCategories.map(category => {
                                    const mode = draft.credentialWrite[category.key] ?? 'off';
                                    const label = localizeCategoryTitle(category.key);
                                    // Same rule as the previous Edit Access view (LC-2462):
                                    // "Add directly" stays visible only while the category
                                    // already adds directly.
                                    const options: WriteMode[] = [
                                        'off',
                                        'suggest',
                                        ...(mode === 'direct' ? (['direct'] as WriteMode[]) : []),
                                    ];
                                    const choose = (next: WriteMode) =>
                                        setDraft(prev => ({
                                            ...prev,
                                            credentialWrite: {
                                                ...prev.credentialWrite,
                                                [category.key]: next,
                                            },
                                        }));
                                    return (
                                        <li key={category.key} className="text-slate-900">
                                            <div className="flex w-full flex-wrap items-center gap-2 px-3 py-3">
                                                <div className="flex min-w-0 flex-1 basis-[160px] items-center">
                                                    <h4 className="max-w-full text-sm font-semibold leading-5 text-slate-900 [overflow-wrap:anywhere] text-start">
                                                        {label}
                                                    </h4>
                                                </div>
                                                <div
                                                    role="radiogroup"
                                                    aria-label={m['consentFlow.writeModeLabel']({
                                                        category: label,
                                                    })}
                                                    className="flex max-w-full shrink-0 rounded-full bg-black/[0.08] p-[2px]"
                                                >
                                                    {options.map(option => {
                                                        const active = mode === option;
                                                        return (
                                                            <button
                                                                key={option}
                                                                type="button"
                                                                role="radio"
                                                                aria-checked={active}
                                                                onClick={() => choose(option)}
                                                                className={`min-w-0 rounded-full px-2.5 py-1 text-xs font-semibold [overflow-wrap:anywhere] transition-colors ${
                                                                    option === 'off'
                                                                        ? 'shrink-0'
                                                                        : ''
                                                                } ${
                                                                    active
                                                                        ? 'bg-white text-indigo-700 shadow-sm'
                                                                        : 'text-slate-600'
                                                                }`}
                                                            >
                                                                {writeModeLabel(option)}
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    )}
                    {!app.supportsMemoryWrite && writeCategories.length === 0 && (
                        <p className="rounded-2xl bg-white p-4 text-xs text-slate-500 shadow-sm">
                            This app does not request any write permissions.
                        </p>
                    )}
                </div>
            )}
            {/* DURATION TAB */}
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
                    {m['common.cancel']()}
                </button>
                <button
                    type="button"
                    disabled={!dirty || savePermissions.isPending}
                    onClick={() => void handleSave()}
                    className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                >
                    {savePermissions.isPending ? 'Saving…' : m['common.save']()}
                </button>
            </div>
        </div>
    );
};
