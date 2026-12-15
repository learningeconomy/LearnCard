import type { HcpEntry, HcpGrant } from 'learn-card-base/hcp/useHcp';

import * as m from '../../../paraglide/messages.js';
import { categoryName, entryText, type RegisteredCategory } from '../hcpModel';

/**
 * LC-2462: the eight "Your info" areas, in display order. The order drives the area
 * list and the meter.
 */
export const AREA_IDS = [
    'howITalk',
    'goalsLimits',
    'howILearn',
    'myWork',
    'whatICareAbout',
    'mySchedule',
    'whereIAm',
    'accessWellbeing',
] as const;
export type AreaId = (typeof AREA_IDS)[number];

/**
 * The one place that maps areas to HCP categories. Change it here and nowhere else.
 * Taylor confirmed the mapping on Dec 14, 2026.
 */
export const AREA_CATEGORY = {
    howITalk: 'general_preferences',
    goalsLimits: 'goals_and_constraints',
    howILearn: 'education_learner_profile',
    myWork: 'work_context',
    whatICareAbout: 'values_and_ethics',
    mySchedule: 'coordination_context',
    whereIAm: 'location_context',
    accessWellbeing: 'health_context',
} as const satisfies Record<AreaId, RegisteredCategory>;

/** Private areas are off for every app until the person turns them on. */
export const isPrivateArea = (area: AreaId): boolean => area === 'accessWellbeing';

/** An area is filled once it holds this many saved entries. */
export const AREA_FILL_THRESHOLD = 2;

export const areaForCategory = (category: string): AreaId | undefined =>
    AREA_IDS.find(area => AREA_CATEGORY[area] === category);

/**
 * Registered categories Your info leaves out for now (Taylor, Dec 14, 2026): Shopping
 * has no area. Its entries stay stored; this screen just doesn't show them.
 */
export const HIDDEN_CATEGORIES: ReadonlySet<string> = new Set(['purchase_history_preferences']);

/** An entry belongs to its first category, as groupEntries does. */
const entryCategory = (entry: HcpEntry): string =>
    entry.classification.categories[0] ?? 'general_preferences';

const isSuggestion = (entry: HcpEntry): boolean => entry.record.status === 'suggested';

export type AreaView = {
    id: AreaId;
    category: RegisteredCategory;
    entries: HcpEntry[];
    filled: boolean;
};

/** Saved entries in a custom category (one with no area and not hidden). */
export type OtherGroup = { category: string; name: string; entries: HcpEntry[] };

export type Suggestion = { entry: HcpEntry; category: string; area: AreaId | undefined };

export type YourInfoModel = {
    areas: AreaView[];
    other: OtherGroup[];
    suggestions: Suggestion[];
    /** Areas with AREA_FILL_THRESHOLD or more saved entries (0-8). */
    filledCount: number;
    /** Saved entries in the eight areas. */
    savedCount: number;
    /** Areas with at least one saved entry, in area order. */
    areasWithEntries: AreaId[];
};

