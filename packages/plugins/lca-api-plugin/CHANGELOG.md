# lca-api-plugin

## 6.0.3

### Patch Changes

- [#2359](https://github.com/learningeconomy/LearnCard/pull/2359) [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c) Thanks [@Custard7](https://github.com/Custard7)! - Retry a transcript issuer's transient failures durably. When the issuer is unreachable before the request is sent, or answers 429, 502, 503 or 504, the request stays `requested` with `issuerRetry` set, and the new `transcriptIssuerRetry` scheduled job (every minute, 60-second timeout, new attempts only in its first 30 seconds) re-sends it with the same `jti`/`request_id` in a freshly signed assertion: up to 6 attempts in all, backing off from 30 seconds to 8 minutes, honoring `Retry-After` between 30 seconds and 15 minutes. A 409 on a retry means the issuer already has it. A delivery stops the retries; running out of attempts marks the request `failed`. `transcripts.request` and `transcripts.getStatus` return `retrying: true` meanwhile, and the app says "We're getting your transcript from your school. We'll let you know." instead of an error. A timeout after sending is still kept as `requested` and never retried.

    Only requests the issuer answered (accepted, `none_yet`, or ambiguous) count toward the per-account budget of 5 per hour; a separate cap of 15 raw attempts per hour, the lock, and dedupe (which now also covers a request still being retried) keep abuse protection.

- [#2357](https://github.com/learningeconomy/LearnCard/pull/2357) [`d531879761ef2dba8eed48eaffa602f315c4c488`](https://github.com/learningeconomy/LearnCard/commit/d531879761ef2dba8eed48eaffa602f315c4c488) Thanks [@Custard7](https://github.com/Custard7)! - Link a delivered transcript to its request on the server. When the network delivers a credential from a configured transcript issuer's profile, lca-api records `deliveredAt` (the network's `sent` time) and `deliveredCredentialUri` on the recipient account's open request, using only authenticated facts: the sender profile, the recipient and the delivery time (at most 5 minutes before the request). Linking never overwrites a link, never touches a received request, and never fails notification ingest. `transcripts.getStatus` exposes both fields, and a scheduled check (`transcriptDeliveryReconciler`, every 15 minutes) logs `transcripts.delivery.unclaimed` with counts only when a linked delivery is still not received after 15 minutes.

    The app claims exactly the linked credential (still checking its issuer DID, `ClrCredential` type, subject and verification) and falls back to scanning when there is no link or the linked credential fails those checks. The transcript card shows "Arrived, adding it to your Passport" as soon as a delivery is linked.

- [#2359](https://github.com/learningeconomy/LearnCard/pull/2359) [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c) Thanks [@Custard7](https://github.com/Custard7)! - Tier how an arriving transcript is judged: first whether it is this request's transcript (sender profile, issuer DID, `ClrCredential`, delivered after the request, request-ID echo), then how well it verifies. A transient or inconclusive verification problem (DID resolution, status-list fetch, network, JSON-LD context load, unrecognized errors) is retried and never cached as a rejection; after 3 inconclusive checks over at least 30 seconds the transcript is accepted anyway, and the viewer shows each record's verification status. A definitive problem (wrong subject, missing or bad signature, revoked, suspended, expired) is never claimed: the card and request flow say "We received a record from your school but couldn't confirm it" and offer **Request Again**, which replaces that request inside the dedupe window (`transcripts.request` takes an optional `replaceRequestId`; budget and lock still apply). `classifyVerificationProblems` in `learn-card-base` is the shared classifier, using the same evidence rules as the CLR viewer.

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a)]:
    - @learncard/types@7.7.0
    - @learncard/lca-api-client@2.0.1
    - @learncard/core@11.0.7
    - @learncard/init@5.0.3
    - @learncard/didkit-plugin@2.0.7

## 6.0.2

### Patch Changes

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/lca-api-client@2.0.1
    - @learncard/core@11.0.6
    - @learncard/init@5.0.2
    - @learncard/didkit-plugin@2.0.6

## 6.0.1

### Patch Changes

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/lca-api-client@2.0.0
    - @learncard/core@11.0.5
    - @learncard/init@5.0.1
    - @learncard/didkit-plugin@2.0.5

## 6.0.0

### Major Changes

- [#2248](https://github.com/learningeconomy/LearnCard/pull/2248) [`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Derive secp256k1 private keys from seeds using labelled HKDF-SHA256 instead of raw seed bytes, and make the Ethereum plugin opt-in (off by default) in `@learncard/init`.

    - `@learncard/didkey-plugin`: derive secp256k1 keys via HKDF-SHA256 (fixed salt `learncard/v1/kdf`, info label `learncard/v1/secp256k1`, 32-byte output, deterministic counter retry on invalid scalars) and export the fixed-registry helpers `SEED_KDF_REGISTRY`, `SeedKdfPurpose`, `SEED_KDF_SALT`, `SECP256K1_KDF_LABEL`, `deriveKeyBytesFromSeed`, `deriveSecp256k1KeyBytesFromSeed`, and `isValidSecp256k1Scalar`. **Breaking:** secp256k1 private keys, secp256k1 DIDs (`did:key:zQ3s...`, `did:pkh`, `did:ethr`), and Ethereum addresses derived from a seed change. Ed25519 keys and `did:key:z6Mk...` values are unchanged. All-zero seeds (`'0'`, `'0'.repeat(64)`) are still accepted when deriving from an existing seed and keep the same ed25519 keys and DIDs. The new `assertNewSeedIsStrong` export rejects them, and only new-seed creation calls it (the CLI's `generateRandomSeed`). **Restore and rollout:** `restoreLearnCardFromBundle` and `initLearnCard({ seed })` preserve the Ed25519 key and DID only; the secp256k1 key and the secp256k1 / Ethereum DIDs and addresses derived from it change, and enabling `ethereumConfig` does not bring back the old address. Legacy secp256k1 and Ethereum users should record `id.did('ethr')` and `invoke.getEthereumAddress()`, move funds, and re-point DIDs before upgrading. Keep the encrypted wallet backup and migrate from the trusted pre-upgrade wallet; never export raw key material. See the export and import how-to guide.
    - `@learncard/init`: stop installing `@learncard/ethereum-plugin` by default in `learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`, and `initLearnCard`. Pass `ethereumConfig` (e.g. `{}` or `{ network: 'sepolia' }`) to opt in.
    - `@learncard/lca-api-plugin`: **Breaking:** `LCALearnCard` and `initLCALearnCard()` inherit `@learncard/init`'s default wallet shape and no longer include the Ethereum plugin or its methods by default. Pass `ethereumConfig` to `initLCALearnCard()` to opt in; it now has default and Ethereum overloads mirroring `initLearnCard`, and returns the new `LCALearnCardWithEthereum` type.
    - `@learncard/cli`: omit optional Ethereum plugin methods from the default `call --list` catalog and require `--chain <name>` to enable the Ethereum plugin for Ethereum methods. New identities also reject an all-zero seed via `assertNewSeedIsStrong`; existing seeds in `.env` are never re-checked.
    - `@learncard/learn-cloud-plugin`: keep the legacy LearnCloud index-field HMAC key byte-identical to main. The seed comes from the `getKey` of the plugin that owns the active `id.keypair('secp256k1')` (found the way core routes the ID plane, not the last-plugin-wins `invoke.getKey`), and is used only when that active key is exactly the key `@learncard/didkey-plugin` derives from the seed (DIDKey wallets, including did:web wallets built from a seed); then the input is base64url of the zero-padded 32 seed bytes, which is what raw-seed `secp256k1.d` was. In every other case (no `getKey`, a `getKey` that throws or can't export the seed, an unrelated `getKey`, imported or custom keys) the active `secp256k1.d` is used as before. Existing index hashes do not change. Adds a runtime dependency on `@learncard/didkey-plugin` for the HKDF helper.
    - `@learncard/didkit-plugin` / `@learncard/didkit-plugin-node`: document `generateSecp256k1KeyFromBytes` as hazmat (do not pass a LearnCard seed); no behavior change.

### Patch Changes

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/init@5.0.0
    - @learncard/didkit-plugin@2.0.4
    - @learncard/types@7.4.0
    - @learncard/lca-api-client@2.0.0
    - @learncard/core@11.0.4

## 5.0.1

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/lca-api-client@2.0.0
    - @learncard/core@11.0.3
    - @learncard/init@4.0.3
    - @learncard/didkit-plugin@2.0.3

## 5.0.0

### Major Changes

- [#2082](https://github.com/learningeconomy/LearnCard/pull/2082) [`e5c660c32b04275f25975a2a350176fd395d93fb`](https://github.com/learningeconomy/LearnCard/commit/e5c660c32b04275f25975a2a350176fd395d93fb) Thanks [@Custard7](https://github.com/Custard7)! - ClassLink account continuity (LC-2409), server side. lca-api now enforces who may add a ClassLink personal email (`CLASSLINK_ACCOUNT_CONTINUITY_ENABLED`, off by default; `CLASSLINK_ACCOUNT_CONTINUITY_DEFAULT`; per-district `accountContinuity`) and refuses with a stable reason code. When eligible, verifying a personal email promotes it to the account's sign-in email and returns a custom token to sign back in. An independently held real sign-in address is preserved, and a stored alias is kept distinct from the working sign-in address. On demotion the school identity uses its synthetic address; the school email keeps signing in through an alias while the district trusts it and the student used ClassLink within `schoolEmailAliasMaxIdleDays` (default 365, per district, 0 turns it off). Email-code login, network hand-off and the Keycloak bridge (which now requires `email_verified`) resolve users through one helper. New routes: `classlink.getAccountContinuity` and `classlink.removePersonalEmail`, with matching `lca-api-plugin` methods. Recovery tokens now record `proof: 'email-otp'`. Escrow records a digest of the sealed contact (remote mode) so continuity can ask a PIN account to confirm its PIN and re-seal to the new email; confirming is limited to 5 an hour, 10 failed per PIN and 2 uncommitted share versions. Security notices also go to the school address while its alias is live, including a new `escrow-reset-started` email template when a PIN reset starts. Deleting an account or its ClassLink data demotes only the promotion owned by that identity. Already-authorized interrupted account deletions are retried by a bounded server job. Changing or removing the sign-in email needs a ClassLink or sign-in-email code sign-in in the last 24 hours (reason `recent_sign_in_required`) and sends a new `sign-in-email-changed` notice to the previous address and the school address. `classlink.getAccountContinuity` no longer writes; it reports `reconcilePending`, and the new `classlink.reconcilePersonalEmail` mutation (plugin `classlinkReconcilePersonalEmail`) undoes an interrupted change.

    **SDK compatibility:** `classlinkStartPersonalEmail`, `classlinkVerifyPersonalEmail` and `classlinkRemovePersonalEmail` now require a `session` proof from the current Firebase or Keycloak device session. Refresh the proof at mutation time, and prompt the user to sign in again when it is unavailable or no longer recent. The server never trusts another device’s sign-in for this operation.

### Patch Changes

- Updated dependencies [[`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/types@7.2.0
    - @learncard/lca-api-client@2.0.0
    - @learncard/core@11.0.2
    - @learncard/init@4.0.2
    - @learncard/didkit-plugin@2.0.2

## 4.0.1

### Patch Changes

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/types@7.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/lca-api-client@2.0.0
    - @learncard/core@11.0.1
    - @learncard/init@4.0.1

## 4.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Patch Changes

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7)]:
    - @learncard/types@7.0.0
    - @learncard/core@11.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/init@4.0.0
    - @learncard/lca-api-client@2.0.0

## 3.0.1

### Patch Changes

- [#2162](https://github.com/learningeconomy/LearnCard/pull/2162) [`ce5c1275dc9dcf0e8b5e64651fc999658478ff45`](https://github.com/learningeconomy/LearnCard/commit/ce5c1275dc9dcf0e8b5e64651fc999658478ff45) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fetch the LCA API encryption key once at startup. When the wallet's profile loaded, the plugin fetched the did:web key and then signed in with a second new client to fetch the same key again. Every `hash` and `decryptDagJwe` call waits on that startup, so LearnCloud index queries (Passport and Home counts included) waited on two extra LCA API round trips. The plugin now reuses the key and client it already has.

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/init@3.0.1
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@10.0.1
    - @learncard/didkit-plugin@1.11.1

## 3.0.0

### Major Changes

- [#2045](https://github.com/learningeconomy/LearnCard/pull/2045) [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586) Thanks [@goblincore](https://github.com/goblincore)! - Stop installing the backend services and React Native tooling with the SDK.

    - `@learncard/network-brain-client` and `@learncard/learn-cloud-client` no longer depend on `@learncard/network-brain-service` / `@learncard/learn-cloud-service`. Workspace development continues to resolve their source without a build. Release manifest preparation removes that source-only development condition, so published entry points use built JavaScript and bundled declarations under both default and development conditions. The brain client bundles its helper runtime dependencies in ESM and CommonJS. The declarations contain the router types they need, so consumers type-check without the server packages. `@learncard/learn-cloud-client` also exports `Filter`, which `@learncard/learn-cloud-plugin` now imports from there.
    - `@learncard/core`, `@learncard/crypto-plugin` and `@learncard/lca-api-plugin` no longer depend on `isomorphic-webcrypto`, which pulled in Expo and React Native through its optional dependencies. They use the platform's `globalThis.crypto` (Node.js 20+, every current browser). **Breaking for environments without WebCrypto** (React Native, Node.js 18 and older): they must now load a WebCrypto polyfill before initializing LearnCard; `learnCard.invoke.crypto()` throws a clear error if it is missing.
    - `@learncard/types` declares the `zod-openapi` type augmentation imported by its published development sources, so client types also resolve with the development condition enabled.
    - The service packages publish only `dist`, `README.md` and `CHANGELOG.md`.

    The WebCrypto requirement is a major release for `core`, `crypto-plugin`, and the public entry points that initialize LearnCard: `init`, `lca-api-plugin`, `react`, `holder-continuity`, and `create-http-bridge`. Changesets otherwise propagates internal dependency updates as patches; explicit majors prevent existing compatible ranges from silently losing the polyfill. The CLI already requires Node.js 20+. Plugins that call WebCrypto directly, including `sd-jwt-vc`, `openid4vc`, `linked-claims`, and `learn-cloud`, also require the platform API or a consumer-provided polyfill before use; loading core no longer supplies it. Only callers of `learnCard.invoke.crypto()` receive the explicit missing-WebCrypto error; direct callers can fail with a native error. Packages that only reference core/plugin types do not acquire a new runtime requirement.

### Minor Changes

- [#2056](https://github.com/learningeconomy/LearnCard/pull/2056) [`98674f16ea4ff1b8407749da2edcfbe5e023a7ac`](https://github.com/learningeconomy/LearnCard/commit/98674f16ea4ff1b8407749da2edcfbe5e023a7ac) Thanks [@Custard7](https://github.com/Custard7)! - Transcript issuers can be marked as sending `official` or `unofficial` records. The optional `recordType` on a `TRANSCRIPT_ISSUERS` entry is validated by `config:check` and returned from `transcripts.getStatus` (and the plugin's `transcriptsGetStatus` type). The app labels the wallet banner and the request step accordingly ("Get your unofficial transcript"). Without it, transcript copy no longer claims the record is official: "Get your transcript", "Your transcript, in your pocket.", "your school records", and the transcript viewer's fallback title is "Academic Transcript".

### Patch Changes

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/types@6.2.0
    - @learncard/didkit-plugin@1.11.0
    - @learncard/core@10.0.0
    - @learncard/init@3.0.0
    - @learncard/lca-api-client@1.2.6

## 2.1.1

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.46
    - @learncard/init@2.5.12
    - @learncard/didkit-plugin@1.10.12

## 2.1.0

### Minor Changes

- [#2025](https://github.com/learningeconomy/LearnCard/pull/2025) [`7f430656d7ff8c780b375f109e870dd07b5b9bf2`](https://github.com/learningeconomy/LearnCard/commit/7f430656d7ff8c780b375f109e870dd07b5b9bf2) Thanks [@Custard7](https://github.com/Custard7)! - Transcript issuers can say how long delivery will take. An accepted transcript request response may include `expectedInSeconds` or an ISO 8601 `expectedBy`; lca-api stores it and returns it as an additive `expectedBy` field from `transcripts.request` and `transcripts.getStatus` (and the plugin's `transcriptsRequest` / `transcriptsGetStatus` types). Malformed, past or more than 30-day estimates are ignored. The app keeps its live steps for estimates of 30 seconds or less, shows a progress bar with the time left for estimates up to 5 minutes, and for longer ones confirms the request and when to expect it. The School Connect card shows the same estimate and only offers manual recovery once the estimate has passed.

### Patch Changes

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/types@6.1.0
    - @learncard/init@2.5.11
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.45

## 2.0.16

### Patch Changes

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/types@6.0.0
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.44
    - @learncard/init@2.5.10
    - @learncard/didkit-plugin@1.10.10

## 2.0.15

### Patch Changes

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/types@5.24.2
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.43
    - @learncard/init@2.5.9
    - @learncard/didkit-plugin@1.10.9

## 2.0.14

### Patch Changes

- Updated dependencies [[`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/types@5.24.1
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.42
    - @learncard/init@2.5.8
    - @learncard/didkit-plugin@1.10.8

## 2.0.13

### Patch Changes

- Updated dependencies [[`4ec92c41442b56341c1205e6ddd6ae784aecc990`](https://github.com/learningeconomy/LearnCard/commit/4ec92c41442b56341c1205e6ddd6ae784aecc990)]:
    - @learncard/didkit-plugin@1.10.7
    - @learncard/lca-api-client@1.2.6
    - @learncard/init@2.5.7

## 2.0.12

### Patch Changes

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762)]:
    - @learncard/types@5.24.0
    - @learncard/didkit-plugin@1.10.6
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.41
    - @learncard/init@2.5.6

## 2.0.11

### Patch Changes

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2
    - @learncard/lca-api-client@1.2.6
    - @learncard/core@9.4.40
    - @learncard/init@2.5.5
    - @learncard/didkit-plugin@1.10.5

## 2.0.10

### Patch Changes

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.39
    - @learncard/init@2.5.4
    - @learncard/didkit-plugin@1.10.4

## 2.0.9

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.2.5
    - @learncard/init@2.5.3

## 2.0.8

### Patch Changes

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012), [`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d)]:
    - @learncard/types@5.23.0
    - @learncard/didkit-plugin@1.10.3
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.38
    - @learncard/init@2.5.2

## 2.0.7

### Patch Changes

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f)]:
    - @learncard/types@5.22.0
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.37
    - @learncard/init@2.5.1
    - @learncard/didkit-plugin@1.10.2

## 2.0.6

### Patch Changes

- [#1590](https://github.com/learningeconomy/LearnCard/pull/1590) [`59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4`](https://github.com/learningeconomy/LearnCard/commit/59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4) Thanks [@Custard7](https://github.com/Custard7)! - CLI: add issuer-org tooling for partner integrations — `org apply` (declarative, idempotent org bootstrap), `doctor` (read-only preflight), `clr validate` (CLR 2.0 transcript lint), `inbox list`, `refresh history`, and `promote` (staging → production).

    Credential library: the `clr/provisional-transcript` fixture now marks itself `partial: true` with a `validUntil`, and its in-progress result points at a `Status`-typed ResultDescription (was `RawScore`). `buildFinalTranscriptVariant` strips those provisional markers.

    LCA API plugin: skip the encryption-key probe when the profile does not exist yet (it could only 401) and log initialization warnings as one line instead of a full stack dump.

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0
    - @learncard/init@2.5.0
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.36
    - @learncard/didkit-plugin@1.10.1

## 2.0.5

### Patch Changes

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb), [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb)]:
    - @learncard/didkit-plugin@1.10.0
    - @learncard/types@5.20.0
    - @learncard/init@2.4.16
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.35

## 2.0.4

### Patch Changes

- Updated dependencies [[`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/types@5.19.0
    - @learncard/init@2.4.15
    - @learncard/lca-api-client@1.2.5
    - @learncard/core@9.4.34
    - @learncard/didkit-plugin@1.9.14

## 2.0.3

### Patch Changes

- Updated dependencies [[`50f8d26c271d1a16240c5024402d0ea75c475a3d`](https://github.com/learningeconomy/LearnCard/commit/50f8d26c271d1a16240c5024402d0ea75c475a3d), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9)]:
    - @learncard/lca-api-client@1.2.5
    - @learncard/didkit-plugin@1.9.13
    - @learncard/init@2.4.14
    - @learncard/core@9.4.33

## 2.0.2

### Patch Changes

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a), [`cb7aef7dfc028824e5093230c7e46d0376481e36`](https://github.com/learningeconomy/LearnCard/commit/cb7aef7dfc028824e5093230c7e46d0376481e36)]:
    - @learncard/types@5.18.3
    - @learncard/didkit-plugin@1.9.12
    - @learncard/lca-api-client@1.2.4
    - @learncard/core@9.4.32
    - @learncard/init@2.4.13

## 2.0.1

### Patch Changes

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2
    - @learncard/lca-api-client@1.2.4
    - @learncard/core@9.4.31
    - @learncard/init@2.4.12
    - @learncard/didkit-plugin@1.9.11

## 2.0.0

### Major Changes

- [#1453](https://github.com/learningeconomy/LearnCard/pull/1453) [`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Retire the legacy CHAPI example, MetaMask Snap projects, Discord bot, and Simple Signing service, client, and plugin.

    Managed signing authority consumers now use `@learncard/lca-api-plugin`. Replace `getSimpleSigningPlugin(learnCard, endpoint)` with `getLCAPlugin(learnCard, endpoint)`. Historical implementations remain available through Git history.

### Patch Changes

- Updated dependencies [[`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575), [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/lca-api-client@1.2.4
    - @learncard/core@9.4.30
    - @learncard/init@2.4.11
    - @learncard/didkit-plugin@1.9.10

## 1.2.23

### Patch Changes

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`6796b321354ca870e4dfa3606719f9882221bc1b`](https://github.com/learningeconomy/LearnCard/commit/6796b321354ca870e4dfa3606719f9882221bc1b)]:
    - @learncard/didkit-plugin@1.9.9
    - @learncard/types@5.18.1
    - @learncard/lca-api-client@1.2.3
    - @learncard/init@2.4.10
    - @learncard/core@9.4.29

## 1.2.22

### Patch Changes

- [#1312](https://github.com/learningeconomy/LearnCard/pull/1312) [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1902] Localize transactional emails + SMS (en/es/fr/ar)

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158)]:
    - @learncard/types@5.18.0
    - @learncard/lca-api-client@1.2.3
    - @learncard/core@9.4.28
    - @learncard/init@2.4.9
    - @learncard/didkit-plugin@1.9.8

## 1.2.21

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.4.8
    - @learncard/lca-api-client@1.2.3

## 1.2.20

### Patch Changes

- Updated dependencies [[`147d2a5fda49ba33f20077400ac3aae633bddb05`](https://github.com/learningeconomy/LearnCard/commit/147d2a5fda49ba33f20077400ac3aae633bddb05)]:
    - @learncard/lca-api-client@1.2.3
    - @learncard/init@2.4.7

## 1.2.19

### Patch Changes

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba)]:
    - @learncard/types@5.17.6
    - @learncard/lca-api-client@1.2.2
    - @learncard/core@9.4.27
    - @learncard/init@2.4.6
    - @learncard/didkit-plugin@1.9.7

## 1.2.18

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/init@2.4.5
    - @learncard/lca-api-client@1.2.2
    - @learncard/didkit-plugin@1.9.6

## 1.2.17

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/lca-api-client@1.2.1
    - @learncard/core@9.4.25
    - @learncard/init@2.4.4
    - @learncard/types@5.17.5
    - @learncard/didkit-plugin@1.9.5

## 1.2.16

### Patch Changes

- Updated dependencies [[`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/types@5.17.4
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.24
    - @learncard/init@2.4.3
    - @learncard/didkit-plugin@1.9.4

## 1.2.15

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.23
    - @learncard/init@2.4.2
    - @learncard/didkit-plugin@1.9.3

## 1.2.14

### Patch Changes

- Updated dependencies [[`ee40d1ed82a153c30425c2c2e836c56da781b1c6`](https://github.com/learningeconomy/LearnCard/commit/ee40d1ed82a153c30425c2c2e836c56da781b1c6), [`49c3f178b72adc423f10d5362af4d74dbe04f521`](https://github.com/learningeconomy/LearnCard/commit/49c3f178b72adc423f10d5362af4d74dbe04f521)]:
    - @learncard/init@2.4.1
    - @learncard/lca-api-client@1.2.0

## 1.2.13

### Patch Changes

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083)]:
    - @learncard/types@5.17.2
    - @learncard/init@2.4.0
    - @learncard/core@9.4.22
    - @learncard/lca-api-client@1.2.0
    - @learncard/didkit-plugin@1.9.2

## 1.2.12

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

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2), [`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/init@2.3.21
    - @learncard/didkit-plugin@1.9.1
    - @learncard/types@5.17.1
    - @learncard/core@9.4.21
    - @learncard/lca-api-client@1.2.0

## 1.2.11

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3), [`7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b`](https://github.com/learningeconomy/LearnCard/commit/7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b)]:
    - @learncard/types@5.17.0
    - @learncard/didkit-plugin@1.9.0
    - @learncard/core@9.4.20
    - @learncard/init@2.3.20
    - @learncard/lca-api-client@1.2.0

## 1.2.10

### Patch Changes

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0
    - @learncard/init@2.3.19
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.19
    - @learncard/didkit-plugin@1.8.10

## 1.2.9

### Patch Changes

- Updated dependencies [[`b7ac1ec2432501b112748f5285fd83a2de1de344`](https://github.com/learningeconomy/LearnCard/commit/b7ac1ec2432501b112748f5285fd83a2de1de344), [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/init@2.3.18
    - @learncard/types@5.15.0
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.18
    - @learncard/didkit-plugin@1.8.9

## 1.2.8

### Patch Changes

- Updated dependencies [[`81482ce6a60c9c8c8218ee51016671488a2bfeae`](https://github.com/learningeconomy/LearnCard/commit/81482ce6a60c9c8c8218ee51016671488a2bfeae)]:
    - @learncard/didkit-plugin@1.8.8
    - @learncard/init@2.3.16
    - @learncard/lca-api-client@1.2.0

## 1.2.7

### Patch Changes

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`1e35f73c3a81f1517703d673823616cfcbb5798d`](https://github.com/learningeconomy/LearnCard/commit/1e35f73c3a81f1517703d673823616cfcbb5798d), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0
    - @learncard/didkit-plugin@1.8.7
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.17
    - @learncard/init@2.3.15

## 1.2.6

### Patch Changes

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.16
    - @learncard/init@2.3.14
    - @learncard/didkit-plugin@1.8.6

## 1.2.5

### Patch Changes

- [#1116](https://github.com/learningeconomy/LearnCard/pull/1116) [`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1742] feat: App-Scoped Counters + In-App Notifications

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5
    - @learncard/core@9.4.15
    - @learncard/lca-api-client@1.2.0
    - @learncard/init@2.3.13
    - @learncard/didkit-plugin@1.8.5

## 1.2.4

### Patch Changes

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.14
    - @learncard/init@2.3.12
    - @learncard/didkit-plugin@1.8.4

## 1.2.3

### Patch Changes

- [#1135](https://github.com/learningeconomy/LearnCard/pull/1135) [`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1602] - Gate Sensitive Profile Fields (Country, DOB, NotificationsWebhook, Email)

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.13
    - @learncard/init@2.3.11
    - @learncard/didkit-plugin@1.8.3

## 1.2.2

### Patch Changes

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.12
    - @learncard/init@2.3.10
    - @learncard/didkit-plugin@1.8.2

## 1.2.1

### Patch Changes

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.11
    - @learncard/init@2.3.9
    - @learncard/didkit-plugin@1.8.1

## 1.2.0

### Minor Changes

- [#986](https://github.com/learningeconomy/LearnCard/pull/986) [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c) Thanks [@Custard7](https://github.com/Custard7)! - ### SSS Key Management & AuthCoordinator

    **New packages:**

    - `@learncard/types` — Added provider-agnostic auth and key derivation interfaces (`src/auth.ts`)
    - `@learncard/sss-key-manager` — Shamir Secret Sharing key manager replacing Web3Auth SFA

    **LCA API (`@learncard/lca-api-service`):**

    - Added SSS key management routes (`/keys/*`): store/retrieve encrypted auth shares, add/remove recovery methods (passkey, backup, phrase, email), share versioning
    - Added recovery email verification flow with 6-digit OTP codes
    - Added email backup share relay (fire-and-forget, share never persisted)
    - Added QR-based cross-device login routes (`/qr-login/*`)
    - Added contact method upgrade route for phone→email transitions
    - Added provider-agnostic delivery service abstraction (Postmark adapter + log adapter for dev)
    - Added optional Postmark template support for recovery emails (`POSTMARK_RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS`, `POSTMARK_RECOVERY_KEY_TEMPLATE_ALIAS`) with plain-text fallback
    - Renamed `POSTMARK_LOGIN_CODE_TEMPLATE_ID` → `POSTMARK_LOGIN_CODE_TEMPLATE_ALIAS` and `POSTMARK_ENDORSEMENT_REQUEST_TEMPLATE_ID` → `POSTMARK_ENDORSEMENT_REQUEST_TEMPLATE_ALIAS`
    - Added Sentry integration for error tracking
    - Added share encryption helpers (AES-256-GCM with HKDF-derived keys)

    **Brain Service (`@learncard/network-brain-service`):**

    - Added skill embedding support with Google AI model integration
    - Added background backfill for skill embeddings on startup
    - Added Sentry integration for error tracking

    **Apps (learn-card-app, scoutpass-app):**

    - Integrated AuthCoordinator for unified auth and key lifecycle management
    - Added account recovery flows (passkey, email backup, recovery phrase)
    - Added QR-based cross-device login
    - Replaced Web3Auth key derivation with SSS as default (`VITE_KEY_DERIVATION=sss`)
    - Added automatic Web3Auth → SSS migration for existing users
    - Removed deprecated `REACT_APP_ENABLE_SSS_MIGRATION` env var (migration is now automatic)
    - Removed stale `WEB3AUTH_MAINNET_CLIENT_ID` / `WEB3AUTH_TESTNET_CLIENT_ID` from vite config
    - Added `.env.example` files documenting all environment variables
    - Added SSS/auth VITE environment variables to all CI workflows (deploy, capgo, fastlane)

    **CI/CD:**

    - Propagated `VITE_AUTH_PROVIDER`, `VITE_KEY_DERIVATION`, `VITE_SSS_SERVER_URL`, `VITE_ENABLE_EMAIL_BACKUP_SHARE`, `VITE_ENABLE_AUTH_DEBUG_WIDGET`, `VITE_REQUIRE_EMAIL_FOR_PHONE_USERS` as `vars` across all app build workflows
    - Fixed Postmark template env var renames in deploy workflow
    - Added `.env.example` for lca-api service

### Patch Changes

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/init@2.3.8
    - @learncard/types@5.13.0
    - @learncard/didkit-plugin@1.8.0
    - @learncard/lca-api-client@1.2.0
    - @learncard/core@9.4.10

## 1.1.17

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/types@5.12.3
    - @learncard/lca-api-client@1.1.13
    - @learncard/core@9.4.9
    - @learncard/init@2.3.7
    - @learncard/didkit-plugin@1.7.5

## 1.1.16

### Patch Changes

- Updated dependencies [[`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6), [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5)]:
    - @learncard/types@5.12.2
    - @learncard/lca-api-client@1.1.13
    - @learncard/core@9.4.8
    - @learncard/init@2.3.6
    - @learncard/didkit-plugin@1.7.4

## 1.1.15

### Patch Changes

- Updated dependencies [[`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228)]:
    - @learncard/types@5.12.1
    - @learncard/lca-api-client@1.1.13
    - @learncard/core@9.4.7
    - @learncard/init@2.3.5
    - @learncard/didkit-plugin@1.7.3

## 1.1.14

### Patch Changes

- Updated dependencies [[`f05491d71c2499f80ad20d75fccb60fc15eedb91`](https://github.com/learningeconomy/LearnCard/commit/f05491d71c2499f80ad20d75fccb60fc15eedb91)]:
    - @learncard/init@2.3.4
    - @learncard/lca-api-client@1.1.13

## 1.1.13

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.13
    - @learncard/init@2.3.3

## 1.1.12

### Patch Changes

- Updated dependencies [[`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da)]:
    - @learncard/types@5.12.0
    - @learncard/lca-api-client@1.1.12
    - @learncard/core@9.4.6
    - @learncard/init@2.3.2
    - @learncard/didkit-plugin@1.7.2

## 1.1.11

### Patch Changes

- Updated dependencies [[`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9)]:
    - @learncard/types@5.11.4
    - @learncard/lca-api-client@1.1.11
    - @learncard/core@9.4.5
    - @learncard/init@2.3.1
    - @learncard/didkit-plugin@1.7.1

## 1.1.10

### Patch Changes

- [#969](https://github.com/learningeconomy/LearnCard/pull/969) [`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow creating signing authorities for a non-self DID.

    This is used for app issuer DIDs and remains secure because the target DID
    must still publish the signing authority key in its DID document before
    it can be used to issue credentials.

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.10

## 1.1.9

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.9

## 1.1.8

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.8

## 1.1.7

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/init@2.3.0
    - @learncard/didkit-plugin@1.7.0
    - @learncard/lca-api-client@1.1.7

## 1.1.6

### Patch Changes

- Updated dependencies [[`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025)]:
    - @learncard/types@5.11.3
    - @learncard/lca-api-client@1.1.6
    - @learncard/core@9.4.4
    - @learncard/init@2.2.6
    - @learncard/didkit-plugin@1.6.4

## 1.1.5

### Patch Changes

- Updated dependencies [[`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f)]:
    - @learncard/types@5.11.2
    - @learncard/lca-api-client@1.1.5
    - @learncard/core@9.4.3
    - @learncard/init@2.2.5
    - @learncard/didkit-plugin@1.6.3

## 1.1.4

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.4

## 1.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.3

## 1.1.2

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.2

## 1.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.1.1

## 1.1.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/lca-api-client@1.1.0

## 1.0.1

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-client@1.0.1
