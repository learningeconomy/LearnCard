/**
 * HCP OAuth Authorization Server controllers (Draft 3 §13).
 *
 * Authorization Code + PKCE. Authorize hands the browser to the LearnCard app with a
 * signed request ticket; the signed-in person allows it there, the brain issues a
 * grant to the client's derived DID (deriveOAuthClientDid) and signs a consent
 * assertion; `/oauth/consent/complete` mints the code only from that assertion.
 * OAuth client_id identifies the MCP host; grant.client.id is its HCP Context Client DID.
 */
import type { HcpV1Store, StoredGrant } from '../v1/store/port';
import { settleGrantExpiry } from '../v1/auth';
import { effectiveGrant } from '../v1/service/contracts';
import { urn, type HcpV1Deps } from '../v1/service/deps';
import { toGrant } from '../v1/service/grants';
import {
    signOAuthRequestTicket,
    supersedeEarlierOAuthGrants,
    verifyConsentAssertion,
} from '../v1/service/oauth-consent';
import {
    AS_GRANT_TYPES,
    CimdError,
    isLoopbackRedirect,
    looksLikeCimdClientId,
    type CimdResolver,
} from './cimd';
import { deriveOAuthClientDid } from './client-did';
import type { HcpOAuthKv } from './kv';
import {
    REFRESH_GRACE_SECONDS,
    REFRESH_REUSE_EVENT,
    graceKey,
    hashRefreshToken,
    newRefreshToken,
    openGraceResponse,
    refreshExpired,
    refreshRecord,
    sealGraceResponse,
} from './refresh';
import { verifyPkceS256 } from './pkce';
import { scopesForAccess, parseScopeString } from './scopes';
import {
    CODE_TTL_MS,
    newAuthorizationCode,
    newClientId,
    newRequestId,
    type HcpOAuthSessionStore,
} from './session-store';
import { mintAccessToken, type TokenSignerConfig } from './tokens';
import { defaultScopes } from './metadata';
import type { HcpOAuthClient, PendingAuthorization } from './types';

export type AsDeps = {
    store: HcpV1Store;
    sessions: HcpOAuthSessionStore;
    tokens: TokenSignerConfig;
    /** Minimal deps settleGrantExpiry needs. */
    hcp: Pick<HcpV1Deps, 'store' | 'now' | 'newId' | 'providerId' | 'contracts'>;
    now?: () => Date;
    /** The full app URL that takes the person's consent (e.g. `https://learncard.app/connect-app`). */
    consentUrl: string;
    /** Resolves https client_ids (CIMD). Without it, only registered clients work. */
    cimd?: CimdResolver;
    /** Refresh grace window (Redis in production). */
    kv: HcpOAuthKv;
    /**
     * Resource identifiers accepted as aliases of `tokens.resourceUrl` while clients move
     * from the origin to `<origin>/mcp` (the issuer origin). Tokens are always minted
     * for the canonical resource.
     */
    resourceAliases?: readonly string[];
    /** Scopes the AS issues (the PRM list). An empty request gets `defaultScopes`. */
    scopesSupported: readonly string[];
    /** Dev/test only: authorize redirects to the local typed form instead of the app. */
    typedConsent?: boolean;
};

/**
 * `redirectUrl` is set once the client and its registered redirect_uri are known and
 * validated (RFC 6749 §4.1.2.1): the error goes back to the client, with its state,
 * instead of stranding the browser on a JSON page while the client waits.
 */
export type AsError = {
    ok: false;
    status: number;
    error: string;
    error_description?: string;
    redirectUrl?: string;
};
export type AsOk<T> = { ok: true; data: T };
export type AsResult<T> = AsOk<T> | AsError;

/** RFC 9207: the `iss` on every authorization response, as in AS metadata. */
const issuerOf = (deps: AsDeps): string => deps.tokens.issuerUrl.replace(/\/$/, '');

/** Every `invalid_client` says why and what to do, so a client can recover. */
const UNKNOWN_CLIENT =
    'unknown client_id: this server has no registration for it; register again (POST /oauth/register) and retry';

const fail = (status: number, error: string, error_description?: string): AsError => ({
    ok: false,
    status,
    error,
    error_description,
});

