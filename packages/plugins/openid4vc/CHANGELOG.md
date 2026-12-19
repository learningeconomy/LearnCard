# @learncard/openid4vc-plugin

## 1.0.7

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.7
    - @learncard/didkit-plugin@2.0.7
    - @learncard/vc-plugin@2.0.7

## 1.0.6

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.6
    - @learncard/didkit-plugin@2.0.6
    - @learncard/vc-plugin@2.0.6

## 1.0.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.5
    - @learncard/didkit-plugin@2.0.5
    - @learncard/vc-plugin@2.0.5

## 1.0.4

### Patch Changes

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/didkit-plugin@2.0.4
    - @learncard/core@11.0.4
    - @learncard/vc-plugin@2.0.4

## 1.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.3
    - @learncard/didkit-plugin@2.0.3
    - @learncard/vc-plugin@2.0.3

## 1.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.2
    - @learncard/didkit-plugin@2.0.2
    - @learncard/vc-plugin@2.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [[`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/didkit-plugin@2.0.1
    - @learncard/core@11.0.1
    - @learncard/vc-plugin@2.0.1

## 1.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Patch Changes

- Updated dependencies [[`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7)]:
    - @learncard/core@11.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/vc-plugin@2.0.0

## 0.4.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@10.0.1
    - @learncard/didkit-plugin@1.11.1
    - @learncard/vc-plugin@1.7.4

## 0.4.2

### Patch Changes

