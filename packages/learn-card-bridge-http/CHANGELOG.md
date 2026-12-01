# @learncard/create-http-bridge

## 2.0.1

### Patch Changes

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/init@3.0.1

## 2.0.0

### Major Changes

- [#2045](https://github.com/learningeconomy/LearnCard/pull/2045) [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586) Thanks [@goblincore](https://github.com/goblincore)! - Stop installing the backend services and React Native tooling with the SDK.

    - `@learncard/network-brain-client` and `@learncard/learn-cloud-client` no longer depend on `@learncard/network-brain-service` / `@learncard/learn-cloud-service`. Workspace development continues to resolve their source without a build. Release manifest preparation removes that source-only development condition, so published entry points use built JavaScript and bundled declarations under both default and development conditions. The brain client bundles its helper runtime dependencies in ESM and CommonJS. The declarations contain the router types they need, so consumers type-check without the server packages. `@learncard/learn-cloud-client` also exports `Filter`, which `@learncard/learn-cloud-plugin` now imports from there.
    - `@learncard/core`, `@learncard/crypto-plugin` and `@learncard/lca-api-plugin` no longer depend on `isomorphic-webcrypto`, which pulled in Expo and React Native through its optional dependencies. They use the platform's `globalThis.crypto` (Node.js 20+, every current browser). **Breaking for environments without WebCrypto** (React Native, Node.js 18 and older): they must now load a WebCrypto polyfill before initializing LearnCard; `learnCard.invoke.crypto()` throws a clear error if it is missing.
    - `@learncard/types` declares the `zod-openapi` type augmentation imported by its published development sources, so client types also resolve with the development condition enabled.
    - The service packages publish only `dist`, `README.md` and `CHANGELOG.md`.

    The WebCrypto requirement is a major release for `core`, `crypto-plugin`, and the public entry points that initialize LearnCard: `init`, `lca-api-plugin`, `react`, `holder-continuity`, and `create-http-bridge`. Changesets otherwise propagates internal dependency updates as patches; explicit majors prevent existing compatible ranges from silently losing the polyfill. The CLI already requires Node.js 20+. Plugins that call WebCrypto directly, including `sd-jwt-vc`, `openid4vc`, `linked-claims`, and `learn-cloud`, also require the platform API or a consumer-provided polyfill before use; loading core no longer supplies it. Only callers of `learnCard.invoke.crypto()` receive the explicit missing-WebCrypto error; direct callers can fail with a native error. Packages that only reference core/plugin types do not acquire a new runtime requirement.

### Patch Changes

- [#2087](https://github.com/learningeconomy/LearnCard/pull/2087) [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401) Thanks [@e2e-test-playwright-runner](https://github.com/apps/e2e-test-playwright-runner)! - [Auto] Update DIDKit WASM

- [#2068](https://github.com/learningeconomy/LearnCard/pull/2068) [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9) Thanks [@e2e-test-playwright-runner](https://github.com/apps/e2e-test-playwright-runner)! - Update DIDKit WASM from didkit 9dc227081584 and ssi 6d71e5f46e59, including the HTTP bridge artifact and integrity pin.

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586)]:
    - @learncard/types@6.2.0
    - @learncard/init@3.0.0

## 1.1.269

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1
    - @learncard/init@2.5.12

## 1.1.268

### Patch Changes

- Updated dependencies [[`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/types@6.1.0
    - @learncard/init@2.5.11

## 1.1.267

### Patch Changes

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/types@6.0.0
    - @learncard/init@2.5.10

## 1.1.266

### Patch Changes

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/types@5.24.2
    - @learncard/init@2.5.9

## 1.1.265

### Patch Changes

- Updated dependencies [[`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/types@5.24.1
    - @learncard/init@2.5.8

## 1.1.264

### Patch Changes

- [#1836](https://github.com/learningeconomy/LearnCard/pull/1836) [`4ec92c41442b56341c1205e6ddd6ae784aecc990`](https://github.com/learningeconomy/LearnCard/commit/4ec92c41442b56341c1205e6ddd6ae784aecc990) Thanks [@Custard7](https://github.com/Custard7)! - chore: update DIDKit WASM after DIDKit #19

- Updated dependencies []:
    - @learncard/init@2.5.7

## 1.1.263

### Patch Changes

- [#1734](https://github.com/learningeconomy/LearnCard/pull/1734) [`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198) Thanks [@github-actions](https://github.com/apps/github-actions)! - Update DIDKit WASM from didkit 671537f36948 and ssi 6d71e5f46e59, including the HTTP bridge artifact and integrity pin.

- [#1827](https://github.com/learningeconomy/LearnCard/pull/1827) [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7) Thanks [@leif-squeak](https://github.com/apps/leif-squeak)! - Upgrade the pinned `zod` dependency to 4.6.6 to pick up the upstream security fix.

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762)]:
    - @learncard/types@5.24.0
    - @learncard/init@2.5.6

## 1.1.262

### Patch Changes

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2
    - @learncard/init@2.5.5

## 1.1.261

### Patch Changes

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1
    - @learncard/init@2.5.4

## 1.1.260

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.5.3

## 1.1.259

### Patch Changes

- [#1678](https://github.com/learningeconomy/LearnCard/pull/1678) [`cdd67a28de3ebbd11176711847a3eb0f14bd678d`](https://github.com/learningeconomy/LearnCard/commit/cdd67a28de3ebbd11176711847a3eb0f14bd678d) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade `simple-git` to 4.0.2 to resolve GHSA-x6jw-m9v5-85vh (CVE-2026-102828), where the unsafe-operation guard did not block git trailer command configuration. The scaffold clone behaves the same; the CLI now uses the named `simpleGit` export because v4 removed the default export.

- [#1645](https://github.com/learningeconomy/LearnCard/pull/1645) [`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d) Thanks [@github-actions](https://github.com/apps/github-actions)! - Update DIDKit WASM from didkit 543de99bb356 and ssi 6d71e5f46e59, including the HTTP bridge artifact and integrity pin.

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012)]:
    - @learncard/types@5.23.0
    - @learncard/init@2.5.2

## 1.1.258

### Patch Changes

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f)]:
    - @learncard/types@5.22.0
    - @learncard/init@2.5.1

## 1.1.257

### Patch Changes

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0
    - @learncard/init@2.5.0

## 1.1.256

### Patch Changes

- [#1541](https://github.com/learningeconomy/LearnCard/pull/1541) [`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Support final-spec P-256 `ecdsa-rdfc-2019` verification in the rebuilt DIDKit engines and public proof options. Require authentication-purpose DIDAuth proofs in both VCALM exchange verification branches. Preserve existing EdDSA behavior and outgoing Ed25519 wallet suite negotiation; this does not add key-aware P-256 wallet production.

    External VCALM responders must sign DIDAuth presentations with `proofPurpose: 'authentication'`, echo the requested `challenge` and `domain`, and use a verification method authorized for authentication by the holder's DID document. Presentations signed with `assertionMethod` (including the previous `issuePresentation` default) are now rejected by claim-link and inbox-claim exchanges. First-party LearnCard and ScoutPass responders already use authentication proofs.

    Allow `created` to be omitted only on final `ecdsa-rdfc-2019` DataIntegrityProofs in shared VC/VP schemas, while preserving the timestamp requirement for other proof suites.

    Inbox claims retain a holder-encrypted recovery copy and therefore also require a supported X25519 key-agreement method. A `did:web` holder can use P-256 for authentication and a separate X25519 key for delivery. Signing-only P-256 `did:key` holders remain supported by generic claim links, but cannot claim inbox deliveries. Failed delivery encryption now returns an error without consuming the pending credential or exchange challenge.

- [#1576](https://github.com/learningeconomy/LearnCard/pull/1576) [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb) Thanks [@github-actions](https://github.com/apps/github-actions)! - Update DIDKit WASM from didkit b809306e54cf and ssi 6d71e5f46e59, including the HTTP bridge artifact and integrity pin.

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb)]:
    - @learncard/types@5.20.0
    - @learncard/init@2.4.16

## 1.1.255

### Patch Changes

- Updated dependencies [[`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/types@5.19.0
    - @learncard/init@2.4.15

## 1.1.254

### Patch Changes

- [#1540](https://github.com/learningeconomy/LearnCard/pull/1540) [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Rebuild DIDKit consumers from the LC-2160 Rust dependency remediation, removing vulnerable legacy dependency branches. Preserve seeded Ed25519 identities and JWE interoperability. Preserve DIDKit's independent workspace lock during WASM builds, and validate native prebuilds for SSI/DIDKit pin changes.

    RSA Marvin (RUSTSEC-2023-0071) remains unresolved in rsa 0.9.10. Deployment requires separate authorized risk approval. Hosted WASM publication and its immutable default URL must be updated before this release ships.

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

- Updated dependencies []:
    - @learncard/init@2.4.14

## 1.1.253

### Patch Changes

- [#1560](https://github.com/learningeconomy/LearnCard/pull/1560) [`ee6a8ec1693fbfc08818f6d71456734318aaafcc`](https://github.com/learningeconomy/LearnCard/commit/ee6a8ec1693fbfc08818f6d71456734318aaafcc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Synchronize the bundled DIDKit WASM with the current plugin artifact and restore checksum-verified bridge builds. Intentional WASM updates now refresh the integrity pin and bridge copy together; ordinary builds continue to reject unexpected artifact changes.

## 1.1.252

### Patch Changes

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a)]:
    - @learncard/types@5.18.3
    - @learncard/init@2.4.13

## 1.1.251

### Patch Changes

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2
    - @learncard/init@2.4.12

## 1.1.250

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.4.11

## 1.1.249

### Patch Changes

- [#1444](https://github.com/learningeconomy/LearnCard/pull/1444) [`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-1958] Fix W3C EdDSA Data Integrity interoperability and ship rebuilt native and WASM DIDKit artifacts.

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4)]:
    - @learncard/types@5.18.1
    - @learncard/init@2.4.10

## 1.1.248

### Patch Changes

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158)]:
    - @learncard/types@5.18.0
    - @learncard/init@2.4.9

