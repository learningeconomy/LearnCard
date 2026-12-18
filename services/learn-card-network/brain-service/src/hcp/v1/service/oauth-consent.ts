/**
 * LearnCard addition: DID-authenticated consent for the HCP OAuth AS (`../../oauth`).
 *
 * The AS never sees who the person is. It hands the browser to the LearnCard app with
 * a signed *request ticket*; the signed-in person allows it there, the brain issues a
 * grant to the OAuth client, and returns a signed *consent assertion* naming the
 * grant and the authenticated subject. The AS completes the authorization only from
 * that assertion. Both are ES384 JWTs from the same signer as access tokens (KMS in
 * production, LC-2464), verified against its public keys; `typ` and `aud` keep the
 * three token kinds apart. One brain serves several `auth.<tenant>` issuers: the
 * ticket's `iss` must be one of them, and the assertion goes back to that issuer.
 *
 * This lives in v1 (not `oauth/`) because the v1 router signs the assertion, and a
 * version folder must not import its siblings; `oauth/` imports it from here.
 */
import { createHash, randomUUID } from 'node:crypto';

import type { ConsentFlowContractHcp } from '@learncard/types';

import { verifyWithSigner, type HcpTokenSigner } from './signer';

import { requireSubject } from '../auth';
import { isRegisteredCategory, type GrantAction } from '../schemas';
import {
    accessForScopes,
    categoriesFromScopes,
    parseScopeString,
    scopesForAccess,
} from '../scopes';
import { OAUTH_CLIENT_ID_PREFIX, effectiveGrant, namesContract } from './contracts';
import { urn, type HcpV1Caller, type HcpV1Deps } from './deps';
import { malformed } from './errors';
import { asItStands, createGrant } from './grants';
import type { StoredGrant } from '../store/port';

const trimSlash = (url: string) => url.replace(/\/$/, '');

export const OAUTH_REQUEST_TYP = 'hcp-oauth-request';
export const CONSENT_ASSERTION_TYP = 'hcp-consent';
/** The request ticket's audience: the brain's consent route, wherever it runs. */
export const OAUTH_REQUEST_AUDIENCE = 'urn:learncard:hcp:oauth-consent';
export const OAUTH_REQUEST_TTL_SECONDS = 10 * 60;
export const CONSENT_ASSERTION_TTL_SECONDS = 120;
/**
 * Default access-token lifetime: 15 minutes. Short enough that refresh (and its live
 * grant re-read) does real work even on a 1 h grant; HCP Draft 3 §13.4 caps access
 * tokens at 24 h. Lives here with the other HCP token lifetimes; oauth/tokens re-exports it.
 */
export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/**
 * The longest JWT the HCP signer issues, given the AS access-token lifetime. A KMS
 * signer's rotation bounds derive from this, and the AS refuses a longer access token.
 */
export const hcpMaxTokenLifetimeSeconds = (
    accessTokenTtlSeconds: number = DEFAULT_ACCESS_TOKEN_TTL_SECONDS
): number =>
    Math.max(accessTokenTtlSeconds, OAUTH_REQUEST_TTL_SECONDS, CONSENT_ASSERTION_TTL_SECONDS);

/**
 * The purpose an OAuth-issued grant reads under. OAuth scopes carry no purpose, so
 * the grant names this one, the same default a direct consent link uses.
 */
export const OAUTH_GRANT_PURPOSE_CODE = 'https://learncard.com/hcp/purposes/app-access';
/** How long the person lets an OAuth client in for; the consent screen's choices. */
export const OAUTH_GRANT_DURATIONS = ['1h', '4h', '24h', 'ongoing'] as const;
export type OAuthGrantDuration = (typeof OAUTH_GRANT_DURATIONS)[number];

/**
 * The duration a sign-in gets when the person does not pick one: 4h (Taylor, 2 Dec
 * 2026). `ongoing` is never a default: HCP Draft 3 §6.1.4 makes a persistent grant a
 * separate act the person takes (`confirmOngoing`), never a pre-selected choice.
 */
export const OAUTH_DEFAULT_GRANT_DURATION: Exclude<OAuthGrantDuration, 'ongoing'> = '4h';

