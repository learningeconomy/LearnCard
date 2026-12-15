/**
 * The only place HCP v1 reaches into brain internals (besides the Neo4j adapter's
 * `@instance` and the router's tRPC builders). Keep it small: if v1 needs more
 * from the brain, it is named here.
 */
import { GetPublicKeyCommand, KMSClient, SignCommand } from '@aws-sdk/client-kms';
import { environment } from '@environment';
import {
    getContractDetailsByUri,
    getContractTermsByUri,
} from '@accesslayer/consentflowcontract/relationships/read';
import { getServerDidWebDID } from '@helpers/learnCard.helpers';
import { getUriParts } from '@helpers/uri.helpers';

import type { HcpContracts } from './service/deps';
import { hcpMaxTokenLifetimeSeconds, type OAuthConsentConfig } from './service/oauth-consent';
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
            expiresAt: details.terms.expiresAt ?? null,
            hcpCategories: details.terms.terms.hcp?.categories ?? null,
        };
    },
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