/** An OAuth error for a validated request, sent to its registered redirect_uri. */
const failToClient = (
    deps: AsDeps,
    request: { redirectUri: string; state: string | null },
    error: string,
    error_description?: string
): AsError => {
    const url = new URL(request.redirectUri);
    url.searchParams.set('error', error);
    if (error_description) url.searchParams.set('error_description', error_description);
    if (request.state) url.searchParams.set('state', request.state);
    url.searchParams.set('iss', issuerOf(deps));
    return { ok: false, status: 302, error, error_description, redirectUrl: url.toString() };
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);

const loopbackWithoutPort = (uri: string): string | null => {
    try {
        const url = new URL(uri);
        if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) return null;
        url.port = '';
        return url.toString();
    } catch {
        return null;
    }
};

/**
 * Exact match, except that a loopback redirect (http 127.0.0.1, [::1] or localhost)
 * matches on any port (RFC 8252 §7.3): native clients bind an ephemeral port at
 * request time. Scheme, host, path and query must still match.
 */
const redirectMatches = (client: HcpOAuthClient, redirectUri: string): boolean => {
    if (client.redirect_uris.includes(redirectUri)) return true;
    const requested = loopbackWithoutPort(redirectUri);
    return (
        requested !== null &&
        client.redirect_uris.some(registered => loopbackWithoutPort(registered) === requested)
    );
};

/** OAuth 2.0 `offline_access` (OIDC): accepted from clients and ignored (refresh is grant_types-driven). */
const OFFLINE_ACCESS = 'offline_access';
const withoutOfflineAccess = (scopes: string[]) => scopes.filter(scope => scope !== OFFLINE_ACCESS);

type ResolvedClient = {
    client: HcpOAuthClient;
    kind: 'cimd' | 'registered';
    localhostOnly: boolean;
};

/**
 * An https client_id is a CIMD Client Identifier URL (fetched, validated, cached); any
 * other is a DCR registration. A CIMD failure is `invalid_client` as JSON, never a
 * redirect: an unverified document names no redirect_uri to trust (CIMD §6.1).
 */
const resolveClient = async (
    deps: AsDeps,
    clientId: string,
    status: 400 | 401
): Promise<AsResult<ResolvedClient>> => {
    if (looksLikeCimdClientId(clientId)) {
        if (!deps.cimd)
            return fail(status, 'invalid_client', 'this server does not accept URL client_ids');
        try {
            const client = await deps.cimd.resolve(clientId);
            return {
                ok: true,
                data: { client, kind: 'cimd', localhostOnly: client.localhostOnly },
            };
        } catch (error) {
            if (error instanceof CimdError)
                return fail(status, 'invalid_client', `client metadata document: ${error.message}`);
            throw error;
        }
    }
    const client = await deps.sessions.getClient(clientId);
    if (!client) return fail(status, 'invalid_client', UNKNOWN_CLIENT);
    return {
        ok: true,
        data: {
            client,
            kind: 'registered',
            localhostOnly: client.redirect_uris.every(isLoopbackRedirect),
        },
    };
};

const trimSlash = (url: string) => url.replace(/\/$/, '');

/** The canonical resource for `requested` (alias-aware), or null when it is not ours. */
const canonicalResource = (deps: AsDeps, requested: string | null): string | null => {
    const canonical = trimSlash(deps.tokens.resourceUrl);
    if (requested === null || requested === '') return canonical;
    const value = trimSlash(requested);
    if (value === canonical) return canonical;
    return (deps.resourceAliases ?? []).map(trimSlash).includes(value) ? canonical : null;
};

export const registerClient = async (
    deps: AsDeps,
    body: {
        redirect_uris?: unknown;
        client_name?: unknown;
        token_endpoint_auth_method?: unknown;
        grant_types?: unknown;
        response_types?: unknown;
    }
): Promise<AsResult<HcpOAuthClient & { client_id_issued_at: number }>> => {
    const redirectUris = Array.isArray(body.redirect_uris)
        ? body.redirect_uris.filter((u): u is string => typeof u === 'string' && u.length > 0)
        : [];
    if (redirectUris.length === 0) {
        return fail(400, 'invalid_client_metadata', 'redirect_uris required');
    }

    // RFC 7591 §2: grant_types defaults to authorization_code; keep what the client asks
    // for that this AS issues, so a client that asks for refresh_token gets one.
    const requestedGrants = Array.isArray(body.grant_types)
        ? body.grant_types.filter((g): g is string => typeof g === 'string')
        : ['authorization_code'];
    const grantTypes = AS_GRANT_TYPES.filter(type => requestedGrants.includes(type));
    if (!grantTypes.includes('authorization_code')) {
        return fail(400, 'invalid_client_metadata', 'grant_types must include authorization_code');
    }

    const now = Math.floor((deps.now?.() ?? new Date()).getTime() / 1000);
    const client: HcpOAuthClient = {
        client_id: newClientId(),
        client_name: typeof body.client_name === 'string' ? body.client_name : undefined,
        redirect_uris: redirectUris,
        grant_types: grantTypes,
        response_types: ['code'],
        token_endpoint_auth_method:
            typeof body.token_endpoint_auth_method === 'string'
                ? body.token_endpoint_auth_method
                : 'none',
        created_at: now,
    };
    await deps.sessions.saveClient(client);
    return { ok: true, data: { ...client, client_id_issued_at: now } };
};

