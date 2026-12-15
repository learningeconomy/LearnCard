import React, { useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';

import { ToastTypeEnum, useToast } from 'learn-card-base';
import { useHcpChange, type HcpEntry } from 'learn-card-base/hcp/useHcp';

import * as m from '../../../paraglide/messages.js';
import GlassCard from '../../privacy-settings/components/GlassCard';
import { addEntryChange, EntryForm, EntryRow } from '../MyInfoSection';
import { Spinner } from '../HcpStates';
import {
    areaChips,
    areaSubtitle,
    areaTitle,
    isDuplicateText,
    targetForEntry,
    targetForNewEntry,
    isPrivateArea,
    type AreaView,
} from './areas';
import { CountBadge, PrivateTag, StarterChip } from './YourInfoParts';

const listFormat = (names: string[]): string =>
    new Intl.ListFormat(undefined, { style: 'long', type: 'conjunction' }).format(names);

/** Who can read this area. Undefined while grants are unknown, so nothing misleading shows. */
const statusLine = (
    area: AreaView,
    seenBy: string[] | undefined,
    truncated: boolean
): string | undefined => {
    if (seenBy === undefined) return undefined;
    if (seenBy.length > 0) return m['myInfo.seenBy']({ apps: listFormat(seenBy) });
    // A truncated list can leave out an entry an app reads, so a negative line could be false.
    if (truncated) return undefined;
    return isPrivateArea(area.id) ? m['myInfo.privateStatus']() : m['myInfo.seenByNone']();
};

/** LC-2462 area card: header toggles the body (entries, add box, starter chips). */
export const AreaAccordionItem: React.FC<{
    area: AreaView;
    open: boolean;
    onToggle: () => void;
    seenBy: string[] | undefined;
    /** The entry list was cut at the cap, so entries an app reads may be missing. */
    truncated?: boolean;
}> = ({ area, open, onToggle, seenBy, truncated = false }) => {
    const change = useHcpChange();
    const { presentToast } = useToast();
    const inputRef = useRef<HTMLInputElement>(null);
    const [draft, setDraft] = useState('');
    const [announcement, setAnnouncement] = useState('');
    const [editing, setEditing] = useState<HcpEntry | null>(null);

    const title = areaTitle(area.id);
    const value = draft.trim();
    const duplicate = isDuplicateText(area.entries, targetForNewEntry(area.category, value));
    const status = statusLine(area, seenBy, truncated);
    const ids = {
        header: `area-${area.id}-header`,
        body: `area-${area.id}-body`,
        hint: `area-${area.id}-duplicate`,
    };

    const add = () => {
        if (!value) {
            inputRef.current?.focus();
            return;
        }
        if (duplicate || change.isPending) return;
        change.mutate(addEntryChange(area.category, value), {
            onSuccess: () => {
                setDraft('');
                setAnnouncement('');
                presentToast(m['myInfo.saved'](), { type: ToastTypeEnum.Success });
            },
        });
    };

    const chooseChip = (text: string) => {
        setDraft(text);
        setAnnouncement(m['myInfo.chipPrefilled']());
        requestAnimationFrame(() => {
            const input = inputRef.current;
            if (!input) return;
            input.focus();
            input.setSelectionRange(input.value.length, input.value.length);
        });
    };

    return (
        <GlassCard>
            <h3>
                <button
                    type="button"
                    id={ids.header}
                    aria-expanded={open}
                    aria-controls={ids.body}
                    onClick={onToggle}
                    className="w-full p-4 flex items-center gap-3 text-left"
                >
                    <CountBadge count={area.entries.length} />
                    <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                        <span className="flex items-center gap-2 text-[15px] font-semibold leading-normal text-grayscale-900">
                            {title}
                            {isPrivateArea(area.id) && <PrivateTag />}
                        </span>
                        <span className="text-xs leading-normal text-grayscale-600">
                            {areaSubtitle(area.id)}
                        </span>
                        {status && (
                            <span className="text-xs leading-normal text-grayscale-600">
                                {status}
                            </span>
                        )}
                    </span>
                    <ChevronRight
                        aria-hidden="true"
                        className={`w-[18px] h-[18px] shrink-0 text-grayscale-600 motion-safe:transition-transform motion-safe:duration-200 ${open ? 'rotate-90' : ''}`}
                    />
                </button>
            </h3>
            {open && (
                <div
                    id={ids.body}
                    role="region"
                    aria-labelledby={ids.header}
                    className="px-4 pb-4 flex flex-col gap-3"
                >
                    <hr className="border-grayscale-200" />
                    {area.entries.length > 0 && (
                        <ul>
                            {area.entries.map(entry =>
                                editing?.id === entry.id ? (
                                    <li key={entry.id} className="py-3">
                                        <EntryForm
                                            editing={{ kind: 'edit', entry }}
                                            onDone={() => setEditing(null)}
                                            duplicateHint={(_category, text) =>
                                                isDuplicateText(
                                                    area.entries,
                                                    targetForEntry(entry, text),
                                                    entry.id
                                                )
                                                    ? m['myInfo.duplicate']({ area: title })
                                                    : undefined
                                            }
                                        />
                                    </li>
                                ) : (
                                    <EntryRow
                                        key={entry.id}
                                        entry={entry}
                                        onEdit={() => setEditing(entry)}
                                    />
                                )
                            )}
                        </ul>
                    )}
                    <form
                        className="flex flex-col gap-2"
                        onSubmit={event => {
                            event.preventDefault();
                            add();
                        }}
                    >
                        <div className="flex items-center gap-2">
                            <input
                                ref={inputRef}
                                type="text"
                                value={draft}
                                maxLength={20000}
                                onChange={event => setDraft(event.target.value)}
                                aria-label={m['myInfo.addLabel']({ area: title })}
                                aria-describedby={duplicate ? ids.hint : undefined}
                                placeholder={m['myInfo.addPlaceholder']()}
                                className="flex-1 min-w-0 p-3 rounded-xl border border-grayscale-300 bg-white text-sm text-grayscale-900 placeholder:text-grayscale-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                            />
                            <button
                                type="submit"
                                disabled={!value || duplicate || change.isPending}
                                className="min-h-11 py-3 px-4 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium disabled:opacity-50"
                            >
                                {change.isPending ? <Spinner /> : m['myInfo.add']()}
                            </button>
                        </div>
                        {duplicate && (
                            <p id={ids.hint} role="alert" className="text-xs text-red-700">
                                {m['myInfo.duplicate']({ area: title })}
                            </p>
                        )}
                        {change.isError && (
                            <p role="alert" className="text-xs text-red-700">
                                {m['hcp.error.save']()}
                            </p>
                        )}
                        <p aria-live="polite" className="sr-only">
                            {announcement}
                        </p>
                    </form>
                    <div className="flex flex-wrap gap-x-2">
                        {areaChips(area.id).map(chip => (
                            <StarterChip
                                key={chip}
                                label={chip}
                                added={isDuplicateText(
                                    area.entries,
                                    targetForNewEntry(area.category, chip)
                                )}
                                onSelect={() => chooseChip(chip)}
                            />
                        ))}
                    </div>
                </div>
            )}
        </GlassCard>
    );
};

export default AreaAccordionItem;
