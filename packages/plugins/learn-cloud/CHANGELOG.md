# learn-card-core

## 3.0.7

### Patch Changes

- Updated dependencies [[`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5)]:
    - @learncard/helpers@2.2.0
    - @learncard/core@11.0.7
    - @learncard/learn-cloud-client@2.0.0
    - @learncard/didkey-plugin@3.0.3
    - @learncard/didkit-plugin@2.0.7

## 3.0.6

### Patch Changes

- Updated dependencies [[`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/helpers@2.1.5
    - @learncard/core@11.0.6
    - @learncard/learn-cloud-client@2.0.0
    - @learncard/didkey-plugin@3.0.2
    - @learncard/didkit-plugin@2.0.6

## 3.0.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.5
    - @learncard/helpers@2.1.4
    - @learncard/learn-cloud-client@2.0.0
    - @learncard/didkey-plugin@3.0.1
    - @learncard/didkit-plugin@2.0.5

## 3.0.4

### Patch Changes

- [#2248](https://github.com/learningeconomy/LearnCard/pull/2248) [`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Derive secp256k1 private keys from seeds using labelled HKDF-SHA256 instead of raw seed bytes, and make the Ethereum plugin opt-in (off by default) in `@learncard/init`.

    - `@learncard/didkey-plugin`: derive secp256k1 keys via HKDF-SHA256 (fixed salt `learncard/v1/kdf`, info label `learncard/v1/secp256k1`, 32-byte output, deterministic counter retry on invalid scalars) and export the fixed-registry helpers `SEED_KDF_REGISTRY`, `SeedKdfPurpose`, `SEED_KDF_SALT`, `SECP256K1_KDF_LABEL`, `deriveKeyBytesFromSeed`, `deriveSecp256k1KeyBytesFromSeed`, and `isValidSecp256k1Scalar`. **Breaking:** secp256k1 private keys, secp256k1 DIDs (`did:key:zQ3s...`, `did:pkh`, `did:ethr`), and Ethereum addresses derived from a seed change. Ed25519 keys and `did:key:z6Mk...` values are unchanged. All-zero seeds (`'0'`, `'0'.repeat(64)`) are still accepted when deriving from an existing seed and keep the same ed25519 keys and DIDs. The new `assertNewSeedIsStrong` export rejects them, and only new-seed creation calls it (the CLI's `generateRandomSeed`). **Restore and rollout:** `restoreLearnCardFromBundle` and `initLearnCard({ seed })` preserve the Ed25519 key and DID only; the secp256k1 key and the secp256k1 / Ethereum DIDs and addresses derived from it change, and enabling `ethereumConfig` does not bring back the old address. Legacy secp256k1 and Ethereum users should record `id.did('ethr')` and `invoke.getEthereumAddress()`, move funds, and re-point DIDs before upgrading. Keep the encrypted wallet backup and migrate from the trusted pre-upgrade wallet; never export raw key material. See the export and import how-to guide.
    - `@learncard/init`: stop installing `@learncard/ethereum-plugin` by default in `learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`, and `initLearnCard`. Pass `ethereumConfig` (e.g. `{}` or `{ network: 'sepolia' }`) to opt in.
    - `@learncard/lca-api-plugin`: **Breaking:** `LCALearnCard` and `initLCALearnCard()` inherit `@learncard/init`'s default wallet shape and no longer include the Ethereum plugin or its methods by default. Pass `ethereumConfig` to `initLCALearnCard()` to opt in; it now has default and Ethereum overloads mirroring `initLearnCard`, and returns the new `LCALearnCardWithEthereum` type.
    - `@learncard/cli`: omit optional Ethereum plugin methods from the default `call --list` catalog and require `--chain <name>` to enable the Ethereum plugin for Ethereum methods. New identities also reject an all-zero seed via `assertNewSeedIsStrong`; existing seeds in `.env` are never re-checked.
    - `@learncard/learn-cloud-plugin`: keep the legacy LearnCloud index-field HMAC key byte-identical to main. The seed comes from the `getKey` of the plugin that owns the active `id.keypair('secp256k1')` (found the way core routes the ID plane, not the last-plugin-wins `invoke.getKey`), and is used only when that active key is exactly the key `@learncard/didkey-plugin` derives from the seed (DIDKey wallets, including did:web wallets built from a seed); then the input is base64url of the zero-padded 32 seed bytes, which is what raw-seed `secp256k1.d` was. In every other case (no `getKey`, a `getKey` that throws or can't export the seed, an unrelated `getKey`, imported or custom keys) the active `secp256k1.d` is used as before. Existing index hashes do not change. Adds a runtime dependency on `@learncard/didkey-plugin` for the HKDF helper.
    - `@learncard/didkit-plugin` / `@learncard/didkit-plugin-node`: document `generateSecp256k1KeyFromBytes` as hazmat (do not pass a LearnCard seed); no behavior change.

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/didkey-plugin@3.0.0
    - @learncard/didkit-plugin@2.0.4
    - @learncard/core@11.0.4
    - @learncard/helpers@2.1.3
    - @learncard/learn-cloud-client@2.0.0

## 3.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.3
    - @learncard/helpers@2.1.2
    - @learncard/learn-cloud-client@2.0.0
    - @learncard/didkit-plugin@2.0.3

## 3.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@2.0.0
    - @learncard/core@11.0.2
    - @learncard/helpers@2.1.1
    - @learncard/didkit-plugin@2.0.2

## 3.0.1

### Patch Changes

- Updated dependencies [[`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/helpers@2.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/core@11.0.1
    - @learncard/learn-cloud-client@2.0.0

## 3.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Patch Changes

- Updated dependencies [[`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d)]:
    - @learncard/helpers@2.0.0
    - @learncard/core@11.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/learn-cloud-client@2.0.0

## 2.6.0

### Minor Changes

- [#2091](https://github.com/learningeconomy/LearnCard/pull/2091) [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d) Thanks [@gerardopar](https://github.com/gerardopar)! - Add conditional writes to the encrypted LearnCloud index so concurrent profile field updates preserve the latest answer.

### Patch Changes

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/helpers@1.8.4
    - @learncard/learn-cloud-client@1.8.0
    - @learncard/core@10.0.1
    - @learncard/didkit-plugin@1.11.1

## 2.5.0

### Minor Changes

- [#2045](https://github.com/learningeconomy/LearnCard/pull/2045) [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586) Thanks [@goblincore](https://github.com/goblincore)! - Stop installing the backend services and React Native tooling with the SDK.

    - `@learncard/network-brain-client` and `@learncard/learn-cloud-client` no longer depend on `@learncard/network-brain-service` / `@learncard/learn-cloud-service`. Workspace development continues to resolve their source without a build. Release manifest preparation removes that source-only development condition, so published entry points use built JavaScript and bundled declarations under both default and development conditions. The brain client bundles its helper runtime dependencies in ESM and CommonJS. The declarations contain the router types they need, so consumers type-check without the server packages. `@learncard/learn-cloud-client` also exports `Filter`, which `@learncard/learn-cloud-plugin` now imports from there.
    - `@learncard/core`, `@learncard/crypto-plugin` and `@learncard/lca-api-plugin` no longer depend on `isomorphic-webcrypto`, which pulled in Expo and React Native through its optional dependencies. They use the platform's `globalThis.crypto` (Node.js 20+, every current browser). **Breaking for environments without WebCrypto** (React Native, Node.js 18 and older): they must now load a WebCrypto polyfill before initializing LearnCard; `learnCard.invoke.crypto()` throws a clear error if it is missing.
    - `@learncard/types` declares the `zod-openapi` type augmentation imported by its published development sources, so client types also resolve with the development condition enabled.
    - The service packages publish only `dist`, `README.md` and `CHANGELOG.md`.

    The WebCrypto requirement is a major release for `core`, `crypto-plugin`, and the public entry points that initialize LearnCard: `init`, `lca-api-plugin`, `react`, `holder-continuity`, and `create-http-bridge`. Changesets otherwise propagates internal dependency updates as patches; explicit majors prevent existing compatible ranges from silently losing the polyfill. The CLI already requires Node.js 20+. Plugins that call WebCrypto directly, including `sd-jwt-vc`, `openid4vc`, `linked-claims`, and `learn-cloud`, also require the platform API or a consumer-provided polyfill before use; loading core no longer supplies it. Only callers of `learnCard.invoke.crypto()` receive the explicit missing-WebCrypto error; direct callers can fail with a native error. Packages that only reference core/plugin types do not acquire a new runtime requirement.

### Patch Changes

- Updated dependencies [[`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/didkit-plugin@1.11.0
    - @learncard/learn-cloud-client@1.7.0
    - @learncard/core@10.0.0
    - @learncard/helpers@1.8.3

## 2.4.0

### Minor Changes

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud index `getPage`/`getCount` accept `$ne`, `$nin` and `$in` on encrypted fields (sent as `fields.$nin` / `fields.$in` hashes; equality-only queries are unchanged). Internal index records (verifiable data, Self-Assigned Skills, internal categories) are written with `hidden: true`, a one-time per-account client backfill marks existing ones, and Passport and Home counts come from one index count request per tile instead of walking the whole index once the backfill is done (LC-2412, LC-2413).

### Patch Changes

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fresh-device Passport/Home counts: the counts start the visibility backfill when its marker is missing, so a sign-in that skips the auth coordinator still writes it, and the marker read goes in the same batched request as the counts (LC-2413).

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud `index.add` skips a record whose `uri` is already indexed (one count lookup per add, by the existing `uri` field hash) and returns `true`, so new duplicate uri rows can't inflate index counts. Passport and Home counts no longer wait for this device's visibility backfill: a finished backfill leaves a LearnCloud marker, a fresh device reads it in the same batched request as the counts, and accounts with no marker count from one 1000-record index read instead of the paged walk (LC-2413).

- Updated dependencies []:
    - @learncard/core@9.4.46
    - @learncard/helpers@1.8.2
    - @learncard/learn-cloud-client@1.6.54
    - @learncard/didkit-plugin@1.10.12

## 2.3.53

### Patch Changes

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/core@9.4.45
    - @learncard/helpers@1.8.1
    - @learncard/learn-cloud-client@1.6.53

## 2.3.52

### Patch Changes

- [#1851](https://github.com/learningeconomy/LearnCard/pull/1851) [`83dad5258438dd7cbc1fba3035f1b009c703653e`](https://github.com/learningeconomy/LearnCard/commit/83dad5258438dd7cbc1fba3035f1b009c703653e) Thanks [@gerardopar](https://github.com/gerardopar)! - Normalize restored null pagination cursors before querying the LearnCloud index.

- [#1871](https://github.com/learningeconomy/LearnCard/pull/1871) [`a7923d7deaf0baf7205bbae1f6fe132e846fed44`](https://github.com/learningeconomy/LearnCard/commit/a7923d7deaf0baf7205bbae1f6fe132e846fed44) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2294] Search complete credential collections, keep visible totals stable, and recover from incomplete loading without misleading empty states.

    Keep searching other records and metadata pages when one legacy credential cannot load, while preserving an incomplete, retryable result. Scope shared-credential metadata caches to the reader account, and translate collection status and recovery feedback in LearnCard and ScoutPass with accessible dashboard contrast.

    Search older wrapped credentials by displayed and achievement names, keep scrolling after collection totals finish, and refresh only the originating account's affected lists once per bulk save. Localize LearnCard's unavailable category counts with narrow, right-to-left-safe layouts, and preserve live ScoutPass managed-list localization.

    Await optimistic list/count updates after saving without making claim completion or contract sync wait for background paginated rescans.

- Updated dependencies [[`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/helpers@1.8.0
    - @learncard/core@9.4.44
    - @learncard/learn-cloud-client@1.6.52
    - @learncard/didkit-plugin@1.10.10

## Unreleased

### Patch Changes

- Allow credential collection retries after failed service identity discovery (LC-2294). Keep successful and in-flight discovery shared, but discard rejected discovery promises so a restored connection can recover without restarting the account.

## 2.3.51

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.43
    - @learncard/helpers@1.7.3
    - @learncard/learn-cloud-client@1.6.51
    - @learncard/didkit-plugin@1.10.9

## 2.3.50

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.42
    - @learncard/helpers@1.7.2
    - @learncard/learn-cloud-client@1.6.50
    - @learncard/didkit-plugin@1.10.8

## 2.3.49

### Patch Changes

- Updated dependencies [[`4ec92c41442b56341c1205e6ddd6ae784aecc990`](https://github.com/learningeconomy/LearnCard/commit/4ec92c41442b56341c1205e6ddd6ae784aecc990)]:
    - @learncard/didkit-plugin@1.10.7
    - @learncard/learn-cloud-client@1.6.49

## 2.3.48

### Patch Changes

- Updated dependencies [[`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198), [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/didkit-plugin@1.10.6
    - @learncard/helpers@1.7.1
    - @learncard/core@9.4.41
    - @learncard/learn-cloud-client@1.6.48

## 2.3.47

### Patch Changes

- Updated dependencies [[`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/helpers@1.7.0
    - @learncard/core@9.4.40
    - @learncard/learn-cloud-client@1.6.47
    - @learncard/didkit-plugin@1.10.5

## 2.3.46

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.39
    - @learncard/helpers@1.6.3
    - @learncard/learn-cloud-client@1.6.46
    - @learncard/didkit-plugin@1.10.4

## 2.3.45

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.6.45

## 2.3.44

### Patch Changes

- Updated dependencies [[`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d)]:
    - @learncard/didkit-plugin@1.10.3
    - @learncard/core@9.4.38
    - @learncard/helpers@1.6.2
    - @learncard/learn-cloud-client@1.6.44

## 2.3.43

### Patch Changes

- Updated dependencies [[`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb)]:
    - @learncard/helpers@1.6.1
    - @learncard/core@9.4.37
    - @learncard/learn-cloud-client@1.6.43
    - @learncard/didkit-plugin@1.10.2

## 2.3.42

### Patch Changes

- Updated dependencies [[`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e)]:
    - @learncard/helpers@1.6.0
    - @learncard/core@9.4.36
    - @learncard/learn-cloud-client@1.6.42
    - @learncard/didkit-plugin@1.10.1

## 2.3.41

### Patch Changes

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb)]:
    - @learncard/didkit-plugin@1.10.0
    - @learncard/core@9.4.35
    - @learncard/helpers@1.5.1
    - @learncard/learn-cloud-client@1.6.41

## 2.3.40

### Patch Changes

- Updated dependencies [[`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce)]:
    - @learncard/helpers@1.5.0
    - @learncard/core@9.4.34
    - @learncard/learn-cloud-client@1.6.40
    - @learncard/didkit-plugin@1.9.14

## 2.3.39

### Patch Changes

- Updated dependencies [[`50f8d26c271d1a16240c5024402d0ea75c475a3d`](https://github.com/learningeconomy/LearnCard/commit/50f8d26c271d1a16240c5024402d0ea75c475a3d), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9), [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9)]:
    - @learncard/learn-cloud-client@1.6.39
    - @learncard/didkit-plugin@1.9.13
    - @learncard/helpers@1.4.1
    - @learncard/core@9.4.33

## 2.3.38

### Patch Changes

- Updated dependencies [[`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd), [`cb7aef7dfc028824e5093230c7e46d0376481e36`](https://github.com/learningeconomy/LearnCard/commit/cb7aef7dfc028824e5093230c7e46d0376481e36)]:
    - @learncard/helpers@1.4.0
    - @learncard/didkit-plugin@1.9.12
    - @learncard/core@9.4.32
    - @learncard/learn-cloud-client@1.6.38

## 2.3.37

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.31
    - @learncard/helpers@1.3.13
    - @learncard/learn-cloud-client@1.6.37
    - @learncard/didkit-plugin@1.9.11

## 2.3.36

### Patch Changes

- Updated dependencies [[`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/helpers@1.3.12
    - @learncard/learn-cloud-client@1.6.36
    - @learncard/core@9.4.30
    - @learncard/didkit-plugin@1.9.10

## 2.3.35

### Patch Changes

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`6796b321354ca870e4dfa3606719f9882221bc1b`](https://github.com/learningeconomy/LearnCard/commit/6796b321354ca870e4dfa3606719f9882221bc1b)]:
    - @learncard/didkit-plugin@1.9.9
    - @learncard/helpers@1.3.11
    - @learncard/learn-cloud-client@1.6.35
    - @learncard/core@9.4.29

## 2.3.34

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.28
    - @learncard/helpers@1.3.10
    - @learncard/learn-cloud-client@1.6.34
    - @learncard/didkit-plugin@1.9.8

## 2.3.33

### Patch Changes

- Updated dependencies [[`147d2a5fda49ba33f20077400ac3aae633bddb05`](https://github.com/learningeconomy/LearnCard/commit/147d2a5fda49ba33f20077400ac3aae633bddb05)]:
    - @learncard/learn-cloud-client@1.6.33

## 2.3.32

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.27
    - @learncard/helpers@1.3.9
    - @learncard/learn-cloud-client@1.6.32
    - @learncard/didkit-plugin@1.9.7

## 2.3.31

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/helpers@1.3.8
    - @learncard/didkit-plugin@1.9.6
    - @learncard/learn-cloud-client@1.6.31

## 2.3.30

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/core@9.4.25
    - @learncard/helpers@1.3.7
    - @learncard/learn-cloud-client@1.6.30
    - @learncard/didkit-plugin@1.9.5

## 2.3.29

### Patch Changes

- Updated dependencies [[`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/helpers@1.3.6
    - @learncard/learn-cloud-client@1.6.29
    - @learncard/core@9.4.24
    - @learncard/didkit-plugin@1.9.4

## 2.3.28

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.23
    - @learncard/helpers@1.3.5
    - @learncard/learn-cloud-client@1.6.28
    - @learncard/didkit-plugin@1.9.3

## 2.3.27

### Patch Changes

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - Project format-tagged credential envelopes back to W3C-shaped results at the LearnCloud read boundary.

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929)]:
    - @learncard/helpers@1.3.4
    - @learncard/core@9.4.22
    - @learncard/learn-cloud-client@1.6.27
    - @learncard/didkit-plugin@1.9.2

## 2.3.26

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
    - @learncard/helpers@1.3.3
    - @learncard/core@9.4.21
    - @learncard/learn-cloud-client@1.6.26

## 2.3.25

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b`](https://github.com/learningeconomy/LearnCard/commit/7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b)]:
    - @learncard/helpers@1.3.2
    - @learncard/didkit-plugin@1.9.0
    - @learncard/core@9.4.20
    - @learncard/learn-cloud-client@1.6.25

## 2.3.24

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.19
    - @learncard/helpers@1.3.1
    - @learncard/learn-cloud-client@1.6.24
    - @learncard/didkit-plugin@1.8.10

## 2.3.23

### Patch Changes

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/helpers@1.3.0
    - @learncard/core@9.4.18
    - @learncard/learn-cloud-client@1.6.23
    - @learncard/didkit-plugin@1.8.9

## 2.3.22

### Patch Changes

- Updated dependencies [[`81482ce6a60c9c8c8218ee51016671488a2bfeae`](https://github.com/learningeconomy/LearnCard/commit/81482ce6a60c9c8c8218ee51016671488a2bfeae)]:
    - @learncard/didkit-plugin@1.8.8
    - @learncard/learn-cloud-client@1.6.22

## 2.3.21

### Patch Changes

- Updated dependencies [[`1e35f73c3a81f1517703d673823616cfcbb5798d`](https://github.com/learningeconomy/LearnCard/commit/1e35f73c3a81f1517703d673823616cfcbb5798d)]:
    - @learncard/didkit-plugin@1.8.7
    - @learncard/core@9.4.17
    - @learncard/helpers@1.2.17
    - @learncard/learn-cloud-client@1.6.21

## 2.3.20

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.6.20
    - @learncard/core@9.4.16
    - @learncard/helpers@1.2.16
    - @learncard/didkit-plugin@1.8.6

## 2.3.19

### Patch Changes

- [#1118](https://github.com/learningeconomy/LearnCard/pull/1118) [`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564) Thanks [@Computer8004](https://github.com/Computer8004)! - Added optional `delete` method to the Store Control Plane, allowing storage plugins to support credential deletion. When implemented, this method removes stored credentials and automatically invalidates the read cache.

- Updated dependencies [[`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564)]:
    - @learncard/core@9.4.15
    - @learncard/learn-cloud-client@1.6.19
    - @learncard/helpers@1.2.15
    - @learncard/didkit-plugin@1.8.5

## 2.3.18

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.14
    - @learncard/helpers@1.2.14
    - @learncard/learn-cloud-client@1.6.18
    - @learncard/didkit-plugin@1.8.4

## 2.3.17

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.13
    - @learncard/helpers@1.2.13
    - @learncard/learn-cloud-client@1.6.17
    - @learncard/didkit-plugin@1.8.3

## 2.3.16

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.12
    - @learncard/helpers@1.2.12
    - @learncard/learn-cloud-client@1.6.16
    - @learncard/didkit-plugin@1.8.2

## 2.3.15

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.11
    - @learncard/helpers@1.2.11
    - @learncard/learn-cloud-client@1.6.15
    - @learncard/didkit-plugin@1.8.1

## 2.3.14

### Patch Changes

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/helpers@1.2.10
    - @learncard/didkit-plugin@1.8.0
    - @learncard/learn-cloud-client@1.6.14
    - @learncard/core@9.4.10

## 2.3.13

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.9
    - @learncard/helpers@1.2.9
    - @learncard/learn-cloud-client@1.6.13
    - @learncard/didkit-plugin@1.7.5

## 2.3.12

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.8
    - @learncard/helpers@1.2.8
    - @learncard/learn-cloud-client@1.6.12
    - @learncard/didkit-plugin@1.7.4

## 2.3.11

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.7
    - @learncard/helpers@1.2.7
    - @learncard/learn-cloud-client@1.6.11
    - @learncard/didkit-plugin@1.7.3

## 2.3.10

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.6.10

## 2.3.9

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.6
    - @learncard/helpers@1.2.6
    - @learncard/learn-cloud-client@1.6.9
    - @learncard/didkit-plugin@1.7.2

## 2.3.8

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.5
    - @learncard/helpers@1.2.5
    - @learncard/learn-cloud-client@1.6.8
    - @learncard/didkit-plugin@1.7.1

## 2.3.7

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/didkit-plugin@1.7.0
    - @learncard/learn-cloud-client@1.6.7

## 2.3.6

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.4
    - @learncard/helpers@1.2.4
    - @learncard/learn-cloud-client@1.6.6
    - @learncard/didkit-plugin@1.6.4

## 2.3.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.3
    - @learncard/helpers@1.2.3
    - @learncard/learn-cloud-client@1.6.5
    - @learncard/didkit-plugin@1.6.3

## 2.3.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.2
    - @learncard/helpers@1.2.2
    - @learncard/learn-cloud-client@1.6.4
    - @learncard/didkit-plugin@1.6.2

## 2.3.3

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.6.3

## 2.3.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.1
    - @learncard/helpers@1.2.1
    - @learncard/learn-cloud-client@1.6.2
    - @learncard/didkit-plugin@1.6.1

## 2.3.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.6.1

## 2.3.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/learn-cloud-client@1.6.0
    - @learncard/helpers@1.2.0
    - @learncard/core@9.4.0
    - @learncard/didkit-plugin@1.6.0

## 2.2.10

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.44
    - @learncard/helpers@1.1.32
    - @learncard/learn-cloud-client@1.5.10
    - @learncard/didkit-plugin@1.5.37

## 2.2.9

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.43
    - @learncard/helpers@1.1.31
    - @learncard/learn-cloud-client@1.5.9
    - @learncard/didkit-plugin@1.5.36

## 2.2.8

### Patch Changes

- Updated dependencies [[`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357)]:
    - @learncard/helpers@1.1.30
    - @learncard/core@9.3.42
    - @learncard/learn-cloud-client@1.5.8
    - @learncard/didkit-plugin@1.5.35

## 2.2.7

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.5.7

## 2.2.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.5.6

## 2.2.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.41
    - @learncard/helpers@1.1.29
    - @learncard/learn-cloud-client@1.5.5
    - @learncard/didkit-plugin@1.5.34

## 2.2.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.40
    - @learncard/helpers@1.1.28
    - @learncard/learn-cloud-client@1.5.4
    - @learncard/didkit-plugin@1.5.33

## 2.2.3

### Patch Changes

- Updated dependencies [[`fdc014b626700cc1ad85a6cdf809b9066d05f8a3`](https://github.com/learningeconomy/LearnCard/commit/fdc014b626700cc1ad85a6cdf809b9066d05f8a3)]:
    - @learncard/didkit-plugin@1.5.32
    - @learncard/learn-cloud-client@1.5.3

## 2.2.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.39
    - @learncard/helpers@1.1.27
    - @learncard/learn-cloud-client@1.5.2
    - @learncard/didkit-plugin@1.5.31

## 2.2.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.5.1

## 2.2.0

### Minor Changes

- [#807](https://github.com/learningeconomy/LearnCard/pull/807) [`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add initFromApiKey support

### Patch Changes

- Updated dependencies [[`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298)]:
    - @learncard/learn-cloud-client@1.5.0

## 2.1.44

### Patch Changes

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3)]:
    - @learncard/didkit-plugin@1.5.30
    - @learncard/core@9.3.38
    - @learncard/helpers@1.1.26
    - @learncard/learn-cloud-client@1.4.19

## 2.1.43

### Patch Changes

- [#801](https://github.com/learningeconomy/LearnCard/pull/801) [`53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316`](https://github.com/learningeconomy/LearnCard/commit/53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Lower the `maxItems` in the tRPC client to 50 to prevent AWS payload response limits

- Updated dependencies [[`53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316`](https://github.com/learningeconomy/LearnCard/commit/53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316)]:
    - @learncard/learn-cloud-client@1.4.18

## 2.1.42

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.37
    - @learncard/helpers@1.1.25
    - @learncard/learn-cloud-client@1.4.17
    - @learncard/didkit-plugin@1.5.29

## 2.1.41

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.36
    - @learncard/helpers@1.1.24
    - @learncard/learn-cloud-client@1.4.16
    - @learncard/didkit-plugin@1.5.28

## 2.1.40

### Patch Changes

- Updated dependencies [[`df90eee5e7176ce57a4cdb2124ff1578890a8345`](https://github.com/learningeconomy/LearnCard/commit/df90eee5e7176ce57a4cdb2124ff1578890a8345)]:
    - @learncard/didkit-plugin@1.5.27
    - @learncard/learn-cloud-client@1.4.15

## 2.1.39

### Patch Changes

- Updated dependencies [[`55b342b57df9f66a7d1d539964f4c6985b7062bb`](https://github.com/learningeconomy/LearnCard/commit/55b342b57df9f66a7d1d539964f4c6985b7062bb)]:
    - @learncard/didkit-plugin@1.5.26
    - @learncard/learn-cloud-client@1.4.14

## 2.1.38

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.35
    - @learncard/helpers@1.1.23
    - @learncard/learn-cloud-client@1.4.13
    - @learncard/didkit-plugin@1.5.25

## 2.1.37

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/core@9.3.34
    - @learncard/helpers@1.1.22
    - @learncard/learn-cloud-client@1.4.12
    - @learncard/didkit-plugin@1.5.24

## 2.1.36

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.4.11

## 2.1.35

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.33
    - @learncard/helpers@1.1.21
    - @learncard/learn-cloud-client@1.4.10
    - @learncard/didkit-plugin@1.5.23

## 2.1.34

### Patch Changes

- Updated dependencies [[`7d77c34d7f4c9a6f6702d0213684747c3c196758`](https://github.com/learningeconomy/LearnCard/commit/7d77c34d7f4c9a6f6702d0213684747c3c196758)]:
    - @learncard/didkit-plugin@1.5.22
    - @learncard/learn-cloud-client@1.4.9

## 2.1.33

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.4.8

## 2.1.32

### Patch Changes

- Updated dependencies [[`610657555402897bc2b0321be81a17975d28c0f4`](https://github.com/learningeconomy/LearnCard/commit/610657555402897bc2b0321be81a17975d28c0f4)]:
    - @learncard/helpers@1.1.20
    - @learncard/core@9.3.32
    - @learncard/didkit-plugin@1.5.21
    - @learncard/learn-cloud-client@1.4.7

## 2.1.31

### Patch Changes

- Updated dependencies [[`52f0829ffdcc9b0f896fe72f10195e37e00d63d3`](https://github.com/learningeconomy/LearnCard/commit/52f0829ffdcc9b0f896fe72f10195e37e00d63d3)]:
    - @learncard/didkit-plugin@1.5.20
    - @learncard/learn-cloud-client@1.4.6

## 2.1.30

### Patch Changes

- Updated dependencies [[`fe42f075d452eda41ed013a3eb9668bdc6a4ef60`](https://github.com/learningeconomy/LearnCard/commit/fe42f075d452eda41ed013a3eb9668bdc6a4ef60)]:
    - @learncard/didkit-plugin@1.5.19
    - @learncard/learn-cloud-client@1.4.5

## 2.1.29

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.4.4

## 2.1.28

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.31
    - @learncard/helpers@1.1.19
    - @learncard/learn-cloud-client@1.4.3
    - @learncard/didkit-plugin@1.5.18

## 2.1.27

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.30
    - @learncard/helpers@1.1.18
    - @learncard/learn-cloud-client@1.4.2
    - @learncard/didkit-plugin@1.5.17

## 2.1.26

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.4.1

## 2.1.25

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524), [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/core@9.3.29
    - @learncard/learn-cloud-client@1.4.0
    - @learncard/didkit-plugin@1.5.16
    - @learncard/helpers@1.1.17

## 2.1.24

### Patch Changes

- Updated dependencies [[`aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3`](https://github.com/learningeconomy/LearnCard/commit/aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3)]:
    - @learncard/core@9.3.28
    - @learncard/didkit-plugin@1.5.15
    - @learncard/learn-cloud-client@1.3.23

## 2.1.23

### Patch Changes

- Updated dependencies [[`8957eda698be3222588d0b56834d7ef5622057fb`](https://github.com/learningeconomy/LearnCard/commit/8957eda698be3222588d0b56834d7ef5622057fb)]:
    - @learncard/didkit-plugin@1.5.14
    - @learncard/learn-cloud-client@1.3.22

## 2.1.22

### Patch Changes

- Updated dependencies [[`c9633be1bb84eb620502543383eb17b34be1586e`](https://github.com/learningeconomy/LearnCard/commit/c9633be1bb84eb620502543383eb17b34be1586e)]:
    - @learncard/didkit-plugin@1.5.13
    - @learncard/core@9.3.27
    - @learncard/helpers@1.1.16
    - @learncard/learn-cloud-client@1.3.21

## 2.1.21

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.3.20
    - @learncard/core@9.3.26
    - @learncard/helpers@1.1.15
    - @learncard/didkit-plugin@1.5.12

## 2.1.20

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.25
    - @learncard/helpers@1.1.14
    - @learncard/learn-cloud-client@1.3.19
    - @learncard/didkit-plugin@1.5.11

## 2.1.19

### Patch Changes

- Updated dependencies [[`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef)]:
    - @learncard/didkit-plugin@1.5.10
    - @learncard/core@9.3.24
    - @learncard/helpers@1.1.13
    - @learncard/learn-cloud-client@1.3.18

## 2.1.18

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/core@9.3.23
    - @learncard/helpers@1.1.12
    - @learncard/learn-cloud-client@1.3.17
    - @learncard/didkit-plugin@1.5.9

## 2.1.17

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.22
    - @learncard/helpers@1.1.11
    - @learncard/learn-cloud-client@1.3.16
    - @learncard/didkit-plugin@1.5.8

## 2.1.16

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.21
    - @learncard/helpers@1.1.10
    - @learncard/learn-cloud-client@1.3.15
    - @learncard/didkit-plugin@1.5.7

## 2.1.15

### Patch Changes

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/core@9.3.20
    - @learncard/didkit-plugin@1.5.6
    - @learncard/learn-cloud-client@1.3.14

## 2.1.14

### Patch Changes

- Updated dependencies [[`099f06d92d77a43fe953c0d63767355ff050ef56`](https://github.com/learningeconomy/LearnCard/commit/099f06d92d77a43fe953c0d63767355ff050ef56)]:
    - @learncard/didkit-plugin@1.5.5
    - @learncard/learn-cloud-client@1.3.13

## 2.1.13

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.19
    - @learncard/helpers@1.1.9
    - @learncard/learn-cloud-client@1.3.12
    - @learncard/didkit-plugin@1.5.4

## 2.1.12

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.18
    - @learncard/helpers@1.1.8
    - @learncard/learn-cloud-client@1.3.11
    - @learncard/didkit-plugin@1.5.3

## 2.1.11

### Patch Changes

- [#615](https://github.com/learningeconomy/LearnCard/pull/615) [`d01d1369124d537f37ead6f8e3101cc47fff5208`](https://github.com/learningeconomy/LearnCard/commit/d01d1369124d537f37ead6f8e3101cc47fff5208) Thanks [@Custard7](https://github.com/Custard7)! - Docs: update Ceramic/IDX references to LearnCloud

- Updated dependencies [[`d01d1369124d537f37ead6f8e3101cc47fff5208`](https://github.com/learningeconomy/LearnCard/commit/d01d1369124d537f37ead6f8e3101cc47fff5208)]:
    - @learncard/core@9.3.17
    - @learncard/learn-cloud-client@1.3.10
    - @learncard/didkit-plugin@1.5.2

## 2.1.10

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.3.9

## 2.1.9

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.16
    - @learncard/helpers@1.1.7
    - @learncard/learn-cloud-client@1.3.8
    - @learncard/didkit-plugin@1.5.1

## 2.1.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.3.7

## 2.1.7

### Patch Changes

- [#599](https://github.com/learningeconomy/LearnCard/pull/599) [`d3762894ecca08a5c36ffb12aaff52f6248dea5c`](https://github.com/learningeconomy/LearnCard/commit/d3762894ecca08a5c36ffb12aaff52f6248dea5c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using a `hash` plugin method for LearnCloud entries

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.3.6

## 2.1.6

### Patch Changes

- [#596](https://github.com/learningeconomy/LearnCard/pull/596) [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Use didkit for encryption/decryption

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/core@9.3.15
    - @learncard/didkit-plugin@1.5.0
    - @learncard/helpers@1.1.6
    - @learncard/learn-cloud-client@1.3.5

## 2.1.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.14
    - @learncard/helpers@1.1.5
    - @learncard/learn-cloud-client@1.3.4
    - @learncard/didkit-plugin@1.4.23

## 2.1.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.13
    - @learncard/helpers@1.1.4
    - @learncard/learn-cloud-client@1.3.3
    - @learncard/didkit-plugin@1.4.22

## 2.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.12
    - @learncard/helpers@1.1.3
    - @learncard/learn-cloud-client@1.3.2
    - @learncard/didkit-plugin@1.4.21

## 2.1.2

### Patch Changes

- [#589](https://github.com/learningeconomy/LearnCard/pull/589) [`24706505149561d7de8cf76250607f4ca7459858`](https://github.com/learningeconomy/LearnCard/commit/24706505149561d7de8cf76250607f4ca7459858) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow not automatically associating dids in LearnCloud

## 2.1.1

### Patch Changes

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/didkit-plugin@1.4.20
    - @learncard/core@9.3.11
    - @learncard/helpers@1.1.2
    - @learncard/learn-cloud-client@1.3.1

## 2.1.0

### Minor Changes

- [#577](https://github.com/learningeconomy/LearnCard/pull/577) [`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Don't await network calls during init

### Patch Changes

- Updated dependencies [[`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044)]:
    - @learncard/learn-cloud-client@1.3.0

## 2.0.25

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.10
    - @learncard/helpers@1.1.1
    - @learncard/learn-cloud-client@1.2.18
    - @learncard/didkit-plugin@1.4.19

## 2.0.24

### Patch Changes

- Updated dependencies [[`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0)]:
    - @learncard/helpers@1.1.0
    - @learncard/core@9.3.9
    - @learncard/didkit-plugin@1.4.18
    - @learncard/learn-cloud-client@1.2.17

## 2.0.23

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.8
    - @learncard/helpers@1.0.20
    - @learncard/learn-cloud-client@1.2.16
    - @learncard/didkit-plugin@1.4.17

## 2.0.22

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.2.15

## 2.0.21

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.2.14

## 2.0.20

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.7
    - @learncard/helpers@1.0.19
    - @learncard/learn-cloud-client@1.2.13
    - @learncard/didkit-plugin@1.4.16

## 2.0.19

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.6
    - @learncard/helpers@1.0.18
    - @learncard/learn-cloud-client@1.2.12
    - @learncard/didkit-plugin@1.4.15

## 2.0.18

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.2.11

## 2.0.17

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.5
    - @learncard/helpers@1.0.17
    - @learncard/learn-cloud-client@1.2.10
    - @learncard/didkit-plugin@1.4.14

## 2.0.16

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.2.9

## 2.0.15

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.4
    - @learncard/helpers@1.0.16
    - @learncard/learn-cloud-client@1.2.8
    - @learncard/didkit-plugin@1.4.13

## 2.0.14

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.2.7

## 2.0.13

### Patch Changes

- [`f239bcc897815df00fe893d51836241f76df66ec`](https://github.com/learningeconomy/LearnCard/commit/f239bcc897815df00fe893d51836241f76df66ec) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Critical fix for LearnCloud resolving URIs in other LearnClouds/localhost

- Updated dependencies [[`26bb535d573d30dfe27555bc0b53b22499425ada`](https://github.com/learningeconomy/LearnCard/commit/26bb535d573d30dfe27555bc0b53b22499425ada)]:
    - @learncard/didkit-plugin@1.4.12
    - @learncard/learn-cloud-client@1.2.6

## 2.0.12

### Patch Changes

- [`39dc287408d1ebc5393a97155674c8a47c79e7a7`](https://github.com/learningeconomy/LearnCard/commit/39dc287408d1ebc5393a97155674c8a47c79e7a7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Continue fix from before

## 2.0.11

### Patch Changes

- [#535](https://github.com/learningeconomy/LearnCard/pull/535) [`5f52eadcdfc1c61fc8718d4e478fa86d9ac3711b`](https://github.com/learningeconomy/LearnCard/commit/5f52eadcdfc1c61fc8718d4e478fa86d9ac3711b) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix LearnCloud read.get for localhost URIs

## 2.0.10

### Patch Changes

- Updated dependencies [[`426ba7423b77f963985bd17e7c31843da1e16217`](https://github.com/learningeconomy/LearnCard/commit/426ba7423b77f963985bd17e7c31843da1e16217)]:
    - @learncard/core@9.3.3
    - @learncard/didkit-plugin@1.4.11
    - @learncard/learn-cloud-client@1.2.5

## 2.0.9

### Patch Changes

- [#512](https://github.com/learningeconomy/LearnCard/pull/512) [`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow resolving from other LearnClouds

- Updated dependencies [[`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40)]:
    - @learncard/learn-cloud-client@1.2.4

## 2.0.8

### Patch Changes

- [#524](https://github.com/learningeconomy/LearnCard/pull/524) [`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix build issues

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/core@9.3.2
    - @learncard/learn-cloud-client@1.2.3
    - @learncard/helpers@1.0.15
    - @learncard/didkit-plugin@1.4.10

## 2.0.7

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.1
    - @learncard/helpers@1.0.14
    - @learncard/learn-cloud-client@1.2.2
    - @learncard/didkit-plugin@1.4.9

## 2.0.6

### Patch Changes

- Updated dependencies [[`93258d5`](https://github.com/learningeconomy/LearnCard/commit/93258d5af9071e6c0f6ed62c9ee0547d8bfbb7a6)]:
    - @learncard/learn-cloud-client@1.2.1

## 2.0.5

### Patch Changes

- Updated dependencies [[`86f5b38`](https://github.com/learningeconomy/LearnCard/commit/86f5b388d7a5a0640655f4c148ff568af8cfbddd)]:
    - @learncard/learn-cloud-client@1.2.0

## 2.0.4

### Patch Changes

- Updated dependencies [[`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657)]:
    - @learncard/core@9.3.0
    - @learncard/didkit-plugin@1.4.8
    - @learncard/learn-cloud-client@1.1.35

## 2.0.3

### Patch Changes

- Updated dependencies [[`9a8dbb3`](https://github.com/learningeconomy/LearnCard/commit/9a8dbb336bdda2ff3080cd1cb70f7c929d0db261)]:
    - @learncard/didkit-plugin@1.4.7
    - @learncard/learn-cloud-client@1.1.34

## 2.0.2

### Patch Changes

- Updated dependencies [[`30aeb31`](https://github.com/learningeconomy/LearnCard/commit/30aeb31b467661d2036baa97a01e31ceca1588f8)]:
    - @learncard/didkit-plugin@1.4.6
    - @learncard/learn-cloud-client@1.1.33

## 2.0.1

### Patch Changes

- Updated dependencies [[`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae)]:
    - @learncard/didkit-plugin@1.4.5
    - @learncard/core@9.2.1
    - @learncard/helpers@1.0.13
    - @learncard/learn-cloud-client@1.1.32

## 2.0.0

### Major Changes

- [#433](https://github.com/learningeconomy/LearnCard/pull/433) [`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Change default sort order for index plane and allow changing sort order of index plane

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/core@9.2.0
    - @learncard/helpers@1.0.12
    - @learncard/learn-cloud-client@1.1.31
    - @learncard/didkit-plugin@1.4.4

## 1.1.30

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.30

## 1.1.29

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.29

## 1.1.28

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.1.4
    - @learncard/helpers@1.0.11
    - @learncard/learn-cloud-client@1.1.28
    - @learncard/didkit-plugin@1.4.3

## 1.1.27

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.27

## 1.1.26

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.1.3
    - @learncard/helpers@1.0.10
    - @learncard/learn-cloud-client@1.1.26
    - @learncard/didkit-plugin@1.4.2

## 1.1.25

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/learn-cloud-client@1.1.25
    - @learncard/helpers@1.0.9
    - @learncard/core@9.1.2
    - @learncard/didkit-plugin@1.4.1

## 1.1.24

### Patch Changes

- Updated dependencies [[`f4d07f1`](https://github.com/learningeconomy/LearnCard/commit/f4d07f1559308b3a91de67d43197073e35699163)]:
    - @learncard/didkit-plugin@1.4.0
    - @learncard/learn-cloud-client@1.1.24

## 1.1.23

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.23

## 1.1.22

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.22

## 1.1.21

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.21

## 1.1.20

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.20

## 1.1.19

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.19

## 1.1.18

### Patch Changes

- Updated dependencies [[`e0c2e3c`](https://github.com/learningeconomy/LearnCard/commit/e0c2e3cb202697b6875c729e35326d75bbae4f65)]:
    - @learncard/didkit-plugin@1.3.2
    - @learncard/learn-cloud-client@1.1.18

## 1.1.17

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.1.1
    - @learncard/helpers@1.0.8
    - @learncard/learn-cloud-client@1.1.17
    - @learncard/didkit-plugin@1.3.1

## 1.1.16

### Patch Changes

- Updated dependencies [[`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0)]:
    - @learncard/didkit-plugin@1.3.0
    - @learncard/learn-cloud-client@1.1.16

## 1.1.15

### Patch Changes

- Updated dependencies [[`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196), [`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196)]:
    - @learncard/core@9.1.0
    - @learncard/didkit-plugin@1.2.0
    - @learncard/learn-cloud-client@1.1.15

## 1.1.14

### Patch Changes

- Updated dependencies [[`5e102ff`](https://github.com/learningeconomy/LearnCard/commit/5e102ff8e41d171e26d1a070e2ca6b25a202845e)]:
    - @learncard/didkit-plugin@1.1.2
    - @learncard/learn-cloud-client@1.1.14

## 1.1.13

### Patch Changes

- Updated dependencies [[`1a17fd9`](https://github.com/learningeconomy/LearnCard/commit/1a17fd9e6f8f62df2814e6243a12a948203e5545)]:
    - @learncard/didkit-plugin@1.1.1
    - @learncard/learn-cloud-client@1.1.13

## 1.1.12

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.12

## 1.1.11

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.11

## 1.1.10

### Patch Changes

- [#355](https://github.com/learningeconomy/LearnCard/pull/355) [`81618f2`](https://github.com/learningeconomy/LearnCard/commit/81618f2bec3365924e4bd24d61dead4e77f462b3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add batchResolve endpoint

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.10

## 1.1.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.9

## 1.1.8

### Patch Changes

- Updated dependencies [[`92759e2`](https://github.com/learningeconomy/LearnCard/commit/92759e202017f1a9818ee781d216979e5fc64790)]:
    - @learncard/didkit-plugin@1.1.0
    - @learncard/learn-cloud-client@1.1.8

## 1.1.7

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.7

## 1.1.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.6

## 1.1.5

### Patch Changes

- Updated dependencies [[`630fdcf`](https://github.com/learningeconomy/LearnCard/commit/630fdcf0f55dbef6693f21a32fcefe541e5ec9e6)]:
    - @learncard/didkit-plugin@1.0.8
    - @learncard/learn-cloud-client@1.1.5

## 1.1.4

### Patch Changes

- Updated dependencies [[`2caacab`](https://github.com/learningeconomy/LearnCard/commit/2caacab80e7d6beda1f7c6366db85bc7350312c5)]:
    - @learncard/didkit-plugin@1.0.7
    - @learncard/learn-cloud-client@1.1.4

## 1.1.3

### Patch Changes

- Updated dependencies [[`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da)]:
    - @learncard/didkit-plugin@1.0.6
    - @learncard/learn-cloud-client@1.1.3

## 1.1.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.1.2

## 1.1.1

### Patch Changes

- Updated dependencies [[`46aeb32`](https://github.com/learningeconomy/LearnCard/commit/46aeb32c38e5e0246bc04ad9b06fa7d5011701f6)]:
    - @learncard/helpers@1.0.7
    - @learncard/core@9.0.3
    - @learncard/didkit-plugin@1.0.5
    - @learncard/learn-cloud-client@1.1.1

## 1.1.0

### Minor Changes

- [#312](https://github.com/learningeconomy/LearnCard/pull/312) [`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Custom Storage to LearnCloud

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/learn-cloud-client@1.1.0
    - @learncard/core@9.0.2
    - @learncard/helpers@1.0.6
    - @learncard/didkit-plugin@1.0.4

## 1.0.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.0.6

## 1.0.5

### Patch Changes

- Updated dependencies []:
    - @learncard/didkit-plugin@1.0.3
    - @learncard/learn-cloud-client@1.0.5

## 1.0.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.0.4

## 1.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.0.1
    - @learncard/helpers@1.0.5
    - @learncard/learn-cloud-client@1.0.3
    - @learncard/didkit-plugin@1.0.2

## 1.0.2

### Patch Changes

- Updated dependencies [[`aade76f`](https://github.com/learningeconomy/LearnCard/commit/aade76f0cad1dfe20633c7db007715c4da78cd1b)]:
    - @learncard/didkit-plugin@1.0.1
    - @learncard/learn-cloud-client@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-client@1.0.1

## 1.0.0

### Major Changes

- [#300](https://github.com/learningeconomy/LearnCard/pull/300) [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud Initial Release

### Patch Changes

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/didkit-plugin@1.0.0
    - @learncard/core@9.0.0
    - @learncard/learn-cloud-client@1.0.0
    - @learncard/helpers@1.0.4

## 1.4.11

### Patch Changes

- Empty version bump

## 1.4.10

### Patch Changes

- [`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Empty version bump

- Updated dependencies [[`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f)]:
    - @learncard/network-brain-client@1.1.12
    - @learncard/core@8.5.5

## 1.4.9

### Patch Changes

- Updated dependencies []:
    - @learncard/core@8.5.5
    - @learncard/network-brain-client@1.1.11

## 1.4.8

### Patch Changes

- [#280](https://github.com/learningeconomy/LearnCard/pull/280) [`d6b7861`](https://github.com/learningeconomy/LearnCard/commit/d6b786120b803c7c940e560570438d5f688a2d0f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getBoost route

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.10

## 1.4.7

### Patch Changes

- [#283](https://github.com/learningeconomy/LearnCard/pull/283) [`daf6eaf`](https://github.com/learningeconomy/LearnCard/commit/daf6eafd167689c995378c792a0e459632293092) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix bug with wrong issuanceDate when sending boosts

## 1.4.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.9

## 1.4.5

### Patch Changes

- No change, just forcible version bump

- Updated dependencies []:
    - @learncard/core@8.5.5
    - @learncard/network-brain-client@1.1.8

## 1.4.4

### Patch Changes

- [#265](https://github.com/learningeconomy/LearnCard/pull/265) [`b471409`](https://github.com/learningeconomy/LearnCard/commit/b471409ccd9a4a7c169971d3d4906b6a85355066) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add Block User

    ### New LCN Plugin Invocations
    - `blockProfile: (profileId: string) => Promise<boolean>;`
    - `unblockProfile: (profileId: string) => Promise<boolean>;`
    - `getBlockedProfiles: () => Promise<LCNProfile[]>;`

    ### Blocking Users

    ✓ allows users to view blocked profiles
    ✓ remove connection relationship after blocking a user
    ✓ remove connection requests after blocking a user
    ✓ allows users to unblock a profile
    ✓ blocking a user should prevent receiving connection requests, VCs, VPs, and Boosts
    ✓ blocking a user should hide user from search
    ✓ blocking a user should hide user from retrieving their profile

    ### New LearnCard Network API endpoints:
    - `POST` blockProfile (`/profile/{profileId}/block`) - allows blocking another profile
    - `POST` unblockProfile (`/profile/{profileId}/block`)- allows unblocking another profile
    - `GET` blocked (`/profile/blocked`) - retrieves profiles a user has blocked

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.7

## 1.4.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.6

## 1.4.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.5

## 1.4.1

### Patch Changes

- [#266](https://github.com/learningeconomy/LearnCard/pull/266) [`e2b92c8`](https://github.com/learningeconomy/LearnCard/commit/e2b92c881a61ce50f582e65f80165386ef98701a) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Add Options to generateClaimLink

## 1.4.0

### Minor Changes

- [#263](https://github.com/learningeconomy/LearnCard/pull/263) [`82289ba`](https://github.com/learningeconomy/LearnCard/commit/82289bacb997880ae25eaf833afe5c9e4ad68c37) Thanks [@Custard7](https://github.com/Custard7)! - ### Feat: Add Draft / Live state to Boosts

    This introduces a new `status` field on boosts, currently supporting:

    ```
    LIVE
    DRAFT
    ```

    `LIVE` status indicates the boost is published and can be sent to others. Live Boosts can not be updated or deleted.
    `DRAFT` status indicates the boost is in draft state. It can not be sent to others. Draft boosts can be updated and deleted.

    #### Major Changes:
    - updateBoost (in the LCN plugin) now supports an additional `credential` field that allows you to pass through a new base credential template for the boost
    - updateBoost allows you to pass a status field in, that can flip the status of a boost from DRAFT to LIVE.
    - adds support for deleting draft boosts (and preventing deleting live boosts)
    - adds support for updating draft boosts (and preventing updating live boosts)
    - prevents sending draft boosts, or creating claim links for draft boosts

### Patch Changes

- Updated dependencies []:
    - @learncard/core@8.5.4
    - @learncard/network-brain-client@1.1.4

## 1.3.3

### Patch Changes

- [#262](https://github.com/learningeconomy/LearnCard/pull/262) [`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912) Thanks [@Custard7](https://github.com/Custard7)! - Add Signing Authorities and Claim Links

    Adds the following plugin Methods to the LearnCard Network:

    - registerSigningAuthority: (endpoint: string, name: string, did: string) => Promise<boolean>;
    - getRegisteredSigningAuthorities: (endpoint: string, name: string, did: string) => Promise<LCNSigningAuthorityForUserType[]>;
    - getRegisteredSigningAuthority: (endpoint: string, name: string) => Promise<LCNSigningAuthorityForUserType>;

    - generateClaimLink: (boostUri: string, claimLinkSA: LCNBoostClaimLinkSigningAuthorityType, challenge?: string) => Promise<{ boostUri: string, challenge: string}>;
    - claimBoostWithLink: (boostUri: string, challenge: string) => Promise<string>;

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.3
    - @learncard/core@8.5.4

## 1.3.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.2

## 1.3.1

### Patch Changes

- [#252](https://github.com/learningeconomy/LearnCard/pull/252) [`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c) Thanks [@Custard7](https://github.com/Custard7)! - Update to prepare for LCA Notifications Webhook

    Adds LCNNotification types for notification webhook payload
    Updates learn card core getDidAuthVp() to use learnCard.id.did() instead of 'key' did method.
    Removes previous notification microservice functions.
    Adds SendNotification for sending notifications to external webhook service

- Updated dependencies [[`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c)]:
    - @learncard/core@8.5.4
    - @learncard/network-brain-client@1.1.1

## 1.3.0

### Minor Changes

- [#232](https://github.com/learningeconomy/LearnCard/pull/232) [`3606fec`](https://github.com/learningeconomy/LearnCard/commit/3606fec4c226828e51a3df6eb780e420935ebc94) Thanks [@wthomasmiii](https://github.com/wthomasmiii)! - Addition of push notification configs for hitting an http webhook

    ## What is being done

    On the backend learn-card-network we have done the following

    1. Added 2 new endpoints to the lambda service, one for registering, and one for unregistering
    2. Added both functions to the learncard Network plugin, hitting the tRPC client
    3. Triggerable push notifications are included with functions now, initalizing a class, then using its subfunctionality.

    ## Why this was done

    Was made to include hitting webhooks, that process notification sending.

### Patch Changes

- Updated dependencies [[`3606fec`](https://github.com/learningeconomy/LearnCard/commit/3606fec4c226828e51a3df6eb780e420935ebc94)]:
    - @learncard/network-brain-client@1.1.0

## 1.2.2

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

- Updated dependencies [[`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1)]:
    - @learncard/core@8.5.3
    - @learncard/network-brain-client@1.0.4

## 1.2.1

### Patch Changes

- [#243](https://github.com/learningeconomy/LearnCard/pull/243) [`f1a8679`](https://github.com/learningeconomy/LearnCard/commit/f1a86796817fa20a0667a6b717b56d22038028c1) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Verify Prettify

- Updated dependencies [[`f1a8679`](https://github.com/learningeconomy/LearnCard/commit/f1a86796817fa20a0667a6b717b56d22038028c1)]:
    - @learncard/core@8.5.2
    - @learncard/network-brain-client@1.0.3

## 1.2.0

### Minor Changes

- [#231](https://github.com/learningeconomy/LearnCard/pull/231) [`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add includeConnectionStatus option to searchProfiles, in brain-service and LCN Plugin

### Patch Changes

- Updated dependencies []:
    - @learncard/core@8.5.1
    - @learncard/network-brain-client@1.0.2

## 1.1.0

### Minor Changes

- [#216](https://github.com/learningeconomy/LearnCard/pull/216) [`13d0393`](https://github.com/learningeconomy/LearnCard/commit/13d0393725d9d5e17b02de7a8088f46bda688d92) Thanks [@Custard7](https://github.com/Custard7)! - - Updates LCN Brain to wrap VCs in a `CertifiedBoost` VC when using `sendBoost`, and verifying that the VCs use the boostId, and verify that the sender is authorized to issue the boost + that the credential matches the boost credential.

    - Updates LCN Plugin to append boostId to a boost VC when calling `sendBoost()`
    - Adds `getBoostRecipients` function to LCN Brain + LCN Plugin so you can retrieve a list of boost recipients
    - Adds new `boost` type to `learnCard.invoke.newCredential({ type: 'boost' })` to VC Templates Plugin
    - Adds new VC Verification plugin, extending `learnCard.invoke.verifyCredential()` so it will verify a CertifiedBoost VC with a registry of trusted CertifiedBoost verifiers
    - Add tests for LCN Plugin + VerifyBoost Plugin
    - Add tests for `sendBoost` for LCN Brain
    - Add tests for `getBoostRecipients` for LCN Brain

- [#229](https://github.com/learningeconomy/LearnCard/pull/229) [`ed3c460`](https://github.com/learningeconomy/LearnCard/commit/ed3c460fadae88702c1244795ab3b7483d97bab7) Thanks [@Custard7](https://github.com/Custard7)! - - Updates LCN Brain to wrap VCs in a `CertifiedBoost` VC when using `sendBoost`, and verifying that the VCs use the boostId, and verify that the sender is authorized to issue the boost + that the credential matches the boost credential.
    - Updates LCN Plugin to append boostId to a boost VC when calling `sendBoost()`
    - Adds `getBoostRecipients` function to LCN Brain + LCN Plugin so you can retrieve a list of boost recipients
    - Adds new `boost` type to `learnCard.invoke.newCredential({ type: 'boost' })` to VC Templates Plugin
    - Adds new VC Verification plugin, extending `learnCard.invoke.verifyCredential()` so it will verify a CertifiedBoost VC with a registry of trusted CertifiedBoost verifiers
    - Add tests for LCN Plugin + VerifyBoost Plugin
    - Add tests for `sendBoost` for LCN Brain
    - Add tests for `getBoostRecipients` for LCN Brain

### Patch Changes

- Updated dependencies [[`13d0393`](https://github.com/learningeconomy/LearnCard/commit/13d0393725d9d5e17b02de7a8088f46bda688d92), [`ed3c460`](https://github.com/learningeconomy/LearnCard/commit/ed3c460fadae88702c1244795ab3b7483d97bab7)]:
    - @learncard/core@8.5.1
    - @learncard/network-brain-client@1.0.1

## 1.0.0

### Major Changes

- [#213](https://github.com/learningeconomy/LearnCard/pull/213) [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Initial Release

### Patch Changes

- Updated dependencies [[`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe)]:
    - @learncard/core@8.5.0
    - @learncard/network-brain-client@1.0.0

## 8.4.2

### Patch Changes

- [#209](https://github.com/learningeconomy/LearnCard/pull/209) [`9652a2f`](https://github.com/learningeconomy/LearnCard/commit/9652a2f59bc305ed3ef4cd7d53731608f81a54c6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix index methods wiping out everything else in IDX index

## 8.4.1

### Patch Changes

- [#205](https://github.com/learningeconomy/LearnCard/pull/205) [`d2e5817`](https://github.com/learningeconomy/LearnCard/commit/d2e581790d63a75d304c2ace8b02133ce122c7ce) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Widen read/store plane types to include VPs and VCs

## 8.4.0

### Minor Changes

- [#203](https://github.com/learningeconomy/LearnCard/pull/203) [`e78c77d`](https://github.com/learningeconomy/LearnCard/commit/e78c77dc8dfa6c69d7163ed49b551bd739de2f09) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow manual management of IDX

## 8.3.1

### Patch Changes

- [#201](https://github.com/learningeconomy/LearnCard/pull/201) [`d6ebc5b`](https://github.com/learningeconomy/LearnCard/commit/d6ebc5baa52eab591398e81267adb40b3dce74f3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix abort-controller issues with Webpack

## 8.3.0

### Minor Changes

- [#194](https://github.com/learningeconomy/LearnCard/pull/194) [`d817fde`](https://github.com/learningeconomy/LearnCard/commit/d817fdecfc98023b3907451750338561df9d577c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Multi-Plane issues:

    - Fix race condition in `get`
    - Dedupe `index.all` results by `id` rather than by object reference
    - Fix race condition in cache `get` methods

## 8.2.0

### Minor Changes

- [#191](https://github.com/learningeconomy/LearnCard/pull/191) [`ace9b60`](https://github.com/learningeconomy/LearnCard/commit/ace9b60b02932e36090e7392a1b7b6a13a9593b8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add addMany method to index plane

## 8.1.1

### Patch Changes

- [#187](https://github.com/learningeconomy/LearnCard/pull/187) [`42d02db`](https://github.com/learningeconomy/LearnCard/commit/42d02dba24129983664aceb7da5aaeb4039f8b04) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Built Types

## 8.1.0

### Minor Changes

- [#148](https://github.com/learningeconomy/LearnCard/pull/148) [`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51) Thanks [@Custard7](https://github.com/Custard7)! - - WE-2532 - Add JWE Encryption Options to Ceramic Upload.

    - Add `uploadEncrypted` as optional method for Store Control Plane
    - Implement `uploadEncrypted` Store Plane method for Ceramic Plugin

- [#148](https://github.com/learningeconomy/LearnCard/pull/148) [`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51) Thanks [@Custard7](https://github.com/Custard7)! - WE-2532 - Add JWE Encryption Options to Ceramic Upload

## 8.0.7

### Patch Changes

- [#170](https://github.com/learningeconomy/LearnCard/pull/170) [`c388fd4`](https://github.com/learningeconomy/LearnCard/commit/c388fd49f2832cadcb201779de17d45d3fe7b660) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Update READMEs to 8.0 syntax

## 8.0.6

### Patch Changes

- [#173](https://github.com/learningeconomy/LearnCard/pull/173) [`b3ae77e`](https://github.com/learningeconomy/LearnCard/commit/b3ae77ef20a10dee303a2c8318faa8bf28344215) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update context

## 8.0.5

### Patch Changes

- [#164](https://github.com/learningeconomy/LearnCard/pull/164) [`a3aafb3`](https://github.com/learningeconomy/LearnCard/commit/a3aafb39db6fccae19e999fb4fc89a588bc14555) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Sync Didkit/SSI

## 8.0.4

### Patch Changes

- [#166](https://github.com/learningeconomy/LearnCard/pull/166) [`86f3541`](https://github.com/learningeconomy/LearnCard/commit/86f35413e6006a17a596d71ea3f186f915e90f28) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow making a JFF 2 VC in VC-Templates plugin

## 8.0.3

### Patch Changes

- [#162](https://github.com/learningeconomy/LearnCard/pull/162) [`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Eject from aqu and fix tests

- Updated dependencies [[`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3)]:
    - @learncard/helpers@1.0.1

## 8.0.2

### Patch Changes

- [#153](https://github.com/learningeconomy/LearnCard/pull/153) [`7c6945c`](https://github.com/learningeconomy/LearnCard/commit/7c6945cfe4be8574c869c2515f7806123c372765) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add optional removeAll method to index plane

## 8.0.1

### Patch Changes

- [`1cafab4`](https://github.com/learningeconomy/LearnCard/commit/1cafab43a6c053914305e0a8b938748ed2a5fd31) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update Contexts

## 8.0.0

### Major Changes

- [#130](https://github.com/learningeconomy/LearnCard/pull/130) [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - BREAKING CHANGE: Control Planes Overhaul

    _Breaking Changes_

    - Universal Wallets are now returned directly by `initLearnCard`, rather than a wrapped object.
        - This means you can now call `addPlugin` directly on the return value of `initLearnCard`:

    ```ts
    const learnCard = await initLearnCard();
    const bespokeLearnCard = await learnCard.addPlugin(plugin);
    ```

    - Universal Wallets now implement _Control Planes_ as well as just methods
    - These are top-level objects with standardized functions that allow plugins/consumers access to a unified interface for common operations. When it makes sense, a specific plugin implementing a plane can also be chosen, such as choosing where to store a credential when uploading.
    - There are currently five planes, with more planned for the future:
        - Read, which implements `get`
            - `get` simply resolves a URI to a VC
        - Store, which implements `upload` and (optionally) `uploadMany`
            - `upload` stores a VC and returns a URI that can be resolved
            - `uploadMany` stores an array of VCs, returning an array of URIs that can be resolved
        - Index, which implements `get`, `add`, `update`, and `remove`
            - `get` returns a list of the holder's credential objects (currently named `IDXCredential`s)
                - These objects contain (at a minimum) an `id` and a `uri` that can be resolved to a VC
            - `add` adds a credential to the holder's list
            - `update` updates an object in the holder's list
            - `remove` removes an object from the holder's list
        - Cache, which implements `getIndex`, `setIndex`, `flushIndex`, `getVc`, `setVc`, and `flushVc`
            - `getIndex` returns the hodler's credential list as it exists in the cache
            - `setIndex` sets the holder's credential list in the cache
            - `flushIndex` emptys the holder's credential list cache
            - `getVc` returns a VC for a URI if it exists in the cache
            - `setVc` sets a VC for a URI in the cache
            - `flushVc` emptys all VCs from the cache
        - Id, which implements `did` and `keypair`
            - `did` is identical to the previous `wallet.did` method, returning a did for a given method
            - `keypair` is identical to the previous `wallet.keypair` method, returning a JWK for a given cryptographic algorithm
    - Plugins implement planes via the second generic parameter to the `Plugin` type
        - For example, a plugin implementing the Read and Store planes would be typed like this: `Plugin<'Test', 'read' | 'store'>`
    - Plugins may continue to expose methods the same way they have, instead using the third generic parameter instead of the second:
        - For example, a plugin implementing the `getSubjectDid` method would be typed like this: `Plugin<'Test', any, { getSubjectDid: (did?: string) => string }>`
    - Plugins may depend on wallets that implement planes/methods in the same way

        - For example, a wallet implementing the id plane and the `getSubjectDid` method may be typed like this: `Wallet<any, 'id', { getSubjectDid: (did?: string) => string }>`

    - The `pluginMethods` key has been renamed to `methods` when creating a plugin, and `invoke` when calling them from a wallet
    - The old `LearnCard` type has been removed
    - The `Wallet` type has been renamed to `LearnCard`
    - `generateWallet` has been renamed to `generateLearnCard`
        - This function should now be considered private. If you'd like to construct a fully custom LearnCard, please use `initLearnCard({ custom: true })` instead
    - The `did` method now has had its type loosened to just `string`
    - The `verifyCredential` method now returns a `VerificationCheck` directly, unless you explicitly ask for the prettified version via a flag
        - I.e. `wallet.verifyCredential(vc)` is now `wallet.invoke.verifyCredential(vc, {}, true)`
    - The `name` field is now _required_ for plugins, and they may optionally specify a `displayName` and `description`
    - `walletFromKey` has been renamed to `learnCardFromSeed`
    - `walletFromApiUrl` has been renamed to `learnCardFromApiUrl`
    - `emptyWallet` has been renamed to `emptyLearnCard`

    _Migration Steps_

    For the most part, you can simply rename calls and everything will just work

    - `wallet.did` is now `wallet.id.did`
    - `wallet.keypair` is now `wallet.id.keypair`
    - `wallet.newCredential` is now `wallet.invoke.newCredential`
    - `wallet.newPresentation` is now `wallet.invoke.newPresentation`
    - `wallet.verifyCredential` is now `wallet.invoke.verifyCredential`
        - As per above, if you'd like to retain the same output format, you will need to pass true as the third argument
            - I.e. `wallet.verifyCredential(vc)` is now `wallet.invoke.verifyCredential(vc, {}, true)`
    - `wallet.issueCredential` is now `wallet.invoke.issueCredential`
    - `wallet.issuePresentation` is now `wallet.invoke.issuePresentation`
    - `wallet.verifyPresentation` is now `wallet.invoke.verifyPresentation`
    - `wallet.getCredential` is _a bit_ more complex, as it was actually wrapping two operations:
        - Getting a credential with a given id
        - Resolving that credential
        - This can now be replaced with the following code:

    ```ts
    // Old
    const vc = await lc.getCredential('test');

    // New
    const record = (await lc.index.all.get()).find(record => record.id === 'test');
    const vc = await lc.read.get(record.uri);
    ```

    If this proves to be too cumbersome, we may add back in the `getCredential` method as helper in `invoke`

    - `wallet.getCredentials` has the same issue as `wallet.getCredential`, it can be replaced with the following code:

    ```ts
    const vcs = await lc.getCredentials();

    // New
    const uris = (await lc.index.all.get()).map(record => record.uri);
    const vcs = await Promise.all(uris.map(async uri => lc.read.get(uri)));
    ```

    - `wallet.getCredentialsList` is now `wallet.index.all.get`
    - `wallet.publishCredential` is now `wallet.store.Ceramic.upload`
    - `wallet.addCredential` is now `wallet.index.IDX.add`
    - `wallet.removeCredential` is now `wallet.index.IDX.remove`
    - `wallet.resolveDid` is now `wallet.invoke.resolveDid`
    - `wallet.readFromCeramic` is now `wallet.invoke.readContentFromCeramic`
    - `wallet.resolveCredential` is now `wallet.read.get`
    - `wallet.getTestVc` is now `wallet.invoke.getTestVc`
    - `wallet.getTestVp` is now `wallet.invoke.getTestVp`
    - `wallet.getEthereumAddress` is now `wallet.invoke.getEthereumAddress`
    - `wallet.getBalance` is now `wallet.invoke.getBalance`
    - `wallet.getBalanceForAddress` is now `wallet.invoke.getBalanceForAddress`
    - `wallet.transferTokens` is now `wallet.invoke.transferTokens`
    - `wallet.getCurrentNetwork` is now `wallet.invoke.getCurrentNetwork`
    - `wallet.changeNetwork` is now `wallet.invoke.changeNetwork`
    - `wallet.addInfuraProjectId` is now `wallet.invoke.addInfuraProjectId`
    - `wallet.vpFromQrCode` is now `wallet.invoke.vpFromQrCode`
    - `wallet.vpToQrCode` is now `wallet.invoke.vpToQrCode`
    - `wallet.installChapiHandler` is now `wallet.invoke.installChapiHandler`
    - `wallet.activateChapiHandler` is now `wallet.invoke.activateChapiHandler`
    - `wallet.receiveChapiEvent` is now `wallet.invoke.receiveChapiEvent`
    - `wallet.storePresentationViaChapi` is now `wallet.invoke.storePresentationViaChapi`
    - `wallet.storeCredentialViaChapiDidAuth` is now `wallet.invoke.storeCredentialViaChapiDidAuth`

    Because the `LearnCard` and `Wallet` types have changed, if you were using either, you will need to
    update your code:

    ```ts
    let test: LearnCard | undefined = undefined; // Old

    let test: LearnCardFromSeed['returnValue'] | undefined = undefined; // New
    let test: LearnCard<any> | undefined = undefined; // Also valid if you don't know which instantiation function will be used

    let test: Wallet<any, { getSubjectDid: (did?: string) => string }>; // Old

    let test: LearnCard<any, any, { getSubjectDid: (did?: string) => string }>; // New
    ```

### Patch Changes

- [#130](https://github.com/learningeconomy/LearnCard/pull/130) [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add custom instantiation target

## 7.0.3

### Patch Changes

- [#124](https://github.com/learningeconomy/LearnCard/pull/124) [`2a4f635`](https://github.com/learningeconomy/LearnCard/commit/2a4f63521b2ce68961868359873064a25394dd99) Thanks [@smurflo2](https://github.com/smurflo2)! - Add getGasPrice method

## 7.0.2

### Patch Changes

- [#121](https://github.com/learningeconomy/LearnCard/pull/121) [`00b119a`](https://github.com/learningeconomy/LearnCard/commit/00b119a56769bcdc921502a5ad0591d07ad667e8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Default to Ed25519Signature2020 instead of Ed25519Signature2018 when issuing

## 7.0.1

### Patch Changes

- [`e8f1ba3`](https://github.com/learningeconomy/LearnCard/commit/e8f1ba3594bc749caf18959962da4b85c97db4a6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix VC Validation

## 7.0.0

### Major Changes

- [#113](https://github.com/learningeconomy/LearnCard/pull/113) [`25349fe`](https://github.com/learningeconomy/LearnCard/commit/25349fe064c751a004092bcab24e1674fadfd5fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - BREAKING CHANGE: IDX Schemas are now different, leveraging URIs rather than just StreamIDs. Old Schemas will be silently migrated, so this _should_ be pretty painless, but be advised of this change!

## 6.4.0

### Minor Changes

- [#111](https://github.com/learningeconomy/LearnCard/pull/111) [`27e4ecd`](https://github.com/learningeconomy/LearnCard/commit/27e4ecd6641cf16b97d198434250f55135d09e97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Use/expose generic parameter of IDXCredential type in LC methods

## 6.3.1

### Patch Changes

- [#104](https://github.com/learningeconomy/LearnCard/pull/104) [`e085abd`](https://github.com/learningeconomy/LearnCard/commit/e085abd72d3b4c085cdfc5c623864b40e35cf302) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix weird TS bug

## 6.3.0

### Minor Changes

- [#100](https://github.com/learningeconomy/LearnCard/pull/100) [`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add VC API Plugin/Instantiation target

## 6.2.0

### Minor Changes

- [#85](https://github.com/learningeconomy/LearnCard/pull/85) [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add DependentMethods generic param to Plugin type

* [#85](https://github.com/learningeconomy/LearnCard/pull/85) [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update logic for determing a Wallet's PluginMethods to fix plugins not overwriting methods correctly

- [#85](https://github.com/learningeconomy/LearnCard/pull/85) [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Create CHAPI Plugin

### Patch Changes

- [#85](https://github.com/learningeconomy/LearnCard/pull/85) [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Create @learncard/helpers package

- Updated dependencies [[`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342)]:
    - @learncard/helpers@1.0.0

## 6.1.0

### Minor Changes

- [#79](https://github.com/learningeconomy/LearnCard/pull/79) [`c1befdc`](https://github.com/learningeconomy/LearnCard/commit/c1befdc8a30d3cc111d938c530493b1a5b87aa00) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - New Plugin: VC Templates

    - Allows creating new credentials/presentations easily based on pre-defined templates

    New methods: newCredential and newPresentation

    - `wallet.newCredential()` is identical to `wallet.getTestVc()`
    - `wallet.newCredential({ type: 'achievement' })` will provide you with a _different_ credential, and
      its fields are overwriteable via arguments passed to that function.
      E.g. `wallet.newCredential({ type: 'achievement', name: 'Nice!' })`

## 6.0.0

### Major Changes

- [#82](https://github.com/learningeconomy/LearnCard/pull/82) [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop re-exporting @learncard/types in @learncard/core

### Patch Changes

- [#82](https://github.com/learningeconomy/LearnCard/pull/82) [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update ReadMe

* [#82](https://github.com/learningeconomy/LearnCard/pull/82) [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update exposed methods for better docs

## 5.1.1

### Patch Changes

- [#40](https://github.com/learningeconomy/LearnCard/pull/40) [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix doc comment for issuePresentation

* [#58](https://github.com/learningeconomy/LearnCard/pull/58) [`074989f`](https://github.com/learningeconomy/LearnCard/commit/074989f2eb4b7d8cb9b2d6a62451cdcf047d72d5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Widen IDXCredential type and validate it with zod

- [#81](https://github.com/learningeconomy/LearnCard/pull/81) [`120744b`](https://github.com/learningeconomy/LearnCard/commit/120744bc4cf9d03254049fcf37707763b10ddeab) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add resolveDid method

* [#40](https://github.com/learningeconomy/LearnCard/pull/40) [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Don't overwrite global crypto object if it already exists

- [#40](https://github.com/learningeconomy/LearnCard/pull/40) [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Move IDXCredential and StorageType types to @learncard/types

## 5.1.0

### Minor Changes

- [#62](https://github.com/WeLibraryOS/LearnCard/pull/62) [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208) Thanks [@Custard7](https://github.com/Custard7)! - Add VPQR Plugin

### Patch Changes

- [#62](https://github.com/WeLibraryOS/LearnCard/pull/62) [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208) Thanks [@Custard7](https://github.com/Custard7)! - Add VPQR Plugin

* [#62](https://github.com/WeLibraryOS/LearnCard/pull/62) [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208) Thanks [@Custard7](https://github.com/Custard7)! - Expose contextLoader in didkit plugin

## 5.0.0

### Major Changes

- [#59](https://github.com/WeLibraryOS/LearnCard/pull/59) [`5c5f28b`](https://github.com/WeLibraryOS/LearnCard/commit/5c5f28b1db1a9527e56946522ea94d444a7f1eed) Thanks [@smurflo2](https://github.com/smurflo2)! - Significant functionality upgrade for Ethereum plugin.

    Can now generically check balance of and transfer ERC20 tokens.

    Public/private key is now generated from wallet seed material.
    BREAKING CHANGE: The ethereumAddress parameter has been removed from the ethereumConfig object passed into walletFromKey. That parameter should be removed from calling code. If you need to check the balance for a particular public address, the 'getBalanceForAddress' method can be used.

### Patch Changes

- [#63](https://github.com/WeLibraryOS/LearnCard/pull/63) [`fab5557`](https://github.com/WeLibraryOS/LearnCard/commit/fab55579a1e75b438425ea019a1ac63ecb5634fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Expose contextLoader in didkit plugin

## 4.1.0

### Minor Changes

- [#60](https://github.com/WeLibraryOS/LearnCard/pull/60) [`100899e`](https://github.com/WeLibraryOS/LearnCard/commit/100899e32db4385758dc1b3559da7b64f705d305) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `initLearnCard` instantiation function

    While not strictly a breaking change (`walletFromKey` and `emptyWallet` are still exported and useable
    directly!), we now heavily advise changing instantiation methods to use `initLearnCard` instead of
    `walletFromKey` or `emptyWallet` directly!

    ```ts
    // old way
    const wallet = await walletFromKey('a');
    const emptyWallet = await emptyWallet();

    // new way
    const wallet = await initLearnCard({ seed: 'a' });
    const emptyWallet = await initLearnCard();
    ```

## 4.0.0

### Major Changes

- [#53](https://github.com/WeLibraryOS/LearnCard/pull/53) [`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCardWallet -> LearnCard generic type

    To better accomadate different methods of instantiation, the `LearnCardWallet` type has been made
    generic. Additionally, we have renamed it to just `LearnCard`. `LearnCard` now takes in two (optional)
    generic parameters: the names of the method it exposes (allowing a slimmer `LearnCard` object to be
    made that does not expose all functionality), and the wallet type of `_wallet`.

    Migration Steps:

    - Change any existing reference to `LearnCardWallet` to `LearnCard`

### Patch Changes

- [#53](https://github.com/WeLibraryOS/LearnCard/pull/53) [`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `emptyWallet` function

    This function allows consumers to instantiate an empty wallet that can only be used for verifying
    credentials and presentations. This can be very useful if you need to quickly verify a credential,
    but don't want to provide dummy key material and waste time building an object with functionality
    you won't be using!

## 3.0.0

### Major Changes

- [#46](https://github.com/WeLibraryOS/LearnCard/pull/46) [`60e0f5b`](https://github.com/WeLibraryOS/LearnCard/commit/60e0f5b6ddaeb124959e87ac61189b2638c0b32b) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - wallet.issuePresentation now accepts an unsigned VP, and _not_ a VC! To get a test VP, use the newly exposed getTestVp method

## 2.1.0

### Minor Changes

- [#42](https://github.com/WeLibraryOS/LearnCard/pull/42) [`4c6c11f`](https://github.com/WeLibraryOS/LearnCard/commit/4c6c11f30b81b103017883d7f57bd89e2f7d623e) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Expose removeCredential and getCredentialsList methods

### Patch Changes

- [`7c09ebf`](https://github.com/WeLibraryOS/LearnCard/commit/7c09ebf0106ec207ac1aa2d7bcf1437d275328d7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix build issues

## 2.0.1

### Patch Changes

- [#41](https://github.com/WeLibraryOS/LearnCard/pull/41) [`7adc30e`](https://github.com/WeLibraryOS/LearnCard/commit/7adc30eba700da4c6886a086d48c40b9820dc05a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Overwrite credentials when adding with the same title

* [#43](https://github.com/WeLibraryOS/LearnCard/pull/43) [`b07187c`](https://github.com/WeLibraryOS/LearnCard/commit/b07187c4384152ec7f4c5be35a8f2b31a3aff079) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix ethers failing on node 18

## 2.0.0

### Major Changes

- [#33](https://github.com/WeLibraryOS/LearnCard/pull/33) [`a131966`](https://github.com/WeLibraryOS/LearnCard/commit/a13196655378bcb51c35aaad2165b9bccac0526c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - TS Refactor UnlockedWallet -> Wallet

## 1.5.1

### Patch Changes

- [#35](https://github.com/WeLibraryOS/LearnCard/pull/35) [`4028716`](https://github.com/WeLibraryOS/LearnCard/commit/40287160de54d06f7baff000dee6f59f08f8623a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix cross-fetch error

## 1.5.0

### Minor Changes

- [#19](https://github.com/WeLibraryOS/LearnCard/pull/19) [`de4e724`](https://github.com/WeLibraryOS/LearnCard/commit/de4e7244961f0ef91b91e6cbf32a43f29ff58b96) Thanks [@smurflo2](https://github.com/smurflo2)! - Ethereum plugin! (hello world / base scaffolding)

## 1.4.0

### Minor Changes

- [#26](https://github.com/WeLibraryOS/LearnCard/pull/26) [`e72b559`](https://github.com/WeLibraryOS/LearnCard/commit/e72b55994495e4bc6156b08abdd166c77fae67b7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add secp256k1 keypair support and related did methods

## 1.3.1

### Patch Changes

- [#27](https://github.com/WeLibraryOS/LearnCard/pull/27) [`da81189`](https://github.com/WeLibraryOS/LearnCard/commit/da811895ae672f4287fbcd2026bf1aac5a6447e1) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Test

## 1.3.0

### Minor Changes

- Add more did methods

### Patch Changes

- Add tests

* Plugin-ify Didkit

## 1.2.0

### Minor Changes

- Move didkit into its own plugin

## 1.1.5

### Patch Changes

- Release @learncard/cli

## 1.1.4

### Patch Changes

- Fix type exports

## 1.1.3

### Patch Changes

- Fix botched release

## 1.1.2

### Patch Changes

- Upgrade @learncard/types to use zod and implement types for VCs/OBv3

## 1.1.1

### Patch Changes

- Better verification messages

## 1.1.0

### Minor Changes

- Remove pluginConstants and force instantiation with key

## 1.0.2

### Patch Changes

- Remove unused IDX package

## 1.0.1

### Patch Changes

- Update ReadMe

## 1.0.0

### Major Changes

- Rename to @learncard/core

## 0.3.5

### Patch Changes

- Add minimum time for verification loader animation
- Updated dependencies
    - learn-card-types@1.2.1

## 0.3.4

### Patch Changes

- Change message to just Valid

## 0.3.3

### Patch Changes

- Updated dependencies
    - learn-card-types@1.2.0

## 0.3.2

### Patch Changes

- Better proof message

## 0.3.1

### Patch Changes

- 0a650d4: Move VC types to learn-card-types
- Updated dependencies [0a650d4]
    - learn-card-types@1.1.0

## 0.3.0

### Minor Changes

- Better verification data

## 0.2.1

### Patch Changes

- Don't attach didkit to window object
- b16655b: Add Expiration Verification Plugin

## 0.2.0

### Minor Changes

- Remove didkit from initial bundle, default to filestack, expose ability to host it yourself

## 0.1.1

### Patch Changes

- Update ReadMe

## 0.1.0

### Minor Changes

- Initial Release
