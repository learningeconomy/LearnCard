import { useOpenDataSharingDrawer } from '../data-sharing/useOpenDataSharingDrawer';
import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useDeviceTypeByWidth, useFeatureConfig } from 'learn-card-base';

import * as m from '../../paraglide/messages.js';

import Search from 'learn-card-base/svgs/Search';

import MainHeader from '../../components/main-header/MainHeader';
import useHeaderScrollSync from '../../hooks/useHeaderScrollSync';
import ProfileAlertsIsland from '../../components/main-header/ProfileAlertsIsland';
import AppGrid from './AppGrid';
import AppGridTile from './AppGridTile';
import MoreAppTile from './MoreAppTile';
import {
    LEARNCARD_APP_SHORTCUTS,
    JOURNEYS_SHORTCUT,
    SCHOOL_CONNECT_SHORTCUT,
    LearnCardAppShortcut,
} from './learnCardAppShortcuts';
import useMoreApps from './useMoreApps';
import { usePathwaysEnabled } from '../pathways/hooks/usePathwaysEnabled';
import { AppContent, AppPage } from 'learn-card-base/ui/chrome';

const DEEP_LINK_PARAMS = ['connectTo', 'uri', 'embedUrl'];

// Localized display titles for the first-party LearnCard app tiles, keyed by the
// shortcut's stable `key`. Reuses each feature's existing translated label where
// one exists; only Skill Insights and Boost a Friend needed new keys. The source
// `title` in learnCardAppShortcuts stays English (a stable id used by tests).
const SHORTCUT_TITLE: Record<string, () => string> = {
    schoolConnect: m['myAppsPage.shortcuts.schoolConnect'],
    journeys: m['sidemenu.links.pathways'],
    'skill-insights': m['myAppsPage.shortcuts.skillInsights'],
    pathways: m['pathways.title'],
    'ai-sessions': m['launchpad.header.aiSessions'],
    'resume-builder': m['passport.resumeBuilder.title'],
    'skills-hub': m['aiFeatureLinks.skillsHub'],
    'data-sharing': m['dataSharing.title'],
    families: m['family.title'],
    'boost-a-friend': m['myAppsPage.shortcuts.boostAFriend'],
};

const shortcutTitle = (shortcut: LearnCardAppShortcut): string =>
    (SHORTCUT_TITLE[shortcut.key] ?? (() => shortcut.title))();

// Mobile: the header is a frosted-glass bar (white gradient + backdrop blur),
// matching the bottom nav. Desktop: the header bar is transparent so it doesn't
// chop the tops of tiles that scroll under it — the gray content shows through,
// and the profile island floats as its own white pill (see header.scss).
const MOBILE_HEADER_STYLE: React.CSSProperties = {
    background: 'linear-gradient(to bottom, rgba(255,255,255,1), rgba(255,255,255,0.8))',
    backdropFilter: 'blur(5px)',
    WebkitBackdropFilter: 'blur(5px)',
    borderBottom: '1px solid white',
};