- [#2073](https://github.com/learningeconomy/LearnCard/pull/2073) [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Load the VCI / VP / SIOP implementation on the first async plugin call instead of at plugin init. The sync parsers stay eager. A failed load (for example a stale chunk after a deploy) is retried once and never cached: if the retry fails too, the call rejects with the original import error and the next call loads again.

- Updated dependencies [[`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/didkit-plugin@1.11.0
    - @learncard/core@10.0.0
    - @learncard/vc-plugin@1.7.3

## 0.4.1

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.46
    - @learncard/didkit-plugin@1.10.12
    - @learncard/vc-plugin@1.7.2

## 0.4.0

### Minor Changes

- [#1835](https://github.com/learningeconomy/LearnCard/pull/1835) [`3b23133f37568730dc3bc5274b36b18de84a6536`](https://github.com/learningeconomy/LearnCard/commit/3b23133f37568730dc3bc5274b36b18de84a6536) Thanks [@goblincore](https://github.com/goblincore)! - LC-2159: Add transport-neutral Digital Credentials API request parsing and response creation for the unsigned OpenID4VP SD-JWT profile. Responses enforce explicit request-bounded disclosures and bind holder proofs to the trusted origin and nonce without HTTP submission. Existing URI/direct-post transports are preserved.

    Support portable Ed25519 signing and verification on older Android WebViews while retaining JWK operation restrictions. Preserve JOSE verification for other supported issuer curves, including Ed448.

### Patch Changes

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/core@9.4.45
    - @learncard/vc-plugin@1.7.1

## 0.3.17

### Patch Changes

- Updated dependencies [[`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/vc-plugin@1.7.0
    - @learncard/core@9.4.44
    - @learncard/didkit-plugin@1.10.10

## 0.3.16

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.43
    - @learncard/didkit-plugin@1.10.9
    - @learncard/vc-plugin@1.6.9

## 0.3.15

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.42
    - @learncard/didkit-plugin@1.10.8
    - @learncard/vc-plugin@1.6.8

## 0.3.14

### Patch Changes

- Updated dependencies [[`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198)]:
    - @learncard/didkit-plugin@1.10.6
    - @learncard/core@9.4.41
    - @learncard/vc-plugin@1.6.7

## 0.3.13

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.40
    - @learncard/didkit-plugin@1.10.5
    - @learncard/vc-plugin@1.6.6

## 0.3.12

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.39
    - @learncard/didkit-plugin@1.10.4
    - @learncard/vc-plugin@1.6.5

## 0.3.11

### Patch Changes

- [#1646](https://github.com/learningeconomy/LearnCard/pull/1646) [`880014a5c2c19df944e8e59d6998a1031d4e5a0b`](https://github.com/learningeconomy/LearnCard/commit/880014a5c2c19df944e8e59d6998a1031d4e5a0b) Thanks [@goblincore](https://github.com/goblincore)! - Add opt-in encrypted verifier history with recording controls, bounded retention and exact deletion. Keep receipts outside credential indexes and suppress capture before viewing private history.

    OID4VP transport errors now expose stable codes and HTTP status without response URLs, fetch causes, verifier status text or response bodies. Consumers that previously inspected `VpSubmitError.body` or `.cause` must use `code` and `status`; successful submission responses still expose `body`.

    Capture consent from an owner-encrypted local snapshot without pre-send Cloud reads. Quarantine unreadable history, allow exact-ID recovery Clear, preserve future-dated/recent other-generation receipts, and share live eligibility/cancellation guards across flows. Known JARM failures expose an allowlisted `jarmCode`; unexpected response preparation failures use `internal_error` without private causes.

- Updated dependencies [[`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d)]:
    - @learncard/didkit-plugin@1.10.3
    - @learncard/core@9.4.38
    - @learncard/vc-plugin@1.6.4

## 0.3.10

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.37
    - @learncard/didkit-plugin@1.10.2
    - @learncard/vc-plugin@1.6.3

## 0.3.9

### Patch Changes

- Updated dependencies [[`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e)]:
    - @learncard/vc-plugin@1.6.2
    - @learncard/core@9.4.36
    - @learncard/didkit-plugin@1.10.1

## 0.3.8

### Patch Changes

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb)]:
    - @learncard/didkit-plugin@1.10.0
    - @learncard/core@9.4.35
    - @learncard/vc-plugin@1.6.1

## 0.3.7

### Patch Changes

- Updated dependencies [[`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce)]:
    - @learncard/vc-plugin@1.6.0
    - @learncard/core@9.4.34
    - @learncard/didkit-plugin@1.9.14

## 0.3.6

### Patch Changes

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

- Updated dependencies [[`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9)]:
    - @learncard/didkit-plugin@1.9.13
    - @learncard/core@9.4.33
    - @learncard/vc-plugin@1.5.13

## 0.3.5

### Patch Changes

- Updated dependencies [[`cb7aef7dfc028824e5093230c7e46d0376481e36`](https://github.com/learningeconomy/LearnCard/commit/cb7aef7dfc028824e5093230c7e46d0376481e36)]:
    - @learncard/didkit-plugin@1.9.12
    - @learncard/core@9.4.32
    - @learncard/vc-plugin@1.5.12

## 0.3.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.31
    - @learncard/didkit-plugin@1.9.11
    - @learncard/vc-plugin@1.5.11

## 0.3.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.30
    - @learncard/didkit-plugin@1.9.10
    - @learncard/vc-plugin@1.5.10

## 0.3.2

### Patch Changes

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`6796b321354ca870e4dfa3606719f9882221bc1b`](https://github.com/learningeconomy/LearnCard/commit/6796b321354ca870e4dfa3606719f9882221bc1b)]:
    - @learncard/didkit-plugin@1.9.9
    - @learncard/core@9.4.29
    - @learncard/vc-plugin@1.5.9

## 0.3.1

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.28
    - @learncard/didkit-plugin@1.9.8
    - @learncard/vc-plugin@1.5.8

## 0.3.0

### Minor Changes

- [#1416](https://github.com/learningeconomy/LearnCard/pull/1416) [`4d08fc205de61058235707cfd6d2db4465f8ec9e`](https://github.com/learningeconomy/LearnCard/commit/4d08fc205de61058235707cfd6d2db4465f8ec9e) Thanks [@Custard7](https://github.com/Custard7)! - Bring the OID4VP (presentation) holder flow in line with OpenID4VP 1.0 final.

    - Reject requests carrying `transaction_data` we can't honor with a typed `invalid_transaction_data` error, instead of silently presenting without binding it (§8.4/§8.5).
    - Negotiate encrypted (JARM) responses per 1.0: content-encryption from `encrypted_response_enc_values_supported` with the `A128GCM` default, and the JWE key-wrap `alg` taken from the chosen verifier JWK (§8.3). The pre-1.0 `authorization_encrypted_response_alg`/`_enc` fields are still honored as a `[jarm-compat]` fallback.
    - Require the `nonce` claim in signed Request Objects (§5.2) rather than defaulting it to empty.
    - Accept the canonical `decentralized_identifier:` client-id prefix (§5.9.3), normalized to the internal `did` prefix; the bare `did:` form still works.
    - Parse `verifier_info` (§5.11) and `request_uri_method` (§5.10) from both query-param and signed Request Object forms.
    - Support the `x509_hash` client-id prefix (§5.9.3): the leaf certificate's base64url SHA-256 must equal the `client_id`.
    - Support `request_uri_method=post` (§5.10): the wallet POSTs a fresh `wallet_nonce` to the request URI and requires the signed Request Object to echo it.

    DCQL remains the 1.0 query path; PEX (`presentation_definition`) is retained as `[pex-compat]` backward support for pre-1.0 verifiers.

    Still not implemented (verifiers using these are cleanly rejected): the `openid_federation` and `verifier_attestation` client-id prefixes, actually binding `transaction_data` into a presentation (we reject requests that carry it), and the Digital Credentials API response modes (`dc_api`/`dc_api.jwt`).

- [#1416](https://github.com/learningeconomy/LearnCard/pull/1416) [`4d08fc205de61058235707cfd6d2db4465f8ec9e`](https://github.com/learningeconomy/LearnCard/commit/4d08fc205de61058235707cfd6d2db4465f8ec9e) Thanks [@Custard7](https://github.com/Custard7)! - Update the OID4VCI holder flow to OID4VCI 1.0 (final), keeping Draft 13 support.

    - Issuer and `oauth-authorization-server` metadata are now discovered by inserting the well-known segment between the host and path (§12.2.2 / RFC 8414). This fixes discovery against issuers whose identifier carries a path.
    - The credential request sends the 1.0 shape (`credential_configuration_id` + a `proofs` array) by default.
    - Draft 13 issuers remain supported: metadata discovery falls back to the legacy append-style well-known URL, and when that fallback fires the plugin sends the Draft 13 credential request shape (`format` + `credential_definition` + singular `proof`). The spec revision is detected once during discovery. All Draft-13-specific code is isolated in `vci/draft13-compat.ts` for easy removal once the ecosystem migrates.

## 0.2.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.27
    - @learncard/didkit-plugin@1.9.7
    - @learncard/vc-plugin@1.5.7

## 0.2.4

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/didkit-plugin@1.9.6
    - @learncard/vc-plugin@1.5.6

## 0.2.3

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299)]:
    - @learncard/core@9.4.25
    - @learncard/didkit-plugin@1.9.5
    - @learncard/vc-plugin@1.5.5

## 0.2.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.24
    - @learncard/didkit-plugin@1.9.4
    - @learncard/vc-plugin@1.5.4

## 0.2.1

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.23
    - @learncard/didkit-plugin@1.9.3
    - @learncard/vc-plugin@1.5.3

## 0.2.0

### Minor Changes

- [#1264](https://github.com/learningeconomy/LearnCard/pull/1264) [`fb74ceeea96438ddff92a78bbaf08806fa3147a4`](https://github.com/learningeconomy/LearnCard/commit/fb74ceeea96438ddff92a78bbaf08806fa3147a4) Thanks [@Custard7](https://github.com/Custard7)! - Implement OID4VCI 1.0 Final §7.1 nonce_endpoint flow. When a credential issuer advertises `nonce_endpoint` in its metadata, the plugin now POSTs to it to fetch a fresh c_nonce before building the proof JWT, instead of relying on the (now-deprecated) c_nonce in the token response. Falls back to the legacy token-response c_nonce when no nonce_endpoint is present. Unblocks issuance from the EUDI reference issuer (https://issuer.eudiw.dev/) which is strict-Final and omits c_nonce from token responses.

- [#1264](https://github.com/learningeconomy/LearnCard/pull/1264) [`fb74ceeea96438ddff92a78bbaf08806fa3147a4`](https://github.com/learningeconomy/LearnCard/commit/fb74ceeea96438ddff92a78bbaf08806fa3147a4) Thanks [@Custard7](https://github.com/Custard7)! - Split OID4VCI auth-code flow into two retry-safe phases. New plugin methods `exchangeAuthCodeForToken` and `requestCredentialsFromAuthCodeToken` let the resilient wrapper exchange the OAuth code exactly once and reuse the resulting access_token across signer-axis retries. Fixes a bug where the orchestrator's did:web → did:key fallback would fail with `invalid_grant: Code inactive` when EUDI (and other RFC 6749-strict issuers) rejected the second exchange attempt. `completeCredentialOfferAuthCode` continues to work as a one-shot convenience method.

    Pre-authorized-code issuance now exposes the same split via `exchangePreAuthCodeForToken` and `requestCredentialsFromPreAuthToken`, allowing resilient signer fallback to reuse a single-use pre-auth token exchange before storing credentials.

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - Slice 2b + 2c — SD-JWT-VC plumbed end-to-end into the LearnCard SDK with real verification at both receipt and display time.

    **`@learncard/sd-jwt-vc-plugin`** — adds a `verifyCredential` extension method following the same `VerifyExtension` pattern used by `@learncard/expiration-plugin`. When the credential's `proof.type` is `SdJwtCompactProof`, it routes through the SD-JWT-aware verifier (DID resolution + disclosure-hash check + issuer signature); everything else falls through to the chained vc-plugin / DIDKit verifier. The wallet's existing `learnCard.invoke.verifyCredential(vc)` call site (`VCDisplayCardWrapper2`) gets correct SD-JWT-VC verification with **zero changes to vc-plugin** and zero app-side branching. This closes the silent-pass hole where DIDKit returned `{ errors: [] }` for unknown proof types.

    **`@learncard/openid4vc-plugin`** — when an OID4VCI issuer returns a `dc+sd-jwt` or `vc+sd-jwt` credential, the wallet now:

    - Delegates parse to the sd-jwt-vc plugin via `learnCard.invoke.parseSdJwtVc()` at runtime (no hard dep; throws a clear `unsupported_format` if the plugin isn't installed).
    - Synthesizes a W3C-VC-shaped object (`type: ['VerifiableCredential', 'SdJwtVcCredential']`) so the wallet's existing store/index/read pipelines work without per-format branches. The original compact SD-JWT is preserved under `proof.jwt`; the `vct` is exposed under the `sdJwtVct` extension field.
    - Routes category resolution through `learnCard.invoke.categorizeSdJwtVct(vct)` when the SD-JWT vc is detected; falls back to the existing W3C-`type[]` heuristic otherwise.

    **`@learncard/init`** — every seed-based initializer (`learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`) now auto-wires the sd-jwt-vc plugin alongside openid4vc. Existing apps pick up SD-JWT-VC support on upgrade with **no code changes**.

    Tested via mocked-plugin unit tests in `openid4vc/src/vci/store.test.ts` (delegation, fallback, missing-plugin failure, legacy `vc+sd-jwt` format). Manual smoke against walt.id documented in the sd-jwt-vc README.

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - SD-JWT-VC holder presentation (Slice 3) — selective disclosure, KB-JWT signing, and per-claim consent UI.

    ## What changed

    ### `@learncard/sd-jwt-vc-plugin`
    - New `learnCard.invoke.presentSdJwtVc(compact, options)` method. Takes a stored compact SD-JWT-VC plus the verifier's audience+nonce and the user-chosen disclosure frame; returns the holder-bound compact `<JWT>~<disclosures>~<KB-JWT>?` presentation that the wallet POSTs as `vp_token`.
    - New `createEd25519KbSigner({ privateJwk })` utility — builds a `@sd-jwt/types.Signer`-shaped KB-JWT signer from an Ed25519 OKP private JWK. Mirrors the existing `createJoseEd25519Signer` in `openid4vc/vci/proof.ts` but emits the KB-JWT signature segment (no compact envelope), as the underlying `@sd-jwt/sd-jwt-vc` library expects.
    - KB-JWT (`typ: 'kb+jwt'`, `alg: 'EdDSA'`) is built only when the source credential has a `cnf` binding (RFC 9901 §4.3 / draft-ietf-oauth-sd-jwt-vc-16 §3.5). The library computes `sd_hash` over the compact form internally; we provide `aud`, `nonce`, `iat`.
    - The plugin re-honors the source credential's `_sd_alg` (RFC 9901 §4.2.4) so KB-JWT hashes match what the issuer pinned.
    - `presentSdJwtVc` is exported as a plugin method and from the package's public entry point.
    - Unit tests cover: KB-JWT shape, selective-disclosure filtering, present-without-cnf, missing audience/nonce/kbSigner errors, signer factory negative cases, plugin surface integration.

    ### `@learncard/openid4vc-plugin`
    - `BuiltDcqlPresentation` is now a discriminated union (`kind: 'vp' | 'sd-jwt-vc'`). VP entries carry the unsigned VP envelope as before; SD-JWT-VC entries carry the source compact + disclosure frame and skip the W3C VP envelope entirely (per OID4VP §6.1.1 — the SD-JWT compact IS the presentation, no JWT-VP wrapper).
    - `VpFormat` widened to include `'dc+sd-jwt' | 'vc+sd-jwt'`. `signPresentation` routes SD-JWT entries through a new `helpers.sdJwtPresenter` callback instead of `jwtSigner` / `ldpVpSigner`. PEX submission descriptors for SD-JWT use `path: '$'`.
    - `ChosenCredential.disclose?` and `DcqlChosenCredential.disclose?` accept an `SdJwtDiscloseFrame` (structurally compatible with `@sd-jwt/types.PresentationFrame`). The UI populates this; it flows through `buildPresentation`/`buildDcqlPresentations` → `signPresentation`/`signDcqlPresentations` → the SD-JWT presenter callback → `learnCard.invoke.presentSdJwtVc`.
    - New `SdJwtDiscloseFrame` and `SdJwtPresenter` public types (exported from `vp/index.ts` and the package root).
    - New `BuiltDcqlVpPresentation`, `BuiltDcqlSdJwtPresentation`, and `DcqlSignError` exports.
    - `presentCredentials` (both DCQL and PEX routes) now wires `buildSdJwtPresenter(learnCard)` into the signing helpers when SD-JWT entries are present. This presenter constructs an Ed25519 KB-JWT signer inline using the host LearnCard's primary keypair (the same key used for VCI proof-of-possession and VP signing, matching the `cnf.jwk` issuers embed at claim time) and forwards to `learnCard.invoke.presentSdJwtVc` via runtime feature-detect — no hard import of the sd-jwt-vc plugin, preserving the Slice 2b convention.
    - Mixed PEX submissions (one SD-JWT VC + one W3C VC in the same submission) are explicitly rejected with `unknown_credential_format`; multi-SD-JWT PEX submissions are rejected the same way. DCQL with mixed formats is fully supported (one VP per query id). These restrictions match how walt.id, Sphereon, and EUDI verifiers compose their requests in practice; multi-format PEX is tracked as a follow-up.
    - `inferCredentialFormat` now detects SD-JWT-VC: compact strings matching `<jwt>~` shape and W3C-VC objects with `proof.type === 'SdJwtCompactProof'` resolve to `dc+sd-jwt`.
    - New unit tests across `dcql/build.test.ts`, `dcql/respond.test.ts`, and `vp/sign.test.ts` cover the SD-JWT passthrough kind, missing presenter/source diagnostics, presenter error wrapping, and mixed DCQL VP+SD-JWT responses.

    ### `apps/learn-card-app` (no version bump — internal app)
    - `Oid4vpExchange.tsx` and `RequestConsent.tsx` extended with per-claim consent UI for SD-JWT-VC credentials in the OID4VP flow.
    - `ConsentPicks` is now `{ row: Record<string, number>; disclose: Record<string, SdJwtDiscloseFrame> }`. The consent screen detects SD-JWT-VCs in the user's picks, fetches their disclosable claims via `learnCard.invoke.parseSdJwtVc`, and renders a "Claims to share" section with one checkbox per disclosable claim (pre-checked, deselectable). Required claims (issuer, vct, expiration, etc.) are shown as read-only summary entries.
    - Selections flow into `ChosenCredential.disclose` / `DcqlChosenCredential.disclose`, which the plugin pipes through to `presentSdJwtVc`.
    - AGENTS.md UI/UX compliance: native `<input type="checkbox">` (no IonCheckbox), grayscale/emerald tokens only, Lucide icons + inline SVG dots (no emoji), `rounded-[20px]` button shape, emerald spinner pattern for in-flight parse states.

    ## Verified
    - Tests: `sd-jwt-vc` 82/82, `openid4vc` 490/490, `learn-card-init` 52/52.
    - LSP diagnostics clean on every changed file.
    - All three packages build clean (`tsc -p tsconfig.json`).

    ## Acceptance criteria

    From the Week 3 row of `internal-docs/SD-JWT-Build-Plan.md`:

    - [x] DCQL response shape matches OID4VP §6.4 (vp_token is a record keyed by `credential_query_id`, no `presentation_submission`).
    - [x] Per-claim consent screen renders all disclosable claims and respects user deselections.
    - [x] KB-JWT (typ=kb+jwt, alg=EdDSA) generated only when the source credential has `cnf`; required claims `aud`/`nonce`/`iat`/`sd_hash` all set.
    - [x] Tampered disclosures and KB-JWT validation are gated by the existing Slice 1 verifier (Slice 4 hardens this with status-list checks).
    - [x] Unit coverage ≥ 80% on new code paths.

    The walt.id live-verifier smoke test is a manual follow-up (documented in the sd-jwt-vc README); the unit test coverage exercises the same wire shape via the local SDJwtVcInstance test fixture.

### Patch Changes

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - Wire SD-JWT-VC verification through the wallet's existing `verifyCredential` chain — closes the silent-pass gap where DIDKit returned `{ errors: [] }` for any proof type it didn't recognize.

    The sd-jwt-vc plugin now implements `VerifyExtension` (same pattern as `expiration-plugin`), composing its own `verifyCredential` into the chain. When called:

    - Credentials with `proof.type === 'SdJwtCompactProof'` (the marker `synthesizeSdJwtVc` sets on credentials received via OID4VCI) are routed to the SD-JWT-aware verifier — issuer DID resolution, signature check, disclosure hash integrity, assertion-method enforcement.
    - All other credentials fall through to the previously-chained `verifyCredential` (vc-plugin / didkit) unchanged.

    Plugin install order matters: the sd-jwt-vc plugin must be added **after** vc-plugin and any other `VerifyExtension`-providing plugins (e.g., expiration-plugin). The `@learncard/init` seed-based initializers already do this.

    The OID4VCI receipt path (`synthesizeSdJwtVc` in openid4vc) now also verifies the issuer signature at receipt time — bad credentials land in `result.failures` instead of being silently stored. Display-time verification via `verifyCredential` is the canonical re-check; receipt-time verification is defense-in-depth.

    The companion `JwtProof2020` silent-pass behaviour for OID4VCI-received `jwt_vc_json` credentials is a pre-existing gap and is tracked as a separate follow-up.

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083)]:
    - @learncard/core@9.4.22
    - @learncard/didkit-plugin@1.9.2
    - @learncard/vc-plugin@1.5.2

## 0.1.2

### Patch Changes

- [#1256](https://github.com/learningeconomy/LearnCard/pull/1256) [`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Node ESM consumers (e.g. `@learncard/init`'s published ESM bundle) being unable to resolve named exports from these plugins.

    These packages previously declared only `main` (CJS shim) and `module` (ESM bundle) without an `exports` map. Node ESM does not honor the `module` field, so it fell back to the CJS shim — a conditional `module.exports = require(...)` re-export that `cjs-module-lexer` cannot statically analyze, causing `SyntaxError: Named export 'X' not found` for every downstream ESM consumer.

    Each affected plugin now:

    - declares `"type": "module"`,
    - ships its CJS shim as `dist/index.cjs` (renamed from `.js`) and bundle outputs as `.cjs`,
    - exposes a proper `exports` map with `import` → ESM bundle, `require` → CJS shim, and `types` → `.d.ts`.

    No runtime behavior changes for existing consumers; bundlers that read `module` continue to work, and CJS `require()` callers continue to load the same shim under a new extension.

    This change is verified by two new CI surfaces:

    - `bun run validate-packages` runs `publint` + `@arethetypeswrong/cli` against every published `@learncard/*` package's built `dist/`. Catches missing `exports` maps, dangling file paths, condition ordering bugs, ESM-file-as-CJS extension mistakes, and the `workspace:*` protocol-leakage incident class statically, before publish.
    - `.github/workflows/smoketest-npm-packages.yml` now also probes every published plugin's ESM + CJS export surface directly (not just `@learncard/init` transitively) and bundles a trivial consumer with esbuild to catch bundler-resolution-only regressions.

    Follow-up work tracked as advisory failures in both surfaces (not gating CI until fixed): `@learncard/ceramic-plugin`, `@learncard/didkey-plugin`, `@learncard/helpers`, `@learncard/idx-plugin`, `@learncard/lca-api-plugin`, `@learncard/learn-cloud-plugin`, `@learncard/network-plugin`, `@learncard/simple-signing-plugin` each have pre-existing publish-time bugs (CJS-only transitive deps imported via named ESM, dynamic `require()` in ESM bundles, or unmigrated upstream packages).

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/didkit-plugin@1.9.1
    - @learncard/vc-plugin@1.5.1
    - @learncard/core@9.4.21

## 0.1.1

### Patch Changes

- Updated dependencies [[`7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b`](https://github.com/learningeconomy/LearnCard/commit/7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b)]:
    - @learncard/didkit-plugin@1.9.0
    - @learncard/vc-plugin@1.5.0
    - @learncard/core@9.4.20

## 0.1.0

### Minor Changes

- [#1201](https://github.com/learningeconomy/LearnCard/pull/1201) [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b) Thanks [@Custard7](https://github.com/Custard7)! - Initial release of `@learncard/openid4vc-plugin` (OpenID4VCI + OpenID4VP + SIOPv2 + DCQL + JARM holder support). Auto-wired into every seed-based initializer in `@learncard/init`, so hosts pick it up on upgrade without code changes.

    - PEX matching uses the platform's native `RegExp` behind `safe-regex` + a 512-char pattern cap, keeping the plugin bundleable into browser wallets without polyfills.
    - Bitstring Status List revocation/suspension checking is delegated to `@learncard/didkit-plugin` — `lc.invoke.verifyCredential(vc)` automatically validates `BitstringStatusListEntry` / `StatusList2021Entry` / `RevocationList2020` entries when the credential carries a `credentialStatus`.

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.19
    - @learncard/didkit-plugin@1.8.10
    - @learncard/vc-plugin@1.4.15