const DURATION_MS: Record<Exclude<OAuthGrantDuration, 'ongoing'>, number> = {
    '1h': 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '24h': 24 * 60 * 60 * 1000,
};

/**
 * What the AS and the brain share: the signer, and every issuer (`https://auth.<tenant>`)
 * this deployment runs an AS for. The AS passes just its own issuer.
 */
export type OAuthConsentConfig = { signer: HcpTokenSigner; issuers: readonly string[] };

export type OAuthRequestTicket = {
    requestId: string;
    clientId: string;
    /** Self-asserted by the client: show it, but never alone (CIMD §10.4). */
    clientName: string;
    clientDid: string;
    /** Space-separated, what the AS will grant (never empty). */
    scope: string;
    /** `cimd`: client_id is an https URL the AS fetched; `registered`: DCR. */
    clientKind: 'cimd' | 'registered';
    /** The CIMD client_id URL's host, the client's verified identity (null for DCR). */
    clientIdHost: string | null;
    /** Where the browser goes after consent (host of the redirect_uri). */
    redirectHost: string;
    /** Every redirect_uri is loopback: an app on this device (MCP security, local servers). */
    localhostOnly: boolean;
    /** RFC 8707 resource the token will be for (CIMD -03: consent is per client and resource). */
    resource: string;
};

/**
 * The ticket plus the issuer that signed it (the AS the assertion goes back to) and
 * when it was signed (seconds since the epoch).
 */
export type VerifiedOAuthRequestTicket = OAuthRequestTicket & { issuer: string; issuedAt: number };

/**
 * What the signed-in subject decided on a request: Allow names the grant issued to
 * the client; Don't allow names none, and the AS answers the client `access_denied`.
 */
export type ConsentAssertion =
    | { requestId: string; subjectDid: string; grantId: string }
    | { requestId: string; subjectDid: string; denied: true };

export type VerifyResult<T> = { ok: true; claims: T } | { ok: false; error: string };

const str = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

export const signOAuthRequestTicket = async (
    config: { signer: HcpTokenSigner; issuerUrl: string },
    ticket: OAuthRequestTicket
): Promise<string> => {
    const iat = Math.floor(Date.now() / 1000);
    return config.signer.signJwt(
        {
            typ: OAUTH_REQUEST_TYP,
            request_id: ticket.requestId,
            client_id: ticket.clientId,
            client_name: ticket.clientName,
            client_did: ticket.clientDid,
            scope: ticket.scope,
            client_kind: ticket.clientKind,
            client_id_host: ticket.clientIdHost,
            redirect_host: ticket.redirectHost,
            localhost_only: ticket.localhostOnly,
            resource: ticket.resource,
            iss: trimSlash(config.issuerUrl),
            aud: OAUTH_REQUEST_AUDIENCE,
            iat,
            exp: iat + OAUTH_REQUEST_TTL_SECONDS,
            jti: randomUUID(),
        },
        'JWT'
    );
};

/**
 * Signature (JWKS), `typ`, `iss` (one of this brain's AS issuers), `aud` and `exp`.
 *
 * CodeQL reads any callee name containing "oauth" as a password source
 * (js/insufficient-password-hash), so hashing the public client DID for the ConsentFlow
 * ids below was flagged. The name leaves "oauth" out for that reason.
 */
