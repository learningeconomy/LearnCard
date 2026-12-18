/**
 * Grants from ConsentFlow contracts (LC-2421). A contract owned by an operator's
 * LearnCard profile may carry an HCP section naming the agent DIDs allowed to act
 * under it and the access a person grants when they allow it. The grant stores that
 * access resolved, plus the contract URI and the version the person allowed (its
 * pin). Every use reads the contract's current section and narrows the pinned access
 * by it, so a narrowing (`relaxed`) version applies to existing grants at once, while
 * a widening reaches no further than the pin until the person allows the contract
 * again. These are HCP grants only: no ConsentFlow terms are created.
 */
import type { ConsentFlowContractHcp } from '@learncard/types';

import { AccessDetailSchema, orderCategories, type AccessDetail } from '../schemas';
import type { StoredGrant } from '../store/port';
import type { HcpContract, HcpTerms, HcpV1Deps } from './deps';

const HOUR_MS = 60 * 60 * 1000;

/** The contract durations, as the consent link offers them; `ongoing` is persistent. */
export const DURATION_MS: Record<ConsentFlowContractHcp['duration'], number | null> = {
    '1h': HOUR_MS,
    '4h': 4 * HOUR_MS,
    '24h': 24 * HOUR_MS,
    ongoing: null,
};

/** The contract durations, shortest first (LC-2462). */
export const CONTRACT_DURATIONS = [
    '1h',
    '4h',
    '24h',
    'ongoing',
] as const satisfies readonly ConsentFlowContractHcp['duration'][];

/** The durations a person may pick under a contract: any up to the contract's own. */
export const durationsUpTo = (
    max: ConsentFlowContractHcp['duration']
): ConsentFlowContractHcp['duration'][] =>
    CONTRACT_DURATIONS.slice(0, CONTRACT_DURATIONS.indexOf(max) + 1);

/**
 * LC-2462: how long an OAuth client's sign-in lasts when the person does not pick (the
 * design's default). Never `ongoing`: HCP Draft 3 §6.1.4 makes a persistent grant a
 * separate act, here picking "Until you stop sharing".
 */
export const OAUTH_SIGN_IN_DEFAULT_DURATION: ConsentFlowContractHcp['duration'] = '1h';

export type UsableContract = HcpContract & { hcp: ConsentFlowContractHcp };

/** The contract, if it offers HCP access now: present, active, unexpired, with a section. */
export const usableContract = (contract: HcpContract | null, now: Date): UsableContract | null => {
    if (!contract || contract.status !== 'active' || !contract.hcp) return null;
    if (contract.expiresAt !== null && Date.parse(contract.expiresAt) <= now.getTime()) return null;
    return contract as UsableContract;
};

/** Terms still in force: live and unexpired. */
export const liveTerms = (terms: HcpTerms | null, now: Date): terms is HcpTerms =>
    terms !== null &&
    terms.status === 'live' &&
    (terms.expiresAt === null || Date.parse(terms.expiresAt) > now.getTime());

/** Whether `contractUri` names the contract with this id (`...:contract:<id>`). */
export const namesContract = (contractUri: string, contractId: string): boolean =>
    contractUri.endsWith(`:${contractId}`);

/**
 * LC-2461: the id prefix the brain reserves for what it provisions for an HCP OAuth
 * client (the client's service profile and its contract). No person can take a profile id
 * with it (PublicProfileIdValidator).
 */
export const OAUTH_CLIENT_ID_PREFIX = 'hcp-oauth-';

/** Whether this contract is one the brain made for an OAuth client's sign-in. */
export const isOAuthClientContract = (contract: Pick<HcpContract, 'owner'>): boolean =>
    contract.owner.profileId.startsWith(OAUTH_CLIENT_ID_PREFIX);

/**
 * The access a contract's HCP section grants, or null when it is not valid HCP access.
 * Categories offered different actions (`categoryActions`) are one detail per action set.
 */
