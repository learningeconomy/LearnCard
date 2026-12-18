import type { ConsentFlowContractHcp } from '@learncard/types';

import type { EntryRecord, HcpV1Store } from '../store/port';
import type { ActivitySink, WritePolicy } from './seams';

/** Everything the v1 service needs, passed in. No module-level state. */
export type HcpV1Deps = {
    store: HcpV1Store;
    /** ConsentFlow contracts with an HCP section (LC-2421). */
    contracts: HcpContracts;
    activity: ActivitySink;
    writePolicy: WritePolicy;
    /** `record.provenance.recordedByProvider` and the audit `provider.id`. */
    providerId: string;
    now: () => Date;
    newId: () => string;
    /**
     * Settles entries drawn from credentials against those credentials' lifecycle
     * before a read discloses them: one whose credential was revoked is withdrawn.
     * Returns the records with their settled status. Absent: nothing to settle.
     */
    settleSources?: SourceSettler;
};

export type SourceSettler = (
    deps: HcpV1Deps,
    subjectDid: string,
    records: EntryRecord[]
) => Promise<EntryRecord[]>;

/**
 * The authenticated caller, as the transport resolved it.
 * `did` is the DID that passed DID-auth. `subjectDid` is the DID of the LearnCard
 * profile behind it, or null when the caller has no profile (an agent).
 */
export type HcpV1Caller = { did: string; subjectDid: string | null };

export const urn = (id: string): string => `urn:uuid:${id}`;

/** A ConsentFlow contract as this brain holds it now, for its HCP section (LC-2421). */
export type HcpContract = {
    uri: string;
    /** The contract's current version. */
    version: number;
    name: string;
    owner: { profileId: string; displayName: string };
    status: 'active' | 'retired';
    expiresAt: string | null;
    hcp: ConsentFlowContractHcp | null;
};

/** ConsentFlow terms as this brain holds them now (the person's consent to a contract). */
export type HcpTerms = {
    uri: string;
    /** The DID of the profile that consented. */
    consenterDid: string;
    /** The id of the contract the terms consent to (the id in its contract URI). */
    contractId: string;
    status: string;
    expiresAt: string | null;
    /**
     * The HCP categories the person chose in these terms (`terms.hcp.categories`), or
     * null when the terms say nothing about HCP.
     */
    hcpCategories: string[] | null;
};

export interface HcpContracts {
    /** The contract's current version, or null when it does not exist. */
    current(contractUri: string): Promise<HcpContract | null>;
    /** The terms' current state, read fresh (no cache), or null when they do not exist. */
    terms(termsUri: string): Promise<HcpTerms | null>;
}
