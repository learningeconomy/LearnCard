import React, { useState } from 'react';
import { useLocation } from 'react-router';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';
import { useHcpEntries, useHcpGrants, type HcpEntry } from 'learn-card-base/hcp/useHcp';

import * as m from '../../../paraglide/messages.js';
import GlassCard from '../../privacy-settings/components/GlassCard';
import '../../privacy-settings/dataSharingCenter.scss';
import { HcpHeader } from '../HcpPage';
import HcpProfileGate from '../HcpProfileGate';
import { HcpError, HcpLoading } from '../HcpStates';
import { EntryForm, EntryRow, type Editing } from '../MyInfoSection';
import AreaAccordionItem from './AreaAccordionItem';
import {
    AREA_CATEGORY,
    AREA_IDS,
    appsThatSeeArea,
    areaTitle,
    buildYourInfo,
    isDuplicateText,
    targetForNewEntry,
    type AreaId,
    type OtherGroup,
} from './areas';
import SuggestionsInbox from './SuggestionsInbox';
import { AreasMeter } from './YourInfoParts';

export const YOUR_INFO_PATH = '/privacy-and-data/my-info';

/** Saved entries in a custom category with no area: shown, never dropped. */
const OtherGroupCard: React.FC<{ group: OtherGroup }> = ({ group }) => {
    const [editing, setEditing] = useState<HcpEntry | null>(null);
    return (
        <GlassCard className="p-4">
            <h3 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                {group.name}
            </h3>
            <ul>
                {group.entries.map(entry =>
                    editing?.id === entry.id ? (
                        <li key={entry.id} className="py-3">
                            <EntryForm
                                editing={{ kind: 'edit', entry }}
                                onDone={() => setEditing(null)}
                            />
                        </li>
                    ) : (
                        <EntryRow key={entry.id} entry={entry} onEdit={() => setEditing(entry)} />
                    )
                )}
            </ul>
        </GlassCard>
    );
};

const YourInfoContent: React.FC = () => {
    const location = useLocation();
    const entries = useHcpEntries();
    const grants = useHcpGrants('active');
    const [open, setOpen] = useState<AreaId | null>('howITalk');
    const [editing, setEditing] = useState<Editing>(() =>
        new URLSearchParams(location.search).get('add') === '1'
            ? { kind: 'add' }
            : { kind: 'closed' }
    );

    if (entries.isPending) return <HcpLoading />;
    if (entries.isError) return <HcpError onRetry={() => void entries.refetch()} />;

    const model = buildYourInfo(entries.data.entries);
    const empty = model.savedCount === 0 && model.other.length === 0;
    const startAdding = () => setEditing({ kind: 'add' });

    return (
        <div className="flex flex-col gap-6">
            <AreasMeter variant="card" filled={model.filledCount} />
            <SuggestionsInbox suggestions={model.suggestions} areas={model.areas} />
            {editing.kind !== 'closed' ? (
                <EntryForm
                    editing={editing}
                    onDone={() => setEditing({ kind: 'closed' })}
                    topics={AREA_IDS.map(id => ({
                        value: AREA_CATEGORY[id],
                        label: areaTitle(id),
                    }))}
                    duplicateHint={(category, text) => {
                        const area = model.areas.find(view => view.category === category);
                        return area &&
                            isDuplicateText(area.entries, targetForNewEntry(category, text))
                            ? m['myInfo.duplicate']({ area: areaTitle(area.id) })
                            : undefined;
                    }}
                />
            ) : empty ? (
                <GlassCard className="p-6 flex flex-col gap-3">
                    <h2 className="text-[15px] font-semibold leading-normal text-grayscale-900">
                        {m['hcp.info.emptyTitle']()}
                    </h2>
                    <p className="text-sm leading-normal text-grayscale-700">
                        {m['hcp.info.emptyBody']()}
                    </p>
                    <button
                        type="button"
                        onClick={startAdding}
                        className="w-full py-3 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium"
                    >
                        {m['hcp.info.add']()}
                    </button>
                </GlassCard>
            ) : (
                <button
                    type="button"
                    onClick={startAdding}
                    className="w-full py-3 rounded-[20px] bg-grayscale-900 text-white text-sm font-medium"
                >
                    {m['hcp.info.add']()}
                </button>
            )}
            <div className="flex flex-col gap-3">
                {model.areas.map(area => (
                    <AreaAccordionItem
                        key={area.id}
                        area={area}
                        open={open === area.id}
                        onToggle={() => setOpen(current => (current === area.id ? null : area.id))}
                        seenBy={grants.data ? appsThatSeeArea(grants.data, area) : undefined}
                        truncated={entries.data.truncated}
                    />
                ))}
                {model.other.map(group => (
                    <OtherGroupCard key={group.category} group={group} />
                ))}
            </div>
            {entries.data.truncated && (
                <p className="text-xs text-grayscale-600 text-center">
                    {m['hcp.info.truncated']()}
                </p>
            )}
        </div>
    );
};

/** LC-2462 Your info: the eight areas, the meter and the suggestions inbox. */
const YourInfoPage: React.FC = () => (
    <AppPage>
        <AppContent fullscreen>
            <div className="ds-content-bg relative min-h-full w-full font-poppins">
                <div aria-hidden className="ds-aurora">
                    <span className="ds-aurora__blob ds-aurora__blob--emerald" />
                    <span className="ds-aurora__blob ds-aurora__blob--sky" />
                    <span className="ds-aurora__blob ds-aurora__blob--violet" />
                </div>
                <div className="relative z-10 mx-auto w-full max-w-[560px] px-5 pt-[max(24px,calc(var(--ion-safe-area-top,0px)+12px))] desktop:pt-10 pb-14">
                    <HcpHeader
                        title={m['hcp.access.title']()}
                        subtitle={m['hcp.subtitle']()}
                        backLabel={m['settings.privacyTitle']()}
                    />
                    <HcpProfileGate>
                        <YourInfoContent />
                    </HcpProfileGate>
                </div>
            </div>
        </AppContent>
    </AppPage>
);

export default YourInfoPage;