export const contractAccess = (hcp: ConsentFlowContractHcp): AccessDetail[] | null => {
    const byActions = new Map<string, { actions: string[]; categories: string[] }>();
    for (const category of hcp.categories) {
        const actions = [...new Set(hcp.categoryActions?.[category] ?? hcp.actions)].sort();
        const key = actions.join(' ');
        const group = byActions.get(key) ?? { actions, categories: [] };
        group.categories.push(category);
        byActions.set(key, group);
    }
    const details: AccessDetail[] = [];
    for (const { actions, categories } of byActions.values()) {
        const parsed = AccessDetailSchema.safeParse({
            actions,
            categories,
            purposes: hcp.purposes,
        });
        if (!parsed.success) return null;
        details.push(parsed.data);
    }
    return details;
};

/** The earlier of two instants; null means no bound. */
export const earlier = (a: string | null, b: string | null): string | null => {
    if (a === null) return b;
    if (b === null) return a;
    return Date.parse(a) <= Date.parse(b) ? a : b;
};

/** When the contract's current duration and expiry end a grant issued at `issuedAt`. */
export const contractLimit = (contract: UsableContract, issuedAt: string): string | null => {
    const ms = DURATION_MS[contract.hcp.duration];
    const byDuration = ms === null ? null : new Date(Date.parse(issuedAt) + ms).toISOString();
    return earlier(byDuration, contract.expiresAt);
};

/** The pinned access, never wider than `current`: each detail intersected with it. */
export const narrow = (pinned: AccessDetail[], current: AccessDetail[]): AccessDetail[] =>
    pinned.flatMap(detail =>
        current.flatMap(bound => {
            const codes = new Set(bound.purposes.map(purpose => purpose.code));
            const actions = detail.actions.filter(action => bound.actions.includes(action));
            const categories = orderCategories(
                detail.categories.filter(category => bound.categories.includes(category))
            );
            // The pinned descriptions are what the person read; keep them.
            const purposes = detail.purposes.filter(purpose => codes.has(purpose.code));
            if (!actions.length || !categories.length || !purposes.length) return [];
            return [{ ...detail, actions, categories, purposes }];
        })
    );

/**
 * The access limited to `categories`: details keep only those categories, and a detail
 * left with none is dropped. Used for the categories a person chose in their terms.
 */
export const onlyCategories = (
    access: AccessDetail[],
    categories: readonly string[]
): AccessDetail[] =>
    access.flatMap(detail => {
        const kept = detail.categories.filter(category => categories.includes(category));
        return kept.length === 0 ? [] : [{ ...detail, categories: orderCategories(kept) }];
    });

/**
 * What a grant allows now. Direct grants are as stored. A contract grant's pinned
 * access is narrowed by the contract's current HCP section; a temporary grant's
 * expiry is pulled in by a shorter duration or the contract's expiry. It has no
 * access when the contract is gone, retired, expired or without its HCP section, no
 * longer names the client, its linked terms are withdrawn, not live or expired, or
 * (persistent grants) its duration or expiry has passed. When the linked terms carry
 * an HCP choice (`terms.hcp`), the access is also limited to the categories they name,
 * so ConsentFlow terms are the source of truth. Read fresh on every use.
 */
export const effectiveGrant = async (deps: HcpV1Deps, grant: StoredGrant): Promise<StoredGrant> => {
    if (grant.source.type !== 'consentflow') return grant;
    const now = deps.now();
    let chosen: string[] | null = null;
    if (grant.source.termsUri !== undefined) {
        const terms = await deps.contracts.terms(grant.source.termsUri);
        if (!liveTerms(terms, now)) return { ...grant, access: [] };
        chosen = terms.hcpCategories;
    }
    const contract = usableContract(await deps.contracts.current(grant.source.contractUri), now);
    if (!contract || !contract.hcp.agents.includes(grant.client.id))
        return { ...grant, access: [] };

    const offered = narrow(grant.access, contractAccess(contract.hcp) ?? []);
    const access = chosen === null ? offered : onlyCategories(offered, chosen);
    const limit = contractLimit(contract, grant.issuedAt);
    if (grant.grantType === 'temporary')
        return { ...grant, access, expiresAt: earlier(grant.expiresAt, limit) };
    // Draft 3 §6.1.5: a persistent grant has no expiresAt, so a passed limit removes access.
    if (limit !== null && Date.parse(limit) <= now.getTime()) return { ...grant, access: [] };
    return { ...grant, access };
};