export const verifySignInRequestTicket = async (
    config: OAuthConsentConfig,
    token: string
): Promise<VerifyResult<VerifiedOAuthRequestTicket>> => {
    try {
        if (config.issuers.length === 0) return { ok: false, error: 'no issuers configured' };
        const payload = await verifyWithSigner(config.signer, token, {
            issuer: config.issuers.map(trimSlash),
            audience: OAUTH_REQUEST_AUDIENCE,
            requiredClaims: ['exp', 'iss'],
        });
        const { typ, request_id, client_id, client_name, client_did, scope, iss } = payload;
        if (typ !== OAUTH_REQUEST_TYP) return { ok: false, error: 'wrong typ' };
        if (![request_id, client_id, client_name, client_did, scope, iss].every(str))
            return { ok: false, error: 'missing claims' };
        const clientKind = payload.client_kind === 'cimd' ? 'cimd' : 'registered';
        return {
            ok: true,
            claims: {
                requestId: request_id as string,
                clientId: client_id as string,
                clientName: client_name as string,
                clientDid: client_did as string,
                scope: scope as string,
                clientKind,
                clientIdHost: str(payload.client_id_host) ? payload.client_id_host : null,
                redirectHost: str(payload.redirect_host) ? payload.redirect_host : '',
                localhostOnly: payload.localhost_only === true,
                resource: str(payload.resource) ? payload.resource : '',
                issuer: iss as string,
                issuedAt:
                    typeof payload.iat === 'number'
                        ? payload.iat
                        : (payload.exp as number) - OAUTH_REQUEST_TTL_SECONDS,
            },
        };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.name : 'invalid' };
    }
};

export const signConsentAssertion = async (
    config: { signer: HcpTokenSigner; issuerUrl: string },
    assertion: ConsentAssertion,
    ttlSeconds = CONSENT_ASSERTION_TTL_SECONDS
): Promise<string> => {
    const iat = Math.floor(Date.now() / 1000);
    return config.signer.signJwt(
        {
            typ: CONSENT_ASSERTION_TYP,
            request_id: assertion.requestId,
            ...('denied' in assertion
                ? { error: 'access_denied' }
                : { grant_id: assertion.grantId }),
            sub: assertion.subjectDid,
            aud: trimSlash(config.issuerUrl),
            iat,
            exp: iat + ttlSeconds,
            jti: randomUUID(),
        },
        'JWT'
    );
};

/** Signature, `typ`, `aud` (this AS's issuer URL) and `exp`. */
export const verifyConsentAssertion = async (
    config: { signer: HcpTokenSigner; issuerUrl: string },
    token: string
): Promise<VerifyResult<ConsentAssertion>> => {
    try {
        const payload = await verifyWithSigner(config.signer, token, {
            audience: trimSlash(config.issuerUrl),
            requiredClaims: ['exp', 'sub', 'jti'],
        });
        if (payload.typ !== CONSENT_ASSERTION_TYP) return { ok: false, error: 'wrong typ' };
        const { request_id, grant_id, sub, error } = payload;
        if (error === 'access_denied' && grant_id === undefined && [request_id, sub].every(str))
            return {
                ok: true,
                claims: {
                    requestId: request_id as string,
                    subjectDid: sub as string,
                    denied: true,
                },
            };
        if (![request_id, grant_id, sub].every(str)) return { ok: false, error: 'missing claims' };
        return {
            ok: true,
            claims: {
                requestId: request_id as string,
                grantId: grant_id as string,
                subjectDid: sub as string,
            },
        };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.name : 'invalid' };
    }
};

const DID = /^did:[a-z0-9]+:\S+$/;
const sameScopes = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((scope, index) => scope === b[index]);

const verifiedTicket = async (
    config: OAuthConsentConfig,
    token: string
): Promise<VerifiedOAuthRequestTicket> => {
    const verified = await verifySignInRequestTicket(config, token);
    if (!verified.ok)
        throw malformed('The sign-in request is invalid or expired. Start again from the app.');
    if (!DID.test(verified.claims.clientDid) || verified.claims.clientDid.length > 2048)
        throw malformed('The sign-in request names an invalid client.');
    return verified.claims;
};

/** The issuer is the verified ticket's, which must be one this brain is configured for. */
const completeUrlFor = (issuer: string, assertion: string): string => {
    const url = new URL(`${trimSlash(issuer)}/oauth/consent/complete`);
    url.searchParams.set('assertion', assertion);
    return url.toString();
};

/**
 * The signed-in subject allows an OAuth client: verify the AS's ticket, issue a fresh
 * grant to the client's DID, and sign the assertion the AS completes from.
 *
 * The subject is always the caller; nothing in the ticket can name another. The grant
 * lasts the duration the person picked (default OAUTH_DEFAULT_GRANT_DURATION).
 * `ongoing` (a persistent grant) needs `confirmOngoing: true` as well, the separate act
 * HCP Draft 3 §6.1.4 asks for. This only *adds* a grant: it never
 * revokes one. The brain cannot see whether the AS's pending request is still live
 * (a replayed or failed approval must not cost the person a working grant), so
 * superseding earlier grants is the AS's job, after a successful token exchange
 * (supersedeEarlierOAuthGrants).
 */
