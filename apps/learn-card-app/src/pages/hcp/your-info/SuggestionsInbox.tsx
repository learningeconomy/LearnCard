import React from 'react';

import * as m from '../../../paraglide/messages.js';
import { categoryName, entryText } from '../hcpModel';
import { SuggestedEntryRow } from '../MyInfoSection';
import {
    areaTitle,
    isDuplicateText,
    targetForEntry,
    type AreaView,
    type Suggestion,
} from './areas';

/** LC-2462 Suggestions inbox: app suggestions wait here until accepted or dismissed. */
export const SuggestionsInbox: React.FC<{
    suggestions: Suggestion[];
    areas: AreaView[];
}> = ({ suggestions, areas }) => {
    if (suggestions.length === 0) return null;

    return (
        <section
            aria-labelledby="your-info-suggestions"
            className="p-4 rounded-[20px] bg-amber-50 border border-amber-100 flex flex-col gap-1"
        >
            <div className="flex items-center justify-between gap-2">
                <h2
                    id="your-info-suggestions"
                    className="text-[15px] font-semibold leading-normal text-grayscale-900"
                >
                    {m['myInfo.suggestionsTitle']()}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-xs text-emerald-701">
                    {m['myInfo.suggestionsCount']({ count: suggestions.length })}
                </span>
            </div>
            <p className="text-xs leading-normal text-grayscale-700">{m['hcp.info.suggested']()}</p>
            <ul>
                {suggestions.map(({ entry, category, area }) => {
                    const saved = areas.find(view => view.id === area)?.entries ?? [];
                    return (
                        <SuggestedEntryRow
                            key={entry.id}
                            entry={entry}
                            label={m['myInfo.suggestedFor']({
                                app: entry.record.provenance.submittedByClient.name,
                                area: area ? areaTitle(area) : categoryName(category),
                            })}
                            duplicate={isDuplicateText(saved, targetForEntry(entry))}
                        />
                    );
                })}
            </ul>
        </section>
    );
};

export default SuggestionsInbox;
