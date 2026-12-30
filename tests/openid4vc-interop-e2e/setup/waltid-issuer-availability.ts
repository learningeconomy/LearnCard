/**
 * walt.id issuer availability gate.
 *
 * Docker Hub no longer serves `waltid/issuer-api`. Since at least
 * 2026-12-21 every pull of `waltid/issuer-api:0.23.0` (by tag or by the
 * digest CI recorded on 2026-12-19) fails with "pull access denied ...
 * repository does not exist", and the Hub API returns 404 for the
 * repository. walt.id stopped publishing the legacy issuer when it
 * deprecated the v1 services; its replacement, `waltid/issuer-api2`,
 * is a different OID4VCI 1.0 service (admin API under `/issuer2/*`,
 * no `/openid4vc/jwt/issue`), so it cannot stand in for the legacy
 * image without rewriting this suite.
 *
 * Until a published legacy issuer image is available again, the
 * issuer container is not started (compose profile `waltid-issuer`)
 * and every spec that mints credentials from it is skipped with the
 * reason below. The walt.id verifier (`waltid/verifier-api:0.23.0`,
 * still published), the walt.id verifier request parsing in
 * `present.spec.ts`, and the EUDI verifier keep running.
 *
 * Set `WALTID_ISSUER_AVAILABLE=true` to re-enable the issuer specs
 * against an issuer that is already running (for example a locally
 * built one) with `E2E_MANAGE_DOCKER=false`.
 */
export const WALTID_ISSUER_AVAILABLE = process.env.WALTID_ISSUER_AVAILABLE === 'true';

export const WALTID_ISSUER_SKIP_REASON =
    '[interop] SKIP walt.id issuer specs: waltid/issuer-api is no longer published on Docker Hub ' +
    '(pull access denied, repository 404), and waltid/issuer-api2 is not API-compatible. ' +
    'The walt.id verifier, its request parsing, and EUDI checks still run.';
