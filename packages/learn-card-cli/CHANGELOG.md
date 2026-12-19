# @learncard/cli

## 6.1.2

### Patch Changes

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c), [`d531879761ef2dba8eed48eaffa602f315c4c488`](https://github.com/learningeconomy/LearnCard/commit/d531879761ef2dba8eed48eaffa602f315c4c488), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c)]:
    - @learncard/types@7.7.0
    - @learncard/lca-api-plugin@6.0.3
    - @learncard/network-brain-client@3.2.2
    - @learncard/holder-continuity@2.0.7
    - @learncard/core@11.0.7
    - @learncard/init@5.0.3
    - @learncard/didkey-plugin@3.0.3
    - @learncard/didkit-plugin@2.0.7
    - @learncard/learn-cloud-plugin@3.0.7
    - @learncard/ler-rs-plugin@1.0.7
    - @learncard/linked-claims-plugin@1.0.7
    - @learncard/open-badge-v2-plugin@2.0.7
    - @learncard/render-method-plugin@24.0.0

## 6.1.1

### Patch Changes

- [#2323](https://github.com/learningeconomy/LearnCard/pull/2323) [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2376] Doc and code fixes found during the HHUSA Salesforce review

- [#2286](https://github.com/learningeconomy/LearnCard/pull/2286) [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

    List the learning record endorsement methods in `learncard call --list`.

    Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/linked-claims-plugin@1.0.6
    - @learncard/holder-continuity@2.0.6
    - @learncard/core@11.0.6
    - @learncard/init@5.0.2
    - @learncard/network-brain-client@3.2.1
    - @learncard/didkey-plugin@3.0.2
    - @learncard/didkit-plugin@2.0.6
    - @learncard/lca-api-plugin@6.0.2
    - @learncard/learn-cloud-plugin@3.0.6
    - @learncard/ler-rs-plugin@1.0.6
    - @learncard/open-badge-v2-plugin@2.0.6
    - @learncard/render-method-plugin@23.0.0

## 6.1.0

### Minor Changes

- [#2209](https://github.com/learningeconomy/LearnCard/pull/2209) [`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f) Thanks [@goblincore](https://github.com/goblincore)! - Add guided referral setup with a learner preview, safe staging self-test retries, and production review backed by a time-limited staging receipt. The portal and CLI share direct referral validation and contract planning. The LearnCard Network SDK and HTTP API can check delivery of a specific integration event. Webhook configuration can guard changes against the reviewed URL, secret version, and paused state.

### Patch Changes

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/network-brain-client@3.2.0
    - @learncard/holder-continuity@2.0.5
    - @learncard/core@11.0.5
    - @learncard/init@5.0.1
    - @learncard/didkey-plugin@3.0.1
    - @learncard/didkit-plugin@2.0.5
    - @learncard/lca-api-plugin@6.0.1
    - @learncard/learn-cloud-plugin@3.0.5
    - @learncard/ler-rs-plugin@1.0.5
    - @learncard/linked-claims-plugin@1.0.5
    - @learncard/open-badge-v2-plugin@2.0.5
    - @learncard/render-method-plugin@22.0.0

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
    - @learncard/didkey-plugin@3.0.0
    - @learncard/init@5.0.0
    - @learncard/lca-api-plugin@6.0.0
    - @learncard/learn-cloud-plugin@3.0.4
    - @learncard/didkit-plugin@2.0.4
    - @learncard/types@7.4.0
    - @learncard/network-brain-client@3.1.3
    - @learncard/holder-continuity@2.0.4
    - @learncard/core@11.0.4
    - @learncard/ler-rs-plugin@1.0.4
    - @learncard/linked-claims-plugin@1.0.4
    - @learncard/open-badge-v2-plugin@2.0.4
    - @learncard/render-method-plugin@21.0.0

## 5.1.2

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/holder-continuity@2.0.3
    - @learncard/core@11.0.3
    - @learncard/init@4.0.3
    - @learncard/network-brain-client@3.1.2
    - @learncard/didkit-plugin@2.0.3
    - @learncard/lca-api-plugin@5.0.1
    - @learncard/learn-cloud-plugin@3.0.3
    - @learncard/ler-rs-plugin@1.0.3
    - @learncard/linked-claims-plugin@1.0.3
    - @learncard/open-badge-v2-plugin@2.0.3
    - @learncard/render-method-plugin@20.0.0

## 5.1.1

### Patch Changes

- Updated dependencies [[`e5c660c32b04275f25975a2a350176fd395d93fb`](https://github.com/learningeconomy/LearnCard/commit/e5c660c32b04275f25975a2a350176fd395d93fb), [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/lca-api-plugin@5.0.0
    - @learncard/types@7.2.0
    - @learncard/network-brain-client@3.1.1
    - @learncard/holder-continuity@2.0.2
    - @learncard/core@11.0.2
    - @learncard/init@4.0.2
    - @learncard/didkit-plugin@2.0.2
    - @learncard/learn-cloud-plugin@3.0.2
    - @learncard/ler-rs-plugin@1.0.2
    - @learncard/linked-claims-plugin@1.0.2
    - @learncard/open-badge-v2-plugin@2.0.2
    - @learncard/render-method-plugin@19.0.0

## 5.1.0

### Minor Changes

- [#2252](https://github.com/learningeconomy/LearnCard/pull/2252) [`cc1f234060255f2904e662b62a32d1894e6fc14c`](https://github.com/learningeconomy/LearnCard/commit/cc1f234060255f2904e662b62a32d1894e6fc14c) Thanks [@gerardopar](https://github.com/gerardopar)! - Support `outcomes.mode: learner-uploaded` in referral program specs. Provision readable delivery v2 for the referrer so a learner can select an outcome for that referral without granting category access or adding an outcome writer.

### Patch Changes

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/types@7.1.0
    - @learncard/network-brain-client@3.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/holder-continuity@2.0.1
    - @learncard/core@11.0.1
    - @learncard/init@4.0.1
    - @learncard/lca-api-plugin@4.0.1
    - @learncard/learn-cloud-plugin@3.0.1
    - @learncard/ler-rs-plugin@1.0.1
    - @learncard/linked-claims-plugin@1.0.1
    - @learncard/open-badge-v2-plugin@2.0.1
    - @learncard/render-method-plugin@18.0.0

## 5.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Patch Changes

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let people choose whether an app adds credentials directly or only suggests them (LC-2423). A contract write category may set `canWrite: false` (missing means true); terms keep the per-category boolean and add `write.credentials.canWrite[category]`. A write lands directly only when the person allowed the category, their `canWrite` is not false, and the contract's is not false; otherwise it lands as a suggestion: a pending credential with a `suggest` transaction and a `CREDENTIAL_SUGGESTED` notification. This covers writes, auto-boosts and refreshes. Senders can force a suggestion with `writeCredentialToContract(..., { mode: 'suggest' })`. Holders accept with `acceptCredential` or dismiss with the new `dismissContractSuggestion(credentialUri)` (a `dismiss` transaction). `getConsentFlowCredentials` returns only direct writes unless `actions` asks for suggestions, so the app's sync never accepts a suggestion. `contractWriteMode` in `@learncard/helpers` gives the effective mode, and a `canWrite` change is classified (true to false is relaxed, false to true is expanded_optional, with existing holders kept at suggest). The consent screen shows Off / Suggest only / Add directly per write category and starts new consents at Suggest only; the contract builder adds write categories with `canWrite: false` and an "Add directly" setting.

- [#2121](https://github.com/learningeconomy/LearnCard/pull/2121) [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2373] Attach referral-scoped outcomes with recipient-side verification. Add and remove selected outcomes from referral cards and Privacy & Data without changing category-wide sharing or sharing with other referrals. Expose outcome selections in consent data and derive proof, status, expected-issuer labels, and recognized issuer names independently of uploaded claims.

    Bind positive recipient labels to the consenting learner and omit unproven registry names. Validate credential storage references, cap selections at 100, honor category filters, and record atomic audit deltas. Idempotent retries report unchanged state without duplicate events.

    Use localized outcome-specific notifications and recheck queued attachment references against current selections. Omit issuer names for foreign or missing learner subjects, document current-DID attribution limits, and allow learners to remove legacy outcome references without admitting new unsupported attachments.

    List the referral outcome attach and detach methods in the CLI's offline catalog. Both require `--write`.

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7)]:
    - @learncard/types@7.0.0
    - @learncard/network-brain-client@3.0.0
    - @learncard/core@11.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/holder-continuity@2.0.0
    - @learncard/init@4.0.0
    - @learncard/lca-api-plugin@4.0.0
    - @learncard/learn-cloud-plugin@3.0.0
    - @learncard/ler-rs-plugin@1.0.0
    - @learncard/linked-claims-plugin@1.0.0
    - @learncard/open-badge-v2-plugin@2.0.0
    - @learncard/render-method-plugin@17.0.0

## 4.2.0

### Minor Changes

- [#2108](https://github.com/learningeconomy/LearnCard/pull/2108) [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc) Thanks [@gerardopar](https://github.com/gerardopar)! - Configure referral contracts, recipients, outcome writers and integration handoffs with `org apply`. Check all existing programs for blocked changes before creating recipients, enabling readable delivery or writing referral contracts. Before first consent, owners can publish audience and contract terms changes together atomically.

### Patch Changes

- [#2091](https://github.com/learningeconomy/LearnCard/pull/2091) [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d) Thanks [@gerardopar](https://github.com/gerardopar)! - Add conditional writes to the encrypted LearnCloud index so concurrent profile field updates preserve the latest answer.

- [#2136](https://github.com/learningeconomy/LearnCard/pull/2136) [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade `@sd-jwt/core` and `@sd-jwt/sd-jwt-vc` to 0.20 for [GHSA-f9j6-8p6x-r9j6](https://github.com/advisories/GHSA-f9j6-8p6x-r9j6). Version 0.19 silently dropped a disclosure whose digest didn't match the issuer-signed `_sd` array and returned the remaining claims.

    - `@sd-jwt/decode` has no 0.20 release because it was merged into `@sd-jwt/core`. `@learncard/helpers` and `@learncard/sd-jwt-vc-plugin` now import `decodeSdJwt`, `getClaims` and the SD-JWT types from `@sd-jwt/core`.
    - `parseSdJwtVc` and `verifySdJwtVc` now reject a tampered or unreferenced disclosure with `disclosure_hash_mismatch` before checking the signature.
    - The credential display projection in `@learncard/helpers` drops every selectively disclosed claim when any disclosure is tampered, and keeps only the claims in the issuer payload. It previously kept the disclosures that still matched.
    - Status-list verification still checks the issuer signature and credential status, including at OpenID4VCI receipt. The legacy `skipStatusCheck` option still suppresses the status warning without bypassing a declared status list.
    - The bundled CLI now ships `@sd-jwt/core@0.20.1` and `@sd-jwt/sd-jwt-vc@0.20.1`.

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`ce5c1275dc9dcf0e8b5e64651fc999658478ff45`](https://github.com/learningeconomy/LearnCard/commit/ce5c1275dc9dcf0e8b5e64651fc999658478ff45), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/network-brain-client@2.9.0
    - @learncard/lca-api-plugin@3.0.1
    - @learncard/learn-cloud-plugin@2.6.0
    - @learncard/init@3.0.1
    - @learncard/holder-continuity@1.0.1
    - @learncard/core@10.0.1
    - @learncard/didkit-plugin@1.11.1
    - @learncard/ler-rs-plugin@0.1.39
    - @learncard/linked-claims-plugin@0.2.48
    - @learncard/open-badge-v2-plugin@1.1.49
    - @learncard/render-method-plugin@16.0.0

## 4.1.1

### Patch Changes

- [#2094](https://github.com/learningeconomy/LearnCard/pull/2094) [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81) Thanks [@goblincore](https://github.com/goblincore)! - **Breaking:** `sendContractRequest` now returns `{ requestId, status }` instead of `true`.

    Add `getContractRequest(contractUri, requestId)` to read one contract request by its request ID, and let `cancelContractRequest` take `{ requestId }` instead of a target profile ID. `getContractSentRequests` rows gain `target` and may omit `profile`.

    Prepare for requests addressed to an email: a request marked `addressedByEmail` shows only the email to other parties until it is accepted, in `getContractRequest`, `getContractSentRequests`, `getRequestStatusForProfile` and the decision notifications. Request status gains `expired`.

- [#2071](https://github.com/learningeconomy/LearnCard/pull/2071) [`54bc8e4085ac93118838fbb8070565ebb62171cc`](https://github.com/learningeconomy/LearnCard/commit/54bc8e4085ac93118838fbb8070565ebb62171cc) Thanks [@goblincore](https://github.com/goblincore)! - Expose Integration webhooks and the change feed to clients. The network plugin gains `setIntegrationWebhook` (returns the signing secret once, when it creates the first one), `getIntegrationWebhook` (URL, state, delivery health, secret version), `rotateIntegrationWebhookSecret`, `sendIntegrationTestEvent` (`{ delivered, httpStatus, latencyMs, error }`), `getIntegrationEvents` and `getContractConnections`. The CLI lists them for `learncard call` (the secret-returning `setIntegrationWebhook` and `rotateIntegrationWebhookSecret` calls need `--show-secret`) and adds an `integration-webhooks` capability. The developer portal gets a Webhooks tab for integrations that use contracts: webhook URL (the first save shows the signing secret once), feed-only toggle, secret rotation, delivery health (state, last success and failure with its reason, waiting and retrying events, secret version), and a test event with HTTP status and latency. The server webhooks guide no longer shows an HMAC signature check for profile notification webhooks, which are verified with their `Authorization` bearer token.

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`cad95b60227e1b99ffaaad07406ccc0366b08555`](https://github.com/learningeconomy/LearnCard/commit/cad95b60227e1b99ffaaad07406ccc0366b08555), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`98674f16ea4ff1b8407749da2edcfbe5e023a7ac`](https://github.com/learningeconomy/LearnCard/commit/98674f16ea4ff1b8407749da2edcfbe5e023a7ac), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/types@6.2.0
    - @learncard/network-brain-client@2.8.0
    - @learncard/didkit-plugin@1.11.0
    - @learncard/learn-cloud-plugin@2.5.0
    - @learncard/core@10.0.0
    - @learncard/lca-api-plugin@3.0.0
    - @learncard/init@3.0.0
    - @learncard/holder-continuity@1.0.0
    - @learncard/ler-rs-plugin@0.1.38
    - @learncard/linked-claims-plugin@0.2.47
    - @learncard/open-badge-v2-plugin@1.1.48
    - @learncard/render-method-plugin@15.0.0

## 4.1.0

### Minor Changes

- [#2032](https://github.com/learningeconomy/LearnCard/pull/2032) [`1921604b3cf5013556d9ad6f7e7aff6c56d49eeb`](https://github.com/learningeconomy/LearnCard/commit/1921604b3cf5013556d9ad6f7e7aff6c56d49eeb) Thanks [@goblincore](https://github.com/goblincore)! - Publish the CLI as one self-contained file. `npx @learncard/cli` now installs a single package of about 10 MB instead of roughly 1,170 packages and 1.2 GB, with no EBADENGINE or deprecation warnings, and starts about twice as fast. Commands, flags and output are unchanged.

    Also fixes `--json` output being cut off at 8 KB on Node 20 when another process captured it, and the CLI failing to start on Node 20 releases that cannot `require()` ES modules.

    Adds `bun run build:binary` to compile standalone executables that need no Node.js install.

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7), [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70), [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70), [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70)]:
    - @learncard/types@6.1.1
    - @learncard/learn-cloud-plugin@2.4.0
    - @learncard/holder-continuity@0.2.31
    - @learncard/core@9.4.46
    - @learncard/init@2.5.12
    - @learncard/network-brain-client@2.7.2
    - @learncard/didkit-plugin@1.10.12
    - @learncard/lca-api-plugin@2.1.1
    - @learncard/ler-rs-plugin@0.1.37
    - @learncard/linked-claims-plugin@0.2.46
    - @learncard/open-badge-v2-plugin@1.1.47
    - @learncard/render-method-plugin@14.0.1

## 4.0.3

### Patch Changes

- [#1983](https://github.com/learningeconomy/LearnCard/pull/1983) [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2288] Recover credential claims in place without false expiration errors or duplicate issuance, preserving confirmed save and refresh progress.

    Expose claim reconciliation in CLI method and capability discovery, and require `call --write` because reconciliation can finish acceptance and usage accounting.

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7f430656d7ff8c780b375f109e870dd07b5b9bf2`](https://github.com/learningeconomy/LearnCard/commit/7f430656d7ff8c780b375f109e870dd07b5b9bf2), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/types@6.1.0
    - @learncard/lca-api-plugin@2.1.0
    - @learncard/init@2.5.11
    - @learncard/learn-cloud-plugin@2.3.53
    - @learncard/holder-continuity@0.2.30
    - @learncard/core@9.4.45
    - @learncard/network-brain-client@2.7.1
    - @learncard/ler-rs-plugin@0.1.36
    - @learncard/linked-claims-plugin@0.2.45
    - @learncard/open-badge-v2-plugin@1.1.46
    - @learncard/render-method-plugin@14.0.0

## 4.0.2

### Patch Changes

- [#1819](https://github.com/learningeconomy/LearnCard/pull/1819) [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2194] Support versioned ConsentFlow updates and user review.

    Keep a connection's URI and history while publishing immutable access updates. New optional read/write choices stay off; required additions pause writes until the user reviews the changes. Add explicit update acceptance, review notifications, deadlines, once-only AutoBoost delivery, and safe retirement. Unsaved request previews no longer require a URI.

    Preserve existing grants in partial scope updates, gate Lambda startup on legacy snapshots, and retain once-only delivery during explicit one-time updates. Localize review and history content, recover from cancelled guardian checks and concurrent updates, and keep handled notifications safe to reopen.

    Retry transient Lambda migration failures without poisoning warm application imports. Record completed migrations for fast cold starts, report malformed request IDs without credential data, and identify retained ambiguous AutoBoost claims for reconciliation. Load runtime secrets before importing the scheduled deadline worker, including secrets-only Lambda deployments. Keep inbox maintenance coverage behavioral rather than pinning Lambda wrapper source text.

    Recover valid, unversioned contracts created after the migration marker through scoped version-1 initialization. Atomically backfill only their existing connections, preserve global migration completion, and keep missing history on already-versioned or malformed contracts fail-closed.

    Settle guardian PIN actions on external dismissal or unmount without cancelling valid submissions. Cover reapproval, signing failures and referral cancellation with the current PIN modal contract. Clear stacked overlays before opening a contract-update review. Cancel delayed modal-removal timers when their provider unmounts while preserving closing animations. Use stable localization keys independent of English labels and stop proposing optional defaults after their window expires.

    Route pending and suspended connections from ordinary consent entry to explicit update review. Recover the same way when the latest-approval error arrives during an open consent dialog, without treating the connection as approved or bypassing guardian checks.

    Reject overlapping top-level and nested SDK scope patches instead of silently dropping changes. Restore strict type-only imports, declare the runnable update snippet's SDK contract, and narrow unsuccessful notification reads in end-to-end consumers without raising the typecheck allowance.

    Include cumulative changes in consent records so users can approve all required additions across multiple unreviewed versions. Clear the pending optional-choice marker only when the holder successfully saves their choices.

    Resolve built-in request categories and personal fields to localized labels and descriptions in English, Spanish, French, and Arabic, including learning history and career/AI categories. Recognize the legitimate French cognates “Image” and “Qualifications” in the existing untranslated-value guard.

    Dismiss Alerts when opening a contract-update review without waiting for read-status writes. Give unread indicators their own layout space so they cannot overlap notification dates.

    Use one shared request form with the original creation controls for creating and editing requests, without per-item purpose fields or added default-enabled checkboxes. Keep the overall update explanation separate. Replace JSON authoring with readable changes and Preview Update / Publish Update actions in the Contracts tab. Show an accessible help icon and meaningful existing-access/defaults disclosures.

    Start new optional review controls from their Opt-in/Opt-out settings without silently granting access. Use the edited request's defaults in previews, refresh saved choices when reopening without overwriting active edits, and reduce the extra spacing below the current version.

    Separate Advanced Options from changes, published feedback, and actions. Add space below the current version while keeping the image's remove control in its original outside corner.

    Show a clear unavailable state for networks that omit contract version metadata, including cached responses. Keep publishing disabled until a versioned response is available, and never assume an unversioned response is version 1.

    Use direct Mongo connections for the local Docker APIs so the single-node replica's localhost address does not prevent them from starting. Gate Mongo-dependent services on a writable primary so they do not exit during replica initialization or election.

    Pre-bundle the remaining workspace crypto and cloud-client dependencies before serving the local app, avoiding dependency-discovery reloads during browser startup.

    Open an on-demand Update contract modal from each configured request in the Contracts tab, rather than the Testing tab. Reveal the update explanation only after edits, separate it from grouped current/next values, and keep user-review previews in the shared modal stack for correct focus and Escape behavior.

    Breaking SDK/API changes: use `updateContract` instead of the removed `addAutoBoostsToContract` and `removeAutoBoostsFromContract` SDK methods. One-time consent status is now `consumed`, not `stale`. The deprecated HTTP AutoBoost routes remain available for one compatibility release and use the versioned update path. Legacy AutoBoost additions also pause writes and synchronization pending explicit holder review; coordinate partner upgrades and support `getConsentStatus` / `reviewUrl` before rollout.

    Reject stale editor drafts with their original expected version, treat equivalent updates as no-ops, require future reconsent deadlines, and restrict legacy AutoBoost publications to contract owners. Paginate tied consent-data timestamps with stable opaque cursors and preserve all unreviewed optional additions across later updates.

    Track each holder's last explicit review, backfill that baseline from transaction history, and timestamp legacy snapshots at the revision actually captured. Require notification and approval when an existing item's reason changes; keep redirect-only changes quiet. Retain ambiguous initial AutoBoost claims and reject mismatched concurrent initial credential deliveries.

    Show material metadata, writer, and automatic-delivery changes alongside scope updates. Refresh holder terms before enabling review edits, populate newly enabled personal fields from the holder profile, and use a structured approval-required reason instead of matching error text.

    Regenerate the Python API client from the current router graph, including all consent lifecycle states, versioned updates, and review metadata. Omit `None` for ordinary non-nullable optional inputs, preserve nullable values, and retain the allocation holder's explicit-null rejection instead of silently treating it as an omission.

    Preserve existing delegated AutoBoost issuers when owners publish unchanged configurations, while keeping new configurations owner-issued and rejecting changes to an existing delegated signer. Defer new cross-account setup until an explicit issuer-authorization flow is available. Use pre-upgrade persisted fixtures for legacy-delegation regressions without reopening writer publication, and fix the signer mock's recursive self-call in consent regressions.

    Keep saves from already handled reviews in ordinary sharing-update history, and preserve the saved one-time setting when update or reconsent inputs omit it.

    Use opaque timestamp-and-ID cursors for holder consent lists, between-profile data, transaction history, and holder exports as well as owner data pages. Preserve legacy timestamp fallbacks and reject malformed or pre-upgrade date-only cursors with `BAD_REQUEST`; restart pagination without a cursor after upgrading.

    Pin owned verification review links to the allocated app origin so real consent review URLs never escape to an unrelated localhost development server.

    Explain approval notifications above Publish Update without changing checked-by-default Opt-out selections. Synchronize the CLI method catalog with the versioned contract SDK, removing obsolete AutoBoost commands and exposing update, history, status, and acceptance methods.

    Use neutral changed-request summaries and Updated badges for existing-scope edits, including reason-only reviews. Reserve new-access headlines and new-item counts for pure scope additions without material request-detail edits, and retain existing optional choices during approval.

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`83dad5258438dd7cbc1fba3035f1b009c703653e`](https://github.com/learningeconomy/LearnCard/commit/83dad5258438dd7cbc1fba3035f1b009c703653e), [`a7923d7deaf0baf7205bbae1f6fe132e846fed44`](https://github.com/learningeconomy/LearnCard/commit/a7923d7deaf0baf7205bbae1f6fe132e846fed44), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/types@6.0.0
    - @learncard/network-brain-client@2.7.0
    - @learncard/learn-cloud-plugin@2.3.52
    - @learncard/holder-continuity@0.2.29
    - @learncard/core@9.4.44
    - @learncard/init@2.5.10
    - @learncard/didkit-plugin@1.10.10
    - @learncard/lca-api-plugin@2.0.16
    - @learncard/ler-rs-plugin@0.1.35
    - @learncard/linked-claims-plugin@0.2.44
    - @learncard/open-badge-v2-plugin@1.1.45
    - @learncard/render-method-plugin@13.0.0

## 4.0.1

### Patch Changes

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/types@5.24.2
    - @learncard/holder-continuity@0.2.28
    - @learncard/core@9.4.43
    - @learncard/init@2.5.9
    - @learncard/network-brain-client@2.6.3
    - @learncard/didkit-plugin@1.10.9
    - @learncard/lca-api-plugin@2.0.15
    - @learncard/learn-cloud-plugin@2.3.51
    - @learncard/ler-rs-plugin@0.1.34
    - @learncard/linked-claims-plugin@0.2.43
    - @learncard/open-badge-v2-plugin@1.1.44
    - @learncard/render-method-plugin@12.0.2

## 4.0.0

### Major Changes

- [#1908](https://github.com/learningeconomy/LearnCard/pull/1908) [`e580fe754ca4697a52c4642faac056c31b0280b9`](https://github.com/learningeconomy/LearnCard/commit/e580fe754ca4697a52c4642faac056c31b0280b9) Thanks [@Custard7](https://github.com/Custard7)! - Make the CLI safer and more predictable for scripts and AI agents.

    **Upgrading from 3.x.** This release is a major version because scripts that parse CLI output or rely on the old behaviour may break:

    - `verify --json` prints one line, `{ ok, command: "verify", verified, result }`. Read `verified` and `result` instead of the raw result.
    - `token --json` no longer includes `token`. Read `API_TOKEN` from the `.env` named in `tokenSavedTo`, or pass `--show-secret`.
    - `open --json --url-fragment` returns the URL without `#seed=`. Pass `--show-secret` for the old URL.
    - Read-only commands (`whoami`, `status`, `inbox list`, `refresh history`, `doctor`, `revoke`, `token --list`/`--revoke`, `open`) fail with `NO_IDENTITY` in a folder with no identity instead of creating one. Run `init` (or `org apply`) first.
    - Invalid flag values that used to be accepted are now rejected, as described below.
    - Node 20 or later is required (`engines.node >= 20`).

    **All changes:**

    - `revoke`, `token --list` and `token --revoke` no longer create a seed, `.env` or profile in an empty folder. All commands that only read or act on an existing identity (`whoami`, `status`, `inbox list`, `refresh history`, `doctor`, `revoke`, `token --list`, `token --revoke`, `open`, `clr validate --dry-run-sign`) now fail in such a folder with `code: "NO_IDENTITY"` and the same hint to run `init`, and no longer write `NETWORK_URL` to `.env`. When `init`, `send`, `org apply` or another setup command creates a new identity, it says so on stderr and adds `identityCreated: { profileId, did, network }` to the `--json` result.
    - `--profile-id`, `send --guardian-email` and `send --webhook-url` are checked before an identity is created, so a malformed value no longer leaves a broken `.env` behind.
    - Flags and arguments are checked before anything is written or sent: an invalid recipient, `--network`, `--expires`, `--scope`, `status --limit`/`--event`, `inbox list --status`/`--limit`, or `setup-signing --endpoint`/`--did`.
    - `--network` accepts `production`, `prod`, `staging`, `local` or a tRPC URL on every command (`--network production` used to fail with "Invalid URL" everywhere except `promote`).
    - Every command except `repl` accepts `-y`, `--json` and `--network`. Commands that don't use a flag accept and ignore it.
    - `--json` errors are now `{ ok: false, command, error, code, hint?, detail? }`. `detail` holds the full message when it spans several lines. With `--json`, usage errors (unknown command or option, missing argument, `--json` placed before the command) also print one JSON line with `code: "USAGE"`.
    - `--json` errors are `code: "USAGE"` when a required value is missing in a non-interactive run or a flag value is invalid. If a command created a new identity before it failed, the error envelope also carries `identityCreated`. `--json` never prompts, so stdout holds only the JSON line even at a terminal without `-y`.
    - **Breaking for scripts:** `verify --json` now prints one line, `{ ok: true, command: "verify", verified, result }`, instead of the raw result spread over several lines. It still exits 1 when the credential does not verify.
    - **Breaking for scripts:** `token --json` no longer includes the raw `token` unless you pass `--show-secret`. It adds `tokenSavedTo`, the `.env` path where the token is saved as `API_TOKEN`.
    - **Breaking for scripts:** `open --json --url-fragment` returns the URL without the `#seed=` fragment, plus `seedInFragment: true`, unless you pass `--show-secret`. `open` only copies the seed to the clipboard when stdout is a terminal; piped or `--json` runs (e.g. `$(cli open | tail -1)`) no longer copy it and no longer wait 60 seconds to clear the clipboard.
    - Human-mode `webhook` now stops after `--timeout` (default 60 seconds) when stdin is not a terminal, as `--json` already did.
    - Stricter flag validation rejects values that used to be accepted: `webhook --timeout`, `token --expires` (a positive number of days) and `status --limit` (a whole number from 1 to 100).
    - The package installs a `learncard` binary as well as the existing `cli`. It now declares `engines.node >= 20` and publishes only `dist`, `examples` and the docs.

### Minor Changes

- [#1911](https://github.com/learningeconomy/LearnCard/pull/1911) [`076f2548d018060a4a744305167e387ed8380ec1`](https://github.com/learningeconomy/LearnCard/commit/076f2548d018060a4a744305167e387ed8380ec1) Thanks [@Custard7](https://github.com/Custard7)! - Help coding agents discover and use the whole LearnCard surface from the CLI.

    - `commands [name...] [--json]` prints a manifest of every command, built from the CLI's own command tree: arguments, options, effect (`read`, `write`, `local` or `varies`), whether it can create an identity or connect, output fields and examples, plus global flags, environment variables, error codes and docs links. Each command's `--help` now ends with examples.
    - `capabilities [id] [--json]` maps what LearnCard can do to the CLI command, SDK method, Network REST route and docs page for each.
    - `call <method>` calls any `learnCard.invoke` SDK method as the folder's identity (`--args <json|@file|->`, `--as`, `--list`, `--describe`, `--dry-run`). `--describe` shows a method's TypeScript signature, parameters, the flags a call needs and an example, offline; `--args` also takes a bare non-JSON value such as an `lc:` URI as one string. Methods that can change data need `--write`, and methods that return secrets need `--show-secret`. On-chain methods (`transferTokens`) also need `--chain <name>`, and the wallet's chain is checked before anything is submitted; mainnet is used only when named. It never creates an identity, read calls don't register DIDs with LearnCloud, and results are converted to plain JSON.
    - `api <METHOD> <path>` calls the LearnCard Network REST API with `LEARNCARD_API_KEY` or the folder's `API_TOKEN` (`--data`, `--query`, `--timeout`, `--dry-run`, `--spec [--fetch]`). Methods other than `GET`/`HEAD` need `--write`, as do the `GET` routes that change state (`/challenges`, `/inbox/guardian-approval/{token}`) however the path is spelled. The token is never printed, and non-2xx responses fail with code `HTTP_<status>`.
    - `skill install` writes the LearnCard skill for coding agents to `.claude/skills/`, `.cursor/rules/` or `.agents/skills/` (`--target`, `--dir`, `--force`, `--print`). It works offline, never touches the folder's identity, and refuses to write through symlinks (`UNSAFE_PATH`).

    Smaller fixes found by running the CLI as an agent on staging and production:

    - `doctor` checks the production signing service (`api.learncard.app`) when no `LCA_API_URL` is set, instead of reporting hosted signing as unavailable while `setup-signing` used it.
    - `send --suppress-delivery` no longer says the recipient will get a claim email.
    - `call` and `api` no longer repeat the result on stderr in `--json` mode.
    - Using `--network` that differs from the folder's network fails with `NETWORK_MISMATCH` and a hint; an unknown `status` activity ID fails with `NOT_FOUND`. Unknown commands get a "Did you mean …?" `hint`.
    - `--json`, `-y` and `--network` may come before the command (`learncard --json whoami`).
    - `identityCreated.did` is now the new profile's DID (the same as the result's `did`); the seed's `did:key` moves to `identityCreated.keyDid`.
    - `--help` lists `LEARNCARD_AS`, `LEARNCARD_API_KEY` and `CLOUD_URL` with the other environment variables.

### Patch Changes

- Updated dependencies [[`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/types@5.24.1
    - @learncard/holder-continuity@0.2.27
    - @learncard/core@9.4.42
    - @learncard/init@2.5.8
    - @learncard/network-brain-client@2.6.2
    - @learncard/didkit-plugin@1.10.8
    - @learncard/lca-api-plugin@2.0.14
    - @learncard/learn-cloud-plugin@2.3.50
    - @learncard/ler-rs-plugin@0.1.33
    - @learncard/linked-claims-plugin@0.2.42
    - @learncard/open-badge-v2-plugin@1.1.43
    - @learncard/render-method-plugin@12.0.1

## 3.6.8

### Patch Changes

- Updated dependencies [[`4ec92c41442b56341c1205e6ddd6ae784aecc990`](https://github.com/learningeconomy/LearnCard/commit/4ec92c41442b56341c1205e6ddd6ae784aecc990)]:
    - @learncard/didkit-plugin@1.10.7
    - @learncard/network-brain-client@2.6.1
    - @learncard/holder-continuity@0.2.26
    - @learncard/init@2.5.7
    - @learncard/lca-api-plugin@2.0.13
    - @learncard/learn-cloud-plugin@2.3.49

## 3.6.7

### Patch Changes

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762)]:
    - @learncard/types@5.24.0
    - @learncard/network-brain-client@2.6.0
    - @learncard/didkit-plugin@1.10.6
    - @learncard/holder-continuity@0.2.25
    - @learncard/core@9.4.41
    - @learncard/init@2.5.6
    - @learncard/lca-api-plugin@2.0.12
    - @learncard/learn-cloud-plugin@2.3.48
    - @learncard/ler-rs-plugin@0.1.32
    - @learncard/linked-claims-plugin@0.2.41
    - @learncard/open-badge-v2-plugin@1.1.42
    - @learncard/render-method-plugin@12.0.0

## 3.6.6

### Patch Changes

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`d40cb07be34fbd7fcb078eadd84b0c0df97a937a`](https://github.com/learningeconomy/LearnCard/commit/d40cb07be34fbd7fcb078eadd84b0c0df97a937a), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2
    - @learncard/network-brain-client@2.5.63
    - @learncard/holder-continuity@0.2.24
    - @learncard/core@9.4.40
    - @learncard/init@2.5.5
    - @learncard/didkit-plugin@1.10.5
    - @learncard/lca-api-plugin@2.0.11
    - @learncard/learn-cloud-plugin@2.3.47
    - @learncard/ler-rs-plugin@0.1.31
    - @learncard/linked-claims-plugin@0.2.40
    - @learncard/open-badge-v2-plugin@1.1.41
    - @learncard/render-method-plugin@11.0.0

## 3.6.5

### Patch Changes

- [#1741](https://github.com/learningeconomy/LearnCard/pull/1741) [`b26df6a11a5ab4daa5cbfdfe2a28f0b7508d9229`](https://github.com/learningeconomy/LearnCard/commit/b26df6a11a5ab4daa5cbfdfe2a28f0b7508d9229) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Persist saved profile changes before navigation without forcing profile refetches on every mount. Keep browser query-cache storage on localforage and native storage on SQLite across initialization and reload; native persistence failures never fall back to a stale second store. Revalidate installed apps after reload and apply nested tenant registry defaults correctly.

    Add the disposable `lc verify` workflow with maintained user journeys, clean-checkout preparation, independently allocated service ports, confined local-service access, interruption-safe evidence, and ownership-checked crash recovery. Repair cold-start Vite loading, pin Astro's compatible Zod dependency, and load the example's CommonJS dependency correctly during server rendering. Build credential share links from the active tenant's configured host instead of the fixed development port.

    Allow CLI schema/help loading before generated snippets exist; generate snippets atomically and load token snippets only when needed.

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.62

## 3.6.4

### Patch Changes

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1
    - @learncard/holder-continuity@0.2.23
    - @learncard/core@9.4.39
    - @learncard/init@2.5.4
    - @learncard/network-brain-client@2.5.61
    - @learncard/didkit-plugin@1.10.4
    - @learncard/lca-api-plugin@2.0.10
    - @learncard/learn-cloud-plugin@2.3.46
    - @learncard/ler-rs-plugin@0.1.30
    - @learncard/linked-claims-plugin@0.2.39
    - @learncard/open-badge-v2-plugin@1.1.40
    - @learncard/render-method-plugin@10.0.1

## 3.6.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.60
    - @learncard/learn-cloud-plugin@2.3.45
    - @learncard/init@2.5.3
    - @learncard/holder-continuity@0.2.22
    - @learncard/lca-api-plugin@2.0.9

## 3.6.2

### Patch Changes

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012), [`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d)]:
    - @learncard/types@5.23.0
    - @learncard/network-brain-client@2.5.59
    - @learncard/ler-rs-plugin@0.1.29
    - @learncard/didkit-plugin@1.10.3
    - @learncard/holder-continuity@0.2.21
    - @learncard/core@9.4.38
    - @learncard/init@2.5.2
    - @learncard/lca-api-plugin@2.0.8
    - @learncard/learn-cloud-plugin@2.3.44
    - @learncard/linked-claims-plugin@0.2.38
    - @learncard/open-badge-v2-plugin@1.1.39
    - @learncard/render-method-plugin@10.0.0

## 3.6.1

### Patch Changes

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f)]:
    - @learncard/types@5.22.0
    - @learncard/holder-continuity@0.2.20
    - @learncard/core@9.4.37
    - @learncard/init@2.5.1
    - @learncard/network-brain-client@2.5.58
    - @learncard/didkit-plugin@1.10.2
    - @learncard/lca-api-plugin@2.0.7
    - @learncard/learn-cloud-plugin@2.3.43
    - @learncard/ler-rs-plugin@0.1.28
    - @learncard/linked-claims-plugin@0.2.37
    - @learncard/open-badge-v2-plugin@1.1.38
    - @learncard/render-method-plugin@9.0.0

## 3.6.0

### Minor Changes

- [#1598](https://github.com/learningeconomy/LearnCard/pull/1598) [`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45) Thanks [@Custard7](https://github.com/Custard7)! - Act as a managed profile. A request may carry `X-LearnCard-Act-As: <profileId>`; the network swaps the acting profile when the authenticated profile manages the target, keeps the token's scope unchanged, and records `onBehalfOf` on the resulting activity. API tokens must opt in via a new `actAs` field on the auth grant (`'*'` or a list of profile IDs; absent = no delegation).

    - `@learncard/types`: `ACT_AS_HEADER`, `AuthGrant.actAs`.
    - `@learncard/network-plugin` / `@learncard/init`: `actAs` option on `initLearnCard` and the network plugin; `learnCard.invoke.actAs(profileId)` returns a scoped instance.
    - `@learncard/cli`: `serviceAccounts[].actAs` in the org spec is set on the grant at creation; like scope and expiry, it is compared on re-apply and any drift errors with a revoke hint (dry-run reports `drifted`). `actAs` lists are compared as sets, so reordering profile IDs is not drift. With a `learncard-hosted` signer, `org apply` also registers a hosted signing authority on each managed profile so tokens acting as it can sign. Shown by `doctor` and `whoami`; new `examples/delegated-service-account.network.yaml`.

- [#1590](https://github.com/learningeconomy/LearnCard/pull/1590) [`59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4`](https://github.com/learningeconomy/LearnCard/commit/59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4) Thanks [@Custard7](https://github.com/Custard7)! - CLI: add issuer-org tooling for partner integrations — `org apply` (declarative, idempotent org bootstrap), `doctor` (read-only preflight), `clr validate` (CLR 2.0 transcript lint), `inbox list`, `refresh history`, and `promote` (staging → production).

    Credential library: the `clr/provisional-transcript` fixture now marks itself `partial: true` with a `validUntil`, and its in-progress result points at a `Status`-typed ResultDescription (was `RawScore`). `buildFinalTranscriptVariant` strips those provisional markers.

    LCA API plugin: skip the encryption-key probe when the profile does not exist yet (it could only 401) and log initialization warnings as one line instead of a full stack dump.

- [#1586](https://github.com/learningeconomy/LearnCard/pull/1586) [`dac4695428e42ecc99b05c1774fce937c021c657`](https://github.com/learningeconomy/LearnCard/commit/dac4695428e42ecc99b05c1774fce937c021c657) Thanks [@Custard7](https://github.com/Custard7)! - `send` now prompts for the recipient when omitted (`npx @learncard/cli send`) and rejects placeholder addresses such as `you@example.com` instead of silently sending to an undeliverable domain. Non-interactive runs (`--yes`, no TTY) still require the recipient as an argument.

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Add `learncard demo refresh`, a guided demonstration of sending a refreshable badge through `sendBoost`, publishing a new version from the returned receipt, and verifying the recipient's refreshed copy. Uses fresh demo accounts, defaults to the local network, and supports `--network staging`, `--yes`, and `--json`.

    Add interactive `--ui` mode for the local LearnCard app: print a demo recipient sign-in link, deliver claim and update notifications, and wait for the app to save each version. Supports a custom local `--app-url` and validates that the app and CLI use matching local services.

    Add `learncard demo refresh --inbox` for the deferred Universal Inbox path: issue a refreshable certificate to a random `@example.com` address with email delivery suppressed, publish a final version before any holder exists (`notification: "not-applicable"`), then claim with a real DIDAuth presentation and refresh to an honors version. `--inbox --ui` prints a claim link for the local app, waits for the human to claim, publishes an update to the bound holder, and verifies the app replaced (not duplicated) the same entry. Terminal mode supports `--yes`/`--json`, is local-only, and takes `--lca-url` (default `http://localhost:5100/trpc`) for the local signing service. The existing direct demo is unchanged.

    Add opt-in `--inbox --ui --email [address]`: prompt for an address, send a provisional certificate through normal email delivery, let the recipient sign in and claim, then publish a visible final-results update. This mode never reads recipient keys or personal credential storage. Keep the pre-claim update in the separate disposable-account walkthrough.

    Stop the email walkthrough before publishing if the claim has no recipient account, and only advertise queued notifications when publication confirms them.

### Patch Changes

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4`](https://github.com/learningeconomy/LearnCard/commit/59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3aa4f5553ef92bc8a36a4bba50eeeba280d57441`](https://github.com/learningeconomy/LearnCard/commit/3aa4f5553ef92bc8a36a4bba50eeeba280d57441), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0
    - @learncard/init@2.5.0
    - @learncard/lca-api-plugin@2.0.6
    - @learncard/linked-claims-plugin@0.2.36
    - @learncard/holder-continuity@0.2.19
    - @learncard/core@9.4.36
    - @learncard/network-brain-client@2.5.57
    - @learncard/didkit-plugin@1.10.1
    - @learncard/learn-cloud-plugin@2.3.42
    - @learncard/ler-rs-plugin@0.1.27
    - @learncard/open-badge-v2-plugin@1.1.37
    - @learncard/render-method-plugin@8.0.0

## 3.5.1

### Patch Changes

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb), [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb)]:
    - @learncard/didkit-plugin@1.10.0
    - @learncard/types@5.20.0
    - @learncard/init@2.4.16
    - @learncard/lca-api-plugin@2.0.5
    - @learncard/learn-cloud-plugin@2.3.41
    - @learncard/holder-continuity@0.2.18
    - @learncard/core@9.4.35
    - @learncard/ler-rs-plugin@0.1.26
    - @learncard/linked-claims-plugin@0.2.35
    - @learncard/open-badge-v2-plugin@1.1.36
    - @learncard/render-method-plugin@7.0.0

## 3.5.0

### Minor Changes

- [#1528](https://github.com/learningeconomy/LearnCard/pull/1528) [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5) Thanks [@Custard7](https://github.com/Custard7)! - Add quickstart commands that mirror the docs: `send <email>` (writes a seed to `.env`, creates an issuer profile, sends an Open Badges 3.0 credential via the universal inbox, and writes a reusable `send.mjs`), plus `init`, `status`, `revoke`, `verify`, `token`, `setup-signing`, `webhook`, `embed`, `consent-contract`, `open`, and `repl`.

### Patch Changes

- Updated dependencies [[`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/types@5.19.0
    - @learncard/init@2.4.15
    - @learncard/holder-continuity@0.2.17
    - @learncard/core@9.4.34
    - @learncard/didkit-plugin@1.9.14
    - @learncard/lca-api-plugin@2.0.4
    - @learncard/learn-cloud-plugin@2.3.40
    - @learncard/ler-rs-plugin@0.1.25
    - @learncard/linked-claims-plugin@0.2.34
    - @learncard/open-badge-v2-plugin@1.1.35
    - @learncard/render-method-plugin@6.0.0

## 3.4.17

### Patch Changes

- Updated dependencies [[`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9)]:
    - @learncard/didkit-plugin@1.9.13
    - @learncard/lca-api-plugin@2.0.3
    - @learncard/learn-cloud-plugin@2.3.39
    - @learncard/init@2.4.14
    - @learncard/core@9.4.33
    - @learncard/render-method-plugin@5.0.1
    - @learncard/holder-continuity@0.2.16
    - @learncard/ler-rs-plugin@0.1.24
    - @learncard/linked-claims-plugin@0.2.33
    - @learncard/open-badge-v2-plugin@1.1.34

## 3.4.16

### Patch Changes

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a), [`cb7aef7dfc028824e5093230c7e46d0376481e36`](https://github.com/learningeconomy/LearnCard/commit/cb7aef7dfc028824e5093230c7e46d0376481e36)]:
    - @learncard/types@5.18.3
    - @learncard/didkit-plugin@1.9.12
    - @learncard/holder-continuity@0.2.15
    - @learncard/core@9.4.32
    - @learncard/init@2.4.13
    - @learncard/lca-api-plugin@2.0.2
    - @learncard/learn-cloud-plugin@2.3.38
    - @learncard/ler-rs-plugin@0.1.23
    - @learncard/linked-claims-plugin@0.2.32
    - @learncard/open-badge-v2-plugin@1.1.33
    - @learncard/render-method-plugin@5.0.0

## 3.4.15

### Patch Changes

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2
    - @learncard/holder-continuity@0.2.14
    - @learncard/core@9.4.31
    - @learncard/init@2.4.12
    - @learncard/didkit-plugin@1.9.11
    - @learncard/lca-api-plugin@2.0.1
    - @learncard/learn-cloud-plugin@2.3.37
    - @learncard/ler-rs-plugin@0.1.22
    - @learncard/linked-claims-plugin@0.2.31
    - @learncard/open-badge-v2-plugin@1.1.32
    - @learncard/render-method-plugin@4.0.4

## 3.4.14

### Patch Changes

- Updated dependencies [[`e8f3934e12cc6fd8550db6539e637bf4aea75c87`](https://github.com/learningeconomy/LearnCard/commit/e8f3934e12cc6fd8550db6539e637bf4aea75c87)]:
    - @learncard/render-method-plugin@4.0.3

## 3.4.13

### Patch Changes

- [#1453](https://github.com/learningeconomy/LearnCard/pull/1453) [`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Retire the legacy CHAPI example, MetaMask Snap projects, Discord bot, and Simple Signing service, client, and plugin.

    Managed signing authority consumers now use `@learncard/lca-api-plugin`. Replace `getSimpleSigningPlugin(learnCard, endpoint)` with `getLCAPlugin(learnCard, endpoint)`. Historical implementations remain available through Git history.

- Updated dependencies [[`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575)]:
    - @learncard/lca-api-plugin@2.0.0
    - @learncard/core@9.4.30
    - @learncard/init@2.4.11
    - @learncard/render-method-plugin@4.0.2
    - @learncard/learn-cloud-plugin@2.3.36
    - @learncard/didkit-plugin@1.9.10
    - @learncard/ler-rs-plugin@0.1.21
    - @learncard/linked-claims-plugin@0.2.30
    - @learncard/open-badge-v2-plugin@1.1.31
    - @learncard/holder-continuity@0.2.13

## 3.4.12

### Patch Changes

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`6796b321354ca870e4dfa3606719f9882221bc1b`](https://github.com/learningeconomy/LearnCard/commit/6796b321354ca870e4dfa3606719f9882221bc1b)]:
    - @learncard/didkit-plugin@1.9.9
    - @learncard/types@5.18.1
    - @learncard/init@2.4.10
    - @learncard/learn-cloud-plugin@2.3.35
    - @learncard/core@9.4.29
    - @learncard/render-method-plugin@4.0.1
    - @learncard/holder-continuity@0.2.12
    - @learncard/ler-rs-plugin@0.1.20
    - @learncard/linked-claims-plugin@0.2.29
    - @learncard/open-badge-v2-plugin@1.1.30
    - @learncard/simple-signing-plugin@1.1.34

## 3.4.11

### Patch Changes

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158)]:
    - @learncard/types@5.18.0
    - @learncard/holder-continuity@0.2.11
    - @learncard/core@9.4.28
    - @learncard/init@2.4.9
    - @learncard/didkit-plugin@1.9.8
    - @learncard/learn-cloud-plugin@2.3.34
    - @learncard/ler-rs-plugin@0.1.19
    - @learncard/linked-claims-plugin@0.2.28
    - @learncard/open-badge-v2-plugin@1.1.29
    - @learncard/render-method-plugin@4.0.0
    - @learncard/simple-signing-plugin@1.1.33

## 3.4.10

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.4.8
    - @learncard/holder-continuity@0.2.10

## 3.4.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.3.33
    - @learncard/simple-signing-plugin@1.1.32
    - @learncard/init@2.4.7
    - @learncard/holder-continuity@0.2.9

## 3.4.8

### Patch Changes

- [#1359](https://github.com/learningeconomy/LearnCard/pull/1359) [`ca6760392066c4ca5daf0061e740523a63b6cf52`](https://github.com/learningeconomy/LearnCard/commit/ca6760392066c4ca5daf0061e740523a63b6cf52) Thanks [@smurflo2](https://github.com/smurflo2)! - Fix CLI

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba)]:
    - @learncard/types@5.17.6
    - @learncard/holder-continuity@0.2.8
    - @learncard/core@9.4.27
    - @learncard/init@2.4.6
    - @learncard/didkit-plugin@1.9.7
    - @learncard/learn-cloud-plugin@2.3.32
    - @learncard/ler-rs-plugin@0.1.18
    - @learncard/linked-claims-plugin@0.2.27
    - @learncard/open-badge-v2-plugin@1.1.28
    - @learncard/render-method-plugin@3.0.7
    - @learncard/simple-signing-plugin@1.1.31

## 3.4.7

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/init@2.4.5
    - @learncard/holder-continuity@0.2.7
    - @learncard/didkit-plugin@1.9.6
    - @learncard/learn-cloud-plugin@2.3.31
    - @learncard/simple-signing-plugin@1.1.30
    - @learncard/open-badge-v2-plugin@1.1.27
    - @learncard/linked-claims-plugin@0.2.26
    - @learncard/ler-rs-plugin@0.1.17
    - @learncard/render-method-plugin@3.0.6

## 3.4.6

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/holder-continuity@0.2.6
    - @learncard/core@9.4.25
    - @learncard/init@2.4.4
    - @learncard/types@5.17.5
    - @learncard/didkit-plugin@1.9.5
    - @learncard/learn-cloud-plugin@2.3.30
    - @learncard/ler-rs-plugin@0.1.16
    - @learncard/linked-claims-plugin@0.2.25
    - @learncard/open-badge-v2-plugin@1.1.26
    - @learncard/render-method-plugin@3.0.5
    - @learncard/simple-signing-plugin@1.1.29

## 3.4.5

### Patch Changes

- Updated dependencies [[`9853f6a89fa9103975ec855367e789746aee5387`](https://github.com/learningeconomy/LearnCard/commit/9853f6a89fa9103975ec855367e789746aee5387), [`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/ler-rs-plugin@0.1.15
    - @learncard/types@5.17.4
    - @learncard/holder-continuity@0.2.5
    - @learncard/core@9.4.24
    - @learncard/init@2.4.3
    - @learncard/didkit-plugin@1.9.4
    - @learncard/learn-cloud-plugin@2.3.29
    - @learncard/linked-claims-plugin@0.2.24
    - @learncard/open-badge-v2-plugin@1.1.25
    - @learncard/render-method-plugin@3.0.4
    - @learncard/simple-signing-plugin@1.1.28

## 3.4.4

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3
    - @learncard/holder-continuity@0.2.4
    - @learncard/core@9.4.23
    - @learncard/init@2.4.2
    - @learncard/didkit-plugin@1.9.3
    - @learncard/learn-cloud-plugin@2.3.28
    - @learncard/ler-rs-plugin@0.1.14
    - @learncard/linked-claims-plugin@0.2.23
    - @learncard/open-badge-v2-plugin@1.1.24
    - @learncard/render-method-plugin@3.0.3
    - @learncard/simple-signing-plugin@1.1.27

## 3.4.3

### Patch Changes

- Updated dependencies [[`ee40d1ed82a153c30425c2c2e836c56da781b1c6`](https://github.com/learningeconomy/LearnCard/commit/ee40d1ed82a153c30425c2c2e836c56da781b1c6), [`49c3f178b72adc423f10d5362af4d74dbe04f521`](https://github.com/learningeconomy/LearnCard/commit/49c3f178b72adc423f10d5362af4d74dbe04f521)]:
    - @learncard/init@2.4.1
    - @learncard/holder-continuity@0.2.3

## 3.4.2

### Patch Changes

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083)]:
    - @learncard/types@5.17.2
    - @learncard/init@2.4.0
    - @learncard/core@9.4.22
    - @learncard/learn-cloud-plugin@2.3.27
    - @learncard/render-method-plugin@3.0.2
    - @learncard/holder-continuity@0.2.2
    - @learncard/didkit-plugin@1.9.2
    - @learncard/ler-rs-plugin@0.1.13
    - @learncard/linked-claims-plugin@0.2.22
    - @learncard/open-badge-v2-plugin@1.1.23
    - @learncard/simple-signing-plugin@1.1.26

## 3.4.1

### Patch Changes

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2), [`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/init@2.3.21
    - @learncard/didkit-plugin@1.9.1
    - @learncard/learn-cloud-plugin@2.3.26
    - @learncard/ler-rs-plugin@0.1.12
    - @learncard/linked-claims-plugin@0.2.21
    - @learncard/open-badge-v2-plugin@1.1.22
    - @learncard/types@5.17.1
    - @learncard/holder-continuity@0.2.1
    - @learncard/core@9.4.21
    - @learncard/render-method-plugin@3.0.1
    - @learncard/simple-signing-plugin@1.1.25

## 3.4.0

### Minor Changes

- [#1269](https://github.com/learningeconomy/LearnCard/pull/1269) [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - feat: [LC-1798] Holder continuity export, restore, and metadata

    Adds a new `@learncard/holder-continuity` package for creating encrypted holder continuity bundles, reading them back, importing credentials into a fresh wallet, and restoring the original wallet directly from the exported private-key seed.

    Updates `@learncard/cli` to consume the new package and expose REPL helpers for export, import, and restore.

    Adds holder export metadata types, an authenticated brain-service route, and a network plugin method for exporting consent records and transaction history without exposing credential payloads or key material from the service.

    Adds bounded status-list fetching, optional verify-before-import support, bundle size guards, and capped holder metadata pagination.

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3), [`7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b`](https://github.com/learningeconomy/LearnCard/commit/7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b)]:
    - @learncard/types@5.17.0
    - @learncard/holder-continuity@0.2.0
    - @learncard/didkit-plugin@1.9.0
    - @learncard/core@9.4.20
    - @learncard/init@2.3.20
    - @learncard/render-method-plugin@3.0.0
    - @learncard/learn-cloud-plugin@2.3.25
    - @learncard/ler-rs-plugin@0.1.11
    - @learncard/linked-claims-plugin@0.2.20
    - @learncard/open-badge-v2-plugin@1.1.21
    - @learncard/simple-signing-plugin@1.1.24

## 3.3.177

### Patch Changes

- [#1240](https://github.com/learningeconomy/LearnCard/pull/1240) [`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1812][LC-1855] - Add Render Method Plugin + Render Method Toggle

    Adds `@learncard/render-method-plugin` for attaching and reading W3C `renderMethod` entries on Verifiable Credentials. The plugin is registered as part of the default LearnCard wallet stack.

    **Write side** (`wallet.invoke`): `attachRenderMethod`, `buildTemplateRenderMethod`.

    **Read side** (`wallet.invoke` and direct imports):

    - String-based sugar (most common case): `findTemplateRenderMethod(vc, suite | suites[])`, `findTemplateRenderMethods(vc, suite | suites[])`.
    - Backward-compatible alias: `getSvgMustacheRenderMethod`.
    - Predicate-based escape hatch: `findRenderMethod`, `findRenderMethods`.
    - Raw access: `getRenderMethods` (unwraps `CertifiedBoostCredential`, normalizes object↔array).
    - Data shaping: `buildRenderData(vc, renderProperty?)` (Mustache context with `vc` / `credential` / `credentialSubjects` aliases, RFC 6901 overlay).
    - Exported type guards: `isTemplateRenderMethod`, `isSvgMustacheRenderMethod`.

    The pure data-shaping helpers (Mustache context, JSON Pointer overlay, boost unwrapping) moved out of `apps/learn-card-app/src/helpers/renderMethod.helpers.ts` into the plugin; the app now only owns the SVG-specific render pipeline (Mustache hydration + DOMPurify sanitization + React display).

    **`@learncard/types`**: `TemplateRenderMethodValidator` widened — `renderSuite` and `outputPreference.mediaType` are now `z.string()` (were `z.literal('svg-mustache')` and `z.literal('image/svg+xml')`). The literals couldn't express the W3C spec's openness to other suites/types and made the plugin's "future-extensible" read API contradictory. Backward-compatible: all existing literal values still validate.

    Behavior:

    - `attachRenderMethod` is **opt-in**: calling it without a config returns the VC unchanged. Pass `{ templateId: DEFAULT_TEMPLATE_ID }` or a custom `{ templateId | templateValue }` to actually attach a render method. This avoids polluting every issued credential's `@context` with the render-method JSON-LD context URL.
    - `templateId` must be an `http://` or `https://` URL. Empty values, `javascript:`, `file:`, `data:` and other schemes are rejected at the plugin boundary.
    - `templateValue` is URL-encoded into a `data:image/svg+xml,` URI. Empty or whitespace-only values are rejected.
    - The `useRenderMethodEnabled` LaunchDarkly flag gates display only (the `RenderMethodDisplay` component, the `BoostDisplayStyleSelector`, the `getSvgMustacheRenderMethod` lookup). It does not gate the write path.

    Known risk:

    - The JSON-LD context URL (`https://digitalbazaar.github.io/vc-render-method-context/contexts/v2rc2.jsonld`) is a community-group draft, not a finalized W3C TR. VCs issued with this context depend on the URL remaining stable. Follow-up work will bundle the context locally and migrate to the W3C TR URL when published.

    Types:

    - `@learncard/types` adds `TemplateRenderMethod`, `RenderMethod`, and a top-level `renderMethod` field on `UnsignedVC`.
    - `learn-card-base` extends `BespokeLearnCard` to include `RenderMethodPlugin`, making `wallet.invoke.attachRenderMethod` and `wallet.invoke.buildTemplateRenderMethod` type-safe across the codebase.

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0
    - @learncard/render-method-plugin@2.0.0
    - @learncard/init@2.3.19
    - @learncard/core@9.4.19
    - @learncard/didkit-plugin@1.8.10
    - @learncard/learn-cloud-plugin@2.3.24
    - @learncard/ler-rs-plugin@0.1.10
    - @learncard/linked-claims-plugin@0.2.19
    - @learncard/open-badge-v2-plugin@1.1.20
    - @learncard/simple-signing-plugin@1.1.23

## 3.3.176

### Patch Changes

- [#1233](https://github.com/learningeconomy/LearnCard/pull/1233) [`b7ac1ec2432501b112748f5285fd83a2de1de344`](https://github.com/learningeconomy/LearnCard/commit/b7ac1ec2432501b112748f5285fd83a2de1de344) Thanks [@Custard7](https://github.com/Custard7)! - chore: Update CLI & Init Packages

- Updated dependencies [[`b7ac1ec2432501b112748f5285fd83a2de1de344`](https://github.com/learningeconomy/LearnCard/commit/b7ac1ec2432501b112748f5285fd83a2de1de344), [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/init@2.3.18
    - @learncard/types@5.15.0
    - @learncard/core@9.4.18
    - @learncard/didkit-plugin@1.8.9
    - @learncard/learn-cloud-plugin@2.3.23
    - @learncard/ler-rs-plugin@0.1.9
    - @learncard/linked-claims-plugin@0.2.18
    - @learncard/open-badge-v2-plugin@1.1.19
    - @learncard/simple-signing-plugin@1.1.22

## 3.3.173

### Patch Changes

- Updated dependencies [[`81482ce6a60c9c8c8218ee51016671488a2bfeae`](https://github.com/learningeconomy/LearnCard/commit/81482ce6a60c9c8c8218ee51016671488a2bfeae)]:
    - @learncard/didkit-plugin@1.8.8
    - @learncard/init@2.3.16
    - @learncard/learn-cloud-plugin@2.3.22
    - @learncard/simple-signing-plugin@1.1.21

## 3.3.172

### Patch Changes

- [#1150](https://github.com/learningeconomy/LearnCard/pull/1150) [`66979075bf3a39fe76435f31bdc582f7f25009c0`](https://github.com/learningeconomy/LearnCard/commit/66979075bf3a39fe76435f31bdc582f7f25009c0) Thanks [@dependabot](https://github.com/apps/dependabot)! - chore(deps): bump the npm_and_yarn group across 3 directories with 6 updates

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`1e35f73c3a81f1517703d673823616cfcbb5798d`](https://github.com/learningeconomy/LearnCard/commit/1e35f73c3a81f1517703d673823616cfcbb5798d), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0
    - @learncard/didkit-plugin@1.8.7
    - @learncard/core@9.4.17
    - @learncard/init@2.3.15
    - @learncard/learn-cloud-plugin@2.3.21
    - @learncard/ler-rs-plugin@0.1.8
    - @learncard/linked-claims-plugin@0.2.17
    - @learncard/open-badge-v2-plugin@1.1.18
    - @learncard/simple-signing-plugin@1.1.20

## 3.3.171

### Patch Changes

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6
    - @learncard/core@9.4.16
    - @learncard/init@2.3.14
    - @learncard/didkit-plugin@1.8.6
    - @learncard/learn-cloud-plugin@2.3.20
    - @learncard/ler-rs-plugin@0.1.7
    - @learncard/linked-claims-plugin@0.2.16
    - @learncard/open-badge-v2-plugin@1.1.17
    - @learncard/simple-signing-plugin@1.1.19

## 3.3.170

### Patch Changes

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5
    - @learncard/core@9.4.15
    - @learncard/learn-cloud-plugin@2.3.19
    - @learncard/init@2.3.13
    - @learncard/didkit-plugin@1.8.5
    - @learncard/ler-rs-plugin@0.1.6
    - @learncard/linked-claims-plugin@0.2.15
    - @learncard/open-badge-v2-plugin@1.1.16
    - @learncard/simple-signing-plugin@1.1.18

## 3.3.169

### Patch Changes

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4
    - @learncard/core@9.4.14
    - @learncard/init@2.3.12
    - @learncard/didkit-plugin@1.8.4
    - @learncard/learn-cloud-plugin@2.3.18
    - @learncard/ler-rs-plugin@0.1.5
    - @learncard/linked-claims-plugin@0.2.14
    - @learncard/open-badge-v2-plugin@1.1.15
    - @learncard/simple-signing-plugin@1.1.17

## 3.3.168

### Patch Changes

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3
    - @learncard/core@9.4.13
    - @learncard/init@2.3.11
    - @learncard/didkit-plugin@1.8.3
    - @learncard/learn-cloud-plugin@2.3.17
    - @learncard/ler-rs-plugin@0.1.4
    - @learncard/linked-claims-plugin@0.2.13
    - @learncard/open-badge-v2-plugin@1.1.14
    - @learncard/simple-signing-plugin@1.1.16

## 3.3.167

### Patch Changes

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2
    - @learncard/core@9.4.12
    - @learncard/init@2.3.10
    - @learncard/didkit-plugin@1.8.2
    - @learncard/learn-cloud-plugin@2.3.16
    - @learncard/ler-rs-plugin@0.1.3
    - @learncard/linked-claims-plugin@0.2.12
    - @learncard/open-badge-v2-plugin@1.1.13
    - @learncard/simple-signing-plugin@1.1.15

## 3.3.166

### Patch Changes

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1
    - @learncard/core@9.4.11
    - @learncard/init@2.3.9
    - @learncard/didkit-plugin@1.8.1
    - @learncard/learn-cloud-plugin@2.3.15
    - @learncard/ler-rs-plugin@0.1.2
    - @learncard/linked-claims-plugin@0.2.11
    - @learncard/open-badge-v2-plugin@1.1.12
    - @learncard/simple-signing-plugin@1.1.14

## 3.3.165

### Patch Changes

- [#1064](https://github.com/learningeconomy/LearnCard/pull/1064) [`48c46c2d2484cd0fe79bcca9d4bd0fb35297546a`](https://github.com/learningeconomy/LearnCard/commit/48c46c2d2484cd0fe79bcca9d4bd0fb35297546a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1636][LC-1382] “Embed Claim Button” Guide + Embed design iteration

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/init@2.3.8
    - @learncard/types@5.13.0
    - @learncard/didkit-plugin@1.8.0
    - @learncard/core@9.4.10
    - @learncard/learn-cloud-plugin@2.3.14
    - @learncard/ler-rs-plugin@0.1.1
    - @learncard/linked-claims-plugin@0.2.10
    - @learncard/open-badge-v2-plugin@1.1.11
    - @learncard/simple-signing-plugin@1.1.13

## 3.3.164

### Patch Changes

- Updated dependencies []:
    - @learncard/simple-signing-plugin@1.1.12

## 3.3.163

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/types@5.12.3
    - @learncard/core@9.4.9
    - @learncard/init@2.3.7
    - @learncard/didkit-plugin@1.7.5
    - @learncard/learn-cloud-plugin@2.3.13
    - @learncard/linked-claims-plugin@0.2.9
    - @learncard/open-badge-v2-plugin@1.1.10
    - @learncard/simple-signing-plugin@1.1.11

## 3.3.162

### Patch Changes

- Updated dependencies [[`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6), [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5)]:
    - @learncard/types@5.12.2
    - @learncard/core@9.4.8
    - @learncard/init@2.3.6
    - @learncard/didkit-plugin@1.7.4
    - @learncard/learn-cloud-plugin@2.3.12
    - @learncard/linked-claims-plugin@0.2.8
    - @learncard/open-badge-v2-plugin@1.1.9
    - @learncard/simple-signing-plugin@1.1.10

## 3.3.161

### Patch Changes

- Updated dependencies [[`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228)]:
    - @learncard/types@5.12.1
    - @learncard/core@9.4.7
    - @learncard/init@2.3.5
    - @learncard/didkit-plugin@1.7.3
    - @learncard/learn-cloud-plugin@2.3.11
    - @learncard/linked-claims-plugin@0.2.7
    - @learncard/open-badge-v2-plugin@1.1.8
    - @learncard/simple-signing-plugin@1.1.9

## 3.3.160

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.3.10
    - @learncard/simple-signing-plugin@1.1.8
    - @learncard/init@2.3.3

## 3.3.159

### Patch Changes

- Updated dependencies [[`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da)]:
    - @learncard/types@5.12.0
    - @learncard/core@9.4.6
    - @learncard/init@2.3.2
    - @learncard/didkit-plugin@1.7.2
    - @learncard/learn-cloud-plugin@2.3.9
    - @learncard/linked-claims-plugin@0.2.6
    - @learncard/open-badge-v2-plugin@1.1.7
    - @learncard/simple-signing-plugin@1.1.7

## 3.3.158

### Patch Changes

- Updated dependencies [[`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9)]:
    - @learncard/types@5.11.4
    - @learncard/core@9.4.5
    - @learncard/init@2.3.1
    - @learncard/didkit-plugin@1.7.1
    - @learncard/learn-cloud-plugin@2.3.8
    - @learncard/linked-claims-plugin@0.2.5
    - @learncard/open-badge-v2-plugin@1.1.6
    - @learncard/simple-signing-plugin@1.1.6

## 3.3.157

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/init@2.3.0
    - @learncard/didkit-plugin@1.7.0
    - @learncard/learn-cloud-plugin@2.3.7
    - @learncard/open-badge-v2-plugin@1.1.5
    - @learncard/simple-signing-plugin@1.1.5

## 3.3.156

### Patch Changes

- Updated dependencies [[`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025)]:
    - @learncard/types@5.11.3
    - @learncard/core@9.4.4
    - @learncard/init@2.2.6
    - @learncard/didkit-plugin@1.6.4
    - @learncard/learn-cloud-plugin@2.3.6
    - @learncard/linked-claims-plugin@0.2.4
    - @learncard/open-badge-v2-plugin@1.1.4
    - @learncard/simple-signing-plugin@1.1.4

## 3.3.155

### Patch Changes

- Updated dependencies [[`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f)]:
    - @learncard/types@5.11.2
    - @learncard/core@9.4.3
    - @learncard/init@2.2.5
    - @learncard/didkit-plugin@1.6.3
    - @learncard/learn-cloud-plugin@2.3.5
    - @learncard/linked-claims-plugin@0.2.3
    - @learncard/open-badge-v2-plugin@1.1.3
    - @learncard/simple-signing-plugin@1.1.3

## 3.3.154

### Patch Changes

- Updated dependencies [[`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d)]:
    - @learncard/types@5.11.1
    - @learncard/core@9.4.2
    - @learncard/init@2.2.4
    - @learncard/didkit-plugin@1.6.2
    - @learncard/learn-cloud-plugin@2.3.4
    - @learncard/linked-claims-plugin@0.2.2
    - @learncard/open-badge-v2-plugin@1.1.2
    - @learncard/simple-signing-plugin@1.1.2

## 3.3.153

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.3.3
    - @learncard/init@2.2.3

## 3.3.152

### Patch Changes

- Updated dependencies [[`3727c732ad54b4a8ccb89c6354291799e953c8ab`](https://github.com/learningeconomy/LearnCard/commit/3727c732ad54b4a8ccb89c6354291799e953c8ab), [`bb6749d4cd123ca1fcee8d6f657861ae77a614a2`](https://github.com/learningeconomy/LearnCard/commit/bb6749d4cd123ca1fcee8d6f657861ae77a614a2)]:
    - @learncard/types@5.11.0
    - @learncard/core@9.4.1
    - @learncard/init@2.2.2
    - @learncard/didkit-plugin@1.6.1
    - @learncard/learn-cloud-plugin@2.3.2
    - @learncard/linked-claims-plugin@0.2.1
    - @learncard/open-badge-v2-plugin@1.1.1
    - @learncard/simple-signing-plugin@1.1.1

## 3.3.151

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.3.1
    - @learncard/init@2.2.1

## 3.3.150

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9), [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/simple-signing-plugin@1.1.0
    - @learncard/linked-claims-plugin@0.2.0
    - @learncard/open-badge-v2-plugin@1.1.0
    - @learncard/learn-cloud-plugin@2.3.0
    - @learncard/types@5.10.0
    - @learncard/core@9.4.0
    - @learncard/init@2.2.0
    - @learncard/didkit-plugin@1.6.0

## 3.3.149

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.16

## 3.3.148

### Patch Changes

- Updated dependencies [[`cb518c2f15b8257eb07fa2c606f52dd3304bc9ea`](https://github.com/learningeconomy/LearnCard/commit/cb518c2f15b8257eb07fa2c606f52dd3304bc9ea)]:
    - @learncard/types@5.9.2
    - @learncard/core@9.3.44
    - @learncard/init@2.1.15
    - @learncard/didkit-plugin@1.5.37
    - @learncard/learn-cloud-plugin@2.2.10
    - @learncard/linked-claims-plugin@0.1.4
    - @learncard/open-badge-v2-plugin@1.0.12
    - @learncard/simple-signing-plugin@1.0.37

## 3.3.147

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.14

## 3.3.146

### Patch Changes

- Updated dependencies [[`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2)]:
    - @learncard/types@5.9.1
    - @learncard/init@2.1.13
    - @learncard/core@9.3.43
    - @learncard/didkit-plugin@1.5.36
    - @learncard/learn-cloud-plugin@2.2.9
    - @learncard/linked-claims-plugin@0.1.3
    - @learncard/open-badge-v2-plugin@1.0.11
    - @learncard/simple-signing-plugin@1.0.36

## 3.3.145

### Patch Changes

- Updated dependencies [[`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357)]:
    - @learncard/types@5.9.0
    - @learncard/init@2.1.12
    - @learncard/core@9.3.42
    - @learncard/didkit-plugin@1.5.35
    - @learncard/learn-cloud-plugin@2.2.8
    - @learncard/linked-claims-plugin@0.1.2
    - @learncard/open-badge-v2-plugin@1.0.10
    - @learncard/simple-signing-plugin@1.0.35

## 3.3.144

### Patch Changes

- [#789](https://github.com/learningeconomy/LearnCard/pull/789) [`26014ad0da2b91c7078f3e2149a9d0f89b6d2e97`](https://github.com/learningeconomy/LearnCard/commit/26014ad0da2b91c7078f3e2149a9d0f89b6d2e97) Thanks [@Custard7](https://github.com/Custard7)! - Feat: LinkedClaims Plugin - Endorsements

- Updated dependencies [[`26014ad0da2b91c7078f3e2149a9d0f89b6d2e97`](https://github.com/learningeconomy/LearnCard/commit/26014ad0da2b91c7078f3e2149a9d0f89b6d2e97)]:
    - @learncard/linked-claims-plugin@0.1.1
    - @learncard/init@2.1.11
    - @learncard/learn-cloud-plugin@2.2.7
    - @learncard/simple-signing-plugin@1.0.34

## 3.3.143

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.10

## 3.3.142

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.9
    - @learncard/learn-cloud-plugin@2.2.6

## 3.3.141

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.8

## 3.3.140

### Patch Changes

- Updated dependencies [[`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959)]:
    - @learncard/types@5.8.11
    - @learncard/core@9.3.41
    - @learncard/init@2.1.7
    - @learncard/didkit-plugin@1.5.34
    - @learncard/learn-cloud-plugin@2.2.5
    - @learncard/open-badge-v2-plugin@1.0.9
    - @learncard/simple-signing-plugin@1.0.33

## 3.3.139

### Patch Changes

- Updated dependencies [[`9d8e71a4e4ca97c004d0d639fcc2869bc008b67e`](https://github.com/learningeconomy/LearnCard/commit/9d8e71a4e4ca97c004d0d639fcc2869bc008b67e)]:
    - @learncard/types@5.8.9
    - @learncard/core@9.3.40
    - @learncard/init@2.1.6
    - @learncard/didkit-plugin@1.5.33
    - @learncard/learn-cloud-plugin@2.2.4
    - @learncard/open-badge-v2-plugin@1.0.8
    - @learncard/simple-signing-plugin@1.0.32

## 3.3.138

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.5

## 3.3.137

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.4

## 3.3.136

### Patch Changes

- Updated dependencies [[`fdc014b626700cc1ad85a6cdf809b9066d05f8a3`](https://github.com/learningeconomy/LearnCard/commit/fdc014b626700cc1ad85a6cdf809b9066d05f8a3)]:
    - @learncard/didkit-plugin@1.5.32
    - @learncard/init@2.1.3
    - @learncard/learn-cloud-plugin@2.2.3
    - @learncard/open-badge-v2-plugin@1.0.7
    - @learncard/simple-signing-plugin@1.0.31

## 3.3.135

### Patch Changes

- Updated dependencies [[`8c3f9ad3846c57b0442b5a09c74ee63323e47c34`](https://github.com/learningeconomy/LearnCard/commit/8c3f9ad3846c57b0442b5a09c74ee63323e47c34)]:
    - @learncard/types@5.8.7
    - @learncard/core@9.3.39
    - @learncard/init@2.1.2
    - @learncard/didkit-plugin@1.5.31
    - @learncard/learn-cloud-plugin@2.2.2
    - @learncard/open-badge-v2-plugin@1.0.6
    - @learncard/simple-signing-plugin@1.0.30

## 3.3.134

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.1
    - @learncard/learn-cloud-plugin@2.2.1

## 3.3.133

### Patch Changes

- Updated dependencies [[`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298)]:
    - @learncard/learn-cloud-plugin@2.2.0
    - @learncard/init@2.1.0
    - @learncard/open-badge-v2-plugin@1.0.5
    - @learncard/simple-signing-plugin@1.0.29

## 3.3.132

### Patch Changes

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3), [`beb9c54789a2f48b06e1f82082e1dd51eab6b51d`](https://github.com/learningeconomy/LearnCard/commit/beb9c54789a2f48b06e1f82082e1dd51eab6b51d)]:
    - @learncard/types@5.8.6
    - @learncard/didkit-plugin@1.5.30
    - @learncard/core@9.3.38
    - @learncard/init@2.0.47
    - @learncard/learn-cloud-plugin@2.1.44
    - @learncard/open-badge-v2-plugin@1.0.4
    - @learncard/simple-signing-plugin@1.0.28

## 3.3.131

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.46

## 3.3.130

### Patch Changes

- Updated dependencies [[`53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316`](https://github.com/learningeconomy/LearnCard/commit/53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316)]:
    - @learncard/learn-cloud-plugin@2.1.43
    - @learncard/init@2.0.45

## 3.3.129

### Patch Changes

- Updated dependencies [[`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c)]:
    - @learncard/types@5.8.5
    - @learncard/core@9.3.37
    - @learncard/init@2.0.44
    - @learncard/didkit-plugin@1.5.29
    - @learncard/learn-cloud-plugin@2.1.42
    - @learncard/open-badge-v2-plugin@1.0.3
    - @learncard/simple-signing-plugin@1.0.27

## 3.3.128

### Patch Changes

- Updated dependencies [[`3707252bea0526aed3c17f0501ec3275e162f6bb`](https://github.com/learningeconomy/LearnCard/commit/3707252bea0526aed3c17f0501ec3275e162f6bb)]:
    - @learncard/types@5.8.4
    - @learncard/core@9.3.36
    - @learncard/init@2.0.43
    - @learncard/didkit-plugin@1.5.28
    - @learncard/learn-cloud-plugin@2.1.41
    - @learncard/open-badge-v2-plugin@1.0.2
    - @learncard/simple-signing-plugin@1.0.26

## 3.3.127

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.42

## 3.3.126

### Patch Changes

- [#786](https://github.com/learningeconomy/LearnCard/pull/786) [`632f516a38aed4397f68abecc89cd7c6c6fa5fcf`](https://github.com/learningeconomy/LearnCard/commit/632f516a38aed4397f68abecc89cd7c6c6fa5fcf) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1293] - feat: Add OpenBadgeV2 SDK Plugin

- Updated dependencies [[`632f516a38aed4397f68abecc89cd7c6c6fa5fcf`](https://github.com/learningeconomy/LearnCard/commit/632f516a38aed4397f68abecc89cd7c6c6fa5fcf)]:
    - @learncard/open-badge-v2-plugin@1.0.1

## 3.3.125

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.41

## 3.3.124

### Patch Changes

- Updated dependencies [[`df90eee5e7176ce57a4cdb2124ff1578890a8345`](https://github.com/learningeconomy/LearnCard/commit/df90eee5e7176ce57a4cdb2124ff1578890a8345)]:
    - @learncard/didkit-plugin@1.5.27
    - @learncard/init@2.0.40
    - @learncard/learn-cloud-plugin@2.1.40
    - @learncard/simple-signing-plugin@1.0.25

## 3.3.123

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.39

## 3.3.122

### Patch Changes

- Updated dependencies [[`55b342b57df9f66a7d1d539964f4c6985b7062bb`](https://github.com/learningeconomy/LearnCard/commit/55b342b57df9f66a7d1d539964f4c6985b7062bb)]:
    - @learncard/didkit-plugin@1.5.26
    - @learncard/init@2.0.38
    - @learncard/learn-cloud-plugin@2.1.39
    - @learncard/simple-signing-plugin@1.0.24

## 3.3.121

### Patch Changes

- Updated dependencies [[`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef)]:
    - @learncard/types@5.8.3
    - @learncard/init@2.0.37
    - @learncard/core@9.3.35
    - @learncard/didkit-plugin@1.5.25
    - @learncard/learn-cloud-plugin@2.1.38
    - @learncard/simple-signing-plugin@1.0.23

## 3.3.120

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/core@9.3.34
    - @learncard/init@2.0.36
    - @learncard/types@5.8.2
    - @learncard/didkit-plugin@1.5.24
    - @learncard/learn-cloud-plugin@2.1.37
    - @learncard/simple-signing-plugin@1.0.22

## 3.3.119

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.35

## 3.3.118

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.34

## 3.3.117

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.1.36
    - @learncard/init@2.0.33

## 3.3.116

### Patch Changes

- Updated dependencies [[`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8)]:
    - @learncard/types@5.8.1
    - @learncard/core@9.3.33
    - @learncard/init@2.0.32
    - @learncard/didkit-plugin@1.5.23
    - @learncard/learn-cloud-plugin@2.1.35
    - @learncard/simple-signing-plugin@1.0.21

## 3.3.115

### Patch Changes

- Updated dependencies [[`7d77c34d7f4c9a6f6702d0213684747c3c196758`](https://github.com/learningeconomy/LearnCard/commit/7d77c34d7f4c9a6f6702d0213684747c3c196758)]:
    - @learncard/didkit-plugin@1.5.22
    - @learncard/init@2.0.31
    - @learncard/learn-cloud-plugin@2.1.34
    - @learncard/simple-signing-plugin@1.0.20

## 3.3.114

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.30

## 3.3.113

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.29
    - @learncard/simple-signing-plugin@1.0.19
    - @learncard/learn-cloud-plugin@2.1.33

## 3.3.112

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.28

## 3.3.111

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.32
    - @learncard/init@2.0.27
    - @learncard/learn-cloud-plugin@2.1.32
    - @learncard/didkit-plugin@1.5.21
    - @learncard/simple-signing-plugin@1.0.18

## 3.3.110

### Patch Changes

- Updated dependencies [[`52f0829ffdcc9b0f896fe72f10195e37e00d63d3`](https://github.com/learningeconomy/LearnCard/commit/52f0829ffdcc9b0f896fe72f10195e37e00d63d3)]:
    - @learncard/didkit-plugin@1.5.20
    - @learncard/init@2.0.26
    - @learncard/learn-cloud-plugin@2.1.31
    - @learncard/simple-signing-plugin@1.0.17

## 3.3.109

### Patch Changes

- Updated dependencies [[`fe42f075d452eda41ed013a3eb9668bdc6a4ef60`](https://github.com/learningeconomy/LearnCard/commit/fe42f075d452eda41ed013a3eb9668bdc6a4ef60)]:
    - @learncard/didkit-plugin@1.5.19
    - @learncard/init@2.0.25
    - @learncard/learn-cloud-plugin@2.1.30
    - @learncard/simple-signing-plugin@1.0.16

## 3.3.108

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.24
    - @learncard/learn-cloud-plugin@2.1.29

## 3.3.107

### Patch Changes

- [#712](https://github.com/learningeconomy/LearnCard/pull/712) [`fed57d95b03a458e41a97a2e2092a0b95d07a392`](https://github.com/learningeconomy/LearnCard/commit/fed57d95b03a458e41a97a2e2092a0b95d07a392) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add Simple Signing Plugin to CLI

## 3.3.106

### Patch Changes

- Updated dependencies [[`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180)]:
    - @learncard/types@5.8.0
    - @learncard/core@9.3.31
    - @learncard/init@2.0.23
    - @learncard/didkit-plugin@1.5.18
    - @learncard/learn-cloud-plugin@2.1.28

## 3.3.105

### Patch Changes

- [#706](https://github.com/learningeconomy/LearnCard/pull/706) [`454ec6e32db5b27c969ad023d968fdd6f7ee3316`](https://github.com/learningeconomy/LearnCard/commit/454ec6e32db5b27c969ad023d968fdd6f7ee3316) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add copy function to CLI

## 3.3.104

### Patch Changes

- Updated dependencies [[`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c)]:
    - @learncard/types@5.7.1
    - @learncard/init@2.0.22
    - @learncard/core@9.3.30
    - @learncard/didkit-plugin@1.5.17
    - @learncard/learn-cloud-plugin@2.1.27

## 3.3.103

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.1.26
    - @learncard/init@2.0.21

## 3.3.102

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.20

## 3.3.101

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.19

## 3.3.100

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.18

## 3.3.99

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524), [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/core@9.3.29
    - @learncard/types@5.7.0
    - @learncard/init@2.0.17
    - @learncard/didkit-plugin@1.5.16
    - @learncard/learn-cloud-plugin@2.1.25

## 3.3.98

### Patch Changes

- Updated dependencies [[`aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3`](https://github.com/learningeconomy/LearnCard/commit/aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3)]:
    - @learncard/core@9.3.28
    - @learncard/init@2.0.16
    - @learncard/didkit-plugin@1.5.15
    - @learncard/learn-cloud-plugin@2.1.24

## 3.3.97

### Patch Changes

- Updated dependencies [[`8957eda698be3222588d0b56834d7ef5622057fb`](https://github.com/learningeconomy/LearnCard/commit/8957eda698be3222588d0b56834d7ef5622057fb)]:
    - @learncard/didkit-plugin@1.5.14
    - @learncard/init@2.0.15
    - @learncard/learn-cloud-plugin@2.1.23

## 3.3.96

### Patch Changes

- Updated dependencies [[`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a), [`c9633be1bb84eb620502543383eb17b34be1586e`](https://github.com/learningeconomy/LearnCard/commit/c9633be1bb84eb620502543383eb17b34be1586e)]:
    - @learncard/types@5.6.14
    - @learncard/didkit-plugin@1.5.13
    - @learncard/core@9.3.27
    - @learncard/init@2.0.14
    - @learncard/learn-cloud-plugin@2.1.22

## 3.3.95

### Patch Changes

- Updated dependencies [[`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4)]:
    - @learncard/types@5.6.13
    - @learncard/init@2.0.13
    - @learncard/learn-cloud-plugin@2.1.21
    - @learncard/core@9.3.26
    - @learncard/didkit-plugin@1.5.12

## 3.3.94

### Patch Changes

- Updated dependencies [[`ef22869f9e9b99200e46cbd82dfc4c41558afcd1`](https://github.com/learningeconomy/LearnCard/commit/ef22869f9e9b99200e46cbd82dfc4c41558afcd1)]:
    - @learncard/types@5.6.12
    - @learncard/core@9.3.25
    - @learncard/init@2.0.12
    - @learncard/didkit-plugin@1.5.11
    - @learncard/learn-cloud-plugin@2.1.20

## 3.3.93

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.11

## 3.3.92

### Patch Changes

- Updated dependencies [[`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef), [`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef)]:
    - @learncard/didkit-plugin@1.5.10
    - @learncard/types@5.6.11
    - @learncard/init@2.0.10
    - @learncard/learn-cloud-plugin@2.1.19
    - @learncard/core@9.3.24

## 3.3.91

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.9

## 3.3.90

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.8

## 3.3.89

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.7

## 3.3.88

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.6

## 3.3.87

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.5

## 3.3.86

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/core@9.3.23
    - @learncard/init@2.0.4
    - @learncard/types@5.6.10
    - @learncard/didkit-plugin@1.5.9
    - @learncard/learn-cloud-plugin@2.1.18

## 3.3.85

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.3

## 3.3.84

### Patch Changes

- Updated dependencies [[`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9)]:
    - @learncard/types@5.6.9
    - @learncard/core@9.3.22
    - @learncard/init@2.0.2
    - @learncard/didkit-plugin@1.5.8
    - @learncard/learn-cloud-plugin@2.1.17

## 3.3.83

### Patch Changes

- Updated dependencies [[`66b77d32cb7219ff50959762368bbbf549f8468b`](https://github.com/learningeconomy/LearnCard/commit/66b77d32cb7219ff50959762368bbbf549f8468b)]:
    - @learncard/types@5.6.8
    - @learncard/core@9.3.21
    - @learncard/init@2.0.1
    - @learncard/didkit-plugin@1.5.7
    - @learncard/learn-cloud-plugin@2.1.16

## 3.3.82

### Patch Changes

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff), [`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/core@9.3.20
    - @learncard/init@2.0.0
    - @learncard/didkit-plugin@1.5.6
    - @learncard/learn-cloud-plugin@2.1.15

## 3.3.81

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.40

## 3.3.80

### Patch Changes

- Updated dependencies [[`099f06d92d77a43fe953c0d63767355ff050ef56`](https://github.com/learningeconomy/LearnCard/commit/099f06d92d77a43fe953c0d63767355ff050ef56)]:
    - @learncard/didkit-plugin@1.5.5
    - @learncard/init@1.3.39
    - @learncard/learn-cloud-plugin@2.1.14

## 3.3.79

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.38

## 3.3.78

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.37

## 3.3.77

### Patch Changes

- Updated dependencies [[`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897)]:
    - @learncard/types@5.6.7
    - @learncard/init@1.3.36
    - @learncard/core@9.3.19
    - @learncard/didkit-plugin@1.5.4
    - @learncard/learn-cloud-plugin@2.1.13

## 3.3.76

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.35

## 3.3.75

### Patch Changes

- Updated dependencies [[`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360)]:
    - @learncard/types@5.6.6
    - @learncard/core@9.3.18
    - @learncard/init@1.3.34
    - @learncard/didkit-plugin@1.5.3
    - @learncard/learn-cloud-plugin@2.1.12

## 3.3.74

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.33

## 3.3.73

### Patch Changes

- Updated dependencies [[`d01d1369124d537f37ead6f8e3101cc47fff5208`](https://github.com/learningeconomy/LearnCard/commit/d01d1369124d537f37ead6f8e3101cc47fff5208)]:
    - @learncard/core@9.3.17
    - @learncard/learn-cloud-plugin@2.1.11
    - @learncard/init@1.3.32
    - @learncard/didkit-plugin@1.5.2

## 3.3.72

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.1.10
    - @learncard/init@1.3.31

## 3.3.71

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.30

## 3.3.70

### Patch Changes

- Updated dependencies [[`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d)]:
    - @learncard/types@5.6.5
    - @learncard/init@1.3.29
    - @learncard/core@9.3.16
    - @learncard/didkit-plugin@1.5.1
    - @learncard/learn-cloud-plugin@2.1.9

## 3.3.69

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.1.8
    - @learncard/init@1.3.28

## 3.3.68

### Patch Changes

- Updated dependencies [[`d3762894ecca08a5c36ffb12aaff52f6248dea5c`](https://github.com/learningeconomy/LearnCard/commit/d3762894ecca08a5c36ffb12aaff52f6248dea5c)]:
    - @learncard/learn-cloud-plugin@2.1.7
    - @learncard/init@1.3.27

## 3.3.67

### Patch Changes

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/core@9.3.15
    - @learncard/init@1.3.26
    - @learncard/didkit-plugin@1.5.0
    - @learncard/types@5.6.4
    - @learncard/learn-cloud-plugin@2.1.6

## 3.3.66

### Patch Changes

- Updated dependencies [[`86bdf08214003e1db051f5a0e93c3a57e282db62`](https://github.com/learningeconomy/LearnCard/commit/86bdf08214003e1db051f5a0e93c3a57e282db62)]:
    - @learncard/types@5.6.3
    - @learncard/core@9.3.14
    - @learncard/init@1.3.25
    - @learncard/didkit-plugin@1.4.23
    - @learncard/learn-cloud-plugin@2.1.5

## 3.3.65

### Patch Changes

- Updated dependencies [[`7d4e9dc7683bb8fa75fb6e239f59e620d3237846`](https://github.com/learningeconomy/LearnCard/commit/7d4e9dc7683bb8fa75fb6e239f59e620d3237846)]:
    - @learncard/types@5.6.2
    - @learncard/core@9.3.13
    - @learncard/init@1.3.24
    - @learncard/didkit-plugin@1.4.22
    - @learncard/learn-cloud-plugin@2.1.4

## 3.3.64

### Patch Changes

- Updated dependencies [[`ebb2d3e69d14d97dc2691a45d0820bbf4a46be71`](https://github.com/learningeconomy/LearnCard/commit/ebb2d3e69d14d97dc2691a45d0820bbf4a46be71)]:
    - @learncard/types@5.6.1
    - @learncard/core@9.3.12
    - @learncard/init@1.3.23
    - @learncard/didkit-plugin@1.4.21
    - @learncard/learn-cloud-plugin@2.1.3

## 3.3.63

### Patch Changes

- Updated dependencies [[`24706505149561d7de8cf76250607f4ca7459858`](https://github.com/learningeconomy/LearnCard/commit/24706505149561d7de8cf76250607f4ca7459858)]:
    - @learncard/learn-cloud-plugin@2.1.2
    - @learncard/init@1.3.22

## 3.3.62

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.21

## 3.3.61

### Patch Changes

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e), [`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/didkit-plugin@1.4.20
    - @learncard/types@5.6.0
    - @learncard/init@1.3.20
    - @learncard/learn-cloud-plugin@2.1.1
    - @learncard/core@9.3.11

## 3.3.60

### Patch Changes

- Updated dependencies [[`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044)]:
    - @learncard/learn-cloud-plugin@2.1.0
    - @learncard/init@1.3.19

## 3.3.59

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.18

## 3.3.58

### Patch Changes

- Updated dependencies [[`20d4585c3a2bc8c5eb4b0a628eb215be829000fa`](https://github.com/learningeconomy/LearnCard/commit/20d4585c3a2bc8c5eb4b0a628eb215be829000fa)]:
    - @learncard/types@5.5.9
    - @learncard/core@9.3.10
    - @learncard/init@1.3.17
    - @learncard/didkit-plugin@1.4.19
    - @learncard/learn-cloud-plugin@2.0.25

## 3.3.57

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.16

## 3.3.56

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.9
    - @learncard/init@1.3.15
    - @learncard/learn-cloud-plugin@2.0.24
    - @learncard/didkit-plugin@1.4.18

## 3.3.55

### Patch Changes

- Updated dependencies [[`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a)]:
    - @learncard/types@5.5.8
    - @learncard/init@1.3.14
    - @learncard/core@9.3.8
    - @learncard/didkit-plugin@1.4.17
    - @learncard/learn-cloud-plugin@2.0.23

## 3.3.54

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.0.22
    - @learncard/init@1.3.13

## 3.3.53

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.12
    - @learncard/learn-cloud-plugin@2.0.21

## 3.3.52

### Patch Changes

- Updated dependencies [[`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d), [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d)]:
    - @learncard/types@5.5.7
    - @learncard/init@1.3.11
    - @learncard/core@9.3.7
    - @learncard/didkit-plugin@1.4.16
    - @learncard/learn-cloud-plugin@2.0.20

## 3.3.51

### Patch Changes

- Updated dependencies [[`0b0a2c630d66f422f02f385fba8328767621e8bf`](https://github.com/learningeconomy/LearnCard/commit/0b0a2c630d66f422f02f385fba8328767621e8bf)]:
    - @learncard/types@5.5.6
    - @learncard/core@9.3.6
    - @learncard/init@1.3.10
    - @learncard/didkit-plugin@1.4.15
    - @learncard/learn-cloud-plugin@2.0.19

## 3.3.50

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.9
    - @learncard/learn-cloud-plugin@2.0.18

## 3.3.49

### Patch Changes

- Updated dependencies [[`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2)]:
    - @learncard/types@5.5.5
    - @learncard/init@1.3.8
    - @learncard/core@9.3.5
    - @learncard/didkit-plugin@1.4.14
    - @learncard/learn-cloud-plugin@2.0.17

## 3.3.48

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.7
    - @learncard/learn-cloud-plugin@2.0.16

## 3.3.47

### Patch Changes

- Updated dependencies [[`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f)]:
    - @learncard/types@5.5.4
    - @learncard/init@1.3.6
    - @learncard/core@9.3.4
    - @learncard/didkit-plugin@1.4.13
    - @learncard/learn-cloud-plugin@2.0.15

## 3.3.46

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.0.14
    - @learncard/init@1.3.5

## 3.3.45

### Patch Changes

- Updated dependencies [[`26bb535d573d30dfe27555bc0b53b22499425ada`](https://github.com/learningeconomy/LearnCard/commit/26bb535d573d30dfe27555bc0b53b22499425ada), [`f239bcc897815df00fe893d51836241f76df66ec`](https://github.com/learningeconomy/LearnCard/commit/f239bcc897815df00fe893d51836241f76df66ec)]:
    - @learncard/didkit-plugin@1.4.12
    - @learncard/learn-cloud-plugin@2.0.13
    - @learncard/init@1.3.4

## 3.3.44

### Patch Changes

- Updated dependencies [[`39dc287408d1ebc5393a97155674c8a47c79e7a7`](https://github.com/learningeconomy/LearnCard/commit/39dc287408d1ebc5393a97155674c8a47c79e7a7)]:
    - @learncard/learn-cloud-plugin@2.0.12
    - @learncard/init@1.3.3

## 3.3.43

### Patch Changes

- Updated dependencies [[`5f52eadcdfc1c61fc8718d4e478fa86d9ac3711b`](https://github.com/learningeconomy/LearnCard/commit/5f52eadcdfc1c61fc8718d4e478fa86d9ac3711b)]:
    - @learncard/learn-cloud-plugin@2.0.11
    - @learncard/init@1.3.2

## 3.3.42

### Patch Changes

- Updated dependencies [[`426ba7423b77f963985bd17e7c31843da1e16217`](https://github.com/learningeconomy/LearnCard/commit/426ba7423b77f963985bd17e7c31843da1e16217)]:
    - @learncard/core@9.3.3
    - @learncard/init@1.3.1
    - @learncard/didkit-plugin@1.4.11
    - @learncard/learn-cloud-plugin@2.0.10

## 3.3.41

### Patch Changes

- Updated dependencies [[`46390f8ee3b3c1ca81bef687c8054bed8d9912d2`](https://github.com/learningeconomy/LearnCard/commit/46390f8ee3b3c1ca81bef687c8054bed8d9912d2)]:
    - @learncard/init@1.3.0

## 3.3.40

### Patch Changes

- Updated dependencies [[`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40), [`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40)]:
    - @learncard/init@1.2.40
    - @learncard/learn-cloud-plugin@2.0.9

## 3.3.39

### Patch Changes

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/learn-cloud-plugin@2.0.8
    - @learncard/types@5.5.3
    - @learncard/core@9.3.2
    - @learncard/init@1.2.39
    - @learncard/didkit-plugin@1.4.10

## 3.3.38

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.38

## 3.3.37

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.37

## 3.3.36

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.36

## 3.3.35

### Patch Changes

- Updated dependencies [[`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6)]:
    - @learncard/types@5.5.2
    - @learncard/core@9.3.1
    - @learncard/init@1.2.35
    - @learncard/didkit-plugin@1.4.9
    - @learncard/learn-cloud-plugin@2.0.7

## 3.3.34

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.34

## 3.3.33

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@2.0.6
    - @learncard/init@1.2.33

## 3.3.32

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.32

## 3.3.31

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.31

## 3.3.30

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.30

## 3.3.29

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.29
    - @learncard/learn-cloud-plugin@2.0.5

## 3.3.28

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.28

## 3.3.27

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.27

## 3.3.26

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.26

## 3.3.25

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.25

## 3.3.24

### Patch Changes

- Updated dependencies [[`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657)]:
    - @learncard/core@9.3.0
    - @learncard/init@1.2.24
    - @learncard/didkit-plugin@1.4.8
    - @learncard/learn-cloud-plugin@2.0.4

## 3.3.23

### Patch Changes

- Updated dependencies [[`9a8dbb3`](https://github.com/learningeconomy/LearnCard/commit/9a8dbb336bdda2ff3080cd1cb70f7c929d0db261)]:
    - @learncard/didkit-plugin@1.4.7
    - @learncard/init@1.2.23
    - @learncard/learn-cloud-plugin@2.0.3

## 3.3.22

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.22

## 3.3.21

### Patch Changes

- Updated dependencies [[`30aeb31`](https://github.com/learningeconomy/LearnCard/commit/30aeb31b467661d2036baa97a01e31ceca1588f8)]:
    - @learncard/didkit-plugin@1.4.6
    - @learncard/init@1.2.21
    - @learncard/learn-cloud-plugin@2.0.2

## 3.3.20

### Patch Changes

- Updated dependencies [[`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`587736f`](https://github.com/learningeconomy/LearnCard/commit/587736fd8e562d17b9dfbfcd058572c133367c02), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae)]:
    - @learncard/types@5.5.1
    - @learncard/init@1.2.20
    - @learncard/didkit-plugin@1.4.5
    - @learncard/core@9.2.1
    - @learncard/learn-cloud-plugin@2.0.1

## 3.3.19

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7), [`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/types@5.5.0
    - @learncard/core@9.2.0
    - @learncard/learn-cloud-plugin@2.0.0
    - @learncard/init@1.2.19
    - @learncard/didkit-plugin@1.4.4

## 3.3.18

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.18
    - @learncard/learn-cloud-plugin@1.1.30

## 3.3.17

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.17

## 3.3.16

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.16
    - @learncard/learn-cloud-plugin@1.1.29

## 3.3.15

### Patch Changes

- Updated dependencies [[`1cb031d7`](https://github.com/learningeconomy/LearnCard/commit/1cb031d7483e80f947c93e3479fe85af8ec09dbb), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766)]:
    - @learncard/types@5.4.1
    - @learncard/core@9.1.4
    - @learncard/init@1.2.15
    - @learncard/didkit-plugin@1.4.3
    - @learncard/learn-cloud-plugin@1.1.28

## 3.3.14

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.14

## 3.3.13

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.13

## 3.3.12

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.12

## 3.3.11

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.27
    - @learncard/init@1.2.11

## 3.3.10

### Patch Changes

- Updated dependencies [[`3438685`](https://github.com/learningeconomy/LearnCard/commit/3438685d8a0ba2ac7d7fb6d05fe817f1763e2f55)]:
    - @learncard/types@5.4.0
    - @learncard/core@9.1.3
    - @learncard/init@1.2.10
    - @learncard/didkit-plugin@1.4.2
    - @learncard/learn-cloud-plugin@1.1.26

## 3.3.9

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/learn-cloud-plugin@1.1.25
    - @learncard/types@5.3.4
    - @learncard/core@9.1.2
    - @learncard/init@1.2.9
    - @learncard/didkit-plugin@1.4.1

## 3.3.8

### Patch Changes

- Updated dependencies [[`f4d07f1`](https://github.com/learningeconomy/LearnCard/commit/f4d07f1559308b3a91de67d43197073e35699163)]:
    - @learncard/didkit-plugin@1.4.0
    - @learncard/init@1.2.8
    - @learncard/learn-cloud-plugin@1.1.24

## 3.3.7

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.23
    - @learncard/init@1.2.7

## 3.3.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.22
    - @learncard/init@1.2.6

## 3.3.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.21
    - @learncard/init@1.2.5

## 3.3.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.20
    - @learncard/init@1.2.4

## 3.3.3

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.3
    - @learncard/learn-cloud-plugin@1.1.19

## 3.3.2

### Patch Changes

- Updated dependencies [[`e0c2e3c`](https://github.com/learningeconomy/LearnCard/commit/e0c2e3cb202697b6875c729e35326d75bbae4f65)]:
    - @learncard/didkit-plugin@1.3.2
    - @learncard/init@1.2.2
    - @learncard/learn-cloud-plugin@1.1.18

## 3.3.1

### Patch Changes

- Updated dependencies [[`56aef2d`](https://github.com/learningeconomy/LearnCard/commit/56aef2d7830a5c66fa3b569b3c25eb3ecb6cc465)]:
    - @learncard/types@5.3.3
    - @learncard/core@9.1.1
    - @learncard/init@1.2.1
    - @learncard/didkit-plugin@1.3.1
    - @learncard/learn-cloud-plugin@1.1.17

## 3.3.0

### Minor Changes

- [#340](https://github.com/learningeconomy/LearnCard/pull/340) [`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for credentialSchema checks

### Patch Changes

- Updated dependencies [[`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0)]:
    - @learncard/didkit-plugin@1.3.0
    - @learncard/init@1.2.0
    - @learncard/learn-cloud-plugin@1.1.16

## 3.2.0

### Minor Changes

- [#368](https://github.com/learningeconomy/LearnCard/pull/368) [`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow Remote Context resolution by default

### Patch Changes

- Updated dependencies [[`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196), [`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196), [`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196)]:
    - @learncard/core@9.1.0
    - @learncard/init@1.1.0
    - @learncard/didkit-plugin@1.2.0
    - @learncard/learn-cloud-plugin@1.1.15

## 3.1.23

### Patch Changes

- Updated dependencies [[`5e102ff`](https://github.com/learningeconomy/LearnCard/commit/5e102ff8e41d171e26d1a070e2ca6b25a202845e)]:
    - @learncard/didkit-plugin@1.1.2
    - @learncard/init@1.0.23
    - @learncard/learn-cloud-plugin@1.1.14

## 3.1.22

### Patch Changes

- Updated dependencies [[`1a17fd9`](https://github.com/learningeconomy/LearnCard/commit/1a17fd9e6f8f62df2814e6243a12a948203e5545)]:
    - @learncard/didkit-plugin@1.1.1
    - @learncard/init@1.0.22
    - @learncard/learn-cloud-plugin@1.1.13

## 3.1.21

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.21

## 3.1.20

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.12
    - @learncard/init@1.0.20

## 3.1.19

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.11
    - @learncard/init@1.0.19

## 3.1.18

### Patch Changes

- Updated dependencies [[`81618f2`](https://github.com/learningeconomy/LearnCard/commit/81618f2bec3365924e4bd24d61dead4e77f462b3)]:
    - @learncard/learn-cloud-plugin@1.1.10
    - @learncard/init@1.0.18

## 3.1.17

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.9
    - @learncard/init@1.0.17

## 3.1.16

### Patch Changes

- Updated dependencies [[`92759e2`](https://github.com/learningeconomy/LearnCard/commit/92759e202017f1a9818ee781d216979e5fc64790)]:
    - @learncard/didkit-plugin@1.1.0
    - @learncard/init@1.0.16
    - @learncard/learn-cloud-plugin@1.1.8

## 3.1.15

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.7
    - @learncard/init@1.0.15

## 3.1.14

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.14

## 3.1.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.6
    - @learncard/init@1.0.13

## 3.1.12

### Patch Changes

- [`630fdcf`](https://github.com/learningeconomy/LearnCard/commit/630fdcf0f55dbef6693f21a32fcefe541e5ec9e6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix wasm payload issue

- Updated dependencies [[`630fdcf`](https://github.com/learningeconomy/LearnCard/commit/630fdcf0f55dbef6693f21a32fcefe541e5ec9e6)]:
    - @learncard/init@1.0.12
    - @learncard/didkit-plugin@1.0.8
    - @learncard/learn-cloud-plugin@1.1.5

## 3.1.11

### Patch Changes

- Updated dependencies [[`2caacab`](https://github.com/learningeconomy/LearnCard/commit/2caacab80e7d6beda1f7c6366db85bc7350312c5)]:
    - @learncard/didkit-plugin@1.0.7
    - @learncard/learn-cloud-plugin@1.1.4
    - @learncard/init@1.0.11

## 3.1.10

### Patch Changes

- Updated dependencies [[`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da)]:
    - @learncard/didkit-plugin@1.0.6
    - @learncard/learn-cloud-plugin@1.1.3
    - @learncard/init@1.0.10

## 3.1.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.1.2
    - @learncard/init@1.0.9

## 3.1.8

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.0.3
    - @learncard/init@1.0.8
    - @learncard/learn-cloud-plugin@1.1.1
    - @learncard/didkit-plugin@1.0.5

## 3.1.7

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a), [`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a), [`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/learn-cloud-plugin@1.1.0
    - @learncard/types@5.3.2
    - @learncard/init@1.0.7
    - @learncard/core@9.0.2
    - @learncard/didkit-plugin@1.0.4

## 3.1.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.0.6
    - @learncard/init@1.0.6

## 3.1.5

### Patch Changes

- Updated dependencies []:
    - @learncard/didkit-plugin@1.0.3
    - @learncard/init@1.0.5
    - @learncard/learn-cloud-plugin@1.0.5

## 3.1.4

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.4
    - @learncard/learn-cloud-plugin@1.0.4

## 3.1.3

### Patch Changes

- Updated dependencies [[`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800)]:
    - @learncard/types@5.3.1
    - @learncard/core@9.0.1
    - @learncard/init@1.0.3
    - @learncard/didkit-plugin@1.0.2
    - @learncard/learn-cloud-plugin@1.0.3

## 3.1.2

### Patch Changes

- Updated dependencies [[`aade76f`](https://github.com/learningeconomy/LearnCard/commit/aade76f0cad1dfe20633c7db007715c4da78cd1b)]:
    - @learncard/didkit-plugin@1.0.1
    - @learncard/init@1.0.2
    - @learncard/learn-cloud-plugin@1.0.2

## 3.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-plugin@1.0.1
    - @learncard/init@1.0.1

## 3.1.0

### Minor Changes

- [#300](https://github.com/learningeconomy/LearnCard/pull/300) [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - BREAKING CHANGE: Split @learncard/core into multiple plugin packages and @learncard/init.

    _Breaking Changes_

    - `initLearnCard` is no longer exported by `@learncard/core`, as it is now the responsibility of `@learncard/init`

    ```ts
    // Old
    const { initLearnCard } from '@learncard/core';

    // New
    const { initLearnCard } from '@learncard/init';
    ```

    - The didkit wasm binary is no longer exported by `@learncard/core` as it is now the responsibility of `@learncard/didkit-plugin`

    ```ts
    // Old
    import didkit from '@learncard/core/dist/didkit/didkit_wasm_bg.wasm';

    // New
    import didkit from '@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm';
    ```

    - `@learncard/network-plugin` and `@learncard/did-web-plugin` no longer export their own version of `initLearnCard`, and are instead now proper instantiation targets from `@learncard/init`

    ```ts
    // Old
    import { initNetworkLearnCard } from '@learncard/network-plugin';
    import { initDidWebLearnCard } from '@learncard/did-web-plugin';

    const networkLearnCard = await initNetworkLearnCard({ seed: 'a'.repeat(64) });
    const didWebLearnCard = await initDidWebLearnCard({
        seed: 'a'.repeat(64),
        didWeb: 'did:web:test',
    });

    // New
    import { initLearnCard } from '@learncard/init';

    const networkLearnCard = await initLearnCard({ seed: 'a'.repeat(64), network: true });
    const didWebLearnCard = await initLearnCard({ seed: 'a'.repeat(64), didWeb: 'did:web:test' });
    ```

### Patch Changes

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/init@1.0.0
    - @learncard/didkit-plugin@1.0.0
    - @learncard/core@9.0.0
    - @learncard/types@5.3.0
    - @learncard/learn-cloud-plugin@1.0.0

## 3.0.20

### Patch Changes

- Updated dependencies []:
    - @learncard/network-plugin@1.4.11

## 3.0.19

### Patch Changes

- Updated dependencies [[`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f)]:
    - @learncard/types@5.2.9
    - @learncard/network-plugin@1.4.10
    - @learncard/core@8.5.5

## 3.0.18

### Patch Changes

- Updated dependencies [[`4787227`](https://github.com/learningeconomy/LearnCard/commit/4787227c2e8a2b4ffa4c8b177920f80feed8a64b)]:
    - @learncard/types@5.2.8
    - @learncard/core@8.5.5
    - @learncard/network-plugin@1.4.9

## 3.0.17

### Patch Changes

- Updated dependencies [[`d6b7861`](https://github.com/learningeconomy/LearnCard/commit/d6b786120b803c7c940e560570438d5f688a2d0f)]:
    - @learncard/network-plugin@1.4.8

## 3.0.16

### Patch Changes

- Updated dependencies [[`daf6eaf`](https://github.com/learningeconomy/LearnCard/commit/daf6eafd167689c995378c792a0e459632293092)]:
    - @learncard/network-plugin@1.4.7

## 3.0.15

### Patch Changes

- Updated dependencies []:
    - @learncard/network-plugin@1.4.6

## 3.0.14

### Patch Changes

- No change, just forcible version bump

- Updated dependencies []:
    - @learncard/core@8.5.5
    - @learncard/types@5.2.7
    - @learncard/network-plugin@1.4.5

## 3.0.13

### Patch Changes

- Updated dependencies [[`b471409`](https://github.com/learningeconomy/LearnCard/commit/b471409ccd9a4a7c169971d3d4906b6a85355066)]:
    - @learncard/network-plugin@1.4.4

## 3.0.12

### Patch Changes

- Updated dependencies []:
    - @learncard/network-plugin@1.4.3

## 3.0.11

### Patch Changes

- Updated dependencies []:
    - @learncard/network-plugin@1.4.2

## 3.0.10

### Patch Changes

- Updated dependencies [[`e2b92c8`](https://github.com/learningeconomy/LearnCard/commit/e2b92c881a61ce50f582e65f80165386ef98701a)]:
    - @learncard/network-plugin@1.4.1

## 3.0.9

### Patch Changes

- Updated dependencies [[`82289ba`](https://github.com/learningeconomy/LearnCard/commit/82289bacb997880ae25eaf833afe5c9e4ad68c37)]:
    - @learncard/types@5.2.6
    - @learncard/network-plugin@1.4.0
    - @learncard/core@8.5.4

## 3.0.8

### Patch Changes

- Updated dependencies [[`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912)]:
    - @learncard/types@5.2.5
    - @learncard/network-plugin@1.3.3
    - @learncard/core@8.5.4

## 3.0.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-plugin@1.3.2

## 3.0.6

### Patch Changes

- Updated dependencies [[`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c)]:
    - @learncard/core@8.5.4
    - @learncard/types@5.2.4
    - @learncard/network-plugin@1.3.1

## 3.0.5

### Patch Changes

- Updated dependencies [[`3606fec`](https://github.com/learningeconomy/LearnCard/commit/3606fec4c226828e51a3df6eb780e420935ebc94)]:
    - @learncard/network-plugin@1.3.0

## 3.0.4

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

- Updated dependencies [[`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1)]:
    - @learncard/core@8.5.3
    - @learncard/types@5.2.3
    - @learncard/network-plugin@1.2.2

## 3.0.3

### Patch Changes

- Updated dependencies [[`f1a8679`](https://github.com/learningeconomy/LearnCard/commit/f1a86796817fa20a0667a6b717b56d22038028c1)]:
    - @learncard/core@8.5.2
    - @learncard/network-plugin@1.2.1

## 3.0.2

### Patch Changes

- Updated dependencies [[`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a)]:
    - @learncard/types@5.2.2
    - @learncard/network-plugin@1.2.0
    - @learncard/core@8.5.1

## 3.0.1

### Patch Changes

- Updated dependencies [[`13d0393`](https://github.com/learningeconomy/LearnCard/commit/13d0393725d9d5e17b02de7a8088f46bda688d92), [`ed3c460`](https://github.com/learningeconomy/LearnCard/commit/ed3c460fadae88702c1244795ab3b7483d97bab7)]:
    - @learncard/core@8.5.1
    - @learncard/types@5.2.1
    - @learncard/network-plugin@1.1.0

## 3.0.0

### Major Changes

- [#213](https://github.com/learningeconomy/LearnCard/pull/213) [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add LCN plugin/init target

### Patch Changes

- [#213](https://github.com/learningeconomy/LearnCard/pull/213) [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix issues with node 18

- Updated dependencies [[`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe)]:
    - @learncard/core@8.5.0
    - @learncard/network-plugin@1.0.0
    - @learncard/types@5.2.0

## 2.0.17

### Patch Changes

- Updated dependencies [[`9652a2f`](https://github.com/learningeconomy/LearnCard/commit/9652a2f59bc305ed3ef4cd7d53731608f81a54c6)]:
    - @learncard/core@8.4.2

## 2.0.16

### Patch Changes

- Updated dependencies [[`d2e5817`](https://github.com/learningeconomy/LearnCard/commit/d2e581790d63a75d304c2ace8b02133ce122c7ce)]:
    - @learncard/core@8.4.1

## 2.0.15

### Patch Changes

- Updated dependencies [[`e78c77d`](https://github.com/learningeconomy/LearnCard/commit/e78c77dc8dfa6c69d7163ed49b551bd739de2f09)]:
    - @learncard/core@8.4.0

## 2.0.14

### Patch Changes

- Updated dependencies [[`d6ebc5b`](https://github.com/learningeconomy/LearnCard/commit/d6ebc5baa52eab591398e81267adb40b3dce74f3)]:
    - @learncard/core@8.3.1

## 2.0.13

### Patch Changes

- Updated dependencies [[`9aeb9f1`](https://github.com/learningeconomy/LearnCard/commit/9aeb9f1c175fd5ab7f2b94addaa9132bcc9cb4cf)]:
    - @learncard/types@5.1.1
    - @learncard/core@8.3.0

## 2.0.12

### Patch Changes

- Updated dependencies [[`d817fde`](https://github.com/learningeconomy/LearnCard/commit/d817fdecfc98023b3907451750338561df9d577c)]:
    - @learncard/core@8.3.0

## 2.0.11

### Patch Changes

- Updated dependencies [[`ace9b60`](https://github.com/learningeconomy/LearnCard/commit/ace9b60b02932e36090e7392a1b7b6a13a9593b8)]:
    - @learncard/core@8.2.0

## 2.0.10

### Patch Changes

- Updated dependencies [[`42d02db`](https://github.com/learningeconomy/LearnCard/commit/42d02dba24129983664aceb7da5aaeb4039f8b04)]:
    - @learncard/core@8.1.1

## 2.0.9

### Patch Changes

- Updated dependencies [[`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51), [`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51)]:
    - @learncard/core@8.1.0

## 2.0.8

### Patch Changes

- Updated dependencies [[`c388fd4`](https://github.com/learningeconomy/LearnCard/commit/c388fd49f2832cadcb201779de17d45d3fe7b660)]:
    - @learncard/core@8.0.7

## 2.0.7

### Patch Changes

- Updated dependencies [[`b3ae77e`](https://github.com/learningeconomy/LearnCard/commit/b3ae77ef20a10dee303a2c8318faa8bf28344215)]:
    - @learncard/core@8.0.6

## 2.0.6

### Patch Changes

- Updated dependencies [[`a3aafb3`](https://github.com/learningeconomy/LearnCard/commit/a3aafb39db6fccae19e999fb4fc89a588bc14555)]:
    - @learncard/core@8.0.5

## 2.0.5

### Patch Changes

- Updated dependencies [[`86f3541`](https://github.com/learningeconomy/LearnCard/commit/86f35413e6006a17a596d71ea3f186f915e90f28)]:
    - @learncard/core@8.0.4

## 2.0.4

### Patch Changes

- Updated dependencies [[`982bd41`](https://github.com/learningeconomy/LearnCard/commit/982bd4151d485ec6977c0bf774fe1cf243b8db74)]:
    - @learncard/types@5.1.0
    - @learncard/core@8.0.3

## 2.0.3

### Patch Changes

- Updated dependencies [[`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3), [`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3)]:
    - @learncard/types@5.0.1
    - @learncard/core@8.0.3

## 2.0.2

### Patch Changes

- Updated dependencies [[`7c6945c`](https://github.com/learningeconomy/LearnCard/commit/7c6945cfe4be8574c869c2515f7806123c372765)]:
    - @learncard/core@8.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [[`1cafab4`](https://github.com/learningeconomy/LearnCard/commit/1cafab43a6c053914305e0a8b938748ed2a5fd31)]:
    - @learncard/core@8.0.1

## 2.0.0

### Major Changes

- [#130](https://github.com/learningeconomy/LearnCard/pull/130) [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update to Control Planes

### Patch Changes

- Updated dependencies [[`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9), [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9), [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9)]:
    - @learncard/core@8.0.0
    - @learncard/types@5.0.0

## 1.5.3

### Patch Changes

- Updated dependencies [[`2a4f635`](https://github.com/learningeconomy/LearnCard/commit/2a4f63521b2ce68961868359873064a25394dd99)]:
    - @learncard/core@7.0.3

## 1.5.2

### Patch Changes

- Updated dependencies [[`00b119a`](https://github.com/learningeconomy/LearnCard/commit/00b119a56769bcdc921502a5ad0591d07ad667e8)]:
    - @learncard/core@7.0.2

## 1.5.1

### Patch Changes

- Updated dependencies [[`e8f1ba3`](https://github.com/learningeconomy/LearnCard/commit/e8f1ba3594bc749caf18959962da4b85c97db4a6)]:
    - @learncard/core@7.0.1

## 1.5.0

### Minor Changes

- [#115](https://github.com/learningeconomy/LearnCard/pull/115) [`efab28a`](https://github.com/learningeconomy/LearnCard/commit/efab28ae5c9487239537d220316f5a216d64fe58) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add @learncard/types to global as "types"

### Patch Changes

- Updated dependencies [[`efab28a`](https://github.com/learningeconomy/LearnCard/commit/efab28ae5c9487239537d220316f5a216d64fe58)]:
    - @learncard/types@4.0.1
    - @learncard/core@7.0.0

## 1.4.9

### Patch Changes

- Updated dependencies [[`25349fe`](https://github.com/learningeconomy/LearnCard/commit/25349fe064c751a004092bcab24e1674fadfd5fe), [`25349fe`](https://github.com/learningeconomy/LearnCard/commit/25349fe064c751a004092bcab24e1674fadfd5fe)]:
    - @learncard/types@4.0.0
    - @learncard/core@7.0.0

## 1.4.8

### Patch Changes

- Updated dependencies [[`27e4ecd`](https://github.com/learningeconomy/LearnCard/commit/27e4ecd6641cf16b97d198434250f55135d09e97), [`27e4ecd`](https://github.com/learningeconomy/LearnCard/commit/27e4ecd6641cf16b97d198434250f55135d09e97)]:
    - @learncard/core@6.4.0
    - @learncard/types@3.1.0

## 1.4.7

### Patch Changes

- Updated dependencies [[`d3e542d`](https://github.com/learningeconomy/LearnCard/commit/d3e542d412eb20644b2d14efa3d728cecdf53adc)]:
    - @learncard/types@3.0.2
    - @learncard/core@6.3.1

## 1.4.6

### Patch Changes

- Updated dependencies [[`e085abd`](https://github.com/learningeconomy/LearnCard/commit/e085abd72d3b4c085cdfc5c623864b40e35cf302)]:
    - @learncard/core@6.3.1

## 1.4.5

### Patch Changes

- Updated dependencies [[`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0), [`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0)]:
    - @learncard/types@3.0.1
    - @learncard/core@6.3.0

## 1.4.4

### Patch Changes

- Updated dependencies [[`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342)]:
    - @learncard/core@6.2.0

## 1.4.3

### Patch Changes

- Updated dependencies [[`c1befdc`](https://github.com/learningeconomy/LearnCard/commit/c1befdc8a30d3cc111d938c530493b1a5b87aa00), [`c1befdc`](https://github.com/learningeconomy/LearnCard/commit/c1befdc8a30d3cc111d938c530493b1a5b87aa00)]:
    - @learncard/core@6.1.0
    - @learncard/types@3.0.0

## 1.4.2

### Patch Changes

- [#82](https://github.com/learningeconomy/LearnCard/pull/82) [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update ReadMe

- Updated dependencies [[`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104), [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104), [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104)]:
    - @learncard/core@6.0.0
    - @learncard/types@2.2.1

## 1.4.1

### Patch Changes

- Updated dependencies [[`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562), [`074989f`](https://github.com/learningeconomy/LearnCard/commit/074989f2eb4b7d8cb9b2d6a62451cdcf047d72d5), [`120744b`](https://github.com/learningeconomy/LearnCard/commit/120744bc4cf9d03254049fcf37707763b10ddeab), [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562), [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562)]:
    - @learncard/core@5.1.1
    - @learncard/types@2.2.0

## 1.4.0

### Minor Changes

- [#62](https://github.com/WeLibraryOS/LearnCard/pull/62) [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208) Thanks [@Custard7](https://github.com/Custard7)! - Use most up-to-date wasm file

### Patch Changes

- [#62](https://github.com/WeLibraryOS/LearnCard/pull/62) [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208) Thanks [@Custard7](https://github.com/Custard7)! - Add VPQR Plugin

- Updated dependencies [[`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208), [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208), [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208)]:
    - @learncard/core@5.1.0

## 1.3.0

### Minor Changes

- [#63](https://github.com/WeLibraryOS/LearnCard/pull/63) [`fab5557`](https://github.com/WeLibraryOS/LearnCard/commit/fab55579a1e75b438425ea019a1ac63ecb5634fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Use most up-to-date wasm file

### Patch Changes

- Updated dependencies [[`5c5f28b`](https://github.com/WeLibraryOS/LearnCard/commit/5c5f28b1db1a9527e56946522ea94d444a7f1eed), [`fab5557`](https://github.com/WeLibraryOS/LearnCard/commit/fab55579a1e75b438425ea019a1ac63ecb5634fe)]:
    - @learncard/core@5.0.0

## 1.2.0

### Minor Changes

- [#60](https://github.com/WeLibraryOS/LearnCard/pull/60) [`100899e`](https://github.com/WeLibraryOS/LearnCard/commit/100899e32db4385758dc1b3559da7b64f705d305) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Expose initLearnCard method

### Patch Changes

- Updated dependencies [[`100899e`](https://github.com/WeLibraryOS/LearnCard/commit/100899e32db4385758dc1b3559da7b64f705d305)]:
    - @learncard/core@4.1.0

## 1.1.7

### Patch Changes

- [#53](https://github.com/WeLibraryOS/LearnCard/pull/53) [`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add emptyWallet function to CLI

- Updated dependencies [[`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd), [`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd)]:
    - @learncard/core@4.0.0

## 1.1.6

### Patch Changes

- Updated dependencies [[`60e0f5b`](https://github.com/WeLibraryOS/LearnCard/commit/60e0f5b6ddaeb124959e87ac61189b2638c0b32b)]:
    - @learncard/core@3.0.0

## 1.1.5

### Patch Changes

- Updated dependencies [[`4c6c11f`](https://github.com/WeLibraryOS/LearnCard/commit/4c6c11f30b81b103017883d7f57bd89e2f7d623e), [`7c09ebf`](https://github.com/WeLibraryOS/LearnCard/commit/7c09ebf0106ec207ac1aa2d7bcf1437d275328d7)]:
    - @learncard/core@2.1.0

## 1.1.4

### Patch Changes

- Updated dependencies [[`7adc30e`](https://github.com/WeLibraryOS/LearnCard/commit/7adc30eba700da4c6886a086d48c40b9820dc05a), [`b07187c`](https://github.com/WeLibraryOS/LearnCard/commit/b07187c4384152ec7f4c5be35a8f2b31a3aff079)]:
    - @learncard/core@2.0.1

## 1.1.3

### Patch Changes

- Updated dependencies [[`a131966`](https://github.com/WeLibraryOS/LearnCard/commit/a13196655378bcb51c35aaad2165b9bccac0526c)]:
    - @learncard/core@2.0.0

## 1.1.2

### Patch Changes

- Updated dependencies [[`4028716`](https://github.com/WeLibraryOS/LearnCard/commit/40287160de54d06f7baff000dee6f59f08f8623a)]:
    - @learncard/core@1.5.1

## 1.1.1

### Patch Changes

- Updated dependencies [[`de4e724`](https://github.com/WeLibraryOS/LearnCard/commit/de4e7244961f0ef91b91e6cbf32a43f29ff58b96)]:
    - @learncard/core@1.5.0

## 1.1.0

### Minor Changes

- [#26](https://github.com/WeLibraryOS/LearnCard/pull/26) [`e72b559`](https://github.com/WeLibraryOS/LearnCard/commit/e72b55994495e4bc6156b08abdd166c77fae67b7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add secp256k1 keypair support and related did methods

### Patch Changes

- Updated dependencies [[`e72b559`](https://github.com/WeLibraryOS/LearnCard/commit/e72b55994495e4bc6156b08abdd166c77fae67b7)]:
    - @learncard/core@1.4.0

## 1.0.4

### Patch Changes

- Updated dependencies [[`da81189`](https://github.com/WeLibraryOS/LearnCard/commit/da811895ae672f4287fbcd2026bf1aac5a6447e1)]:
    - @learncard/core@1.3.1

## 1.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@1.3.0

## 1.0.2

### Patch Changes

- Fix bad shebang

## 1.0.1

### Patch Changes

- Add node shebang

## 1.0.0

### Major Changes

- Release @learncard/cli

### Patch Changes

- Updated dependencies
    - @learncard/core@1.1.5
