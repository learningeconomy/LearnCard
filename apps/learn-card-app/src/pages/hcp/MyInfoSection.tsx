import React, { useState } from 'react';

import {
    useHcpCredentialChange,
    useHcpCredentialStatus,
    useHcpCredentialSuggestions,
    type AddedCredential,
} from 'learn-card-base/hcp/useHcpCredentials';
import { useHcpForgetNotice } from 'learn-card-base/hcp/usePendingHcpForget';
import {
    useHcpChange,
    useHcpEntries,
    type HcpChange,
    type HcpEntry,
} from 'learn-card-base/hcp/useHcp';
import * as m from '../../paraglide/messages.js';
import {
    categoryName,
    CREDENTIAL_PROVENANCE_SOURCE,
    entryText,
    groupEntries,
    REGISTERED_CATEGORY_IDS,
} from './hcpModel';
import { HcpEmpty, HcpError, HcpLoading, Spinner } from './HcpStates';
import { useHcpHeldCredentialsEnabled } from './useHcpHeldCredentialsEnabled';

const GENERAL_CONTEXT_PROFILE = 'https://hcp.example/spec/profiles/general-context/2.0';
const HCP_ENTRY_SCHEMA = 'https://hcp.example/spec/entry/2.0';
const PROVENANCE = { source: 'learncard-app' };

/** A person-declared text entry in one category. */
export const addEntryChange = (category: string, value: string): HcpChange => ({
    kind: 'add',
    input: {
        schema: HCP_ENTRY_SCHEMA,
        content: { profile: GENERAL_CONTEXT_PROFILE, value },
        classification: { categories: [category] },
        assertion: { declarationType: 'person-declared' },
        record: { provenance: PROVENANCE },
    },
});

export type Editing = { kind: 'closed' } | { kind: 'add' } | { kind: 'edit'; entry: HcpEntry };

export type TopicOption = { value: string; label: string };

const registeredTopics = (): TopicOption[] =>
    REGISTERED_CATEGORY_IDS.map(id => ({ value: id, label: categoryName(id) }));