export const beginAuthorize = async (
    deps: AsDeps,
    query: {
        client_id: string | null;
        redirect_uri: string | null;
        response_type: string | null;
        code_challenge: string | null;
        code_challenge_method: string | null;
        state: string | null;
        scope: string | null;
        resource: string | null;
    }
): Promise<AsResult<{ requestId: string; consentUrl: string }>> => {
    if (query.response_type !== 'code') {
        return fail(400, 'unsupported_response_type');
    }
    if (!query.client_id || !query.redirect_uri || !query.code_challenge) {
        return fail(400, 'invalid_request', 'client_id, redirect_uri, and code_challenge required');
    }
    if ((query.code_challenge_method ?? 'S256') !== 'S256') {
        return fail(400, 'invalid_request', 'code_challenge_method must be S256');
    }

    const resolved = await resolveClient(deps, query.client_id, 400);
    if (!resolved.ok) return resolved;
    const { client } = resolved.data;
    if (!redirectMatches(client, query.redirect_uri)) {
        return fail(400, 'invalid_request', 'redirect_uri must match a registered redirect_uri');
    }

    const resource = canonicalResource(deps, query.resource);
    if (!resource) {
        return failToClient(
            deps,
            { redirectUri: query.redirect_uri, state: query.state },
            'invalid_target',
            'resource does not match this HCP provider'
        );
    }

    const requested = withoutOfflineAccess(parseScopeString(query.scope));
    if (!requested.every(scope => deps.scopesSupported.includes(scope))) {
        // Client and redirect_uri are validated: the client hears it (§4.1.2.1).
        return failToClient(
            deps,
            { redirectUri: query.redirect_uri, state: query.state },
            'invalid_scope',
            'scope names a scope this provider does not issue'
        );
    }

    const requestId = newRequestId();
    const pending: PendingAuthorization = {
        requestId,
        clientId: query.client_id,
        redirectUri: query.redirect_uri,
        state: query.state,
        codeChallenge: query.code_challenge,
        codeChallengeMethod: 'S256',
        scope: requested.length > 0 ? requested.join(' ') : null,
        resource,
        // Wall clock: session TTL must not follow the HCP store's injectable now().
        createdAt: Date.now(),
    };
    await deps.sessions.savePending(pending);

    if (deps.typedConsent) {
        return {
            ok: true,
            data: { requestId, consentUrl: `/oauth/consent?request_id=${requestId}` },
        };
    }

    // Signed, so the app can show the client and scopes and the brain can trust them.
    const ticket = await signOAuthRequestTicket(
        { issuerUrl: deps.tokens.issuerUrl, signer: deps.tokens.signer },
        {
            requestId,
            clientId: client.client_id,
            clientName: client.client_name || client.client_id,
            clientDid: deriveOAuthClientDid(deps.tokens.issuerUrl, client.client_id),
            scope: (requested.length > 0 ? requested : defaultScopes(deps.scopesSupported)).join(
                ' '
            ),
            clientKind: resolved.data.kind,
            clientIdHost: resolved.data.kind === 'cimd' ? new URL(client.client_id).host : null,
            redirectHost: new URL(query.redirect_uri).host,
            localhostOnly: resolved.data.localhostOnly,
            resource,
        }
    );
    const consentUrl = new URL(deps.consentUrl);
    consentUrl.searchParams.set('oauth_request', ticket);
    return { ok: true, data: { requestId, consentUrl: consentUrl.toString() } };
};

