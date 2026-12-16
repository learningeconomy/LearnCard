# HCP OAuth: AS + PRM + RS probe

Draft 3 §13 OAuth Interop Profile for LearnCard HCP. Spec pin
`b790561830702c067cd7810c96ee78dd3d84741c`.

## What this is

An access token **represents** an `HcpV1Grant` (`grant_id` + client DID in the JWT).
The live Neo4j/memory grant remains the authorization truth on every request (§13.6).
Tool arguments must **not** carry `grantId` (Taylor Q2).

This unit ships:

- Protected Resource Metadata at `/.well-known/oauth-protected-resource` (RFC 9728 / §13.5)
- Authorization Server Metadata at `/.well-known/oauth-authorization-server`
- Client ID Metadata Documents (an `https` client_id URL, `cimd.ts`) and, while
  `HCP_OAUTH_DCR_ENABLED` is on, dynamic client registration. Authorization Code + PKCE,
  then rotating refresh tokens (`refresh.ts`). Registered clients and refresh tokens
  are kept in the HCP store (`HcpV1OAuthClient` / `HcpV1RefreshToken` in Neo4j).
  Pending requests and codes are short-lived: in memory for the dev servers, in Redis
  in production (`kv.ts`, `createKvOAuthSessionStore`). An unknown `client_id` gets
  `invalid_client` with an `error_description` that says to register again.
- DID-authenticated consent in the LearnCard app (below)
- RS probe `GET /hcp/oauth/v1/probe` (bearer to grant metadata; not an MCP tool)

MCP tools + Unit 3 conformance live under `../mcp/`. Official `conformsTo` Part URIs remain unclaimed (see `../mcp/CONFORMANCE.md`).

## Spec and client compatibility

- A loopback `redirect_uri` (`http` on 127.0.0.1, `[::1]` or `localhost`) matches a
  registered one on any port (RFC 8252 §7.3); scheme, host, path and query must
  match. Other redirect URIs match exactly.
- Authorization responses and error redirects carry `iss` (RFC 9207); AS metadata
  says `authorization_response_iss_parameter_supported: true`.
- Every 401/403 Bearer challenge (MCP endpoint and probe) names `resource_metadata`
  and only the minimal read `scope` (`hcp:general_preferences:read`), so a client that
  copies the challenge asks for the least.
- The PRM lives at the RFC 9728 path-inserted URL for the resource
  (`/.well-known/oauth-protected-resource/mcp`) and at the root, and says
  `resource: <issuer>/mcp`. The bare origin is still accepted as `resource` while
  clients move over.

## Consent (DID-authenticated)

1. `GET /oauth/authorize` validates the client, redirect URI, PKCE and scopes (each must
   be in the PRM `scopes_supported`; an empty or missing `scope` means the minimal read
   set, `hcp:general_preferences:read`), keeps the
   pending request, and redirects to the tenant's consent URL (`https://<app>/connect-app?oauth_request=<ticket>`;
   the dev servers use `<consentAppUrl>/connect-app`).
2. The ticket is an ES384 JWT from the AS signer: `typ` `hcp-oauth-request`, `iss`
   = this AS, `aud` `urn:learncard:hcp:oauth-consent`, 10 minutes, with `request_id`,
   `client_id`, `client_name` (registered name, else `client_id`), `client_did`,
   `scope`, `resource`, and for display `client_kind`, `client_id_host` (CIMD),
   `redirect_host` and `localhost_only`. The app decodes it only for display.