export const EntryForm: React.FC<{
    editing: Exclude<Editing, { kind: 'closed' }>;
    onDone: () => void;
    /** Topic choices when adding; defaults to every registered category. */
    topics?: TopicOption[];
    /** A message when the text already exists in the category; blocks Save. */
    duplicateHint?: (category: string, text: string) => string | undefined;
}> = ({ editing, onDone, topics, duplicateHint }) => {
    const change = useHcpChange();
    const options = topics ?? registeredTopics();
    const [category, setCategory] = useState<string>(
        editing.kind === 'edit'
            ? (editing.entry.classification.categories[0] ?? REGISTERED_CATEGORY_IDS[0])
            : (options[0]?.value ?? REGISTERED_CATEGORY_IDS[0])
    );
    const [text, setText] = useState(editing.kind === 'edit' ? entryText(editing.entry) : '');
    const value = text.trim();
    const duplicate = value ? duplicateHint?.(category, value) : undefined;

    const save = () =>
        change.mutate(
            editing.kind === 'add'
                ? addEntryChange(category, value)
                : {
                      kind: 'edit',
                      input: {
                          entryId: editing.entry.id,
                          expectedVersion: editing.entry.record.version,
                          // Keep the entry's own content profile; only the text changes.
                          content: { ...editing.entry.content, value },
                          // Revise replaces evidence, and omitted means none (Draft 3 §5.2.4).
                          evidence: editing.entry.evidence,
                          reason: 'Edited by the person',
                          record: { provenance: PROVENANCE },
                      },
                  },
            { onSuccess: onDone }
        );

    return (
        <form
            className="space-y-4 p-4 border border-grayscale-200 rounded-2xl bg-white"
            onSubmit={event => {
                event.preventDefault();
                if (value && !duplicate && !change.isPending) save();
            }}
        >
            {editing.kind === 'add' && (
                <div>
                    <label
                        htmlFor="hcp-topic"
                        className="block text-xs font-medium text-grayscale-700 mb-1.5"
                    >
                        {m['hcp.info.topic']()}
                    </label>
                    <select
                        id="hcp-topic"
                        value={category}
                        onChange={event => setCategory(event.target.value)}
                        className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                    >
                        {options.map(option => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                </div>
            )}
            <div>
                <label
                    htmlFor="hcp-text"
                    className="block text-xs font-medium text-grayscale-700 mb-1.5"
                >
                    {m['hcp.info.textLabel']()}
                </label>
                <textarea
                    id="hcp-text"
                    value={text}
                    maxLength={20000}
                    rows={3}
                    onChange={event => setText(event.target.value)}
                    placeholder={m['hcp.info.textPlaceholder']()}
                    aria-describedby={duplicate ? 'hcp-text-duplicate' : undefined}
                    className="w-full py-3 px-4 border border-grayscale-300 rounded-xl text-sm text-grayscale-900 placeholder:text-grayscale-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent bg-white"
                />
            </div>
            {duplicate && (
                <p id="hcp-text-duplicate" role="alert" className="text-xs text-red-700">
                    {duplicate}
                </p>
            )}
            {change.isError && (
                <p role="alert" className="text-sm text-red-700">
                    {m['hcp.error.save']()}
                </p>
            )}
            <div className="flex gap-2 justify-end">
                <button
                    type="button"
                    onClick={onDone}
                    disabled={change.isPending}
                    className="py-2 px-4 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700"
                >
                    {m['common.cancel']()}
                </button>
                <button
                    type="submit"
                    disabled={!value || Boolean(duplicate) || change.isPending}
                    className="py-2 px-4 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium disabled:opacity-50"
                >
                    {change.isPending ? (
                        <span className="flex items-center gap-2">
                            <Spinner />
                            {m['common.saving']()}
                        </span>
                    ) : (
                        m['common.save']()
                    )}
                </button>
            </div>
        </form>
    );
};

/**
 * LC-2423: an app suggested this; apps can't read it until the person accepts it.
 * LC-2462: `label` names the app and area; accepting a `duplicate` drops it instead.
 */
export const SuggestedEntryRow: React.FC<{
    entry: HcpEntry;
    label?: string;
    duplicate?: boolean;
}> = ({ entry, label, duplicate = false }) => {
    const change = useHcpChange();
    const pending = change.isPending ? change.variables?.kind : undefined;

    return (
        <li className="py-3 border-b border-grayscale-200 last:border-b-0">
            <p className="text-xs font-medium text-amber-700 mb-1">
                {label ?? m['hcp.info.suggested']()}
            </p>
            <p className="text-sm text-grayscale-900 whitespace-pre-wrap break-words">
                {entryText(entry)}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() =>
                        change.mutate(
                            duplicate
                                ? { kind: 'dismiss', entryId: entry.id }
                                : {
                                      kind: 'accept',
                                      entryId: entry.id,
                                      version: entry.record.version,
                                  }
                        )
                    }
                    disabled={change.isPending}
                    className="py-1.5 px-3 rounded-[20px] bg-grayscale-900 text-white text-sm disabled:opacity-50"
                >
                    {pending === 'accept' || (duplicate && pending === 'dismiss') ? (
                        <Spinner />
                    ) : (
                        m['hcp.info.accept']()
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => change.mutate({ kind: 'dismiss', entryId: entry.id })}
                    disabled={change.isPending}
                    className="py-1.5 px-3 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700 disabled:opacity-50"
                >
                    {pending === 'dismiss' ? <Spinner /> : m['hcp.info.dismiss']()}
                </button>
                {change.isError && (
                    <p role="alert" className="basis-full text-sm text-red-700">
                        {m['hcp.error.save']()}
                    </p>
                )}
            </div>
        </li>
    );
};

export const EntryRow: React.FC<{
    entry: HcpEntry;
    onEdit: () => void;
    /** LC-2419: the credential it came from, when My info found it in the wallet. */
    credential?: AddedCredential;
    suspended?: boolean;
}> = ({ entry, onEdit, credential, suspended = false }) => {
    const change = useHcpChange();
    const [confirming, setConfirming] = useState(false);
    const expired = entry.record.status !== 'active';
    // Text is all this screen can edit; structured info from apps stays read-only here.
    const editable = typeof entry.content.value === 'string';
    // The "From your credential" label is part of the held-credentials feature: off hides it.
    const heldCredentials = useHcpHeldCredentialsEnabled();
    const fromCredential =
        heldCredentials && entry.record.provenance?.source === CREDENTIAL_PROVENANCE_SOURCE;

    return (
        <li className="py-3 border-b border-grayscale-200 last:border-b-0">
            {fromCredential && (
                <p className="text-xs font-medium text-emerald-700 mb-1">
                    {credential?.name
                        ? m['hcp.credentials.fromNamedCredential']({ name: credential.name })
                        : m['hcp.credentials.fromCredential']()}
                </p>
            )}
            <p className="text-sm text-grayscale-900 whitespace-pre-wrap break-words">
                {entryText(entry)}
            </p>
            {expired && (
                <p className="text-xs text-grayscale-500 mt-1">{m['hcp.info.notShared']()}</p>
            )}
            {suspended && !confirming && (
                <div
                    role="status"
                    className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center gap-2"
                >
                    <p className="text-sm text-amber-900 flex-1">
                        {m['hcp.credentials.suspended']()}
                    </p>
                    <button
                        type="button"
                        onClick={() => setConfirming(true)}
                        className="py-1.5 px-3 rounded-[20px] bg-red-600 text-white text-sm"
                    >
                        {m['hcp.info.remove']()}
                    </button>
                </div>
            )}
            {confirming ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-sm text-grayscale-700">
                        {m['hcp.info.removeConfirm']()}
                    </span>
                    <button
                        type="button"
                        onClick={() =>
                            change.mutate(
                                { kind: 'remove', entryId: entry.id },
                                { onSuccess: () => setConfirming(false) }
                            )
                        }
                        disabled={change.isPending}
                        className="py-1.5 px-3 rounded-[20px] bg-red-600 text-white text-sm disabled:opacity-50"
                    >
                        {change.isPending ? (
                            <span className="flex items-center gap-2">
                                <Spinner />
                                {m['hcp.info.removing']()}
                            </span>
                        ) : (
                            m['hcp.info.remove']()
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => setConfirming(false)}
                        disabled={change.isPending}
                        className="text-sm text-grayscale-700"
                    >
                        {m['common.cancel']()}
                    </button>
                    {change.isError && (
                        <p role="alert" className="basis-full text-sm text-red-700">
                            {m['hcp.error.remove']()}
                        </p>
                    )}
                </div>
            ) : (
                <div className="flex gap-4">
                    {editable && (
                        <button
                            type="button"
                            onClick={onEdit}
                            className="min-h-11 min-w-11 text-sm font-medium text-grayscale-700"
                        >
                            {m['common.edit']()}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setConfirming(true)}
                        className="min-h-11 min-w-11 text-sm font-medium text-red-600"
                    >
                        {m['hcp.info.remove']()}
                    </button>
                </div>
            )}
        </li>
    );
};

type Suggestion = NonNullable<
    ReturnType<typeof useHcpCredentialSuggestions>['data']
>['suggestions'][number];

/**
 * LC-2419: one credential suggested from the wallet. The row holds only what it shows and
 * the wallet URI; Add resolves the credential from the wallet and sends just that one.
 */
const CredentialSuggestionRow: React.FC<{ suggestion: Suggestion }> = ({ suggestion }) => {
    const change = useHcpCredentialChange();
    const pending = change.isPending ? change.variables?.kind : undefined;

    return (
        <li className="py-3 border-b border-grayscale-200 last:border-b-0">
            <p className="text-xs font-medium text-emerald-700 mb-1">
                {categoryName(suggestion.category)}
            </p>
            <p className="text-sm text-grayscale-900 whitespace-pre-wrap break-words">
                {suggestion.statement}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() => change.mutate({ kind: 'add', uri: suggestion.uri })}
                    disabled={change.isPending}
                    className="py-1.5 px-3 rounded-[20px] bg-grayscale-900 text-white text-sm disabled:opacity-50"
                >
                    {pending === 'add' ? <Spinner /> : m['hcp.credentials.add']()}
                </button>
                <button
                    type="button"
                    onClick={() =>
                        change.mutate({
                            kind: 'dismiss',
                            sourceKey: suggestion.sourceKey,
                            uri: suggestion.uri,
                        })
                    }
                    disabled={change.isPending}
                    className="py-1.5 px-3 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700 disabled:opacity-50"
                >
                    {pending === 'dismiss' ? <Spinner /> : m['hcp.info.dismiss']()}
                </button>
                {change.isError && (
                    <p role="alert" className="basis-full text-sm text-red-700">
                        {m['hcp.credentials.addFailed']()}
                    </p>
                )}
            </div>
        </li>
    );
};

/** LC-2419: the backfill. A banner first; the staging list only when the person asks. */
const CredentialSuggestions: React.FC<{ suggestions: Suggestion[] }> = ({ suggestions }) => {
    const [state, setState] = useState<'banner' | 'review' | 'hidden'>('banner');
    if (suggestions.length === 0 || state === 'hidden') return null;

    if (state === 'banner')
        return (
            <div
                role="status"
                className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3"
            >
                <p className="text-sm text-grayscale-900">
                    {suggestions.length === 1
                        ? m['hcp.credentials.backfillOne']()
                        : m['hcp.credentials.backfill']({ count: String(suggestions.length) })}
                </p>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={() => setState('review')}
                        className="py-1.5 px-3 rounded-[20px] bg-grayscale-900 text-white text-sm"
                    >
                        {m['hcp.credentials.review']()}
                    </button>
                    <button
                        type="button"
                        onClick={() => setState('hidden')}
                        className="py-1.5 px-3 rounded-[20px] border border-grayscale-300 text-sm text-grayscale-700"
                    >
                        {m['hcp.credentials.notNow']()}
                    </button>
                </div>
            </div>
        );

    return (
        <section aria-label={m['hcp.credentials.suggestionsTitle']()}>
            <h3 className="text-[15px] font-semibold text-grayscale-900">
                {m['hcp.credentials.suggestionsTitle']()}
            </h3>
            <p className="text-sm text-grayscale-600 mb-1">
                {m['hcp.credentials.suggestionsBody']()}
            </p>
            <ul className="bg-white rounded-2xl px-4 border border-emerald-200">
                {suggestions.map(suggestion => (
                    <CredentialSuggestionRow key={suggestion.uri} suggestion={suggestion} />
                ))}
            </ul>
        </section>
    );
};

const MyInfoSection: React.FC = () => {
    const entries = useHcpEntries();
    const loaded = entries.isSuccess;
    // Off: no suggestions, labels or credential lookups, so nothing here reaches the brain.
    const heldCredentials = useHcpHeldCredentialsEnabled();
    const credentialStatus = useHcpCredentialStatus(loaded && heldCredentials);
    const fromCredentials = useHcpCredentialSuggestions(loaded && heldCredentials);
    const [editing, setEditing] = useState<Editing>({ kind: 'closed' });
    const close = () => setEditing({ kind: 'closed' });
    const forgetNotice = useHcpForgetNotice();

    // Withdrawing entries for deleted credentials kept failing: say so, even if the list
    // itself can't load right now (the same outage can cause both).
    const notice = forgetNotice && (
        <div role="status" className="mb-5 p-3 rounded-xl bg-amber-50 border border-amber-200">
            <p className="text-sm text-amber-900">{m['hcp.credentials.forgetPending']()}</p>
        </div>
    );

    if (entries.isPending)
        return (
            <>
                {notice}
                <HcpLoading />
            </>
        );
    if (entries.isError)
        return (
            <>
                {notice}
                <HcpError onRetry={() => void entries.refetch()} />
            </>
        );

    const groups = groupEntries(entries.data.entries);
    // A disabled query can still hold data restored from the saved cache, so off hides it too.
    const suspended = heldCredentials ? credentialStatus.data?.suspended : undefined;
    const addedFrom = heldCredentials ? fromCredentials.data?.addedFrom : undefined;

    return (
        <div className="space-y-5">
            <CredentialSuggestions
                suggestions={heldCredentials ? (fromCredentials.data?.suggestions ?? []) : []}
            />
            {notice}
            {editing.kind === 'closed' ? (
                <button
                    type="button"
                    onClick={() => setEditing({ kind: 'add' })}
                    className="w-full py-3 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium"
                >
                    {m['hcp.info.add']()}
                </button>
            ) : (
                <EntryForm
                    key={editing.kind === 'edit' ? editing.entry.id : 'add'}
                    editing={editing}
                    onDone={close}
                />
            )}
            {entries.data.truncated && (
                <p className="text-sm text-grayscale-600">{m['hcp.info.truncated']()}</p>
            )}
            {groups.length === 0 ? (
                <HcpEmpty title={m['hcp.info.emptyTitle']()} body={m['hcp.info.emptyBody']()} />
            ) : (
                groups.map(group => (
                    <section key={group.category} aria-label={group.name}>
                        <h3 className="text-[15px] font-semibold text-grayscale-900 mb-1">
                            {group.name}
                        </h3>
                        <ul className="bg-white rounded-2xl px-4 border border-grayscale-200">
                            {group.entries.map(entry =>
                                entry.record.status === 'suggested' ? (
                                    <SuggestedEntryRow key={entry.id} entry={entry} />
                                ) : (
                                    <EntryRow
                                        key={entry.id}
                                        entry={entry}
                                        onEdit={() => setEditing({ kind: 'edit', entry })}
                                        credential={addedFrom?.get(entry.id)}
                                        suspended={suspended?.has(entry.id) ?? false}
                                    />
                                )
                            )}
                        </ul>
                    </section>
                ))
            )}
        </div>
    );
};

export default MyInfoSection;