/**
 * Binds an active grant to the pending OAuth request and mints the code. The pending
 * request is taken first, so each request_id completes (or fails) at most once.
 * `subjectDid` must come from authenticated consent (completeConsentFromAssertion);
 * only the dev typed form passes it from a form body. With `bindClient`, the grant
 * must be issued to this OAuth client's derived DID.
 *
 * An unknown, expired or already-used request_id names no client to trust, so it
 * fails here (JSON). Once the pending request is taken, every failure, including an
 * unexpected one, goes back to its registered redirect_uri with `state`.
 */
export const completeConsent = async (
    deps: AsDeps,
    input: { requestId: string; subjectDid: string; grantId: string; bindClient?: boolean }
): Promise<AsResult<{ redirectUrl: string }>> => {
    const pending = await deps.sessions.takePending(input.requestId);
    if (!pending) return fail(400, 'invalid_request', 'unknown or expired request_id');
    try {
        const result = await bindPending(deps, pending, input);
        return result.ok
            ? result
            : failToClient(deps, pending, result.error, result.error_description);
    } catch (error) {
        console.error('hcp-oauth consent', error);
        return failToClient(deps, pending, 'server_error');
    }
};

const bindPending = async (
    deps: AsDeps,
    pending: PendingAuthorization,
    input: { subjectDid: string; grantId: string; bindClient?: boolean }
): Promise<AsResult<{ redirectUrl: string }>> => {
    const stored = await deps.store.getGrant(input.grantId);
    if (!stored || stored.subjectDid !== input.subjectDid) {
        return fail(400, 'access_denied', 'grant not found for subject');
    }
    if (
        input.bindClient &&
        stored.client.id !== deriveOAuthClientDid(deps.tokens.issuerUrl, pending.clientId)
    ) {
        return fail(400, 'access_denied', 'grant was not issued to this client');
    }

    // LC-2461: a grant from ConsentFlow terms is read as it stands (the person's category
    // choice, the contract, live terms), and the token gets the requested scopes those
    // terms allow (RFC 6749 §3.3). A direct grant must cover every requested scope.
    const fromTerms = stored.source.type === 'consentflow';
    const full = deps.hcp as HcpV1Deps;
    const grant = await settleGrantExpiry(
        full,
        fromTerms ? await effectiveGrant(full, stored) : stored
    );
    if (grant.status !== 'active' || grant.access.length === 0) {
        return fail(400, 'access_denied', 'grant is not active');
    }

    // The token's scope is a ceiling, not the decision: every call intersects it with the
    // live grant (resolveBearerToGrant). For a ConsentFlow grant the ceiling is everything
    // the client asked for, so a category the person left off now and turns on later works
    // on this token with no new sign-in; what they have on now decides each call.
    const liveScopes = toGrant(grant).scopes;
    const ceiling = fromTerms ? scopesForAccess(stored.access) : liveScopes;
    const requested = parseScopeString(pending.scope);
    const allowed = requested.filter(scope => ceiling.includes(scope));
    const tooWide = fromTerms
        ? requested.length > 0 && !allowed.some(scope => liveScopes.includes(scope))
        : allowed.length < requested.length;
    if (tooWide) return fail(400, 'invalid_scope', 'requested scope exceeds the selected grant');

    const scope = (requested.length > 0 ? allowed : ceiling).join(' ');
    const resource =
        pending.resource?.replace(/\/$/, '') || deps.tokens.resourceUrl.replace(/\/$/, '');

    const code = newAuthorizationCode();
    await deps.sessions.saveCode({
        code,
        clientId: pending.clientId,
        redirectUri: pending.redirectUri,
        codeChallenge: pending.codeChallenge,
        codeChallengeMethod: pending.codeChallengeMethod,
        grantId: grant.grantId,
        subjectDid: grant.subjectDid,
        clientDid: grant.client.id,
        scope,
        resource,
        expiresAt: Date.now() + CODE_TTL_MS,
    });

    const url = new URL(pending.redirectUri);
    url.searchParams.set('code', code);
    if (pending.state) url.searchParams.set('state', pending.state);
    url.searchParams.set('iss', issuerOf(deps));
    return { ok: true, data: { redirectUrl: url.toString() } };
};

