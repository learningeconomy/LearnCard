import type { ConsentFlowContract, ConsentFlowTerms } from '@learncard/types';
import type { HcpEvent, HcpGrant } from 'learn-card-base/hcp/useHcp';
import {
    GRANT_DURATION_MS,
    GRANT_DURATIONS,
    grantDurationsUpTo,
    type GrantDuration,
} from 'learn-card-base/hcp/grantDuration';

import * as m from '../../../paraglide/messages.js';
import {
    chosenHcpCategories,
    contractHcpAccess,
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
    /** The contract lets the app read this area, so the person can turn it on. */
    requested: boolean;
    /**
     * The contract only lets the app suggest additions here, never read it. Such an area is
     * never on under What it can see; its choice stays as it is in the terms.
     */
    suggestOnly: boolean;
    /** The app may also suggest additions here: turning it off stops those too. */
    alsoSuggests: boolean;
    on: boolean;
};

/**
 * One row per area for What it can see. Only reading counts: the terms hold one choice per
 * category (`terms.hcp.categories`) and the grant gives the contract's actions for it, so
 * read and suggest can't be chosen apart. A write-only area shows off and can't be turned on
 * here, and a read-and-suggest area says that turning it off stops both.
 */
export const areaRows = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContract | undefined
): AreaRow[] => {
    const access = contractHcpAccess(contract);
    const readable = new Set(access.read);
    const suggestable = new Set(access.suggest);
    const chosen = new Set(chosenHcpCategories(terms, contract));
    return APP_AREAS.map(area => {
        const reads = readable.has(area.category);
        const suggests = suggestable.has(area.category);
        return {
            id: area.id,
            category: area.category,
            private: area.private,
            requested: reads,
            suggestOnly: !reads && suggests,
            alsoSuggests: reads && suggests,
            on: reads && chosen.has(area.category),
        };
    });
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

/**
 * When the app's HCP access under this contract ends, from the person's active grants:
 * null when it lasts until they stop sharing, undefined when no grant comes from this
 * contract. With a grant per agent, access lasts until the last one ends.
 */
export const hcpAccessEndsAt = (
    grants: readonly Pick<HcpGrant, 'source' | 'expiresAt'>[] | undefined,
    contractUri: string
): string | null | undefined => {
    const ends = (grants ?? [])
        .filter(
            grant => grant.source.type === 'consentflow' && grant.source.contractUri === contractUri
        )
        .map(grant => grant.expiresAt);
    let last: string | undefined;
    for (const end of ends) {
        if (end === null) return null;
        if (last === undefined || Date.parse(end) > Date.parse(last)) last = end;
    }
    return last;
};

/**
 * A grant stored before the brain kept the pick (LC-2462) has none: guess it from the span
 * between its issue and its end, as the nearest length on offer. A re-issue keeps its
 * predecessor's end, so its span can read short. Only for those legacy grants.
 */
const inferredDuration = (
    grant: Pick<HcpGrant, 'issuedAt' | 'expiresAt'>,
    options: readonly GrantDuration[]
): GrantDuration => {
    if (grant.expiresAt === null) return 'ongoing';
    const span = Date.parse(grant.expiresAt) - Date.parse(grant.issuedAt);
    const timed = options.filter(option => GRANT_DURATION_MS[option] !== null);
    if (timed.length === 0) return options[0]!;
    const off = (option: GrantDuration) => Math.abs(GRANT_DURATION_MS[option]! - span);
    return timed.reduce((best, option) => (off(option) < off(best) ? option : best));
};

/**
 * Which pick an app's live grants under a contract hold, for the time limit picker: each
 * grant's stored pick (inferred for a legacy grant without one), the longest of them, as
 * `hcpAccessEndsAt` takes the last end. Never longer than the contract offers now.
 */
export const heldGrantDuration = (
    grants: readonly Pick<HcpGrant, 'issuedAt' | 'expiresAt' | 'duration'>[],
    max: GrantDuration
): GrantDuration => {
    const options = grantDurationsUpTo(max);
    const longest = Math.max(
        ...grants.map(grant =>
            GRANT_DURATIONS.indexOf(grant.duration ?? inferredDuration(grant, options))
        )
    );
    return options[Math.min(longest, options.length - 1)]!;
};

export const untilText = (expiresAt: string | null | undefined): string =>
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

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Applies what an editor changed (`edited` against the `initial` it opened with) to
 * `latest`, leaving everything it didn't touch as `latest` has it. A changed list or
 * value is taken whole from `edited`.
 */
export const applyEdits = <T>(latest: T, initial: T, edited: T): T => {
    if (sameValue(initial, edited)) return latest;
    if (!isPlainObject(initial) || !isPlainObject(edited) || !isPlainObject(latest)) return edited;
    const next: Record<string, unknown> = { ...latest };
    for (const key of new Set([...Object.keys(initial), ...Object.keys(edited)])) {
        if (sameValue(initial[key], edited[key])) continue;
        if (edited[key] === undefined) delete next[key];
        else next[key] = applyEdits(latest[key], initial[key], edited[key]);
    }
    return next as T;
};

/** The audit events for this app: those under a grant issued from its contract. */
export const appAuditEvents = (
    events: readonly HcpEvent[],
    grants: readonly Pick<HcpGrant, 'grantId' | 'source'>[],
    contractUri: string
): HcpEvent[] => {
    const ids = new Set(
        grants
            .filter(
                grant =>
                    grant.source.type === 'consentflow' && grant.source.contractUri === contractUri
            )
            .map(grant => grant.grantId)
    );
    return events.filter(event => event.grantId !== null && ids.has(event.grantId));
};