## 1.1.247

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.4.8

## 1.1.246

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.4.7

## 1.1.245

### Patch Changes

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba)]:
    - @learncard/types@5.17.6
    - @learncard/init@2.4.6

## 1.1.244

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/init@2.4.5

## 1.1.243

### Patch Changes

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/init@2.4.4
    - @learncard/types@5.17.5

## 1.1.242

### Patch Changes

- Updated dependencies [[`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/types@5.17.4
    - @learncard/init@2.4.3

## 1.1.241

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3
    - @learncard/init@2.4.2

## 1.1.240

### Patch Changes

- Updated dependencies [[`ee40d1ed82a153c30425c2c2e836c56da781b1c6`](https://github.com/learningeconomy/LearnCard/commit/ee40d1ed82a153c30425c2c2e836c56da781b1c6), [`49c3f178b72adc423f10d5362af4d74dbe04f521`](https://github.com/learningeconomy/LearnCard/commit/49c3f178b72adc423f10d5362af4d74dbe04f521)]:
    - @learncard/init@2.4.1

## 1.1.239

### Patch Changes

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083)]:
    - @learncard/types@5.17.2
    - @learncard/init@2.4.0

## 1.1.238

### Patch Changes

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2), [`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/init@2.3.21
    - @learncard/types@5.17.1

## 1.1.237

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3)]:
    - @learncard/types@5.17.0
    - @learncard/init@2.3.20