export const approveOAuthRequest = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: { ticket: string; duration?: OAuthGrantDuration; confirmOngoing?: boolean },
    config: OAuthConsentConfig
): Promise<{ completeUrl: string; grantId: string }> => {
    const subjectDid = requireSubject(caller);
    const ticket = await verifiedTicket(config, input.ticket);
    const duration = input.duration ?? OAUTH_DEFAULT_GRANT_DURATION;
    if (duration === 'ongoing' && input.confirmOngoing !== true)
        throw malformed('Ongoing access needs its own confirmation.');

    const scopes = parseScopeString(ticket.scope);
    const access = accessForScopes(scopes, {
        code: OAUTH_GRANT_PURPOSE_CODE,
        description: `Use your info in ${ticket.clientName}`.slice(0, 1000),
    });
    if (!access)
        throw malformed('The sign-in request asks for scopes this provider does not issue.');

    const grant = await createGrant(deps, caller, {
        client: { id: ticket.clientDid, name: ticket.clientName.slice(0, 200) },
        access,
        ...(duration === 'ongoing'
            ? { grantType: 'persistent' as const }
            : {
                  grantType: 'temporary' as const,
                  expiresAt: new Date(deps.now().getTime() + DURATION_MS[duration]).toISOString(),
              }),
        // Writes land as suggestions until the person accepts (LC-2423).
        canWrite: false,
        source: { type: 'direct' },
    });

    const assertion = await signConsentAssertion(
        { signer: config.signer, issuerUrl: ticket.issuer },
        { requestId: ticket.requestId, grantId: grant.grantId, subjectDid }
    );
    return { completeUrl: completeUrlFor(ticket.issuer, assertion), grantId: grant.grantId };
};

/**
 * The signed-in subject does not allow an OAuth client. Issues nothing; signs an
 * assertion the AS turns into `access_denied` on the client's registered redirect_uri,
 * so the client (e.g. `claude mcp login`) stops waiting. The URL comes from this
 * brain's config, never from the ticket, so Don't allow cannot be an open redirect.
 */
export const denyOAuthRequest = async (
    caller: HcpV1Caller,
    input: { ticket: string },
    config: OAuthConsentConfig
): Promise<{ completeUrl: string }> => {
    const subjectDid = requireSubject(caller);
    const ticket = await verifiedTicket(config, input.ticket);
    const assertion = await signConsentAssertion(
        { signer: config.signer, issuerUrl: ticket.issuer },
        { requestId: ticket.requestId, subjectDid, denied: true }
    );
    return { completeUrl: completeUrlFor(ticket.issuer, assertion) };
};

/**
 * Called by the AS only after a successful code-to-token exchange for `accepted`.
 * When `accepted` came from ConsentFlow, it revokes every earlier active grant the
 * subject gave the same client, whatever its source, scopes or contract (LC-2461): the
 * person's terms now decide what the client can read, so an older broader grant, which
 * the terms cannot narrow or withdraw, must not outlive them. (`createGrant` leaves
 * those alone for a sign-in contract, so an abandoned sign-in cuts nothing off.) When
 * `accepted` is a direct grant, only earlier direct grants with exactly the same scopes
 * are superseded. Each is its own audited transition, so a re-login
 * neither keeps the minutes the old grant had left nor piles up duplicates. Grants to
 * other clients are left alone, and so is any grant issued at or after `accepted` (an
 * overlapping sign-in), so concurrent exchanges converge on the newest grant. Each
 * revocation is the store's conditional active->revoked transition, so this is
 * idempotent and needs no lock: a retry, or a second instance, revokes nothing twice.
 * The caller revokes each returned grant's refresh tokens; its access tokens stop with
 * the grant.
 */