/**
 * `/oauth/consent/complete`: the subject comes only from the brain's signed consent
 * assertion (signature, typ, aud = this issuer, exp). Replay fails: the pending
 * request it names was taken on first use. An assertion that does not verify names
 * no request this AS can trust, so it fails without touching (or consuming) any. A
 * verified Don't allow answers the client `access_denied`.
 */
export const completeConsentFromAssertion = async (
    deps: AsDeps,
    assertion: string | null
): Promise<AsResult<{ redirectUrl: string }>> => {
    if (!assertion) return fail(400, 'invalid_request', 'assertion required');
    const verified = await verifyConsentAssertion(
        { issuerUrl: deps.tokens.issuerUrl, signer: deps.tokens.signer },
        assertion
    );
    if (!verified.ok) return fail(400, 'access_denied', 'invalid or expired consent assertion');
    const { claims } = verified;
    if ('denied' in claims) {
        const pending = await deps.sessions.takePending(claims.requestId);
        if (!pending) return fail(400, 'invalid_request', 'unknown or expired request_id');
        return failToClient(deps, pending, 'access_denied', 'the person did not allow access');
    }
    return completeConsent(deps, {
        requestId: claims.requestId,
        subjectDid: claims.subjectDid,
        grantId: claims.grantId,
        bindClient: true,
    });
};

export type TokenResponse = {
    access_token: string;
    token_type: 'Bearer';
    expires_in: number;
    scope: string;
    refresh_token?: string;
};

export type TokenRequest = {
    grant_type: string | null;
    code: string | null;
    redirect_uri: string | null;
    client_id: string | null;
    code_verifier: string | null;
    resource: unknown;
    refresh_token?: string | null;
    scope?: string | null;
};

const nowOf = (deps: AsDeps) => deps.hcp.now();

/** The live grant (contract terms and expiry re-read), or null when it is not usable. */
const liveGrant = async (deps: AsDeps, grantId: string): Promise<StoredGrant | null> => {
    const stored = await deps.store.getGrant(grantId);
    if (!stored) return null;
    const full = deps.hcp as HcpV1Deps;
    const grant = await settleGrantExpiry(full, await effectiveGrant(full, stored));
    return grant.status === 'active' && grant.access.length > 0 ? grant : null;
};

/** The part of `scope` the live grant covers: requested ∩ live. */
const scopeWithin = (scope: string, grant: StoredGrant): string => {
    const live = new Set(toGrant(grant).scopes);
    return parseScopeString(scope)
        .filter(value => live.has(value))
        .join(' ');
};

const wantsRefresh = (client: HcpOAuthClient) => client.grant_types.includes('refresh_token');

export const exchangeToken = async (
    deps: AsDeps,
    body: TokenRequest
): Promise<AsResult<TokenResponse>> => {
    if (body.grant_type === 'authorization_code') return exchangeCode(deps, body);
    if (body.grant_type === 'refresh_token') return exchangeRefresh(deps, body);
    return fail(400, 'unsupported_grant_type');
};

