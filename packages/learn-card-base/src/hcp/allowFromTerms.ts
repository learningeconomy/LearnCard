/**
 * The HCP grants a person's ConsentFlow terms call for (LC-2421). The terms are the
 * source of truth: the brain issues each grant from the categories in `terms.hcp`, so
 * this only names the contract and the terms. Safe to repeat: a new grant replaces the
 * agent's earlier one under the same contract.
 */
import type { LCNClient } from '@learncard/network-brain-client';
import type { PaginatedConsentFlowTerms } from '@learncard/types';

import type { BespokeLearnCard } from '../types/learn-card';
import type { GrantDuration } from './grantDuration';

type HcpClient = LCNClient['hcp']['v1'];
type TermsRecord = PaginatedConsentFlowTerms['records'][number];

/** The person's live terms for a contract, or undefined when they have none. */
export const findLiveTerms = async (
    wallet: BespokeLearnCard,
    contractUri: string
): Promise<TermsRecord | undefined> => {
    let page = await wallet.invoke.getConsentedContracts();
    for (;;) {
        const found = page.records.find(
            record => record.contract.uri === contractUri && record.status === 'live'
        );
        if (found || !page.hasMore) return found;
        page = await wallet.invoke.getConsentedContracts({ cursor: page.cursor });
    }
};

export type AllowFromTermsResult = { granted: number };

/**
 * Issues an HCP grant to each agent the contract names (or only `client`, when a link
 * picked one) from the person's live terms. Nothing is granted when the terms chose no
 * HCP categories. An agent the contract does not name is an error.
 *
 * `existingOnly` re-issues only for agents that already hold an active grant under this
 * contract, so editing terms later never reaches an agent the person did not connect.
 *
 * `duration` (LC-2462) is how long the person picked; the brain refuses one longer than the
 * contract offers. Without it, a re-issue (as with existingOnly) keeps the expiry of the grant
 * it replaces, so editing terms never lengthens access; a first grant gets the contract's
 * default.
 *
 * `replaces` (LC-2462 review) is the id of the grant a duration pick for `client` replaces.
 * The brain issues the pick only while that grant is still the app's live one, so a grant
 * stopped meanwhile is not brought back.
 */
export const allowHcpFromTerms = async (
    wallet: BespokeLearnCard,
    {
        contractUri,
        client,
        existingOnly = false,
        duration,
        replaces,
    }: {
        contractUri: string;
        client?: string | null;
        existingOnly?: boolean;
        duration?: GrantDuration;
        replaces?: string;
    }
): Promise<AllowFromTermsResult> => {
    if (replaces && !client) throw new Error('A grant to replace needs the app it was given to');
    const terms = await findLiveTerms(wallet, contractUri);
    if (!terms) throw new Error('No live ConsentFlow terms for this contract');
    // Terms with no `hcp` say nothing about HCP, so the contract's own access stands.
    if (terms.terms.hcp && terms.terms.hcp.categories.length === 0) return { granted: 0 };

    const hcp: HcpClient = await wallet.invoke.getHcpClient();
    const offer = await hcp.grants.offer.query({ contractUri });
    if (client && !offer.agents.includes(client)) {
        throw new Error('This contract does not name that app');
    }
    let agents = client ? [client] : offer.agents;
    if (existingOnly) {
        const holders = new Set(
            (await hcp.grants.list.query({ status: 'active' }))
                .filter(
                    grant =>
                        grant.source.type === 'consentflow' &&
                        grant.source.contractUri === contractUri
                )
                .map(grant => grant.client.id)
        );
        agents = agents.filter(agent => holders.has(agent));
    }
    for (const agent of agents) {
        await hcp.grants.create.mutate({
            client: { id: agent },
            source: {
                type: 'consentflow',
                contractUri,
                contractVersion: offer.version,
                termsUri: terms.uri,
            },
            ...(duration ? { duration } : {}),
            ...(existingOnly ? { reissue: true } : {}),
            ...(replaces ? { replaces } : {}),
        });
    }
    return { granted: agents.length };
};

/**
 * LC-2461: the `categories` that the app connected under this contract cannot use because
 * its live grant does not cover them. An OAuth app keeps the grant from its sign-in, so
 * a category turned on later works only if the app asked for it then. Empty when no app is
 * connected: the next sign-in is issued from the terms as they stand.
 */
export const categoriesTheAppCannotUse = async (
    wallet: BespokeLearnCard,
    { contractUri, categories }: { contractUri: string; categories: readonly string[] }
): Promise<string[]> => {
    const hcp: HcpClient = await wallet.invoke.getHcpClient();
    const grants = (await hcp.grants.list.query({ status: 'active' })).filter(
        grant => grant.source.type === 'consentflow' && grant.source.contractUri === contractUri
    );
    if (grants.length === 0) return [];
    const covered = new Set(grants.flatMap(grant => grant.access.flatMap(d => d.categories)));
    return categories.filter(category => !covered.has(category));
};

/**
 * LC-2462: how long an OAuth app's sign-in grant lasts, from now. The brain changes the
 * grant in place, so the app's tokens keep working without a new sign-in; it refuses a
 * length the contract does not offer, or a grant that is not an OAuth sign-in's (those
 * change through allowHcpFromTerms with `duration`).
 */
export const setHcpGrantDuration = async (
    wallet: BespokeLearnCard,
    { grantId, duration }: { grantId: string; duration: GrantDuration }
): Promise<void> => {
    const hcp: HcpClient = await wallet.invoke.getHcpClient();
    await hcp.grants.setDuration.mutate({ grantId, duration });
};
