import { useState } from 'react';
import {
    useLocale,
    useChangeLocale,
    SUPPORTED_LANGUAGES,
    type SupportedLanguage,
} from '../../i18n';
import * as m from '../../paraglide/messages.js';
import { AppPopover } from 'learn-card-base/ui/overlays/AppPopover';
import { AppItem, AppLabel, AppList } from 'learn-card-base/ui/list';
import type { VC } from '@learncard/types';
import { unwrapBoostCredential } from 'learn-card-base/helpers/credentialHelpers';

import { CLR_TRANSCRIPT_DEMO_FIXTURES as FIXTURES } from './clrTranscriptDemo.fixtures';

import {
    normalizeClrTranscriptDisplayModel,
    inferClrLayout,
    ClrTranscriptSurface,
    type ClrTranscriptViewer,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import {
    ClrTranscriptCard,
    ClrTranscriptEmbedWidget,
    ClrTranscriptFullPage,
} from '../../components/clr-transcript';

const VIEWER_LABELS: Record<string, string> = {
    student: 'Student',
    employer: 'Employer',
    admin: 'Admin',
    registrar: 'Registrar',
};

type FixtureKey = keyof typeof FIXTURES;

const ClrTranscriptRendererDemo = () => {
    const locale = useLocale();
    const changeLocale = useChangeLocale();
    const [fixture, setFixture] = useState<FixtureKey>(() =>
        typeof window !== 'undefined' && window.__CLR_VERIFICATION_FIXTURE__
            ? 'multiIssuerVerification'
            : 'westbridge'
    );
    const [viewer, setViewer] = useState<ClrTranscriptViewer>('student');
    const [surface, setSurface] = useState<ClrTranscriptSurface>(ClrTranscriptSurface.Full);

    const [fixturePopoverOpen, setFixturePopoverOpen] = useState(false);
    const [fixturePopoverEvent, setFixturePopoverEvent] = useState<Event | undefined>(undefined);

    const [viewerPopoverOpen, setViewerPopoverOpen] = useState(false);
    const [viewerPopoverEvent, setViewerPopoverEvent] = useState<Event | undefined>(undefined);

    const credential = FIXTURES[fixture].credential as unknown as VC;
    const boost = unwrapBoostCredential(credential) as VC;
    const certifiedWrapper = boost === credential ? undefined : credential;
    const currentModel = normalizeClrTranscriptDisplayModel(boost);

    return (
        <div className="bg-grayscale-10 h-full overflow-hidden font-poppins flex flex-col pt-[var(--ion-safe-area-top,0px)] pb-[var(--ion-safe-area-bottom,0px)]">
            {/* Controls header */}
            <div className="px-4 pt-4 pb-3 space-y-v3-3 bg-white border-b border-grayscale-200 shrink-0">
                <div className="flex items-center justify-between">
                    <h1 className="text-base font-semibold text-grayscale-900">CLR Renderer</h1>
                    <span className="text-xs text-grayscale-400 font-mono">
                        {inferClrLayout(currentModel.canonical).kind}
                    </span>
                </div>

                {/* Popover dropdowns — left-aligned, auto width */}
                <div className="flex items-center gap-2">
                    {/* Fixture picker */}
                    <button
                        type="button"
                        onClick={e => {
                            setFixturePopoverEvent(e.nativeEvent);
                            setFixturePopoverOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-grayscale-200 bg-grayscale-50 text-sm font-medium text-grayscale-800"
                    >
                        {FIXTURES[fixture].label}
                        <span aria-hidden="true" className="text-grayscale-400 text-xs">
                            ▾
                        </span>
                    </button>

                    <AppPopover
                        isOpen={fixturePopoverOpen}
                        event={fixturePopoverEvent}
                        reference="event"
                        side="bottom"
                        alignment="start"
                        onDidDismiss={() => {
                            setFixturePopoverOpen(false);
                            setFixturePopoverEvent(undefined);
                        }}
                    >
                        <div className="bg-white rounded-[16px] p-1.5">
                            <AppList lines="none" className="bg-transparent">
                                {(Object.keys(FIXTURES) as FixtureKey[]).map(key => (
                                    <AppItem
                                        key={key}
                                        button
                                        detail={false}
                                        className={`rounded-[12px] [--background:transparent] [--inner-padding-end:0] [--padding-start:12px] [--padding-end:12px] ${
                                            fixture === key ? 'bg-grayscale-100' : ''
                                        }`}
                                        onClick={() => {
                                            setFixture(key);
                                            setFixturePopoverOpen(false);
                                        }}
                                    >
                                        <AppLabel className="text-sm font-medium text-grayscale-900 font-poppins py-1">
                                            {FIXTURES[key].label}
                                        </AppLabel>
                                    </AppItem>
                                ))}
                            </AppList>
                        </div>
                    </AppPopover>

                    {/* Viewer picker */}
                    <button
                        type="button"
                        onClick={e => {
                            setViewerPopoverEvent(e.nativeEvent);
                            setViewerPopoverOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-grayscale-200 bg-grayscale-50 text-sm font-medium text-grayscale-800"
                    >
                        {VIEWER_LABELS[viewer]}
                        <span className="text-grayscale-400 text-xs">▾</span>
                    </button>

                    <AppPopover
                        isOpen={viewerPopoverOpen}
                        event={viewerPopoverEvent}
                        reference="event"
                        side="bottom"
                        alignment="start"
                        onDidDismiss={() => {
                            setViewerPopoverOpen(false);
                            setViewerPopoverEvent(undefined);
                        }}
                    >
                        <div className="bg-white rounded-[16px] p-1.5">
                            <AppList lines="none" className="bg-transparent">
                                {(Object.keys(VIEWER_LABELS) as ClrTranscriptViewer[]).map(key => (
                                    <AppItem
                                        key={key}
                                        button
                                        detail={false}
                                        className={`rounded-[12px] [--background:transparent] [--inner-padding-end:0] [--padding-start:12px] [--padding-end:12px] ${
                                            viewer === key ? 'bg-grayscale-100' : ''
                                        }`}
                                        onClick={() => {
                                            setViewer(key);
                                            setViewerPopoverOpen(false);
                                        }}
                                    >
                                        <AppLabel className="text-sm font-medium text-grayscale-900 font-poppins py-1">
                                            {VIEWER_LABELS[key]}
                                        </AppLabel>
                                    </AppItem>
                                ))}
                            </AppList>
                        </div>
                    </AppPopover>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-grayscale-700">
                    {m['clrRenderer.language']()}
                    <select
                        aria-label={m['clrRenderer.language']()}
                        value={locale}
                        onChange={event => changeLocale(event.target.value as SupportedLanguage)}
                        className="rounded-xl border border-grayscale-300 bg-white px-3 py-2 text-sm text-grayscale-900 focus:ring-2 focus:ring-emerald-500"
                    >
                        {SUPPORTED_LANGUAGES.map(language => (
                            <option key={language} value={language}>
                                {language}
                            </option>
                        ))}
                    </select>
                </label>
                {/* Surface tabs */}
                <div className="bg-grayscale-100 flex rounded-full py-[2px] px-[1px]">
                    {(
                        [
                            ClrTranscriptSurface.Full,
                            ClrTranscriptSurface.Card,
                            ClrTranscriptSurface.Embed,
                        ] as const
                    ).map(s => (
                        <button
                            key={s}
                            type="button"
                            aria-pressed={surface === s}
                            onClick={() => setSurface(s)}
                            className={`flex-1 py-[12px] rounded-full text-[14px] font-semibold font-poppins text-grayscale-900 transition-colors ${
                                surface === s ? 'bg-white shadow-xs' : ''
                            }`}
                        >
                            {s.charAt(0).toUpperCase() + s.slice(1)}
                        </button>
                    ))}
                </div>
            </div>

            {/* Content */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-v3-4">
                {surface === ClrTranscriptSurface.Card && (
                    <ClrTranscriptCard
                        model={currentModel}
                        options={{ viewer, surface }}
                        boost={boost}
                        certifiedWrapper={certifiedWrapper}
                        onViewDetails={() => setSurface(ClrTranscriptSurface.Full)}
                    />
                )}
                {surface === ClrTranscriptSurface.Embed && (
                    <ClrTranscriptEmbedWidget
                        model={currentModel}
                        boost={boost}
                        certifiedWrapper={certifiedWrapper}
                        options={{ viewer, surface }}
                    />
                )}
                {surface === ClrTranscriptSurface.Full && (
                    <ClrTranscriptFullPage
                        model={currentModel}
                        boost={boost}
                        certifiedWrapper={certifiedWrapper}
                        options={{ viewer, surface }}
                        insetTop={false}
                    />
                )}
            </div>
        </div>
    );
};

export default ClrTranscriptRendererDemo;
