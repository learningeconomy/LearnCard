# @learncard/network-brain-client

## 2.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

## 1.8.0

### Minor Changes

- [#2091](https://github.com/learningeconomy/LearnCard/pull/2091) [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d) Thanks [@gerardopar](https://github.com/gerardopar)! - Add conditional writes to the encrypted LearnCloud index so concurrent profile field updates preserve the latest answer.

## 1.7.0

### Minor Changes

- [#2045](https://github.com/learningeconomy/LearnCard/pull/2045) [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586) Thanks [@goblincore](https://github.com/goblincore)! - Stop installing the backend services and React Native tooling with the SDK.

    - `@learncard/network-brain-client` and `@learncard/learn-cloud-client` no longer depend on `@learncard/network-brain-service` / `@learncard/learn-cloud-service`. Workspace development continues to resolve their source without a build. Release manifest preparation removes that source-only development condition, so published entry points use built JavaScript and bundled declarations under both default and development conditions. The brain client bundles its helper runtime dependencies in ESM and CommonJS. The declarations contain the router types they need, so consumers type-check without the server packages. `@learncard/learn-cloud-client` also exports `Filter`, which `@learncard/learn-cloud-plugin` now imports from there.
    - `@learncard/core`, `@learncard/crypto-plugin` and `@learncard/lca-api-plugin` no longer depend on `isomorphic-webcrypto`, which pulled in Expo and React Native through its optional dependencies. They use the platform's `globalThis.crypto` (Node.js 20+, every current browser). **Breaking for environments without WebCrypto** (React Native, Node.js 18 and older): they must now load a WebCrypto polyfill before initializing LearnCard; `learnCard.invoke.crypto()` throws a clear error if it is missing.
    - `@learncard/types` declares the `zod-openapi` type augmentation imported by its published development sources, so client types also resolve with the development condition enabled.
    - The service packages publish only `dist`, `README.md` and `CHANGELOG.md`.

    The WebCrypto requirement is a major release for `core`, `crypto-plugin`, and the public entry points that initialize LearnCard: `init`, `lca-api-plugin`, `react`, `holder-continuity`, and `create-http-bridge`. Changesets otherwise propagates internal dependency updates as patches; explicit majors prevent existing compatible ranges from silently losing the polyfill. The CLI already requires Node.js 20+. Plugins that call WebCrypto directly, including `sd-jwt-vc`, `openid4vc`, `linked-claims`, and `learn-cloud`, also require the platform API or a consumer-provided polyfill before use; loading core no longer supplies it. Only callers of `learnCard.invoke.crypto()` receive the explicit missing-WebCrypto error; direct callers can fail with a native error. Packages that only reference core/plugin types do not acquire a new runtime requirement.

## 1.6.54

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.46

## 1.6.53

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.45

## 1.6.52

### Patch Changes

- Updated dependencies [[`3505f004376543ff4c723921868e17c400142884`](https://github.com/learningeconomy/LearnCard/commit/3505f004376543ff4c723921868e17c400142884)]:
    - @learncard/learn-cloud-service@2.5.44

## 1.6.51

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.43

## 1.6.50

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.42

## 1.6.49

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.41

## 1.6.48

### Patch Changes

- Updated dependencies [[`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/learn-cloud-service@2.5.40

## 1.6.47

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.39

## 1.6.46

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.38

## 1.6.45

### Patch Changes

- Updated dependencies [[`63ded61d2b1b81ce1c8ad7b9415510da5e4c24ae`](https://github.com/learningeconomy/LearnCard/commit/63ded61d2b1b81ce1c8ad7b9415510da5e4c24ae)]:
    - @learncard/learn-cloud-service@2.5.37

## 1.6.44

### Patch Changes

- Updated dependencies [[`7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2`](https://github.com/learningeconomy/LearnCard/commit/7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2), [`7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2`](https://github.com/learningeconomy/LearnCard/commit/7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2)]:
    - @learncard/learn-cloud-service@2.5.36

## 1.6.43

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.35

## 1.6.42

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.34

## 1.6.41

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.33

## 1.6.40

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.32

## 1.6.39

### Patch Changes

- [#1534](https://github.com/learningeconomy/LearnCard/pull/1534) [`50f8d26c271d1a16240c5024402d0ea75c475a3d`](https://github.com/learningeconomy/LearnCard/commit/50f8d26c271d1a16240c5024402d0ea75c475a3d) Thanks [@goblincore](https://github.com/goblincore)! - fix: [LC-2137] Surface the original request error when auth refresh fails instead of hanging; allow `deleteProfile` with API tokens that lack `profiles:read`; retry did:web signing on `Key mismatch` after refreshing the DID document.

- Updated dependencies [[`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf)]:
    - @learncard/learn-cloud-service@2.5.31

## 1.6.38

### Patch Changes

- Updated dependencies [[`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd)]:
    - @learncard/learn-cloud-service@2.5.30

## 1.6.37

### Patch Changes

- Updated dependencies [[`93ad0e53137d9bd86d7154d68a259d6424e60d79`](https://github.com/learningeconomy/LearnCard/commit/93ad0e53137d9bd86d7154d68a259d6424e60d79)]:
    - @learncard/learn-cloud-service@2.5.29

## 1.6.36

### Patch Changes

- [#1473](https://github.com/learningeconomy/LearnCard/pull/1473) [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417) Thanks [@Custard7](https://github.com/Custard7)! - fix: bump @trpc/server, fastify, @fastify/static (7 high Dependabot alerts)

- Updated dependencies [[`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/learn-cloud-service@2.5.28

## 1.6.35

### Patch Changes

- Updated dependencies [[`36cc19241aa3bbe6c82a1664f967992d09176d4a`](https://github.com/learningeconomy/LearnCard/commit/36cc19241aa3bbe6c82a1664f967992d09176d4a), [`540434989e3b0e15b9d3ca76388ca4de6730a56b`](https://github.com/learningeconomy/LearnCard/commit/540434989e3b0e15b9d3ca76388ca4de6730a56b)]:
    - @learncard/learn-cloud-service@2.5.27

## 1.6.34

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.26

## 1.6.33

### Patch Changes

- [#1394](https://github.com/learningeconomy/LearnCard/pull/1394) [`147d2a5fda49ba33f20077400ac3aae633bddb05`](https://github.com/learningeconomy/LearnCard/commit/147d2a5fda49ba33f20077400ac3aae633bddb05) Thanks [@goblincore](https://github.com/goblincore)! - perf: eagerly prefetch DID-Auth challenges with single-flight refills so client setup overlaps network latency without duplicate pools when the first request races construction.

## 1.6.32

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.25

## 1.6.31

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/learn-cloud-service@2.5.24

## 1.6.30

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- [#1335](https://github.com/learningeconomy/LearnCard/pull/1335) [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930) Thanks [@goblincore](https://github.com/goblincore)! - fix(packaging): ship ESM-clean named exports from the tRPC client packages and route `@learncard/init`'s Node ESM entry at the real ESM bundle

    The four generated tRPC client packages (`lca-api-client`, `simple-signing-client`,
    `network-brain-client`, `learn-cloud-client`) previously exposed only a CJS
    `main` (a `NODE_ENV`-switching `mixedEntrypoint`) with no `exports` map. Under
    Node's native ESM loader this bound to the CJS entry, whose named exports
    (`getClient`, `getApiTokenClient`) the CommonJS lexer could not see through the
    `module.exports = require(...)` indirection — so `import { getClient } from ...`
    threw "getClient not found". Each package now declares `"type": "module"`, emits
    its CJS bundles with a `.cjs` extension, and publishes a dual `exports` map
    (`import` → real ESM build, `require` → CJS entry) mirroring `@learncard/types`
    and `@learncard/helpers`. Each also gains the `files: ["dist"]` field it was
    previously missing (with `dist` gitignored, `pnpm pack` shipped zero build
    artifacts — now caught by `scripts/validate-packages.mjs`, which also gates the
    three network clients going forward).

    With the leaf clients resolving cleanly as ESM, `@learncard/init` no longer needs
    the `createRequire(import.meta.url)` shim (`node-esm.mjs`) that routed Node ESM
    consumers back through the CJS bundle — a shape that crashed when bundled
    (`esbuild --platform=node` compiles `import.meta` away → `createRequire(undefined)`).
    `init`'s `node.import` condition now points directly at `init.esm.js`, which loads
    natively under Node ESM and bundles cleanly under esbuild/Vite. The didkit backend
    is unchanged: it is still selected at call-time via the `didkit: 'node'` argument
    (lazy `import('@learncard/didkit-plugin-node')`), independent of the entry module
    format. This repairs the esbuild bundler job of the daily published-packages
    smoketest and clears the clients' "known broken" advisory list.

- Updated dependencies [[`e24c3e69e4550529d1957189ae8a4a7e0edc0b17`](https://github.com/learningeconomy/LearnCard/commit/e24c3e69e4550529d1957189ae8a4a7e0edc0b17), [`69ef21bda3e003e83f4d842c52e037acf528af09`](https://github.com/learningeconomy/LearnCard/commit/69ef21bda3e003e83f4d842c52e037acf528af09), [`8a5cd1fa2b4996ea6e3e0fafab3cec64a704b99b`](https://github.com/learningeconomy/LearnCard/commit/8a5cd1fa2b4996ea6e3e0fafab3cec64a704b99b)]:
    - @learncard/learn-cloud-service@2.5.23

## 1.6.29

### Patch Changes

- Updated dependencies [[`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354)]:
    - @learncard/learn-cloud-service@2.5.22

## 1.6.28

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.21

## 1.6.27

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.20

## 1.6.26

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.19

## 1.6.25

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.18

## 1.6.24

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.17

## 1.6.23

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.16

## 1.6.22

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.15

## 1.6.21

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.14

## 1.6.20

### Patch Changes

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f)]:
    - @learncard/learn-cloud-service@2.5.13

## 1.6.19

### Patch Changes

- [#1118](https://github.com/learningeconomy/LearnCard/pull/1118) [`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564) Thanks [@Computer8004](https://github.com/Computer8004)! - Added optional `delete` method to the Store Control Plane, allowing storage plugins to support credential deletion. When implemented, this method removes stored credentials and automatically invalidates the read cache.

- Updated dependencies [[`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/learn-cloud-service@2.5.12

## 1.6.18

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.11

## 1.6.17

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.10

## 1.6.16

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.9

## 1.6.15

### Patch Changes

- Updated dependencies [[`6a1e0096ab35d0c98a51c6e06aea347f2a3e89c2`](https://github.com/learningeconomy/LearnCard/commit/6a1e0096ab35d0c98a51c6e06aea347f2a3e89c2)]:
    - @learncard/learn-cloud-service@2.5.8

## 1.6.14

### Patch Changes

- Updated dependencies [[`01a12c4353c28196a6e49ea6996656717faa246a`](https://github.com/learningeconomy/LearnCard/commit/01a12c4353c28196a6e49ea6996656717faa246a), [`5b871b0c056a7d82b1426c2a13feb0004162db46`](https://github.com/learningeconomy/LearnCard/commit/5b871b0c056a7d82b1426c2a13feb0004162db46)]:
    - @learncard/learn-cloud-service@2.5.7

## 1.6.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.6

## 1.6.12

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.5

## 1.6.11

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.4

## 1.6.10

### Patch Changes

- Updated dependencies [[`50e72d3dd3abc9a8d4309ce1b3c1637f1baf6dbe`](https://github.com/learningeconomy/LearnCard/commit/50e72d3dd3abc9a8d4309ce1b3c1637f1baf6dbe)]:
    - @learncard/learn-cloud-service@2.5.3

## 1.6.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.2

## 1.6.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.5.1

## 1.6.7

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/learn-cloud-service@2.5.0

## 1.6.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.4.6

## 1.6.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.4.5

## 1.6.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.4.4

## 1.6.3

### Patch Changes

- Updated dependencies [[`605f098e7c3ded38e236981dd3b3927860cb5869`](https://github.com/learningeconomy/LearnCard/commit/605f098e7c3ded38e236981dd3b3927860cb5869)]:
    - @learncard/learn-cloud-service@2.4.3

## 1.6.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.4.2

## 1.6.1

### Patch Changes

- Updated dependencies [[`4b1d40356ffd974915396fbee05d656f6c16f9c0`](https://github.com/learningeconomy/LearnCard/commit/4b1d40356ffd974915396fbee05d656f6c16f9c0)]:
    - @learncard/learn-cloud-service@2.4.1

## 1.6.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9), [`bc81280ae6423a19c39f3596f3d88142b8fe0732`](https://github.com/learningeconomy/LearnCard/commit/bc81280ae6423a19c39f3596f3d88142b8fe0732)]:
    - @learncard/learn-cloud-service@2.4.0

## 1.5.10

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.29

## 1.5.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.28

## 1.5.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.27

## 1.5.7

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.26

## 1.5.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.25

## 1.5.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.24

## 1.5.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.23

## 1.5.3

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.22

## 1.5.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.21

## 1.5.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.20

## 1.5.0

### Minor Changes

- [#807](https://github.com/learningeconomy/LearnCard/pull/807) [`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add initFromApiKey support

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.19

## 1.4.19

### Patch Changes

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3), [`3627c858a339630e4cf033b64cb04564ff78040c`](https://github.com/learningeconomy/LearnCard/commit/3627c858a339630e4cf033b64cb04564ff78040c)]:
    - @learncard/learn-cloud-service@2.3.18

## 1.4.18

### Patch Changes

- [#801](https://github.com/learningeconomy/LearnCard/pull/801) [`53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316`](https://github.com/learningeconomy/LearnCard/commit/53da9a38a1cc07d2c4c5721dd3a9d9ddc4ecb316) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Lower the `maxItems` in the tRPC client to 50 to prevent AWS payload response limits

## 1.4.17

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.17

## 1.4.16

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.16

## 1.4.15

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.15

## 1.4.14

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.14

## 1.4.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.13

## 1.4.12

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`b27587a70d3ddfd2d2f54d2008b7fa37fc3985a4`](https://github.com/learningeconomy/LearnCard/commit/b27587a70d3ddfd2d2f54d2008b7fa37fc3985a4)]:
    - @learncard/learn-cloud-service@2.3.12

## 1.4.11

### Patch Changes

- Updated dependencies [[`fed6117ee9e849839b6211897fd1e71f95d013fd`](https://github.com/learningeconomy/LearnCard/commit/fed6117ee9e849839b6211897fd1e71f95d013fd)]:
    - @learncard/learn-cloud-service@2.3.11

## 1.4.10

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.10

## 1.4.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.9

## 1.4.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.8

## 1.4.7

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.7

## 1.4.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.6

## 1.4.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.5

## 1.4.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.4

## 1.4.3

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.3

## 1.4.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.3.2

## 1.4.1

### Patch Changes

- Updated dependencies [[`45edf4c37263199bf2147a51567511d1d4dfe269`](https://github.com/learningeconomy/LearnCard/commit/45edf4c37263199bf2147a51567511d1d4dfe269)]:
    - @learncard/learn-cloud-service@2.3.1

## 1.4.0

### Minor Changes

- [#682](https://github.com/learningeconomy/LearnCard/pull/682) [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade to tRPC v11 and switch method to POST

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/learn-cloud-service@2.3.0

## 1.3.23

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.26

## 1.3.22

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.25

## 1.3.21

### Patch Changes

- Updated dependencies [[`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a)]:
    - @learncard/learn-cloud-service@2.2.24

## 1.3.20

### Patch Changes

- Updated dependencies [[`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4)]:
    - @learncard/learn-cloud-service@2.2.23

## 1.3.19

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.22

## 1.3.18

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.21

## 1.3.17

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/learn-cloud-service@2.2.20

## 1.3.16

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.19

## 1.3.15

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.18

## 1.3.14

### Patch Changes

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/learn-cloud-service@2.2.17

## 1.3.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.16

## 1.3.12

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.15

## 1.3.11

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.14

## 1.3.10

### Patch Changes

- Updated dependencies [[`60090c28bbd2af3b659e0e6a6f648cb1ddf5efaa`](https://github.com/learningeconomy/LearnCard/commit/60090c28bbd2af3b659e0e6a6f648cb1ddf5efaa)]:
    - @learncard/learn-cloud-service@2.2.13

## 1.3.9

### Patch Changes

- Updated dependencies [[`b9beeb4bd8abfecb9811b1d80a0b7c9aa6386114`](https://github.com/learningeconomy/LearnCard/commit/b9beeb4bd8abfecb9811b1d80a0b7c9aa6386114)]:
    - @learncard/learn-cloud-service@2.2.12

## 1.3.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.11

## 1.3.7

### Patch Changes

- Updated dependencies [[`2f0a61fd93ac575b79c559e9232e878625d3bf47`](https://github.com/learningeconomy/LearnCard/commit/2f0a61fd93ac575b79c559e9232e878625d3bf47)]:
    - @learncard/learn-cloud-service@2.2.10

## 1.3.6

### Patch Changes

- Updated dependencies [[`d3762894ecca08a5c36ffb12aaff52f6248dea5c`](https://github.com/learningeconomy/LearnCard/commit/d3762894ecca08a5c36ffb12aaff52f6248dea5c)]:
    - @learncard/learn-cloud-service@2.2.9

## 1.3.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.8

## 1.3.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.7

## 1.3.3

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.6

## 1.3.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.5

## 1.3.1

### Patch Changes

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/learn-cloud-service@2.2.4

## 1.3.0

### Minor Changes

- [#577](https://github.com/learningeconomy/LearnCard/pull/577) [`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Don't await network calls during init

## 1.2.18

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.3

## 1.2.17

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.2

## 1.2.16

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.2.1

## 1.2.15

### Patch Changes

- Updated dependencies [[`df13a7de5f31fabd842884a3e7c0706746c60da1`](https://github.com/learningeconomy/LearnCard/commit/df13a7de5f31fabd842884a3e7c0706746c60da1)]:
    - @learncard/learn-cloud-service@2.2.0

## 1.2.14

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.12

## 1.2.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.11

## 1.2.12

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.10

## 1.2.11

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.9

## 1.2.10

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.8

## 1.2.9

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.7

## 1.2.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.6

## 1.2.7

### Patch Changes

- Updated dependencies [[`033626bacb6e86b1ded18dbf44199a9dfe0c02ca`](https://github.com/learningeconomy/LearnCard/commit/033626bacb6e86b1ded18dbf44199a9dfe0c02ca)]:
    - @learncard/learn-cloud-service@2.1.5

## 1.2.6

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.4

## 1.2.5

### Patch Changes

- Updated dependencies [[`a6bb3fa7cc8cfc80b0d14b9c59c776ee0ec5ddeb`](https://github.com/learningeconomy/LearnCard/commit/a6bb3fa7cc8cfc80b0d14b9c59c776ee0ec5ddeb)]:
    - @learncard/learn-cloud-service@2.1.3

## 1.2.4

### Patch Changes

- [#512](https://github.com/learningeconomy/LearnCard/pull/512) [`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Expose LearnCloudClient type

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.1.2

## 1.2.3

### Patch Changes

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/learn-cloud-service@2.1.1

## 1.2.2

### Patch Changes

- Updated dependencies [[`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6)]:
    - @learncard/learn-cloud-service@2.1.0

## 1.2.1

### Patch Changes

- [`93258d5`](https://github.com/learningeconomy/LearnCard/commit/93258d5af9071e6c0f6ed62c9ee0547d8bfbb7a6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Increase URL Limit for LearnCloud (This is a temporary fix)

## 1.2.0

### Minor Changes

- [#490](https://github.com/learningeconomy/LearnCard/pull/490) [`86f5b38`](https://github.com/learningeconomy/LearnCard/commit/86f5b388d7a5a0640655f4c148ff568af8cfbddd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Set Max URL Length

## 1.1.35

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.0.4

## 1.1.34

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.0.3

## 1.1.33

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.0.2

## 1.1.32

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@2.0.1

## 1.1.31

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/learn-cloud-service@2.0.0

## 1.1.30

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.14

## 1.1.29

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.13

## 1.1.28

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.12

## 1.1.27

### Patch Changes

- Updated dependencies [[`01b6e48`](https://github.com/learningeconomy/LearnCard/commit/01b6e4815e9671fdbea204e875f1c408dd456867)]:
    - @learncard/learn-cloud-service@1.3.11

## 1.1.26

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.10

## 1.1.25

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/learn-cloud-service@1.3.9

## 1.1.24

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.8

## 1.1.23

### Patch Changes

- Updated dependencies [[`02ea09e`](https://github.com/learningeconomy/LearnCard/commit/02ea09ed0e92da3c675c351aa7577f4c5d6ba19b)]:
    - @learncard/learn-cloud-service@1.3.7

## 1.1.22

### Patch Changes

- Updated dependencies [[`f01d4b8`](https://github.com/learningeconomy/LearnCard/commit/f01d4b8ea1e7a63477097208d2badd6bf4b57e5c)]:
    - @learncard/learn-cloud-service@1.3.6

## 1.1.21

### Patch Changes

- Updated dependencies [[`c01f006`](https://github.com/learningeconomy/LearnCard/commit/c01f006b58e054dff508355142db5be5f9459272)]:
    - @learncard/learn-cloud-service@1.3.5

## 1.1.20

### Patch Changes

- Updated dependencies [[`8bf9e77`](https://github.com/learningeconomy/LearnCard/commit/8bf9e77138a6e95f195d31a4dcc25bbcfa6a1131)]:
    - @learncard/learn-cloud-service@1.3.4

## 1.1.19

### Patch Changes

- Updated dependencies [[`9db67f82`](https://github.com/learningeconomy/LearnCard/commit/9db67f82abbbda840bad1c8b46301ff78da4e87a)]:
    - @learncard/learn-cloud-service@1.3.3

## 1.1.18

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.2

## 1.1.17

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.3.1

## 1.1.16

### Patch Changes

- Updated dependencies [[`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0)]:
    - @learncard/learn-cloud-service@1.3.0

## 1.1.15

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.2.6

## 1.1.14

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.2.5

## 1.1.13

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.2.4

## 1.1.12

### Patch Changes

- Updated dependencies [[`52024bc`](https://github.com/learningeconomy/LearnCard/commit/52024bcd55ac35c43cf55abc6ba4f08f4e867e9a)]:
    - @learncard/learn-cloud-service@1.2.3

## 1.1.11

### Patch Changes

- Updated dependencies [[`d0f4aff`](https://github.com/learningeconomy/LearnCard/commit/d0f4affa82ce006238f91d94eec353893b26bfb0)]:
    - @learncard/learn-cloud-service@1.2.2

## 1.1.10

### Patch Changes

- Updated dependencies [[`81618f2`](https://github.com/learningeconomy/LearnCard/commit/81618f2bec3365924e4bd24d61dead4e77f462b3)]:
    - @learncard/learn-cloud-service@1.2.1

## 1.1.9

### Patch Changes

- Updated dependencies [[`568112b`](https://github.com/learningeconomy/LearnCard/commit/568112b50403a39e9482dcf4b645c8970a9afece)]:
    - @learncard/learn-cloud-service@1.2.0

## 1.1.8

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.1.8

## 1.1.7

### Patch Changes

- Updated dependencies [[`8c1adac`](https://github.com/learningeconomy/LearnCard/commit/8c1adacffaa83b28333a86100d70f775411a8f84)]:
    - @learncard/learn-cloud-service@1.1.7

## 1.1.6

### Patch Changes

- Updated dependencies [[`1f4622e`](https://github.com/learningeconomy/LearnCard/commit/1f4622e43c050559cac413489563aad9c4754ea1)]:
    - @learncard/learn-cloud-service@1.1.6

## 1.1.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.1.5

## 1.1.4

### Patch Changes

- Updated dependencies [[`2caacab`](https://github.com/learningeconomy/LearnCard/commit/2caacab80e7d6beda1f7c6366db85bc7350312c5)]:
    - @learncard/learn-cloud-service@1.1.4

## 1.1.3

### Patch Changes

- Updated dependencies [[`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da)]:
    - @learncard/learn-cloud-service@1.1.3

## 1.1.2

### Patch Changes

- Updated dependencies [[`5d7ccdc`](https://github.com/learningeconomy/LearnCard/commit/5d7ccdc59792ff6e5fb7f5312c427396ab169068)]:
    - @learncard/learn-cloud-service@1.1.2

## 1.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.1.1

## 1.1.0

### Minor Changes

- [#312](https://github.com/learningeconomy/LearnCard/pull/312) [`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Custom Storage to LearnCloud

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/learn-cloud-service@1.1.0

## 1.0.6

### Patch Changes

- Updated dependencies [[`12e1360`](https://github.com/learningeconomy/LearnCard/commit/12e13605b518d2e041a379ec11034fdb64f9e75c)]:
    - @learncard/learn-cloud-service@1.0.6

## 1.0.5

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.0.5

## 1.0.4

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.0.4

## 1.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.0.3

## 1.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.0.2

## 1.0.1

### Patch Changes

- Updated dependencies []:
    - @learncard/learn-cloud-service@1.0.1

## 1.0.0

### Major Changes

- [#300](https://github.com/learningeconomy/LearnCard/pull/300) [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud Initial Release

### Patch Changes

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/learn-cloud-service@1.0.0

## 1.1.12

### Patch Changes

- [`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Empty version bump

- Updated dependencies [[`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f)]:
    - @learncard/network-brain-service@1.4.8

## 1.1.11

### Patch Changes

- Updated dependencies [[`4787227`](https://github.com/learningeconomy/LearnCard/commit/4787227c2e8a2b4ffa4c8b177920f80feed8a64b)]:
    - @learncard/network-brain-service@1.4.7

## 1.1.10

### Patch Changes

- Updated dependencies [[`d6b7861`](https://github.com/learningeconomy/LearnCard/commit/d6b786120b803c7c940e560570438d5f688a2d0f)]:
    - @learncard/network-brain-service@1.4.6

## 1.1.9

### Patch Changes

- Updated dependencies [[`4703488`](https://github.com/learningeconomy/LearnCard/commit/470348841414ecd4c91b0eed4a25b530e3fe4fa8)]:
    - @learncard/network-brain-service@1.4.5

## 1.1.8

### Patch Changes

- No change, just forcible version bump

- Updated dependencies []:
    - @learncard/network-brain-service@1.4.4

## 1.1.7

### Patch Changes

- Updated dependencies [[`abd556c`](https://github.com/learningeconomy/LearnCard/commit/abd556c63d7bf857bcc0d71e9cae769c115ade4c), [`b471409`](https://github.com/learningeconomy/LearnCard/commit/b471409ccd9a4a7c169971d3d4906b6a85355066), [`ed85667`](https://github.com/learningeconomy/LearnCard/commit/ed8566758f9218d41a97713bfc955ed14b49f5bf), [`b471409`](https://github.com/learningeconomy/LearnCard/commit/b471409ccd9a4a7c169971d3d4906b6a85355066)]:
    - @learncard/network-brain-service@1.4.3

## 1.1.6

### Patch Changes

- Updated dependencies [[`106977b`](https://github.com/learningeconomy/LearnCard/commit/106977b379487286b40023e467c2cb720ca195aa)]:
    - @learncard/network-brain-service@1.4.2

## 1.1.5

### Patch Changes

- Updated dependencies [[`cd55df3`](https://github.com/learningeconomy/LearnCard/commit/cd55df354d7786014727b3e8782e109a3fbc8b17)]:
    - @learncard/network-brain-service@1.4.1

## 1.1.4

### Patch Changes

- Updated dependencies [[`82289ba`](https://github.com/learningeconomy/LearnCard/commit/82289bacb997880ae25eaf833afe5c9e4ad68c37)]:
    - @learncard/network-brain-service@1.4.0

## 1.1.3

### Patch Changes

- Updated dependencies [[`8366a2c`](https://github.com/learningeconomy/LearnCard/commit/8366a2caeeda82febe373d4028f47970d94134f0), [`de46ebb`](https://github.com/learningeconomy/LearnCard/commit/de46ebb3d5f41677dacdce2bc50ea2fdd1450602), [`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912)]:
    - @learncard/network-brain-service@1.3.3

## 1.1.2

### Patch Changes

- Updated dependencies [[`d0d4a33`](https://github.com/learningeconomy/LearnCard/commit/d0d4a333c7a53a5fa2d14dafbb1c14c8d54c1cda)]:
    - @learncard/network-brain-service@1.3.2

## 1.1.1

### Patch Changes

- [#252](https://github.com/learningeconomy/LearnCard/pull/252) [`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c) Thanks [@Custard7](https://github.com/Custard7)! - Update to prepare for LCA Notifications Webhook

    Adds LCNNotification types for notification webhook payload
    Updates learn card core getDidAuthVp() to use learnCard.id.did() instead of 'key' did method.
    Removes previous notification microservice functions.
    Adds SendNotification for sending notifications to external webhook service

- Updated dependencies [[`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c)]:
    - @learncard/network-brain-service@1.3.1

## 1.1.0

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
    - @learncard/network-brain-service@1.3.0

## 1.0.4

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

- Updated dependencies [[`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1)]:
    - @learncard/network-brain-service@1.2.2

## 1.0.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-service@1.2.1

## 1.0.2

### Patch Changes

- Updated dependencies [[`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a)]:
    - @learncard/network-brain-service@1.2.0

## 1.0.1

### Patch Changes

- Updated dependencies [[`13d0393`](https://github.com/learningeconomy/LearnCard/commit/13d0393725d9d5e17b02de7a8088f46bda688d92), [`ed3c460`](https://github.com/learningeconomy/LearnCard/commit/ed3c460fadae88702c1244795ab3b7483d97bab7)]:
    - @learncard/network-brain-service@1.1.0

## 1.0.0

### Major Changes

- [#213](https://github.com/learningeconomy/LearnCard/pull/213) [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Initial Release

### Patch Changes

- Updated dependencies [[`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe)]:
    - @learncard/network-brain-service@1.0.0
