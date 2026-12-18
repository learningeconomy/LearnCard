/**
 * The only place HCP v1 reaches into brain internals (besides the Neo4j adapter's
 * `@instance` and the router's tRPC builders). Keep it small: if v1 needs more
 * from the brain, it is named here.
 */
import { GetPublicKeyCommand, KMSClient, SignCommand } from '@aws-sdk/client-kms';
import type { VC } from '@learncard/types';

import { environment } from '@environment';
import { neogma } from '@instance';
import { createConsentFlowContract } from '@accesslayer/consentflowcontract/create';
import {
    getContractDetailsById,
    getContractDetailsByUri,
    getContractTermsByUri,
} from '@accesslayer/consentflowcontract/relationships/read';
import { getDidWeb, isEncrypted } from '@learncard/helpers';
import { getEmptyLearnCard, getServerDidWebDID } from '@helpers/learnCard.helpers';
import { constructUri, getIdFromUri, getUriParts } from '@helpers/uri.helpers';

import {
    HeldSearchIncomplete,
    type CredentialHolder,
    type CredentialSources,
    type HeldNetworkCredential,
} from './credentials/service';
import type { HcpContracts } from './service/deps';
import {
    hcpMaxTokenLifetimeSeconds,
    type OAuthClientContract,
    type OAuthConsentConfig,
} from './service/oauth-consent';
import {
    isProductionTenant,
    parseHcpOAuthTenants,
    type HcpOAuthTenant,
} from './service/oauth-tenants';
import {
    assertSignerAllowed,
    createKmsSigner,
    localSignerFromSecret,
    type HcpTokenSigner,
} from './service/signer';

/** The HCP Provider identifier: this brain instance's did:web. */
export const providerId = (): string => getServerDidWebDID();

/**
 * ConsentFlow stores "no expiry" as a blank string as well as no value (the app's
 * Privacy & data edit sends `expiresAt: ''`), and treats both as open-ended
 * (isConsentExpiryActive). HCP reads them the same way.
 */
const expiryOrNull = (expiresAt: string | null | undefined): string | null =>
    expiresAt?.trim() ? expiresAt : null;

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
            expiresAt: expiryOrNull(contract.expiresAt),
            hcp: contract.contract.hcp ?? null,
        };
    },
    terms: async termsUri => {
        const isTerms = (() => {
            try {
                return getUriParts(termsUri).type === 'terms';
            } catch {
                return false;
            }
        })();
        if (!isTerms) return null;
        const details = await getContractTermsByUri(termsUri);
        if (!details) return null;
        return {
            uri: termsUri,
            consenterDid: details.consenter.did,
            contractId: details.contract.id,
            status: details.terms.status,
            expiresAt: expiryOrNull(details.terms.expiresAt),
            hcpCategories: details.terms.terms.hcp?.categories ?? null,
        };
    },
};

const isDeadlock = (error: unknown): boolean =>
    [error, (error as { cause?: unknown } | undefined)?.cause].some(
        candidate =>
            (candidate as { code?: string } | undefined)?.code ===
            'Neo.TransientError.Transaction.DeadlockDetected'
    );

/**
 * LC-2461: the schema the OAuth client's contract creation relies on. `Profile` has no
 * uniqueness constraint on `profileId`, so two concurrent MERGEs of the same new owner can
 * each create one. A MERGE on this lock label is atomic only with its uniqueness
 * constraint, so no read or write of an OAuth client's contract runs before it exists.
 */
export const HCP_OAUTH_SCHEMA_QUERIES = [
    'CREATE CONSTRAINT hcp_oauth_client_lock_unique IF NOT EXISTS FOR (l:HcpOAuthClientLock) REQUIRE (l.key) IS UNIQUE',
] as const;

const SCHEMA_ATTEMPTS = 5;

let oauthSchemaReady: Promise<void> | undefined;

/**
 * Creates the OAuth client schema, once per process. The Docker entry runs it after the
 * brain's other schema and its migration, before serving, so a failure stops startup; a
 * Lambda, which has no boot step, creates it on the first sign-in. It rejects if a
 * statement fails and doesn't keep the failure: the next call tries again. A deadlock or
 * other transient error retries the statement, and a peer that created the same rule
 * first counts as done.
 */
