/**
 * LC-2421: a ConsentFlow terms record is per contract; an HCP grant is per client. The
 * person's terms for a contract say nothing about whether one named app holds a grant.
 */
import type { HcpGrant } from 'learn-card-base/hcp/useHcp';

/**
 * The one app a `?contract=` link is for: the `client` it picked, or the contract's only
 * agent. Null when the contract names several agents and the link picked none.
 */
export const namedHcpApp = (
    client: string | null | undefined,
    agents: readonly string[] | undefined
): string | null => {
    if (!agents?.length) return null;
    if (client) return agents.includes(client) ? client : null;
    return agents.length === 1 ? agents[0]! : null;
};

/**
 * Whether `client` holds an active grant issued under this contract's ConsentFlow terms.
 * A direct grant to the same app is a different permission, so it does not count.
 */
export const hasContractGrant = (
    grants: readonly HcpGrant[] | undefined,
    contractUri: string,
    client: string
): boolean =>
    !!grants?.some(
        grant =>
            grant.status === 'active' &&
            grant.client.id === client &&
            grant.source.type === 'consentflow' &&
            grant.source.contractUri === contractUri
    );