3. LC-2461: the app signs the person in through ConsentFlow. It calls
   `hcp.v1.oauth.contract({ ticket })` (DID auth + challenge); the brain verifies the
   ticket and finds or creates the client's own contract: id
   `hcp-oauth-<sha256(client_did, categories)>`, owned by a private service profile
   (`hcp-oauth-<sha256(client_did)>`, reserved, DID = `client_did`), with `hcp` naming
   `client_did` as its one agent, the ticket's categories, read only, purpose
   `https://learncard.com/hcp/purposes/app-access`, duration `ongoing` (the longest the
   person may pick). The app opens the standard ConsentFlow confirmation (category
   toggles, purpose, and a 1 hour / 4 hours / 24 hours / until you stop sharing picker,
   default 1 hour; LC-2462). Accept creates the person's terms and issues a ConsentFlow
   grant to `client_did` from them for the picked duration (`allowHcpFromTerms` with
   `duration`). The grant's `expiresAt` ends it: every call and refresh after it is
   refused, and `ongoing` is a persistent grant with no expiry. The app then calls `hcp.v1.oauth.approveFromTerms({ ticket })`:
   the brain takes the caller's newest active ConsentFlow grant to `client_did` under
   that contract, issued since the ticket, and returns
   `<issuer>/oauth/consent/complete?assertion=<jwt>`. Someone with live terms gets
   Continue, which re-issues the grant from their saved terms. Don't allow calls
   `hcp.v1.oauth.deny({ ticket })`: it issues nothing and returns the same URL with a
   denial assertion (`error` `access_denied`, no `grant_id`). Either way the URL comes
   from the brain's config, never from the ticket. The older direct
   `hcp.v1.oauth.approve({ ticket, duration?, confirmOngoing? })` (grant for exactly the
   ticket's scopes, no terms) is still served but the app no longer calls it.
4. The assertion is an ES384 JWT: `typ` `hcp-consent`, `aud` = this AS's issuer,
   `sub` = the authenticated subject DID, `request_id`, `grant_id`, `jti`, 120 seconds.
5. `GET /oauth/consent/complete` verifies it and binds the grant only if its subject is
   the assertion's `sub`, it was issued to this OAuth client's DID, it is active, and
   it covers the requested scopes. A grant from ConsentFlow terms is read through the
   live terms first, and the token gets the requested scopes the terms allow (at least
   one, else `invalid_scope`), so a category the person turned off is never in it. The
   resource server and refresh re-read the terms on every use, so narrowing or
   withdrawing them takes effect at once. The pending request is taken on first use, so a
   replayed assertion fails.
6. Errors (RFC 6749 §4.1.2.1): once the client and its registered `redirect_uri` are
   validated (authorize's `invalid_scope`; any failure after a verified assertion names
   a pending request, including Don't allow and `server_error`), the AS redirects there
   with `error`, `error_description` and the original `state`, so the client stops
   waiting. An unknown client, unregistered `redirect_uri`, unknown/expired/replayed
   `request_id` or an assertion that does not verify names nothing it can trust: those
   answer JSON 400 and redirect nowhere.

Re-login (supersede): only a successful `/oauth/token` exchange revokes the person's
earlier active direct grants to the same client with exactly the same scopes, as
`superseded`. When the exchanged grant came from ConsentFlow, it also revokes the earlier
grants to that client under the same contract: `hcp.v1.grants.create` does not supersede
for a sign-in contract (owner id prefix `hcp-oauth-`), so an abandoned sign-in never cuts
off the host's working token. Approving, an issued but unredeemed code, or a failed exchange revokes
nothing, so the working grant survives. Only grants issued strictly before the
exchanged one are revoked, each by the store's conditional active->revoked transition,
so retries are no-ops and overlapping exchanges (even on separate instances) converge
on the newest grant without a lock.

OAuth client DID (`deriveOAuthClientDid`): `did:web:<issuer host, port as %3A>:hcp:oauth-clients:<client_id>`.
Keyless: the client never signs, the AS mints its tokens, and no DID document is
served. AS client ids (`hcp_oauth_<hex>`) are DID-safe; any other id would be replaced
by base64url(sha256(client_id)).

The brain and the AS use one signer (`oauthSigner()` in `../v1/ports.ts`): KMS when
`HCP_OAUTH_KMS_KEY_ID` is set, else a dev key derived from `HCP_OAUTH_TOKEN_SECRET`.
The local key is refused when NODE_ENV is production or any non-loopback tenant is
configured, so production cannot fall back to it. The brain approves sign-ins for
every `HCP_OAUTH_TENANTS` issuer, plus `HCP_OAUTH_ISSUER_URL` for a local AS. The dev servers read `HCP_OAUTH_ISSUER_URL` too (absolute
http(s); default `http://127.0.0.1:<port>`; one trailing slash dropped); set the same
value on both.

The old typed form (subject DID + grant id, no authentication) is served at
`/oauth/consent` only with `devTypedConsent: true` (dev servers:
`HCP_OAUTH_DEV_TYPED_CONSENT=1`), and construction throws if NODE_ENV is production.

## Production (LC-2464)

`../auth-server.ts` serves one AS + MCP resource per `HCP_OAUTH_TENANTS` entry from the
brain's `hcpAuth` Lambda, picked by exact `Host`; any other host gets 404.

```json
[
    {
        "host": "auth.learncard.app",
        "issuer": "https://auth.learncard.app",
        "consentOrigin": "https://learncard.app"
    }
]
```

`resource` defaults to `<issuer>/mcp` and `consentPath` to `/connect-app`. The parser
refuses anything the `hcpAuth` gateway can't serve: a public host must be `auth.<tenant>`
with an https issuer, `resource` can only be `<issuer>/mcp` (the gateway routes `ANY /mcp`),
and `consentOrigin` must be https. Only a loopback dev tenant (loopback issuer, NODE_ENV
not production) may use an http loopback consent origin.
Set `HCP_OAUTH_KMS_KEY_ID` in the same stage config to the key alias that
`serverless.yml` declares (`alias/<service>-<stage>-hcp-oauth-signing`). It is not in the
provider env, which is at its size budget; with public tenants and no key the AS
refuses to start rather than sign locally.

- Access tokens: ES384, header `typ: at+jwt` (RFC 9068), 15 minutes, `kid` = the RFC
  7638 thumbprint of the KMS public key, published at `/.well-known/jwks.json`.
- Signing key rotation: the signer resolves the alias with GetPublicKey, caches
  `{key ARN, kid, public key}`, and calls Sign with that key ARN, so a token's `kid`
  always names the key that signed it. Each instance re-resolves the alias every 5
  minutes, and the first unknown `kid` forces a lookup (then at most one per 30 seconds,
  and never during the 30 second retry backoff after a failed lookup). Rotation is
  staged. When a lookup sees the alias moved, the new key is published in the JWKS as
  `next` but does not sign yet. It starts signing 10 minutes later (refresh interval +
  the JWKS `max-age`), by which time every healthy instance publishes it and any JWKS
  response cached without it has expired. Each key records when a lookup last saw it as
  the alias target. A key only signs tokens that expire within the signing window of
  that sighting: refresh interval + switch delay + the longest token the signer is built
  for (`hcpMaxTokenLifetimeSeconds`, 15 minutes by default, so 30 minutes). If the
  current key can no longer sign a full-length token, `next` takes over early. A key
  that leaves the alias stays published and accepted for that same window. If lookups
  fail, the instance retries every 30 seconds and refuses to sign once a token would
  outlive the window. `createHcpOAuthApp` refuses an `accessTokenTtlSeconds` longer than
  its signer's `maxTokenLifetimeSeconds`. To rotate, create the new key, grant the
  Lambda role `kms:Sign` and `kms:GetPublicKey` on it, then repoint the alias. Keep the
  old key enabled for at least 40 minutes (switch delay + signing window). An instance
  that cold-starts after the repoint only knows the new key and signs with it at once,
  so during the first 10 minutes its tokens rely on peers' unknown-`kid` lookup, and it
  rejects old tokens until they expire (at most 15 minutes); clients recover with a
  refresh.
- CIMD (draft-03): `https` URL with a path, no fragment, credentials or dot segments;
  fetched with no redirects, JSON only, 5 KB, 3 s, to a public address only (special-use
  ranges refused, the vetted IP pinned); cached by `Cache-Control` between 5 minutes and
  24 hours, last good copy used for 7 days only on a transient failure. Documents with a
  secret, a symmetric or unsupported `token_endpoint_auth_method`, or a `client_id`
  other than their URL are refused with `invalid_client` (never a redirect).
- Refresh tokens: issued only if the client's `grant_types` include `refresh_token`
  (`offline_access` is accepted and ignored). Opaque `hcp_rt_...`, stored as SHA-256.
  Each use rotates in one store transaction that marks the old token rotated and creates
  its successor, or changes nothing; the new pair is sealed and returned only after that
  commits. The same token again within 30 seconds returns the same new pair (sealed in
  Redis under a key derived from the old token), after the same live-grant and expiry
  checks as a normal refresh. Any other reuse revokes the
  token family, not the grant, and records
  `https://learncard.com/hcp/v1/events/refresh-token-reuse` in the grant's audit trail.
  A temporary grant's tokens stop at the grant's expiry; ongoing grants get 14 days idle
  and 90 days absolute. Every refresh re-reads the live grant.

## How do I test this

### Automated

From `services/learn-card-network/brain-service`:

```bash
bunx vitest run --config vitest.config.ts src/hcp/oauth
# consent.test.ts: the app handoff, approve, complete, replay, revoke
bunx vitest run --config vitest.integration.config.ts test/hcp-v1.spec.ts
# hcp.v1.oauth.approve behind DID auth (testcontainers Neo4j)
bunx vitest run --config vitest.integration.config.ts test/hcp-oauth-prod.spec.ts
# production shape: MCP SDK client with a CIMD client_id over TLS, Redis, Neo4j,
# AWS SDK KMSClient against a local KMS endpoint, refresh and reuse
```

### Manual (free high port; does not restart Roadie)

```bash
cd services/learn-card-network/brain-service
bun --conditions=development src/hcp/oauth/dev-server.ts 18765
# prints baseUrl, subjectDid, grantId, and a curlPrm one-liner

curl -s http://127.0.0.1:18765/.well-known/oauth-protected-resource | jq .
curl -s http://127.0.0.1:18765/.well-known/oauth-authorization-server | jq .

# Full Authorization Code + PKCE to probe is covered by oauth.test.ts / consent.test.ts.
# Consent goes to the app at HCP_OAUTH_CONSENT_APP_URL. For the dev typed form
# (paste subjectDid + grantId), start with HCP_OAUTH_DEV_TYPED_CONSENT=1.
```

For Claude Code against real MCP tools, see `../mcp/README.md` (Unit 2). Unit 1 proves PRM, AS, token, and probe.

## Decisions (Unit 1)

| Topic                      | Choice                                                                                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Placement                  | `brain-service/src/hcp/oauth/` (HCP-specific AS). Not lifted into `@learncard/mcp` yet. Passport tokens are not grant-bound.                       |
| Token mint                 | Consent in the app issues a fresh grant to the OAuth client's derived DID; the token represents that grant.                                        |
| OAuth client vs HCP client | `client_id` = MCP host; JWT `sub` = `grant.client.id`.                                                                                             |
| Consent                    | LearnCard app `/connect-app` + ConsentFlow + `hcp.v1.oauth.approveFromTerms` (DID auth). Typed form only with `devTypedConsent`, never production. |
| Token alg                  | ES384 via `HcpTokenSigner`: KMS in production, a derived local key for dev and tests only (LC-2464).                                               |
| Q3 reportSharing           | Deferred to Unit 2 tools (expose real or not-implemented error; do not omit).                                                                      |
| Q4 createEntry WritePolicy | Spec path default; LC `canWrite` stays a marked extension when tools land.                                                                         |
| Q7 conformsTo              | Unit 3 suite landed; official Part URIs still unclaimed (§18.1 / CONFORMANCE.md).                                                                  |