export const ensureHcpOAuthSchema = (): Promise<void> => {
    oauthSchemaReady ??= (async (): Promise<void> => {
        const session = neogma.driver.session();
        try {
            for (const query of HCP_OAUTH_SCHEMA_QUERIES) {
                for (let attempt = 1; ; attempt++) {
                    try {
                        await session.executeWrite(tx => tx.run(query));
                        break;
                    } catch (error) {
                        const { code, retriable } = (error ?? {}) as {
                            code?: string;
                            retriable?: boolean;
                        };
                        if (code === 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists')
                            break;
                        const transient =
                            retriable === true ||
                            code === 'Neo.TransientError.Transaction.DeadlockDetected';
                        if (!transient || attempt === SCHEMA_ATTEMPTS) throw error;
                        await new Promise(resolve => setTimeout(resolve, 100 * attempt));
                    }
                }
            }
        } finally {
            await session.close();
        }
    })().catch((error: unknown) => {
        oauthSchemaReady = undefined;
        throw error;
    });
    return oauthSchemaReady;
};

/**
 * LC-2461: the OAuth client's ConsentFlow contract, created on first use. Its owner is a
 * private service profile standing for the client (never searchable or connectable),
 * created with it. Concurrent first sign-ins are serialized on one HcpOAuthClientLock node
 * per client, whose uniqueness constraint ensureHcpOAuthSchema creates. The contract id
 * is fixed, so concurrent first sign-ins create it once: the loser finds it already there.
 */
export const ensureOAuthClientContract = async (
    spec: OAuthClientContract,
    domain: string
): Promise<string> => {
    // Before the lookup too: nothing reads or writes a client's contract without the schema.
    await ensureHcpOAuthSchema();
    const uri = constructUri('contract', spec.contractId, domain);
    if (await getContractDetailsById(spec.contractId)) return uri;
    const { profileId, displayName } = spec.owner;
    const did = spec.hcp.agents[0];
    const owner = await neogma.queryRunner.run(
        `MERGE (lock:HcpOAuthClientLock {key: $profileId})
        SET lock.locks = coalesce(lock.locks, 0) + 1
        WITH lock
        MERGE (owner:Profile {profileId: $profileId})
        ON CREATE SET owner.did = $did, owner.displayName = $displayName,
            owner.displayNameLower = toLower($displayName), owner.shortBio = '', owner.bio = '',
            owner.isServiceProfile = true, owner.profileVisibility = 'private',
            owner.allowConnectionRequests = 'invite_only'
        RETURN owner.did AS did`,
        // The client's keyless HCP DID: nobody can sign as it, so nobody can sign in as
        // this profile.
        { profileId, displayName, did }
    );
    // The profile id is reserved (PublicProfileIdValidator); this also refuses any
    // profile that got it some other way, so no person ever owns a client's contract.
    if (owner.records[0]?.get('did') !== did) {
        throw new Error(`Profile ${profileId} does not stand for ${did}`);
    }
    // Concurrent first sign-ins all reach here: the owner's lock (see createConsentFlowContract)
    // lets one create the contract and the rest find it, but Neo4j may pick one as a
    // deadlock victim first. That is transient, so try again; a loser that finds the
    // contract already made is done.
    for (let attempt = 1; ; attempt++) {
        try {
            await createConsentFlowContract({
                id: spec.contractId,
                ownerProfileId: profileId,
                name: spec.name,
                description: spec.description,
                reasonForAccessing: spec.description,
                contract: {
                    read: { credentials: { categories: {} }, personal: {} },
                    write: { credentials: { categories: {} }, personal: {} },
                    hcp: spec.hcp,
                },
            });
            return uri;
        } catch (error) {
            if (await getContractDetailsById(spec.contractId)) return uri;
            if (!isDeadlock(error) || attempt === 5) throw error;
            await new Promise(resolve => setTimeout(resolve, 50 * attempt));
        }
    }
};

/** The `auth.<tenant>` AS records this deployment serves (HCP_OAUTH_TENANTS). */
export const oauthTenants = (): HcpOAuthTenant[] =>
    parseHcpOAuthTenants(environment.HCP_OAUTH_TENANTS, { nodeEnv: environment.NODE_ENV });

let cachedSigner: { key: string; signer: HcpTokenSigner } | null = null;

/**
 * The one ES384 signer for HCP OAuth (access tokens, request tickets, consent
 * assertions). HCP_OAUTH_KMS_KEY_ID selects KMS. Without it, HCP_OAUTH_TOKEN_SECRET
 * derives a local dev key, which assertSignerAllowed refuses when NODE_ENV is production
 * or any public tenant is configured: production never falls back to a local key.
 * Null when neither is set.
 */
export const oauthSigner = (): HcpTokenSigner | null => {
    const kmsKeyId = environment.HCP_OAUTH_KMS_KEY_ID?.trim();
    const secret = environment.HCP_OAUTH_TOKEN_SECRET;
    const cacheKey = kmsKeyId ? `kms:${kmsKeyId}` : secret ? 'local' : '';
    if (!cacheKey) return null;
    if (cachedSigner?.key === cacheKey) return cachedSigner.signer;
    const signer = kmsKeyId
        ? createKmsSigner({
              keyId: kmsKeyId,
              client: new KMSClient({}),
              commands: { GetPublicKeyCommand, SignCommand },
              // Production uses the default access-token lifetime; an AS built with a
              // longer one refuses this signer at startup (createHcpOAuthApp).
              maxTokenLifetimeSeconds: hcpMaxTokenLifetimeSeconds(),
          })
        : localSignerFromSecret(secret!);
    assertSignerAllowed(signer, {
        nodeEnv: environment.NODE_ENV,
        productionTenants: oauthTenants().some(isProductionTenant),
    });
    cachedSigner = { key: cacheKey, signer };
    return signer;
};

/**
 * What hcp.v1.oauth.approve needs: the signer and every AS issuer this brain approves
 * sign-ins for (each tenant, plus HCP_OAUTH_ISSUER_URL for a local AS). Null when OAuth
 * consent is off (no signer or no issuer).
 */
export const oauthConsentConfig = (): OAuthConsentConfig | null => {
    const issuers = [
        ...oauthTenants().map(tenant => tenant.issuer),
        ...(environment.HCP_OAUTH_ISSUER_URL?.trim()
            ? [environment.HCP_OAUTH_ISSUER_URL.trim().replace(/\/$/, '')]
            : []),
    ];
    if (issuers.length === 0) return null;
    const signer = oauthSigner();
    if (!signer) return null;
    return { signer, issuers };
};

/** A profile's LearnCard did:web on this brain, which LearnCard boosts name as subject. */
export const profileDidWeb = (domain: string, profileId: string): string =>
    getDidWeb(domain, profileId);

/** Credentials read per page of a held-credential search. */
const HELD_SEARCH_PAGE = 2000;
/** Pages one search may read; past that it reports itself incomplete rather than guess. */
const HELD_SEARCH_MAX_PAGES = 25;

/**
 * Pages through the network credentials a profile holds (received, or sent to it and
 * still pending), keyset-ordered by id, so a match past the first page is still found.
 * Throws `HeldSearchIncomplete` when there are more than `maxPages` pages: an
 * incomplete search must never read as "not held".
 */
export const searchHeldReadable = async (
    { profileId, domain }: CredentialHolder,
    hint: string | undefined,
    { pageSize = HELD_SEARCH_PAGE, maxPages = HELD_SEARCH_MAX_PAGES } = {}
): Promise<HeldNetworkCredential[]> => {
    const held: HeldNetworkCredential[] = [];
    let after: string | null = null;
    for (let page = 0; ; page++) {
        if (page >= maxPages) throw new HeldSearchIncomplete();
        const result = await neogma.queryRunner.run(
            `MATCH (credential:Credential)
             WHERE ($hint IS NULL OR credential.credential CONTAINS $hint)
               AND ($after IS NULL OR credential.id > $after)
               AND (
                 EXISTS { (credential)-[:CREDENTIAL_RECEIVED]->(:Profile { profileId: $profileId }) }
                 OR EXISTS {
                     (sender)-[:CREDENTIAL_SENT { to: $profileId }]->(credential)
                     WHERE sender:Profile OR sender:AppStoreListing
                 }
               )
             WITH DISTINCT credential
             ORDER BY credential.id
             RETURN credential.id AS id, credential.credential AS stored
             LIMIT toInteger($limit)`,
            { profileId, hint: hint ?? null, after, limit: pageSize }
        );
        for (const record of result.records) {
            const credential = readable(record.get('stored'));
            if (credential)
                held.push({
                    uri: constructUri('credential', String(record.get('id')), domain),
                    credential,
                });
        }
        if (result.records.length < pageSize) return held;
        after = String(result.records[result.records.length - 1]!.get('id'));
    }
};

const readable = (stored: unknown): Record<string, unknown> | null => {
    if (typeof stored !== 'string') return null;
    try {
        const parsed: unknown = JSON.parse(stored);
        return parsed &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            !isEncrypted(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    }
};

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
    // Loaded on first use: that module builds the Neo4j models, and main's OAuth schema
    // test (oauth-schema.test.ts) imports this file with `@instance` mocked.
    lifecycle: async (profileId, uris) => {
        const { getLifecycleStatusesForCredentialUris } =
            await import('@accesslayer/credential/read');
        return getLifecycleStatusesForCredentialUris(profileId, uris);
    },
    heldReadable: (holder, hint) => searchHeldReadable(holder, hint),
    heldAt: async ({ profileId, domain }, uri) => {
        let id: string;
        try {
            id = getIdFromUri(uri);
        } catch {
            return null;
        }
        const result = await neogma.queryRunner.run(
            `MATCH (credential:Credential { id: $id })
             WHERE EXISTS { (credential)-[:CREDENTIAL_RECEIVED]->(:Profile { profileId: $profileId }) }
                OR EXISTS { ()-[:CREDENTIAL_SENT { to: $profileId }]->(credential) }
             RETURN credential.credential AS stored`,
            { id, profileId }
        );
        const record = result.records[0];
        if (!record) return null;
        return {
            uri: constructUri('credential', id, domain),
            credential: readable(record.get('stored')),
        };
    },
};