const exchangeCode = async (deps: AsDeps, body: TokenRequest): Promise<AsResult<TokenResponse>> => {
    // Validate types before takeCode: a non-string resource used to throw after
    // the one-time code was consumed, turning a bad request into a 500.
    if (
        typeof body.code !== 'string' ||
        typeof body.redirect_uri !== 'string' ||
        typeof body.client_id !== 'string' ||
        typeof body.code_verifier !== 'string' ||
        (body.resource !== null && typeof body.resource !== 'string')
    ) {
        return fail(400, 'invalid_request');
    }
    if (!body.code || !body.redirect_uri || !body.client_id || !body.code_verifier) {
        return fail(400, 'invalid_request');
    }

    const resolved = await resolveClient(deps, body.client_id, 401);
    if (!resolved.ok) return resolved;
    const { client } = resolved.data;

    const record = await deps.sessions.takeCode(body.code);
    if (!record || record.clientId !== body.client_id || record.redirectUri !== body.redirect_uri) {
        return fail(400, 'invalid_grant');
    }
    if (!verifyPkceS256(body.code_verifier, record.codeChallenge)) {
        return fail(400, 'invalid_grant', 'PKCE verification failed');
    }

    // Audience-restrict to the resource named at authorize/consent (§13.3).
    const resource = canonicalResource(deps, (body.resource as string | null) ?? record.resource);
    if (!resource || resource !== canonicalResource(deps, record.resource)) {
        return fail(400, 'invalid_target', 'resource does not match this HCP provider');
    }

    // Re-check live grant at mint time. A grant from ConsentFlow terms is read as it
    // stands now, as when the code was issued: terms withdrawn or narrowed between the
    // code and this exchange apply here, before a token is minted and before an
    // earlier grant is superseded.
    const stored = await deps.store.getGrant(record.grantId);
    if (!stored) return fail(400, 'invalid_grant');
    const fromTerms = stored.source.type === 'consentflow';
    const grant = await settleGrantExpiry(
        deps.hcp as HcpV1Deps,
        fromTerms ? await effectiveGrant(deps.hcp as HcpV1Deps, stored) : stored
    );
    if (grant.status !== 'active' || (fromTerms && grant.access.length === 0))
        return fail(400, 'invalid_grant', 'grant no longer active');

    // Token iat/exp use wall clock (jose verifies against Date.now). Grant liveness
    // still uses the injectable HCP clock via settleGrantExpiry above.
    // The token carries the ceiling the code was issued with; what the live terms allow
    // decides each call. None of it allowed now fails as above.
    const scope = record.scope || scopesForAccess(stored.access).join(' ');
    if (fromTerms && !scopeWithin(scope, grant))
        return fail(400, 'invalid_grant', 'grant no longer active');
    const minted = await mintAccessToken(
        { ...deps.tokens, resourceUrl: resource },
        {
            grantId: grant.grantId,
            clientDid: grant.client.id,
            oauthClientId: body.client_id,
            scope,
        }
    );

    // Refresh only for clients that asked for it in their grant_types (registration or
    // CIMD document), and never past the grant's expiry (HCP Draft 3 §6.1.4).
    let refreshToken: string | undefined;
    if (wantsRefresh(client)) {
        refreshToken = newRefreshToken();
        const rt = refreshRecord({
            token: refreshToken,
            grant,
            clientId: body.client_id,
            resource,
            scope: minted.claims.scope,
            now: nowOf(deps),
        });
        if (Date.parse(rt.absoluteExpiresAt) > nowOf(deps).getTime())
            await deps.store.insertRefreshToken(rt);
        else refreshToken = undefined;
    }

    // Only a successful exchange makes the new grant the one the client uses, so only now
    // does an earlier grant for the same client give way (an abandoned code or a failed
    // exchange leaves it working). Each revocation is a conditional active->revoked
    // transition of a strictly older grant, so retries are no-ops and overlapping
    // exchanges converge on the newest grant without a lock.
    //
    // The exchange fails closed: the token is returned only once earlier grants are
    // retired, so an older, broader grant cannot outlive a failed revocation. On failure
    // the code goes back (it was taken above), so the client can retry the same exchange,
    // which runs the idempotent supersede again. Nothing minted here was sent.
    if (grant.client.id === deriveOAuthClientDid(deps.tokens.issuerUrl, body.client_id)) {
        try {
            const superseded = await supersedeEarlierOAuthGrants(deps.hcp, grant, grant.subjectDid);
            const at = nowOf(deps).toISOString();
            for (const grantId of superseded)
                await deps.store.revokeRefreshTokensForGrant(grantId, 'grant_superseded', at);
        } catch (error) {
            console.error('hcp-oauth supersede', error);
            if (refreshToken)
                await deps.store
                    .revokeRefreshTokensForGrant(
                        grant.grantId,
                        'exchange_failed',
                        nowOf(deps).toISOString()
                    )
                    .catch(revokeError =>
                        console.error('hcp-oauth supersede cleanup', revokeError)
                    );
            if (record.expiresAt > Date.now())
                await deps.sessions
                    .saveCode(record)
                    .catch(saveError =>
                        console.error('hcp-oauth supersede restore code', saveError)
                    );
            return fail(500, 'server_error', 'could not retire earlier grants; retry');
        }
    }

    return {
        ok: true,
        data: {
            access_token: minted.accessToken,
            token_type: 'Bearer',
            expires_in: minted.expiresIn,
            scope: minted.claims.scope,
            ...(refreshToken ? { refresh_token: refreshToken } : {}),
        },
    };
};

/**
 * Short wait for a concurrent winner's sealed successor. The winner writes it only after
 * its rotation has committed, so a loser can see the rotation a moment before the pair.
 */
const awaitGrace = async (deps: AsDeps, key: string): Promise<string | null> => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
        const sealed = await deps.kv.get(key);
        if (sealed) return sealed;
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    return null;
};