export const buildYourInfo = (entries: readonly HcpEntry[]): YourInfoModel => {
    const byArea = new Map<AreaId, HcpEntry[]>(AREA_IDS.map(area => [area, []]));
    const other = new Map<string, HcpEntry[]>();
    const suggestions: Suggestion[] = [];

    for (const entry of entries) {
        const category = entryCategory(entry);
        if (HIDDEN_CATEGORIES.has(category)) continue;
        const area = areaForCategory(category);
        if (isSuggestion(entry)) suggestions.push({ entry, category, area });
        else if (area) byArea.get(area)?.push(entry);
        else other.set(category, [...(other.get(category) ?? []), entry]);
    }

    const areas = AREA_IDS.map(id => {
        const saved = byArea.get(id) ?? [];
        return {
            id,
            category: AREA_CATEGORY[id],
            entries: saved,
            filled: saved.length >= AREA_FILL_THRESHOLD,
        };
    });

    return {
        areas,
        other: [...other]
            .map(([category, grouped]) => ({
                category,
                name: categoryName(category),
                entries: grouped,
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        suggestions,
        filledCount: areas.filter(area => area.filled).length,
        savedCount: areas.reduce((sum, area) => sum + area.entries.length, 0),
        areasWithEntries: areas.filter(area => area.entries.length > 0).map(area => area.id),
    };
};

/**
 * Same text in the same area is a duplicate: ignores case, extra spaces, curly vs
 * straight quotes and the ellipsis character (the approved demo's norm()).
 */
export const normalizeEntryText = (text: string): string =>
    text
        .normalize('NFC')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201c\u201d]/g, '"')
        .replace(/\u2026/g, '...')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

/** True when text matches an active saved entry in the list, skipping exceptId (the entry being edited). */
export const isDuplicateText = (
    saved: readonly HcpEntry[],
    text: string,
    exceptId?: string
): boolean => {
    const wanted = normalizeEntryText(text);
    return (
        wanted !== '' &&
        saved.some(
            entry =>
                entry.id !== exceptId &&
                // Only an active entry is a duplicate: an expired or otherwise inactive one
                // can't be shared, so the same text may be saved or accepted again.
                entry.record.status === 'active' &&
                normalizeEntryText(entryText(entry)) === wanted
        )
    );
};

/** Categories a grant lets its app read, from access details that include `read`. */
const readableCategories = (grant: HcpGrant): string[] =>
    grant.access.filter(detail => detail.actions.includes('read')).flatMap(d => d.categories);

/**
 * Names of apps that can read any of the categories, in grant order. An app sees an
 * entry when its active grant reads at least one of the entry's categories
 * (brain `disclosableCategories`), so callers pass every category involved.
 */
const appsThatReadAny = (
    grants: readonly HcpGrant[],
    categories: ReadonlySet<string>
): string[] => [
    ...new Set(
        grants
            .filter(grant => readableCategories(grant).some(category => categories.has(category)))
            .map(grant => grant.client.name)
    ),
];

/** Names of apps whose active grant can read the category, in grant order. */
export const appsThatSee = (grants: readonly HcpGrant[], category: string): string[] =>
    appsThatReadAny(grants, new Set([category]));

/**
 * Names of apps that can see an area: those that read the area's category, plus those
 * that read any entry shown in it through another of that entry's categories.
 */
export const appsThatSeeArea = (grants: readonly HcpGrant[], area: AreaView): string[] =>
    appsThatReadAny(
        grants,
        new Set([area.category, ...area.entries.flatMap(entry => entry.classification.categories)])
    );

export const areaTitle = (area: AreaId): string => {
    switch (area) {
        case 'howITalk':
            return m['myInfo.area.howITalk.title']();
        case 'goalsLimits':
            return m['myInfo.area.goalsLimits.title']();
        case 'howILearn':
            return m['myInfo.area.howILearn.title']();
        case 'myWork':
            return m['myInfo.area.myWork.title']();
        case 'whatICareAbout':
            return m['myInfo.area.whatICareAbout.title']();
        case 'mySchedule':
            return m['myInfo.area.mySchedule.title']();
        case 'whereIAm':
            return m['myInfo.area.whereIAm.title']();
        case 'accessWellbeing':
            return m['myInfo.area.accessWellbeing.title']();
        default: {
            const _exhaustive: never = area;
            return _exhaustive;
        }
    }
};

export const areaSubtitle = (area: AreaId): string => {
    switch (area) {
        case 'howITalk':
            return m['myInfo.area.howITalk.subtitle']();
        case 'goalsLimits':
            return m['myInfo.area.goalsLimits.subtitle']();
        case 'howILearn':
            return m['myInfo.area.howILearn.subtitle']();
        case 'myWork':
            return m['myInfo.area.myWork.subtitle']();
        case 'whatICareAbout':
            return m['myInfo.area.whatICareAbout.subtitle']();
        case 'mySchedule':
            return m['myInfo.area.mySchedule.subtitle']();
        case 'whereIAm':
            return m['myInfo.area.whereIAm.subtitle']();
        case 'accessWellbeing':
            return m['myInfo.area.accessWellbeing.subtitle']();
        default: {
            const _exhaustive: never = area;
            return _exhaustive;
        }
    }
};

/** Starter chips. A chip ending in "…" is a sentence for the person to finish. */
export const areaChips = (area: AreaId): [string, string, string] => {
    switch (area) {
        case 'howITalk':
            return [
                m['myInfo.chip.howITalk.1'](),
                m['myInfo.chip.howITalk.2'](),
                m['myInfo.chip.howITalk.3'](),
            ];
        case 'goalsLimits':
            return [
                m['myInfo.chip.goalsLimits.1'](),
                m['myInfo.chip.goalsLimits.2'](),
                m['myInfo.chip.goalsLimits.3'](),
            ];
        case 'howILearn':
            return [
                m['myInfo.chip.howILearn.1'](),
                m['myInfo.chip.howILearn.2'](),
                m['myInfo.chip.howILearn.3'](),
            ];
        case 'myWork':
            return [
                m['myInfo.chip.myWork.1'](),
                m['myInfo.chip.myWork.2'](),
                m['myInfo.chip.myWork.3'](),
            ];
        case 'whatICareAbout':
            return [
                m['myInfo.chip.whatICareAbout.1'](),
                m['myInfo.chip.whatICareAbout.2'](),
                m['myInfo.chip.whatICareAbout.3'](),
            ];
        case 'mySchedule':
            return [
                m['myInfo.chip.mySchedule.1'](),
                m['myInfo.chip.mySchedule.2'](),
                m['myInfo.chip.mySchedule.3'](),
            ];
        case 'whereIAm':
            return [
                m['myInfo.chip.whereIAm.1'](),
                m['myInfo.chip.whereIAm.2'](),
                m['myInfo.chip.whereIAm.3'](),
            ];
        case 'accessWellbeing':
            return [
                m['myInfo.chip.accessWellbeing.1'](),
                m['myInfo.chip.accessWellbeing.2'](),
                m['myInfo.chip.accessWellbeing.3'](),
            ];
        default: {
            const _exhaustive: never = area;
            return _exhaustive;
        }
    }
};