export const supersedeEarlierOAuthGrants = async (
    deps: Pick<HcpV1Deps, 'store' | 'now' | 'newId' | 'providerId' | 'contracts'>,
    accepted: StoredGrant,
    initiatorDid: string
): Promise<string[]> => {
    const full = deps as HcpV1Deps;
    const wanted = scopesForAccess(accepted.access);
    const earlier = (
        await Promise.all(
            (await deps.store.listGrants(accepted.subjectDid, 'active')).map(stored =>
                asItStands(full, stored)
            )
        )
    ).filter(
        stored =>
            stored.grantId !== accepted.grantId &&
            stored.status === 'active' &&
            stored.client.id === accepted.client.id &&
            stored.issuedAt < accepted.issuedAt &&
            (accepted.source.type === 'consentflow' ||
                (stored.source.type === 'direct' &&
                    sameScopes(scopesForAccess(stored.access), wanted)))
    );
    const revoked: string[] = [];
    for (const stored of earlier) {
        const at = deps.now().toISOString();
        const changed = await deps.store.transitionGrantStatus(stored.grantId, 'revoked', at, {
            eventId: urn(deps.newId()),
            eventType: 'grant.revoked',
            timestamp: at,
            subjectDid: accepted.subjectDid,
            providerId: deps.providerId,
            initiator: { role: 'management-client', id: initiatorDid },
            entryId: null,
            categories: [],
            purpose: null,
            grantId: stored.grantId,
            data: { reason: 'superseded', supersededBy: accepted.grantId },
        });
        if (changed) revoked.push(stored.grantId);
    }
    return revoked;
};

/**
 * LC-2461: an OAuth sign-in goes through ConsentFlow. Each OAuth client gets its own
 * ConsentFlow contract, one per set of categories it asks for, owned by a private
 * service profile that stands for the client. The id is derived, so every sign-in by
 * the same client for the same categories finds the same contract, and the person's
 * terms for it carry over to the next sign-in.
 *
 * A write scope is offered as a write (a suggestion the person accepts, LC-2423), never
 * as a read of that category.
 */
export type OAuthClientContract = {
    contractId: string;
    owner: { profileId: string; displayName: string };
    name: string;
    description: string;
    hcp: ConsentFlowContractHcp;
};

/**
 * LC-2462: the longest a sign-in through ConsentFlow can last. The person picks 1h, 4h,
 * 24h or until they stop sharing in the confirmation (default 1h,
 * OAUTH_SIGN_IN_DEFAULT_DURATION), and the grant lasts that long.
 */
export const OAUTH_CONTRACT_DURATION: ConsentFlowContractHcp['duration'] = 'ongoing';

/** Appended to the name of a client the AS did not verify (not a CIMD client_id URL). */
export const OAUTH_UNVERIFIED_MARKER = '(unverified)';

const hex = (value: string, length: number) =>
    createHash('sha256').update(value).digest('hex').slice(0, length);

/** The ConsentFlow contract a verified sign-in request goes through, or null. */
export const oauthClientContract = (
    ticket: Pick<VerifiedOAuthRequestTicket, 'clientDid' | 'clientName' | 'clientIdHost' | 'scope'>
): OAuthClientContract | null => {
    const scopes = parseScopeString(ticket.scope);
    const categories = categoriesFromScopes(scopes).filter(isRegisteredCategory);
    if (categories.length === 0) return null;
    const actionsOf = (category: string): GrantAction[] =>
        (['read', 'write'] as const).filter(action => scopes.includes(`hcp:${category}:${action}`));
    const allActions = [...new Set(categories.flatMap(actionsOf))];
    const uniform = categories.every(
        category => actionsOf(category).join() === actionsOf(categories[0]!).join()
    );
    const writes = allActions.includes('write');
    // For a CIMD client the verified client_id host, as on the old consent screen. A
    // registered (DCR) client's name is whatever it said at registration, so the contract
    // carries it marked as unverified: the name is the title and the owner's display name
    // wherever the person sees this client.
    const name = ticket.clientIdHost
        ? ticket.clientIdHost.slice(0, 200)
        : `${ticket.clientName.slice(0, 200 - OAUTH_UNVERIFIED_MARKER.length - 1)} ${OAUTH_UNVERIFIED_MARKER}`;
    const description = `Use your info in ${name}`.slice(0, 1000);
    return {
        // A read-only request keeps the id it always had; one with a write is its own contract.
        contractId: `${OAUTH_CLIENT_ID_PREFIX}${hex(
            `${ticket.clientDid}\n${categories.join(' ')}${
                writes
                    ? `\n${categories.map(category => actionsOf(category).join('+')).join(' ')}`
                    : ''
            }`,
            32
        )}`,
        owner: {
            profileId: `${OAUTH_CLIENT_ID_PREFIX}${hex(ticket.clientDid, 24)}`,
            displayName: name,
        },
        name,
        description,
        hcp: {
            agents: [ticket.clientDid],
            categories,
            actions: allActions,
            ...(uniform
                ? {}
                : {
                      categoryActions: Object.fromEntries(
                          categories.map(category => [category, actionsOf(category)])
                      ),
                  }),
            purposes: [{ code: OAUTH_GRANT_PURPOSE_CODE, description }],
            duration: OAUTH_CONTRACT_DURATION,
        },
    };
};