## 1.1.236

### Patch Changes

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0
    - @learncard/init@2.3.19

## 1.1.235

### Patch Changes

- Updated dependencies [[`b7ac1ec2432501b112748f5285fd83a2de1de344`](https://github.com/learningeconomy/LearnCard/commit/b7ac1ec2432501b112748f5285fd83a2de1de344), [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/init@2.3.18
    - @learncard/types@5.15.0

## 1.1.234

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.3.16

## 1.1.233

### Patch Changes

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0
    - @learncard/init@2.3.15

## 1.1.232

### Patch Changes

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6
    - @learncard/init@2.3.14

## 1.1.231

### Patch Changes

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5
    - @learncard/init@2.3.13

## 1.1.230

### Patch Changes

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4
    - @learncard/init@2.3.12

## 1.1.229

### Patch Changes

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3
    - @learncard/init@2.3.11

## 1.1.228

### Patch Changes

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2
    - @learncard/init@2.3.10

## 1.1.227

### Patch Changes

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1
    - @learncard/init@2.3.9

## 1.1.226

### Patch Changes

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/init@2.3.8
    - @learncard/types@5.13.0

## 1.1.225

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/types@5.12.3
    - @learncard/init@2.3.7

## 1.1.224

### Patch Changes

- Updated dependencies [[`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6), [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5)]:
    - @learncard/types@5.12.2
    - @learncard/init@2.3.6

## 1.1.223

### Patch Changes

- Updated dependencies [[`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228)]:
    - @learncard/types@5.12.1
    - @learncard/init@2.3.5

## 1.1.222

### Patch Changes

- Updated dependencies [[`f05491d71c2499f80ad20d75fccb60fc15eedb91`](https://github.com/learningeconomy/LearnCard/commit/f05491d71c2499f80ad20d75fccb60fc15eedb91)]:
    - @learncard/init@2.3.4

## 1.1.221

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.3.3

## 1.1.220

### Patch Changes

- Updated dependencies [[`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da)]:
    - @learncard/types@5.12.0
    - @learncard/init@2.3.2

## 1.1.219

### Patch Changes

- Updated dependencies [[`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9)]:
    - @learncard/types@5.11.4
    - @learncard/init@2.3.1

## 1.1.218

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/init@2.3.0

## 1.1.217

### Patch Changes

- Updated dependencies [[`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025)]:
    - @learncard/types@5.11.3
    - @learncard/init@2.2.6

## 1.1.216

### Patch Changes

- Updated dependencies [[`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f)]:
    - @learncard/types@5.11.2
    - @learncard/init@2.2.5

## 1.1.215

### Patch Changes

- Updated dependencies [[`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d)]:
    - @learncard/types@5.11.1
    - @learncard/init@2.2.4

## 1.1.214

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.2.3

## 1.1.213

### Patch Changes

- Updated dependencies [[`3727c732ad54b4a8ccb89c6354291799e953c8ab`](https://github.com/learningeconomy/LearnCard/commit/3727c732ad54b4a8ccb89c6354291799e953c8ab), [`bb6749d4cd123ca1fcee8d6f657861ae77a614a2`](https://github.com/learningeconomy/LearnCard/commit/bb6749d4cd123ca1fcee8d6f657861ae77a614a2)]:
    - @learncard/types@5.11.0
    - @learncard/init@2.2.2

## 1.1.212

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.2.1

## 1.1.211

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9), [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/types@5.10.0
    - @learncard/init@2.2.0

## 1.1.210

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.16

## 1.1.209

### Patch Changes

- Updated dependencies [[`cb518c2f15b8257eb07fa2c606f52dd3304bc9ea`](https://github.com/learningeconomy/LearnCard/commit/cb518c2f15b8257eb07fa2c606f52dd3304bc9ea)]:
    - @learncard/types@5.9.2
    - @learncard/init@2.1.15

## 1.1.208

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.14

## 1.1.207

### Patch Changes

- Updated dependencies [[`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2)]:
    - @learncard/types@5.9.1
    - @learncard/init@2.1.13

## 1.1.206

### Patch Changes

- Updated dependencies [[`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357)]:
    - @learncard/types@5.9.0
    - @learncard/init@2.1.12

## 1.1.205

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.11

## 1.1.204

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.10

## 1.1.203

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.9

## 1.1.202

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.8

## 1.1.201

### Patch Changes

- Updated dependencies [[`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959)]:
    - @learncard/types@5.8.11
    - @learncard/init@2.1.7

## 1.1.200

### Patch Changes

- Updated dependencies [[`9d8e71a4e4ca97c004d0d639fcc2869bc008b67e`](https://github.com/learningeconomy/LearnCard/commit/9d8e71a4e4ca97c004d0d639fcc2869bc008b67e)]:
    - @learncard/types@5.8.9
    - @learncard/init@2.1.6

## 1.1.199

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.5

## 1.1.198

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.4

## 1.1.197

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.3

## 1.1.196

### Patch Changes

- Updated dependencies [[`8c3f9ad3846c57b0442b5a09c74ee63323e47c34`](https://github.com/learningeconomy/LearnCard/commit/8c3f9ad3846c57b0442b5a09c74ee63323e47c34)]:
    - @learncard/types@5.8.7
    - @learncard/init@2.1.2

## 1.1.195

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.1.1

## 1.1.194

### Patch Changes

- Updated dependencies [[`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298)]:
    - @learncard/init@2.1.0

## 1.1.193

### Patch Changes

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3), [`beb9c54789a2f48b06e1f82082e1dd51eab6b51d`](https://github.com/learningeconomy/LearnCard/commit/beb9c54789a2f48b06e1f82082e1dd51eab6b51d)]:
    - @learncard/types@5.8.6
    - @learncard/init@2.0.47

## 1.1.192

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.46

## 1.1.191

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.45

## 1.1.190

### Patch Changes

- Updated dependencies [[`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c)]:
    - @learncard/types@5.8.5
    - @learncard/init@2.0.44

## 1.1.189

### Patch Changes

- Updated dependencies [[`3707252bea0526aed3c17f0501ec3275e162f6bb`](https://github.com/learningeconomy/LearnCard/commit/3707252bea0526aed3c17f0501ec3275e162f6bb)]:
    - @learncard/types@5.8.4
    - @learncard/init@2.0.43

## 1.1.188

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.42

## 1.1.187

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.41

## 1.1.186

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.40

## 1.1.185

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.39

## 1.1.184

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.38

## 1.1.183

### Patch Changes

- Updated dependencies [[`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef)]:
    - @learncard/types@5.8.3
    - @learncard/init@2.0.37

## 1.1.182

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/init@2.0.36
    - @learncard/types@5.8.2

## 1.1.181

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.35

## 1.1.180

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.34

## 1.1.179

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.33

## 1.1.178

### Patch Changes

- Updated dependencies [[`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8)]:
    - @learncard/types@5.8.1
    - @learncard/init@2.0.32

## 1.1.177

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.31

## 1.1.176

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.30

## 1.1.175

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.29

## 1.1.174

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.28

## 1.1.173

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.27

## 1.1.172

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.26

## 1.1.171

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.25

## 1.1.170

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.24

## 1.1.169

### Patch Changes

- Updated dependencies [[`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180)]:
    - @learncard/types@5.8.0
    - @learncard/init@2.0.23

## 1.1.168

### Patch Changes

- Updated dependencies [[`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c)]:
    - @learncard/types@5.7.1
    - @learncard/init@2.0.22

## 1.1.167

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.21

## 1.1.166

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.20

## 1.1.165

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.19

## 1.1.164

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.18

## 1.1.163

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/types@5.7.0
    - @learncard/init@2.0.17

## 1.1.162

### Patch Changes

- Updated dependencies [[`aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3`](https://github.com/learningeconomy/LearnCard/commit/aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3)]:
    - @learncard/init@2.0.16

## 1.1.161

### Patch Changes

- Updated dependencies [[`8957eda698be3222588d0b56834d7ef5622057fb`](https://github.com/learningeconomy/LearnCard/commit/8957eda698be3222588d0b56834d7ef5622057fb)]:
    - @learncard/init@2.0.15

## 1.1.160

### Patch Changes

- Updated dependencies [[`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a)]:
    - @learncard/types@5.6.14
    - @learncard/init@2.0.14

## 1.1.159

### Patch Changes

- Updated dependencies [[`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4)]:
    - @learncard/types@5.6.13
    - @learncard/init@2.0.13

## 1.1.158

### Patch Changes

- Updated dependencies [[`ef22869f9e9b99200e46cbd82dfc4c41558afcd1`](https://github.com/learningeconomy/LearnCard/commit/ef22869f9e9b99200e46cbd82dfc4c41558afcd1)]:
    - @learncard/types@5.6.12
    - @learncard/init@2.0.12

## 1.1.157

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.11

## 1.1.156

### Patch Changes

- Updated dependencies [[`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef)]:
    - @learncard/types@5.6.11
    - @learncard/init@2.0.10

## 1.1.155

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.9

## 1.1.154

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.8

## 1.1.153

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.7

## 1.1.152

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.6

## 1.1.151

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.5

## 1.1.150

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/init@2.0.4
    - @learncard/types@5.6.10

## 1.1.149

### Patch Changes

- Updated dependencies []:
    - @learncard/init@2.0.3

## 1.1.148

### Patch Changes

- Updated dependencies [[`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9)]:
    - @learncard/types@5.6.9
    - @learncard/init@2.0.2

## 1.1.147

### Patch Changes

- Updated dependencies [[`66b77d32cb7219ff50959762368bbbf549f8468b`](https://github.com/learningeconomy/LearnCard/commit/66b77d32cb7219ff50959762368bbbf549f8468b)]:
    - @learncard/types@5.6.8
    - @learncard/init@2.0.1

## 1.1.146

### Patch Changes

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/init@2.0.0

## 1.1.145

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.40

## 1.1.144

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.39

## 1.1.143

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.38

## 1.1.142

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.37

## 1.1.141

### Patch Changes

- Updated dependencies [[`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897)]:
    - @learncard/types@5.6.7
    - @learncard/init@1.3.36

## 1.1.140

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.35

## 1.1.139

### Patch Changes

- Updated dependencies [[`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360)]:
    - @learncard/types@5.6.6
    - @learncard/init@1.3.34

## 1.1.138

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.33

## 1.1.137

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.32

## 1.1.136

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.31

## 1.1.135

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.30

## 1.1.134

### Patch Changes

- Updated dependencies [[`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d)]:
    - @learncard/types@5.6.5
    - @learncard/init@1.3.29

## 1.1.133

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.28

## 1.1.132

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.27

## 1.1.131

### Patch Changes

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/init@1.3.26
    - @learncard/types@5.6.4

## 1.1.130

### Patch Changes

- Updated dependencies [[`86bdf08214003e1db051f5a0e93c3a57e282db62`](https://github.com/learningeconomy/LearnCard/commit/86bdf08214003e1db051f5a0e93c3a57e282db62)]:
    - @learncard/types@5.6.3
    - @learncard/init@1.3.25

## 1.1.129

### Patch Changes

- Updated dependencies [[`7d4e9dc7683bb8fa75fb6e239f59e620d3237846`](https://github.com/learningeconomy/LearnCard/commit/7d4e9dc7683bb8fa75fb6e239f59e620d3237846)]:
    - @learncard/types@5.6.2
    - @learncard/init@1.3.24

## 1.1.128

### Patch Changes

- Updated dependencies [[`ebb2d3e69d14d97dc2691a45d0820bbf4a46be71`](https://github.com/learningeconomy/LearnCard/commit/ebb2d3e69d14d97dc2691a45d0820bbf4a46be71)]:
    - @learncard/types@5.6.1
    - @learncard/init@1.3.23

## 1.1.127

### Patch Changes

- Updated dependencies [[`24706505149561d7de8cf76250607f4ca7459858`](https://github.com/learningeconomy/LearnCard/commit/24706505149561d7de8cf76250607f4ca7459858)]:
    - @learncard/init@1.3.22

## 1.1.126

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.21

## 1.1.125

### Patch Changes

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/types@5.6.0
    - @learncard/init@1.3.20

## 1.1.124

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.19

## 1.1.123

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.18

## 1.1.122

### Patch Changes

- Updated dependencies [[`20d4585c3a2bc8c5eb4b0a628eb215be829000fa`](https://github.com/learningeconomy/LearnCard/commit/20d4585c3a2bc8c5eb4b0a628eb215be829000fa)]:
    - @learncard/types@5.5.9
    - @learncard/init@1.3.17

## 1.1.121

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.16

## 1.1.120

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.15

## 1.1.119

### Patch Changes

- Updated dependencies [[`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a)]:
    - @learncard/types@5.5.8
    - @learncard/init@1.3.14

## 1.1.118

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.13

## 1.1.117

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.12

## 1.1.116

### Patch Changes

- Updated dependencies [[`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d), [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d)]:
    - @learncard/types@5.5.7
    - @learncard/init@1.3.11

## 1.1.115

### Patch Changes

- Updated dependencies [[`0b0a2c630d66f422f02f385fba8328767621e8bf`](https://github.com/learningeconomy/LearnCard/commit/0b0a2c630d66f422f02f385fba8328767621e8bf)]:
    - @learncard/types@5.5.6
    - @learncard/init@1.3.10

## 1.1.114

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.9

## 1.1.113

### Patch Changes

- Updated dependencies [[`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2)]:
    - @learncard/types@5.5.5
    - @learncard/init@1.3.8

## 1.1.112

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.7

## 1.1.111

### Patch Changes

- Updated dependencies [[`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f)]:
    - @learncard/types@5.5.4
    - @learncard/init@1.3.6

## 1.1.110

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.5

## 1.1.109

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.4

## 1.1.108

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.3

## 1.1.107

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.2

## 1.1.106

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.3.1

## 1.1.105

### Patch Changes

- Updated dependencies [[`46390f8ee3b3c1ca81bef687c8054bed8d9912d2`](https://github.com/learningeconomy/LearnCard/commit/46390f8ee3b3c1ca81bef687c8054bed8d9912d2)]:
    - @learncard/init@1.3.0

## 1.1.104

### Patch Changes

- Updated dependencies [[`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40)]:
    - @learncard/init@1.2.40

## 1.1.103

### Patch Changes

- [#524](https://github.com/learningeconomy/LearnCard/pull/524) [`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix build issues

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/types@5.5.3
    - @learncard/init@1.2.39

## 1.1.102

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.38

## 1.1.101

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.37

## 1.1.100

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.36

## 1.1.99

### Patch Changes

- [#508](https://github.com/learningeconomy/LearnCard/pull/508) [`8904bcd5`](https://github.com/learningeconomy/LearnCard/commit/8904bcd59f3ab80d865de6420fb14c14f9af1ceb) Thanks [@dependabot](https://github.com/apps/dependabot)! - ⬆️ Bump express from 4.16.4 to 4.21.0 in /packages/learn-card-bridge-http in the npm_and_yarn group across 1 directory

## 1.1.98

### Patch Changes

- Updated dependencies [[`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6)]:
    - @learncard/types@5.5.2
    - @learncard/init@1.2.35

## 1.1.97

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.34

## 1.1.96

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.33

## 1.1.95

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.32

## 1.1.94

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.31

## 1.1.93

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.30

## 1.1.92

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.29

## 1.1.91

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.28

## 1.1.90

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.27

## 1.1.89

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.26

## 1.1.88

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.25

## 1.1.87

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.24

## 1.1.86

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.23

## 1.1.85

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.22

## 1.1.84

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.21

## 1.1.83

### Patch Changes

- Updated dependencies [[`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`587736f`](https://github.com/learningeconomy/LearnCard/commit/587736fd8e562d17b9dfbfcd058572c133367c02), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae)]:
    - @learncard/types@5.5.1
    - @learncard/init@1.2.20

## 1.1.82

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/types@5.5.0
    - @learncard/init@1.2.19

## 1.1.81

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.18

## 1.1.80

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.17

## 1.1.79

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.16

## 1.1.78

### Patch Changes

- Updated dependencies [[`1cb031d7`](https://github.com/learningeconomy/LearnCard/commit/1cb031d7483e80f947c93e3479fe85af8ec09dbb), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766)]:
    - @learncard/types@5.4.1
    - @learncard/init@1.2.15

## 1.1.77

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.14

## 1.1.76

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.13

## 1.1.75

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.12

## 1.1.74

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.11

## 1.1.73

### Patch Changes

- Updated dependencies [[`3438685`](https://github.com/learningeconomy/LearnCard/commit/3438685d8a0ba2ac7d7fb6d05fe817f1763e2f55)]:
    - @learncard/types@5.4.0
    - @learncard/init@1.2.10

## 1.1.72

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/types@5.3.4
    - @learncard/init@1.2.9

## 1.1.71

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.8

## 1.1.70

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.7

## 1.1.69

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.6

## 1.1.68

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.5

## 1.1.67

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.4

## 1.1.66

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.3

## 1.1.65

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.2.2

## 1.1.64

### Patch Changes

- Updated dependencies [[`56aef2d`](https://github.com/learningeconomy/LearnCard/commit/56aef2d7830a5c66fa3b569b3c25eb3ecb6cc465)]:
    - @learncard/types@5.3.3
    - @learncard/init@1.2.1

## 1.1.63

### Patch Changes

- Updated dependencies [[`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0)]:
    - @learncard/init@1.2.0

## 1.1.62

### Patch Changes

- Updated dependencies [[`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196)]:
    - @learncard/init@1.1.0

## 1.1.61

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.23

## 1.1.60

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.22

## 1.1.59

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.21

## 1.1.58

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.20

## 1.1.57

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.19

## 1.1.56

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.18

## 1.1.55

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.17

## 1.1.54

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.16

## 1.1.53

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.15

## 1.1.52

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.14

## 1.1.51

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.13

## 1.1.50

### Patch Changes

- Updated dependencies [[`630fdcf`](https://github.com/learningeconomy/LearnCard/commit/630fdcf0f55dbef6693f21a32fcefe541e5ec9e6)]:
    - @learncard/init@1.0.12

## 1.1.49

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.11

## 1.1.48

### Patch Changes

- [#334](https://github.com/learningeconomy/LearnCard/pull/334) [`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add CLR context (https://www.imsglobal.org/spec/clr/v2p0)

- Updated dependencies []:
    - @learncard/init@1.0.10

## 1.1.47

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.9

## 1.1.46

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.8

## 1.1.45

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a), [`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/types@5.3.2
    - @learncard/init@1.0.7

## 1.1.44

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.6

## 1.1.43

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.5

## 1.1.42

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.4

## 1.1.41

### Patch Changes

- Updated dependencies [[`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800)]:
    - @learncard/types@5.3.1
    - @learncard/init@1.0.3

## 1.1.40

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.2

## 1.1.39

### Patch Changes

- Updated dependencies []:
    - @learncard/init@1.0.1

## 1.1.38

### Patch Changes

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

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/init@1.0.0
    - @learncard/types@5.3.0

## 1.1.37

### Patch Changes

- [`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Empty version bump

- Updated dependencies [[`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f)]:
    - @learncard/types@5.2.9
    - @learncard/core@8.5.5

## 1.1.36

### Patch Changes

- Updated dependencies [[`4787227`](https://github.com/learningeconomy/LearnCard/commit/4787227c2e8a2b4ffa4c8b177920f80feed8a64b)]:
    - @learncard/types@5.2.8
    - @learncard/core@8.5.5

## 1.1.35

### Patch Changes

- No change, just forcible version bump

- Updated dependencies []:
    - @learncard/core@8.5.5
    - @learncard/types@5.2.7

## 1.1.34

### Patch Changes

- Updated dependencies [[`82289ba`](https://github.com/learningeconomy/LearnCard/commit/82289bacb997880ae25eaf833afe5c9e4ad68c37)]:
    - @learncard/types@5.2.6
    - @learncard/core@8.5.4

## 1.1.33

### Patch Changes

- Updated dependencies [[`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912)]:
    - @learncard/types@5.2.5
    - @learncard/core@8.5.4

## 1.1.32

### Patch Changes

- Updated dependencies [[`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c)]:
    - @learncard/core@8.5.4
    - @learncard/types@5.2.4

## 1.1.31

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

- Updated dependencies [[`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1)]:
    - @learncard/core@8.5.3
    - @learncard/types@5.2.3

## 1.1.30

### Patch Changes

- Updated dependencies [[`f1a8679`](https://github.com/learningeconomy/LearnCard/commit/f1a86796817fa20a0667a6b717b56d22038028c1)]:
    - @learncard/core@8.5.2

## 1.1.29

### Patch Changes

- Updated dependencies [[`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a)]:
    - @learncard/types@5.2.2
    - @learncard/core@8.5.1

## 1.1.28

### Patch Changes

- Updated dependencies [[`13d0393`](https://github.com/learningeconomy/LearnCard/commit/13d0393725d9d5e17b02de7a8088f46bda688d92), [`ed3c460`](https://github.com/learningeconomy/LearnCard/commit/ed3c460fadae88702c1244795ab3b7483d97bab7)]:
    - @learncard/core@8.5.1
    - @learncard/types@5.2.1

## 1.1.27

### Patch Changes

- Updated dependencies [[`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe)]:
    - @learncard/core@8.5.0
    - @learncard/types@5.2.0

## 1.1.26

### Patch Changes

- Updated dependencies [[`9652a2f`](https://github.com/learningeconomy/LearnCard/commit/9652a2f59bc305ed3ef4cd7d53731608f81a54c6)]:
    - @learncard/core@8.4.2

## 1.1.25

### Patch Changes

- Updated dependencies [[`d2e5817`](https://github.com/learningeconomy/LearnCard/commit/d2e581790d63a75d304c2ace8b02133ce122c7ce)]:
    - @learncard/core@8.4.1

## 1.1.24

### Patch Changes

- Updated dependencies [[`e78c77d`](https://github.com/learningeconomy/LearnCard/commit/e78c77dc8dfa6c69d7163ed49b551bd739de2f09)]:
    - @learncard/core@8.4.0

## 1.1.23

### Patch Changes

- Updated dependencies [[`d6ebc5b`](https://github.com/learningeconomy/LearnCard/commit/d6ebc5baa52eab591398e81267adb40b3dce74f3)]:
    - @learncard/core@8.3.1

## 1.1.22

### Patch Changes

- Updated dependencies [[`9aeb9f1`](https://github.com/learningeconomy/LearnCard/commit/9aeb9f1c175fd5ab7f2b94addaa9132bcc9cb4cf)]:
    - @learncard/types@5.1.1
    - @learncard/core@8.3.0

## 1.1.21

### Patch Changes

- Updated dependencies [[`d817fde`](https://github.com/learningeconomy/LearnCard/commit/d817fdecfc98023b3907451750338561df9d577c)]:
    - @learncard/core@8.3.0

## 1.1.20

### Patch Changes

- Updated dependencies [[`ace9b60`](https://github.com/learningeconomy/LearnCard/commit/ace9b60b02932e36090e7392a1b7b6a13a9593b8)]:
    - @learncard/core@8.2.0

## 1.1.19

### Patch Changes

- Updated dependencies [[`42d02db`](https://github.com/learningeconomy/LearnCard/commit/42d02dba24129983664aceb7da5aaeb4039f8b04)]:
    - @learncard/core@8.1.1

## 1.1.18

### Patch Changes

- Updated dependencies [[`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51), [`36e938b`](https://github.com/learningeconomy/LearnCard/commit/36e938b1211b53b96962663e8b33b50f24b2ca51)]:
    - @learncard/core@8.1.0

## 1.1.17

### Patch Changes

- Updated dependencies [[`c388fd4`](https://github.com/learningeconomy/LearnCard/commit/c388fd49f2832cadcb201779de17d45d3fe7b660)]:
    - @learncard/core@8.0.7

## 1.1.16

### Patch Changes

- Updated dependencies [[`b3ae77e`](https://github.com/learningeconomy/LearnCard/commit/b3ae77ef20a10dee303a2c8318faa8bf28344215)]:
    - @learncard/core@8.0.6

## 1.1.15

### Patch Changes

- Updated dependencies [[`a3aafb3`](https://github.com/learningeconomy/LearnCard/commit/a3aafb39db6fccae19e999fb4fc89a588bc14555)]:
    - @learncard/core@8.0.5

## 1.1.14

### Patch Changes

- Updated dependencies [[`86f3541`](https://github.com/learningeconomy/LearnCard/commit/86f35413e6006a17a596d71ea3f186f915e90f28)]:
    - @learncard/core@8.0.4

## 1.1.13

### Patch Changes

- Updated dependencies [[`982bd41`](https://github.com/learningeconomy/LearnCard/commit/982bd4151d485ec6977c0bf774fe1cf243b8db74)]:
    - @learncard/types@5.1.0
    - @learncard/core@8.0.3

## 1.1.12

### Patch Changes

- Updated dependencies [[`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3), [`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3)]:
    - @learncard/types@5.0.1
    - @learncard/core@8.0.3

## 1.1.11

### Patch Changes

- Updated dependencies [[`7c6945c`](https://github.com/learningeconomy/LearnCard/commit/7c6945cfe4be8574c869c2515f7806123c372765)]:
    - @learncard/core@8.0.2

## 1.1.10

### Patch Changes

- Updated dependencies [[`1cafab4`](https://github.com/learningeconomy/LearnCard/commit/1cafab43a6c053914305e0a8b938748ed2a5fd31)]:
    - @learncard/core@8.0.1

## 1.1.9

### Patch Changes

- Updated dependencies [[`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9), [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9), [`e7cfb63`](https://github.com/learningeconomy/LearnCard/commit/e7cfb636b21cfdd834e3b0cb028036819326a2f9)]:
    - @learncard/core@8.0.0
    - @learncard/types@5.0.0

## 1.1.8

### Patch Changes

- Updated dependencies [[`2a4f635`](https://github.com/learningeconomy/LearnCard/commit/2a4f63521b2ce68961868359873064a25394dd99)]:
    - @learncard/core@7.0.3

## 1.1.7

### Patch Changes

- Updated dependencies [[`00b119a`](https://github.com/learningeconomy/LearnCard/commit/00b119a56769bcdc921502a5ad0591d07ad667e8)]:
    - @learncard/core@7.0.2

## 1.1.6

### Patch Changes

- Updated dependencies [[`e8f1ba3`](https://github.com/learningeconomy/LearnCard/commit/e8f1ba3594bc749caf18959962da4b85c97db4a6)]:
    - @learncard/core@7.0.1

## 1.1.5

### Patch Changes

- Updated dependencies [[`efab28a`](https://github.com/learningeconomy/LearnCard/commit/efab28ae5c9487239537d220316f5a216d64fe58)]:
    - @learncard/types@4.0.1
    - @learncard/core@7.0.0

## 1.1.4

### Patch Changes

- Updated dependencies [[`25349fe`](https://github.com/learningeconomy/LearnCard/commit/25349fe064c751a004092bcab24e1674fadfd5fe), [`25349fe`](https://github.com/learningeconomy/LearnCard/commit/25349fe064c751a004092bcab24e1674fadfd5fe)]:
    - @learncard/types@4.0.0
    - @learncard/core@7.0.0

## 1.1.3

### Patch Changes

- Updated dependencies [[`27e4ecd`](https://github.com/learningeconomy/LearnCard/commit/27e4ecd6641cf16b97d198434250f55135d09e97), [`27e4ecd`](https://github.com/learningeconomy/LearnCard/commit/27e4ecd6641cf16b97d198434250f55135d09e97)]:
    - @learncard/core@6.4.0
    - @learncard/types@3.1.0

## 1.1.2

### Patch Changes

- Updated dependencies [[`d3e542d`](https://github.com/learningeconomy/LearnCard/commit/d3e542d412eb20644b2d14efa3d728cecdf53adc)]:
    - @learncard/types@3.0.2
    - @learncard/core@6.3.1

## 1.1.1

### Patch Changes

- Updated dependencies [[`e085abd`](https://github.com/learningeconomy/LearnCard/commit/e085abd72d3b4c085cdfc5c623864b40e35cf302)]:
    - @learncard/core@6.3.1

## 1.1.0

### Minor Changes

- [#100](https://github.com/learningeconomy/LearnCard/pull/100) [`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add /did and /presentations/issue non-standard routes

### Patch Changes

- Updated dependencies [[`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0), [`f6734b2`](https://github.com/learningeconomy/LearnCard/commit/f6734b2dff7eade58dca5a03b8f46f058773c3b0)]:
    - @learncard/types@3.0.1
    - @learncard/core@6.3.0

## 1.0.18

### Patch Changes

- Updated dependencies [[`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342), [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342)]:
    - @learncard/core@6.2.0

## 1.0.17

### Patch Changes

- Updated dependencies [[`c1befdc`](https://github.com/learningeconomy/LearnCard/commit/c1befdc8a30d3cc111d938c530493b1a5b87aa00), [`c1befdc`](https://github.com/learningeconomy/LearnCard/commit/c1befdc8a30d3cc111d938c530493b1a5b87aa00)]:
    - @learncard/core@6.1.0
    - @learncard/types@3.0.0

## 1.0.16

### Patch Changes

- [#82](https://github.com/learningeconomy/LearnCard/pull/82) [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update ReadMe

- Updated dependencies [[`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104), [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104), [`7d6f1a4`](https://github.com/learningeconomy/LearnCard/commit/7d6f1a41656329f99c4acf560da3ec59d9e29104)]:
    - @learncard/core@6.0.0
    - @learncard/types@2.2.1

## 1.0.15

### Patch Changes

- Updated dependencies [[`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562), [`074989f`](https://github.com/learningeconomy/LearnCard/commit/074989f2eb4b7d8cb9b2d6a62451cdcf047d72d5), [`120744b`](https://github.com/learningeconomy/LearnCard/commit/120744bc4cf9d03254049fcf37707763b10ddeab), [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562), [`8a10504`](https://github.com/learningeconomy/LearnCard/commit/8a105049df0d1f4f8ede062ca72fecbf55896562)]:
    - @learncard/core@5.1.1
    - @learncard/types@2.2.0

## 1.0.14

### Patch Changes

- Updated dependencies [[`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208), [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208), [`9942f25`](https://github.com/WeLibraryOS/LearnCard/commit/9942f25ccc39797bc74ad63cf7d4878b2619b208)]:
    - @learncard/core@5.1.0

## 1.0.13

### Patch Changes

- Updated dependencies [[`5c5f28b`](https://github.com/WeLibraryOS/LearnCard/commit/5c5f28b1db1a9527e56946522ea94d444a7f1eed), [`fab5557`](https://github.com/WeLibraryOS/LearnCard/commit/fab55579a1e75b438425ea019a1ac63ecb5634fe)]:
    - @learncard/core@5.0.0

## 1.0.12

### Patch Changes

- Updated dependencies [[`100899e`](https://github.com/WeLibraryOS/LearnCard/commit/100899e32db4385758dc1b3559da7b64f705d305)]:
    - @learncard/core@4.1.0

## 1.0.11

### Patch Changes

- Updated dependencies [[`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd), [`7d40878`](https://github.com/WeLibraryOS/LearnCard/commit/7d40878f7f15d80b03701bdec859f2e7135559dd)]:
    - @learncard/core@4.0.0

## 1.0.10

### Patch Changes

- Updated dependencies [[`60e0f5b`](https://github.com/WeLibraryOS/LearnCard/commit/60e0f5b6ddaeb124959e87ac61189b2638c0b32b)]:
    - @learncard/core@3.0.0

## 1.0.9

### Patch Changes

- Updated dependencies [[`4c6c11f`](https://github.com/WeLibraryOS/LearnCard/commit/4c6c11f30b81b103017883d7f57bd89e2f7d623e), [`7c09ebf`](https://github.com/WeLibraryOS/LearnCard/commit/7c09ebf0106ec207ac1aa2d7bcf1437d275328d7)]:
    - @learncard/core@2.1.0

## 1.0.8

### Patch Changes

- Updated dependencies [[`7adc30e`](https://github.com/WeLibraryOS/LearnCard/commit/7adc30eba700da4c6886a086d48c40b9820dc05a), [`b07187c`](https://github.com/WeLibraryOS/LearnCard/commit/b07187c4384152ec7f4c5be35a8f2b31a3aff079)]:
    - @learncard/core@2.0.1

## 1.0.7

### Patch Changes

- Updated dependencies [[`a131966`](https://github.com/WeLibraryOS/LearnCard/commit/a13196655378bcb51c35aaad2165b9bccac0526c)]:
    - @learncard/core@2.0.0

## 1.0.6

### Patch Changes

- Updated dependencies [[`4028716`](https://github.com/WeLibraryOS/LearnCard/commit/40287160de54d06f7baff000dee6f59f08f8623a)]:
    - @learncard/core@1.5.1

## 1.0.5

### Patch Changes

- Updated dependencies [[`de4e724`](https://github.com/WeLibraryOS/LearnCard/commit/de4e7244961f0ef91b91e6cbf32a43f29ff58b96)]:
    - @learncard/core@1.5.0

## 1.0.4

### Patch Changes

- Updated dependencies [[`e72b559`](https://github.com/WeLibraryOS/LearnCard/commit/e72b55994495e4bc6156b08abdd166c77fae67b7)]:
    - @learncard/core@1.4.0

## 1.0.3

### Patch Changes

- Updated dependencies [[`da81189`](https://github.com/WeLibraryOS/LearnCard/commit/da811895ae672f4287fbcd2026bf1aac5a6447e1)]:
    - @learncard/core@1.3.1

## 1.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@1.3.0

## 1.0.1

### Patch Changes

- Updated dependencies
    - @learncard/core@1.2.0
    - @learncard/types@2.1.2