type RefreshRecord = NonNullable<Awaited<ReturnType<HcpV1Store['getRefreshToken']>>>;

/**
 * The scope this refresh asks for, within the refresh token's scope: the scope the access
 * token would carry. `invalid_scope` when the request names a scope outside the refresh
 * token's; `invalid_grant` when the live grant covers none of it. The live grant, not
 * this scope, decides each call.
 */
const effectiveRefreshScope = (
    record: RefreshRecord,
    requestedScope: string | null | undefined,
    grant: StoredGrant
): AsResult<string> => {
    let scope = record.scope;
    if (requestedScope) {
        const requested = withoutOfflineAccess(parseScopeString(requestedScope));
        const allowed = new Set(parseScopeString(record.scope));
        if (!requested.every(value => allowed.has(value)))
            return fail(400, 'invalid_scope', 'scope exceeds the original grant');
        if (requested.length > 0) scope = requested.join(' ');
    }
    // The token keeps its ceiling; the live grant decides each call.
    if (!scopeWithin(scope, grant))
        return fail(400, 'invalid_grant', 'grant no longer covers any scope');
    return { ok: true, data: scope };
};

const sameScope = (a: string, b: string | undefined) =>
    b !== undefined && parseScopeString(a).join(' ') === parseScopeString(b).join(' ');

/**
 * The grace answer for a rotated token (F11): the same successor pair, only while that
 * successor is the committed, still-active replacement and the grant is live and
 * unexpired, the same checks the active-token path makes (F7-A). It waits briefly for
 * the sealed pair, which a concurrent winner writes just after its rotation commits.
 */
const graceReplay = async (
    deps: AsDeps,
    token: string,
    record: RefreshRecord,
    requestedScope: string | null | undefined
): Promise<AsResult<TokenResponse> | null> => {
    const successor = record.replacedByHash
        ? await deps.store.getRefreshToken(record.replacedByHash)
        : null;
    if (successor?.status !== 'active') return null;
    const key = graceKey(record.tokenHash);
    const sealed = await awaitGrace(deps, key);
    const replay = sealed ? openGraceResponse<TokenResponse>(token, sealed) : null;
    // Only the pair whose refresh token is the committed successor counts.
    if (!replay?.refresh_token || hashRefreshToken(replay.refresh_token) !== successor.tokenHash)
        return null;

    const grant = await liveGrant(deps, record.grantId);
    if (!grant) {
        await deps.store.revokeRefreshFamily(
            record.familyId,
            'grant_inactive',
            nowOf(deps).toISOString()
        );
        return fail(400, 'invalid_grant', 'grant no longer active');
    }
    if (refreshExpired(successor, grant, nowOf(deps))) {
        return fail(400, 'invalid_grant', 'refresh token expired');
    }
    // The cached pair is only the answer to the same request: its scope (the sealed
    // response's `scope`) must be the scope this request would get. A scope outside the
    // grant is invalid_scope, as on the active path. A different but valid scope is also
    // invalid_scope: handing back the cached pair could be broader than asked, and
    // minting a new pair would need a second successor. Not reuse, so nothing is revoked.
    const effective = effectiveRefreshScope(record, requestedScope, grant);
    if (!effective.ok) return effective;
    if (!sameScope(effective.data, replay.scope))
        return fail(400, 'invalid_scope', 'scope differs from the earlier refresh of this token');
    return { ok: true, data: replay };
};

/**
 * Reuse outside the grace window (OAuth 2.1 §4.3.1): the token may be stolen, so the
 * whole family stops working. The HCP grant is left alone (the person's consent is not
 * what leaked); the client signs in again. Recorded as REFRESH_REUSE_EVENT.
 */
const revokeFamilyForReuse = async (
    deps: AsDeps,
    record: { familyId: string; grantId: string; subjectDid: string; clientId: string }
) => {
    const at = nowOf(deps).toISOString();
    const revoked = await deps.store.revokeRefreshFamily(
        record.familyId,
        'refresh_token_reuse',
        at
    );
    try {
        await deps.store.appendEvent({
            eventId: urn(deps.hcp.newId()),
            eventType: REFRESH_REUSE_EVENT,
            timestamp: at,
            subjectDid: record.subjectDid,
            providerId: deps.hcp.providerId,
            initiator: { role: 'hcp-provider', id: deps.hcp.providerId },
            entryId: null,
            categories: [],
            purpose: null,
            grantId: record.grantId,
            data: { familyId: record.familyId, clientId: record.clientId, revokedTokens: revoked },
        });
    } catch (error) {
        console.error('hcp-oauth refresh reuse audit', error);
    }
};

