import type { ConsentFlowContract, ConsentFlowTerms } from '@learncard/types';

import * as m from '../../../paraglide/messages.js';
import {
    chosenHcpCategories,
    contractHcpAccess,
    contractHcpCategories,
    toggleHcpCategory,
} from '../../consentFlow/hcpTerms';
import type { WriteMode } from '../../consentFlow/ConsentFlowWriteSharingItem';
import { formatWhen } from '../../hcp/HcpStates';

/**
 * The eight "Your info" areas in display order, and the HCP category each one is.
 * Shopping (purchase_history_preferences) has no area and stays out of the UI (Taylor,
 * Dec 14, 2026). A choice of it already in the terms is kept, just not shown.
 */
export const APP_AREAS = [
    { id: 'howITalk', category: 'general_preferences', private: false },
    { id: 'goalsLimits', category: 'goals_and_constraints', private: false },
    { id: 'howILearn', category: 'education_learner_profile', private: false },
    { id: 'myWork', category: 'work_context', private: false },
    { id: 'whatICareAbout', category: 'values_and_ethics', private: false },
    { id: 'mySchedule', category: 'coordination_context', private: false },
    { id: 'whereIAm', category: 'location_context', private: false },
    { id: 'accessWellbeing', category: 'health_context', private: true },
] as const;

export type AppAreaId = (typeof APP_AREAS)[number]['id'];

export type AreaRow = {
    id: AppAreaId;
    category: string;
    private: boolean;
    /** The contract asks for this area, so the person can turn it on. */
    requested: boolean;
    on: boolean;
};

export const areaRows = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): AreaRow[] => {
    const requested = new Set(contractHcpCategories(contract));
    const chosen = new Set(chosenHcpCategories(terms, contract));
    return APP_AREAS.map(area => ({
        id: area.id,
        category: area.category,
        private: area.private,
        requested: requested.has(area.category),
        on: chosen.has(area.category),
    }));
};

/** The terms with one area switched on or off. Areas the contract never asked for can't be. */
export const withArea = (
    terms: ConsentFlowTerms,
    contract: ConsentFlowContract,
    row: Pick<AreaRow, 'category' | 'requested'>,
    on: boolean
): ConsentFlowTerms =>
    row.requested ? toggleHcpCategory(terms, contract, row.category, on) : terms;

/**
 * How the app can add to Your info. HCP writes from a contract only ever land as
 * suggestions, and the contract (not the terms) decides whether it may suggest, so this
 * is shown, not chosen.
 */
export const yourInfoWriteMode = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): 'off' | 'suggest' => {
    const chosen = new Set(chosenHcpCategories(terms, contract));
    return contractHcpAccess(contract).suggest.some(category => chosen.has(category))
        ? 'suggest'
        : 'off';
};

export type CredentialWriteRow = {
    category: string;
    required: boolean;
    mode: WriteMode;
    options: WriteMode[];
};

/**
 * One row per credential category the contract may write. "Add directly" stays hidden
 * (Taylor, Dec 14, 2026) unless the terms already add directly, so the control never
 * misstates what applies.
 */
export const credentialWriteRows = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): CredentialWriteRow[] =>
    Object.entries(contract?.write?.credentials?.categories ?? {}).map(([category, spec]) => {
        const on = Boolean(terms?.write?.credentials?.categories?.[category]);
        const directAllowed = spec.canWrite !== false;
        const canWrite = terms?.write?.credentials?.canWrite?.[category];
        const mode: WriteMode = !on
            ? 'off'
            : directAllowed && canWrite !== false
              ? 'direct'
              : 'suggest';
        const options: WriteMode[] = [
            ...(spec.required ? [] : (['off'] as const)),
            'suggest',
            ...(mode === 'direct' ? (['direct'] as const) : []),
        ];
        return { category, required: spec.required, mode, options };
    });

export const withWriteMode = (
    terms: ConsentFlowTerms,
    category: string,
    mode: WriteMode
): ConsentFlowTerms => ({
    ...terms,
    write: {
        ...terms.write,
        credentials: {
            ...terms.write.credentials,
            categories: { ...terms.write.credentials.categories, [category]: mode !== 'off' },
            canWrite: {
                ...(terms.write.credentials.canWrite ?? {}),
                [category]: mode === 'direct',
            },
        },
    },
});

/** Read categories that this change switched to live sync, so their URIs get filled in. */
export const newlyLiveSynced = (before: ConsentFlowTerms, after: ConsentFlowTerms): string[] =>
    Object.entries(after.read?.credentials?.categories ?? {})
        .filter(
            ([category, term]) =>
                term.sharing &&
                term.shareAll &&
                !before.read?.credentials?.categories?.[category]?.shareAll
        )
        .map(([category]) => category);

export const writeModeLabel = (mode: WriteMode): string => {
    switch (mode) {
        case 'off':
            return m['consentFlow.writeOff']();
        case 'suggest':
            return m['consentFlow.suggestOnly']();
        case 'direct':
            return m['consentFlow.addDirectly']();
        default: {
            const _exhaustive: never = mode;
            return _exhaustive;
        }
    }
};

export const untilText = (expiresAt: string | undefined): string =>
    expiresAt ? m['hcp.apps.until']({ date: formatWhen(expiresAt) }) : m['hcp.apps.untilStopped']();

export const areaTitle = (area: AppAreaId): string => {
    switch (area) {
        case 'howITalk':
            return m['appDetail.area.howITalk']();
        case 'goalsLimits':
            return m['appDetail.area.goalsLimits']();
        case 'howILearn':
            return m['appDetail.area.howILearn']();
        case 'myWork':
            return m['appDetail.area.myWork']();
        case 'whatICareAbout':
            return m['appDetail.area.whatICareAbout']();
        case 'mySchedule':
            return m['appDetail.area.mySchedule']();
        case 'whereIAm':
            return m['appDetail.area.whereIAm']();
        case 'accessWellbeing':
            return m['appDetail.area.accessWellbeing']();
        default: {
            const _exhaustive: never = area;
            return _exhaustive;
        }
    }
};

/** Area titles for HCP categories, in the given order. Unknown categories are skipped. */
export const areaTitlesFor = (categories: readonly string[]): string[] =>
    categories.flatMap(category => {
        const area = APP_AREAS.find(item => item.category === category);
        return area ? [areaTitle(area.id)] : [];
    });

/** Initials for an app with no logo: up to two letters from its name. */
export const appInitials = (name: string): string =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(word => word[0]?.toUpperCase() ?? '')
        .join('') || '?';
