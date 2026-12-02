/**
 * The only place HCP v1 reaches into brain internals (besides the Neo4j adapter's
 * `@instance` and the router's tRPC builders). Keep it small: if v1 needs more
 * from the brain, it is named here.
 */
import type { VC } from '@learncard/types';

import { getContractDetailsByUri } from '@accesslayer/consentflowcontract/relationships/read';
import { getLifecycleStatusesForCredentialUris } from '@accesslayer/credential/read';
import { getDidWeb } from '@helpers/did.helpers';
import { getEmptyLearnCard, getServerDidWebDID } from '@helpers/learnCard.helpers';
import { getUriParts } from '@helpers/uri.helpers';

import type { CredentialSources } from './credentials/service';
import type { HcpContracts } from './service/deps';

/** The HCP Provider identifier: this brain instance's did:web. */
export const providerId = (): string => getServerDidWebDID();

/** ConsentFlow contracts, read through the brain's contract access layer (LC-2421). */
export const contracts: HcpContracts = {
    current: async contractUri => {
        const isContract = (() => {
            try {
                return getUriParts(contractUri).type === 'contract';
            } catch {
                return false;
            }
        })();
        if (!isContract) return null;
        const details = await getContractDetailsByUri(contractUri);
        if (!details) return null;
        const { contract, contractOwner } = details;
        return {
            uri: contractUri,
            version: Number(contract.version ?? contract.currentVersion ?? 1),
            name: contract.name,
            owner: {
                profileId: contractOwner.profileId,
                displayName: contractOwner.displayName || contractOwner.profileId,
            },
            status: contract.status ?? 'active',
            expiresAt: contract.expiresAt ?? null,
            hcp: contract.contract.hcp ?? null,
        };
    },
};

/** A profile's LearnCard did:web on this brain, which LearnCard boosts name as subject. */
export const profileDidWeb = (domain: string, profileId: string): string =>
    getDidWeb(domain, profileId);

/**
 * Credential checks for LC-2419. Proof only: lifecycle comes from the status the
 * revoke and suspend routes store, which also covers suspension.
 */
export const credentialSources: CredentialSources = {
    verify: async credential => {
        try {
            const learnCard = await getEmptyLearnCard();
            const result = await learnCard.invoke.verifyCredential(credential as VC, {
                checks: ['proof'],
            });
            return result.errors.length === 0 && result.checks.includes('proof');
        } catch {
            return false;
        }
    },
    lifecycle: (profileId, uris) => getLifecycleStatusesForCredentialUris(profileId, uris),
};