const exchangeRefresh = async (
    deps: AsDeps,
    body: TokenRequest
): Promise<AsResult<TokenResponse>> => {
    const token = body.refresh_token;
    if (
        typeof token !== 'string' ||
        !token ||
        typeof body.client_id !== 'string' ||
        !body.client_id ||
        (body.resource !== null && typeof body.resource !== 'string') ||
        (body.scope != null && typeof body.scope !== 'string')
    ) {
        return fail(400, 'invalid_request');
    }

    const resolved = await resolveClient(deps, body.client_id, 401);
    if (!resolved.ok) return resolved;

    const tokenHash = hashRefreshToken(token);
    const record = await deps.store.getRefreshToken(tokenHash);
    // Bound to the client it was issued to (OAuth 2.1 §4.3.1).
    if (!record || record.clientId !== body.client_id) return fail(400, 'invalid_grant');

    const resource = canonicalResource(deps, (body.resource as string | null) ?? record.resource);
    if (!resource || resource !== record.resource) {
        return fail(400, 'invalid_target', 'resource does not match the refresh token');
    }

    if (record.status === 'rotated') {
        // Grace: the immediately previous token (its successor still unused), within
        // REFRESH_GRACE_SECONDS, gets the same successor pair. Anything else is reuse.
        const grace = await graceReplay(deps, token, record, body.scope);
        if (grace) return grace;
        await revokeFamilyForReuse(deps, record);
        return fail(400, 'invalid_grant', 'refresh token was already used');
    }
    if (record.status !== 'active') return fail(400, 'invalid_grant');

    const grant = await liveGrant(deps, record.grantId);
    if (!grant) {
        await deps.store.revokeRefreshFamily(
            record.familyId,
            'grant_inactive',
            nowOf(deps).toISOString()
        );
        return fail(400, 'invalid_grant', 'grant no longer active');
    }
    if (refreshExpired(record, grant, nowOf(deps))) {
        return fail(400, 'invalid_grant', 'refresh token expired');
    }

    const effective = effectiveRefreshScope(record, body.scope, grant);
    if (!effective.ok) return effective;
    const scope = effective.data;

    const minted = await mintAccessToken(
        { ...deps.tokens, resourceUrl: resource },
        {
            grantId: grant.grantId,
            clientDid: grant.client.id,
            oauthClientId: record.clientId,
            scope,
        }
    );
    const nextToken = newRefreshToken();
    const next = refreshRecord({
        token: nextToken,
        familyId: record.familyId,
        grant,
        clientId: record.clientId,
        resource,
        scope: record.scope,
        now: nowOf(deps),
        absoluteExpiresAt: record.absoluteExpiresAt,
    });
    const response: TokenResponse = {
        access_token: minted.accessToken,
        token_type: 'Bearer',
        expires_in: minted.expiresIn,
        scope: minted.claims.scope,
        refresh_token: nextToken,
    };

    // Rotation is the commit point: one conditional store write (Neo4j: one transaction)
    // marks the old token rotated and creates the successor, or changes nothing. Only
    // after it commits is the pair sealed for the grace window and returned, so a failed
    // rotation leaves no successor anywhere. Of two concurrent refreshes one rotates; the
    // other sees `rotated` and gets the winner's pair through the grace checks.
    const rotated = await deps.store.rotateRefreshToken(tokenHash, next, nowOf(deps).toISOString());
    if (!rotated) {
        const current = await deps.store.getRefreshToken(tokenHash);
        const grace =
            current?.status === 'rotated'
                ? await graceReplay(deps, token, current, body.scope)
                : null;
        return grace ?? fail(400, 'invalid_grant');
    }
    try {
        await deps.kv.set(
            graceKey(tokenHash),
            sealGraceResponse(token, response),
            REFRESH_GRACE_SECONDS
        );
    } catch (error) {
        // The successor is committed and this response carries it; only a retry of the
        // old token loses its grace answer (and is then treated as reuse).
        console.error('hcp-oauth refresh grace write', error);
    }
    return { ok: true, data: response };
};