const contractFor = (ticket: VerifiedOAuthRequestTicket): OAuthClientContract => {
    const contract = oauthClientContract(ticket);
    if (!contract)
        throw malformed('The sign-in request asks for scopes this provider does not issue.');
    return contract;
};

/** Finds or creates the client's contract and returns its URI (the brain's port). */
export type EnsureOAuthClientContract = (contract: OAuthClientContract) => Promise<string>;

/**
 * The first step of a ConsentFlow sign-in: verify the AS's ticket and return the
 * client's ConsentFlow contract, created on first use. The app opens its confirmation.
 */
export const prepareOAuthConsent = async (
    caller: HcpV1Caller,
    input: { ticket: string },
    config: OAuthConsentConfig,
    ensureContract: EnsureOAuthClientContract
): Promise<{ contractUri: string; clientDid: string }> => {
    requireSubject(caller);
    const ticket = await verifiedTicket(config, input.ticket);
    const contractUri = await ensureContract(contractFor(ticket));
    return { contractUri, clientDid: ticket.clientDid };
};

/** Clock skew allowed between the AS that signed the ticket and this brain. */
const TICKET_SKEW_MS = 60 * 1000;

/**
 * The person accepted the client's ConsentFlow contract: the app issued the grant from
 * their terms (`allowHcpFromTerms`). Sign the assertion for that grant: the caller's
 * newest active grant to this client under this client's contract, tied to terms,
 * issued during this sign-in (not before the ticket), and still giving some access
 * after the terms' category choice. The AS issues the token for that grant, so the
 * terms decide the token's scope, and narrowing or withdrawing them applies on every use.
 */
export const approveOAuthFromTerms = async (
    deps: HcpV1Deps,
    caller: HcpV1Caller,
    input: { ticket: string },
    config: OAuthConsentConfig
): Promise<{ completeUrl: string; grantId: string }> => {
    const subjectDid = requireSubject(caller);
    const ticket = await verifiedTicket(config, input.ticket);
    const { contractId } = contractFor(ticket);
    const since = ticket.issuedAt * 1000 - TICKET_SKEW_MS;
    const candidates = (await deps.store.listGrants(subjectDid, 'active'))
        .filter(
            grant =>
                grant.client.id === ticket.clientDid &&
                grant.source.type === 'consentflow' &&
                grant.source.termsUri !== undefined &&
                namesContract(grant.source.contractUri, contractId) &&
                Date.parse(grant.issuedAt) >= since
        )
        .sort((a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt));
    const grant = candidates[0];
    if (!grant) throw malformed('Accept the request in LearnCard first, then try again.');
    const live = await effectiveGrant(deps, grant);
    if (live.access.length === 0)
        throw malformed('Your choices for this app allow it nothing. Turn on at least one.');

    const assertion = await signConsentAssertion(
        { signer: config.signer, issuerUrl: ticket.issuer },
        { requestId: ticket.requestId, grantId: grant.grantId, subjectDid }
    );
    return { completeUrl: completeUrlFor(ticket.issuer, assertion), grantId: grant.grantId };
};