const MyAppsLanding: React.FC = () => {
    const navigate = useNavigate();
    const openDataSharingDrawer = useOpenDataSharingDrawer();
    const { search } = useLocation();
    const { isMobile } = useDeviceTypeByWidth();
    const { apps: moreApps, isSuggested, isLoading: isLoadingMore } = useMoreApps();
    const [searchInput, setSearchInput] = useState('');
    const onHeaderScroll = useHeaderScrollSync();
    const pathwaysEnabled = usePathwaysEnabled();
    const features = useFeatureConfig();
    const schoolConnectEnabled = features.schoolConnect && features.classlinkSso;

    const shortcuts = useMemo(() => {
        const list = [...LEARNCARD_APP_SHORTCUTS];
        if (schoolConnectEnabled) list.unshift(SCHOOL_CONNECT_SHORTCUT);
        if (pathwaysEnabled) list.unshift(JOURNEYS_SHORTCUT);
        return list;
    }, [pathwaysEnabled, schoolConnectEnabled]);

    // Existing /launchpad deep-link flows (partner connect, consent, embed) are
    // handled by the browse view — hand them off, preserving the query string.
    const hasDeepLink = useMemo(
        () => DEEP_LINK_PARAMS.some(p => new URLSearchParams(search).has(p)),
        [search]
    );

    useEffect(() => {
        if (hasDeepLink) navigate(`/launchpad/browse${search}`, { replace: true });
    }, [hasDeepLink, search, navigate]);

    const helpers = useMemo(
        () => ({
            push: (path: string) => navigate(path),
            openDataSharing: openDataSharingDrawer,
        }),
        [navigate, openDataSharingDrawer]
    );

    const query = searchInput.trim().toLowerCase();
    const isSearching = query.length > 0;

    // Search only covers the More Apps section. The LearnCard shortcut tiles are
    // always on screen above the search, and their larger gradient tiles look out
    // of place mixed into the results grid.
    const matchedApps = useMemo(
        () =>
            query
                ? moreApps.filter(
                      a =>
                          a.display_name?.toLowerCase().includes(query) ||
                          a.tagline?.toLowerCase().includes(query)
                  )
                : [],
        [query, moreApps]
    );

    const resultsCount = matchedApps.length;

    const renderShortcutTile = (shortcut: LearnCardAppShortcut) => (
        <AppGridTile
            key={shortcut.key}
            tourAnchor={shortcut.key === JOURNEYS_SHORTCUT.key ? 'nav.pathways' : undefined}
            title={shortcutTitle(shortcut)}
            icon={<shortcut.Icon className="h-full w-full" />}
            gradientFrom={shortcut.gradientFrom}
            gradientTo={shortcut.gradientTo}
            onClick={shortcut.getAction(helpers)}
        />
    );

    const renderAppTile = (app: (typeof moreApps)[number]) => (
        <MoreAppTile key={app.listing_id} listing={app} isInstalled={!isSuggested} />
    );

    const renderSkeletonTile = (key: string) => (
        <div
            key={key}
            className="aspect-square w-full max-w-[100px] animate-pulse rounded-[22%] bg-grayscale-200"
        />
    );

    const hasNoMoreApps = !isLoadingMore && moreApps.length === 0;
    const moreAppsTiles =
        isLoadingMore && moreApps.length === 0
            ? Array.from({ length: 8 }).map((_, i) => renderSkeletonTile(`more-skeleton-${i}`))
            : moreApps.map(renderAppTile);

    // Don't paint the landing for a frame before the deep-link redirect lands.
    if (hasDeepLink) return null;

    return (
        <AppPage className="bg-grayscale-100">
            {/* Desktop hides the header bar entirely (the sidebar carries the LEARNCARD
                wordmark) and renders the profile/alerts island in the content row below;
                mobile keeps the frosted MainHeader bar. */}
            {isMobile && <MainHeader customClassName="" style={MOBILE_HEADER_STYLE} />}
            {/* Desktop: profile/alerts island pinned to the page's top-right corner
                (like the other pages), independent of the centered content column. */}
            {!isMobile && (
                // Pinned to the exact inset of MainHeader's native island so it
                // doesn't shift when navigating to/from pages that keep the header:
                // Ionic grid padding (5px) + col padding (5px) = 10px on each axis.
                <div className="absolute right-[10px] top-[10px] z-20">
                    <ProfileAlertsIsland />
                </div>
            )}
            <AppContent fullscreen color="grayscale-100" scrollEvents onIonScroll={onHeaderScroll}>
                <div className="flex w-full flex-col items-center gap-8 px-4 pb-10 pt-4 md:gap-12 md:pt-6">
                    <div className="flex w-full max-w-[820px] flex-col gap-3 md:flex-row md:items-center md:gap-4">
                        <div className="flex items-center justify-between gap-3 md:contents">
                            <h1 className="font-poppins text-[30px] font-normal text-[#18224E] md:order-1">
                                {m['launchpad.tabs.myApps']()}
                            </h1>
                            <button
                                type="button"
                                onClick={() => navigate('/launchpad/browse?tab=All')}
                                className="flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[20px] bg-grayscale-900 px-4 py-3 font-poppins text-[15px] font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 md:order-3 md:text-[17px]"
                            >
                                {m['myAppsPage.browseMore']()}{' '}
                                <span aria-hidden="true" className="text-[18px] leading-none">
                                    +
                                </span>
                            </button>
                        </div>
                        <div className="relative w-full md:order-2 md:max-w-[320px] md:flex-1">
                            <Search className="pointer-events-none absolute left-4 top-1/2 h-[20px] w-[20px] -translate-y-1/2 text-[#6F7590]" />
                            <input
                                value={searchInput}
                                onChange={e => setSearchInput(e.target.value)}
                                placeholder={m['myAppsPage.searchPlaceholder']()}
                                aria-label={m['myAppsPage.searchAria']()}
                                className="w-full rounded-[10px] bg-[#E2E3E9] py-2.5 pl-11 pr-4 font-notoSans text-[16px] text-[#18224E] placeholder:text-[#6F7590] focus:outline-hidden"
                            />
                        </div>
                    </div>

                    {isSearching ? (
                        <div className="w-full max-w-[820px]">
                            <p className="mb-4 font-poppins text-[15px] text-[#6F7590] md:mb-6">
                                {resultsCount === 0
                                    ? m['myAppsPage.noResultsFor']({ query: searchInput.trim() })
                                    : resultsCount === 1
                                      ? m['myAppsPage.oneResult']({ query: searchInput.trim() })
                                      : m['myAppsPage.manyResults']({
                                            count: resultsCount,
                                            query: searchInput.trim(),
                                        })}
                            </p>
                            {resultsCount > 0 && (
                                <AppGrid>{matchedApps.map(renderAppTile)}</AppGrid>
                            )}
                        </div>
                    ) : (
                        <>
                            <AppGrid heading={m['myAppsPage.learnCardApps']()}>
                                {shortcuts.map(renderShortcutTile)}
                            </AppGrid>

                            <AppGrid heading={m['myAppsPage.moreApps']()}>
                                {hasNoMoreApps ? (
                                    <p className="col-span-full py-8 text-center font-poppins text-[15px] text-[#6F7590]">
                                        {m['myAppsPage.noResults']()}
                                    </p>
                                ) : (
                                    moreAppsTiles
                                )}
                            </AppGrid>
                        </>
                    )}
                </div>
            </AppContent>
        </AppPage>
    );
};

export default MyAppsLanding;
