# Changelog

## 1.90.62

### Patch Changes

- Updated dependencies [[`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c), [`d531879761ef2dba8eed48eaffa602f315c4c488`](https://github.com/learningeconomy/LearnCard/commit/d531879761ef2dba8eed48eaffa602f315c4c488), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c)]:
    - @learncard/helpers@2.2.0
    - @learncard/lca-api-plugin@6.0.3
    - @learncard/didkey-plugin@3.0.3
    - @learncard/react@5.0.7
    - @learncard/sss-key-manager@1.1.5

## 1.90.61

### Patch Changes

- Updated dependencies [[`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/react@5.0.6
    - @learncard/helpers@2.1.5
    - @learncard/didkey-plugin@3.0.2
    - @learncard/lca-api-plugin@6.0.2
    - @learncard/sss-key-manager@1.1.4

## 1.90.60

### Patch Changes

- [#2157](https://github.com/learningeconomy/LearnCard/pull/2157) [`6fb503604f7848ffd46acfb24eb6b390328dd7dc`](https://github.com/learningeconomy/LearnCard/commit/6fb503604f7848ffd46acfb24eb6b390328dd7dc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix: address post-Ionic-removal regressions across `learn-card-base`, `learn-card-app`, and `scoutpass-app`:
    - Define `--app-safe-area-*` tokens and modal/chrome safe-area rules in ScoutPass `variables.css` and add `, 0px` fallbacks in `learn-card-base/ui` stylesheets.
    - Fix mobile tab bar selectors in ScoutPass and LearnCard App `nav.scss`, plus dead `ion-grid`/`ion-spinner` selectors in ScoutPass troop and logout modals.
    - Fix `AppContent` ancestor detection for `.app-menu`/`.app-popover`, restore `--app-color-primary`/`--app-color-danger` fallback tokens in `overlays.css`, and repair remaining dead `ion-*` CSS rules in `learn-card-base/ui`.
    - Keep overlay hidden state in React state across prop re-renders, compute popover/toast/loading stack z-index on present, blur focused `<textarea>` elements, fix `CredentialIssuerPopover` dismiss via `dismissClosestOverlay`, and mark `overlayStack.ts` and UI stylesheets in `learn-card-base` `sideEffects`.
    - Pause `.app-spinner` via `@media (prefers-reduced-motion: reduce)`, remove dead `ReducedMotionManager`, load theme variables and `AppOverlayManager` in Storybook preview, and clean up leftover `@ionic/react` test mocks and `ion-*` E2E selectors.

- [#2157](https://github.com/learningeconomy/LearnCard/pull/2157) [`6fb503604f7848ffd46acfb24eb6b390328dd7dc`](https://github.com/learningeconomy/LearnCard/commit/6fb503604f7848ffd46acfb24eb6b390328dd7dc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix: address #2157 review findings after the Ionic removal:
    - Route Android hardware Back through the overlay stack (Capacitor `backButton` listener): the top-most overlay is dismissed when it allows it, otherwise Back goes back in history, then leaves the app.
    - Anchor `AppSelect` menus opened from the keyboard (Enter / Space) to the select button instead of the viewport's top-left corner.
    - `animated={false}` overlays now jump to their visible end state instead of staying at the first keyframe.
    - ScoutPass Android live reload: `start:android-server` serves plain HTTP so the WebView's `http://localhost:3000` matches the dev server.
    - `AppSpinner` pauses under `prefers-reduced-motion` again: the per-variant `animation` shorthands were overriding the reduced-motion pause.
    - Android hardware Back closes an open side menu (`AppMenu`) before going back in history.
    - iOS: a focused text field that the keyboard covers is scrolled into view when the keyboard opens, replacing Ionic's input scroll assist.
    - Content padding overrides on `AppContent` use `[&>.app-content-scroll]:px-0` instead of the dead `[&::part(scroll)]:px-0`, so VC modal and boost preview/claim cards are edge to edge again.
    - Add `NOTICES` with the MIT license text for the vendored Ionic Framework and Ionicons code.

- [`814d934353fb046ef42b8152369fe5e88bc277fc`](https://github.com/learningeconomy/LearnCard/commit/814d934353fb046ef42b8152369fe5e88bc277fc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - refactor: move from React Router 5 to React Router 8. learn-card-app now builds with React Router framework mode (SPA mode, `ssr: false`), prerendering static shells for `/login`, `/legal/terms` and `/legal/privacy`; the build fails if HTML for `/s/`, `/share-boost` or `/verify/resume` is ever emitted. Scouts and learn-card-base use React Router 8 in library mode.

- [#2157](https://github.com/learningeconomy/LearnCard/pull/2157) [`6fb503604f7848ffd46acfb24eb6b390328dd7dc`](https://github.com/learningeconomy/LearnCard/commit/6fb503604f7848ffd46acfb24eb6b390328dd7dc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - refactor: remove Ionic. learn-card-base, learn-card-app and scouts now run on the app-owned `learn-card-base/ui` components (AppRoot, AppShellRouter, AppTabs, overlays, controls, layout) with Ionic's global CSS vendored under `learn-card-base/ui/global`; `@ionic/react`, `@ionic/react-router`, `@ionic/core`, `ionicons` and `@ionic/cli` are no longer dependencies.

- [`814d934353fb046ef42b8152369fe5e88bc277fc`](https://github.com/learningeconomy/LearnCard/commit/814d934353fb046ef42b8152369fe5e88bc277fc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Follow-up React Router 8 fixes: default `NODE_ENV` to `production` in `docker-build` and `lc.ts` builds, preserve `location.state` on `BoostCMS` leave confirmation, restrict chunk-prefetch HTML injection to app shells in `finalizeStaticBuild`, migrate share-links and visual test harnesses to RR8 routing, and initialize Sentry before mounting Scouts routes so RR8 route instrumentation attaches.

- Updated dependencies [[`339998a8d6bc68e9615fec536d93642b6067b873`](https://github.com/learningeconomy/LearnCard/commit/339998a8d6bc68e9615fec536d93642b6067b873)]:
    - @learncard/react@5.0.5
    - @learncard/helpers@2.1.4
    - @learncard/didkey-plugin@3.0.1
    - @learncard/lca-api-plugin@6.0.1
    - @learncard/sss-key-manager@1.1.3

## 1.90.59

### Patch Changes

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76)]:
    - @learncard/didkey-plugin@3.0.0
    - @learncard/lca-api-plugin@6.0.0
    - @learncard/react@5.0.4
    - @learncard/helpers@2.1.3
    - @learncard/sss-key-manager@1.1.2

## 1.90.58

### Patch Changes

- [#2246](https://github.com/learningeconomy/LearnCard/pull/2246) [`6f913b00be600f4d28d3db1f78ebd1ac5bad64c8`](https://github.com/learningeconomy/LearnCard/commit/6f913b00be600f4d28d3db1f78ebd1ac5bad64c8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Bump Capgo default channels after Capacitor plugin patches so OTA bundles do not land on older native builds (learn-card-app 1.0.13 → 1.0.14, scouts 1.0.8 → 1.0.9).

- Updated dependencies []:
    - @learncard/helpers@2.1.2
    - @learncard/didkey-plugin@2.0.3
    - @learncard/lca-api-plugin@5.0.1
    - @learncard/react@5.0.3
    - @learncard/sss-key-manager@1.1.1

## 1.90.57

### Patch Changes

- Updated dependencies [[`e5c660c32b04275f25975a2a350176fd395d93fb`](https://github.com/learningeconomy/LearnCard/commit/e5c660c32b04275f25975a2a350176fd395d93fb), [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/lca-api-plugin@5.0.0
    - @learncard/sss-key-manager@1.1.0
    - @learncard/helpers@2.1.1
    - @learncard/didkey-plugin@2.0.2
    - @learncard/react@5.0.2

## 1.90.56

### Patch Changes

- [#2253](https://github.com/learningeconomy/LearnCard/pull/2253) [`122e2a09614769421d7c82af782523b672391e72`](https://github.com/learningeconomy/LearnCard/commit/122e2a09614769421d7c82af782523b672391e72) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2452] Remove Userflow from LearnCard entirely

- Updated dependencies [[`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf)]:
    - @learncard/helpers@2.1.0
    - @learncard/didkey-plugin@2.0.1
    - @learncard/lca-api-plugin@4.0.1
    - @learncard/react@5.0.1
    - @learncard/sss-key-manager@1.0.1

## 1.90.55

### Patch Changes

- [#2233](https://github.com/learningeconomy/LearnCard/pull/2233) [`aa51e2b906b738e7d2133c2768355daed021ab5a`](https://github.com/learningeconomy/LearnCard/commit/aa51e2b906b738e7d2133c2768355daed021ab5a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Preserve newlines and simple `-` / `*` bullets when rendering credential About and Criteria text.

- [#2124](https://github.com/learningeconomy/LearnCard/pull/2124) [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade the monorepo to React 19.3.1 (Ionic 8.7.2 and React Router 5.3.3 unchanged); every app and shared package now resolves one React. Replace the unmaintained react-code-input (it bundles React 16, whose elements React 19 rejects) with an in-repo code-entry input in learn-card-app and scouts that keeps paste, auto-advance, backspace and the numeric keypad. learn-card-base moves to Radix Popover 1.3 / Slot 1.5 and use-immer 0.11, which support React 19; scouts moves to qrcode.react 4, react-lottie-player 2 and use-immer 0.11.

- [#2124](https://github.com/learningeconomy/LearnCard/pull/2124) [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Build with Vite 8.3.8 (Rolldown). scouts moves to @vitejs/plugin-react-swc 4, vite-plugin-svgr 5 and @vitejs/plugin-basic-ssl 2, and its dev-server pre-bundling now provides `process`, `Buffer` and `global` through Oxc `inject`/`define` instead of the esbuild-only NodeGlobalsPolyfillPlugin. The ai-passport admin bundle is built with Vite 8.

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`aa51e2b906b738e7d2133c2768355daed021ab5a`](https://github.com/learningeconomy/LearnCard/commit/aa51e2b906b738e7d2133c2768355daed021ab5a), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d)]:
    - @learncard/react@5.0.0
    - @learncard/helpers@2.0.0
    - @learncard/didkey-plugin@2.0.0
    - @learncard/lca-api-plugin@4.0.0
    - @learncard/sss-key-manager@1.0.0

## 1.90.54

### Patch Changes

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Route the remaining credential writers (add-to-wallet mutations, raw JSON imports, checklist delete/recategorize, consent-flow rollback, inbox finalize) through the shared index invalidator for the active profile, and refresh the unfiltered credential count after a claim (LC-2383).

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Credential-index refreshes no longer block the operation that triggered them (LC-2383). Raw JSON imports resolve as soon as the index write lands, inbox finalize/recovery completes its sync without waiting on the skills and IDs refetches (the list and counts are still awaited), and revoked-credential cleanup finishes its troop-ID refresh while the index refetches run in the background.

- [#2134](https://github.com/learningeconomy/LearnCard/pull/2134) [`f1ff9e4588f600b300d2aab5643b352429b650f9`](https://github.com/learningeconomy/LearnCard/commit/f1ff9e4588f600b300d2aab5643b352429b650f9) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2406] List view shows incorrect display names for credentials

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`ce5c1275dc9dcf0e8b5e64651fc999658478ff45`](https://github.com/learningeconomy/LearnCard/commit/ce5c1275dc9dcf0e8b5e64651fc999658478ff45), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/helpers@1.8.4
    - @learncard/sss-key-manager@0.3.4
    - @learncard/lca-api-plugin@3.0.1
    - @learncard/didkey-plugin@1.2.1
    - @learncard/react@4.0.1

## 1.90.53

### Patch Changes

- [#2048](https://github.com/learningeconomy/LearnCard/pull/2048) [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Scouts' auth coordinator derives the cached-key did:key in plain JS (`getEd25519DidKeyFromSeed`) instead of building a signing wallet just to read the DID. Signing (`signDidAuthVp`) still uses `getSigningLearnCard`.

- [#2050](https://github.com/learningeconomy/LearnCard/pull/2050) [`7f4c6f1b001370569030024216c97fb7a134cad7`](https://github.com/learningeconomy/LearnCard/commit/7f4c6f1b001370569030024216c97fb7a134cad7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop Capacitor from logging plugin payloads to device logs. Debuggable builds of LearnCard (every tenant) and ScoutPass used to print SQLite query rows, including the stored private key, to logcat and the iOS console. Native bridge logging is now off for every build, and LearnCard debug builds log a redacted line per plugin call (plugin, method, SQL operation keyword such as `INSERT`, value and row counts) instead. The SQL statement text and bound values are never logged, so a key or seed inside a statement cannot reach the log.

- Updated dependencies [[`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97), [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97), [`98674f16ea4ff1b8407749da2edcfbe5e023a7ac`](https://github.com/learningeconomy/LearnCard/commit/98674f16ea4ff1b8407749da2edcfbe5e023a7ac)]:
    - @learncard/didkey-plugin@1.2.0
    - @learncard/lca-api-plugin@3.0.0
    - @learncard/react@4.0.0
    - @learncard/sss-key-manager@0.3.3
    - @learncard/helpers@1.8.3

## 1.90.52

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/sss-key-manager@0.3.2
    - @learncard/helpers@1.8.2
    - @learncard/lca-api-plugin@2.1.1
    - @learncard/react@3.0.7

## 1.90.51

### Patch Changes

- [#2005](https://github.com/learningeconomy/LearnCard/pull/2005) [`439a7115220eff2d221ae5dd63d7c5306f7cc778`](https://github.com/learningeconomy/LearnCard/commit/439a7115220eff2d221ae5dd63d7c5306f7cc778) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Recover from malformed persisted infinite-query cache entries (LC-2352). A shared restore-boundary guard drops known infinite-query roots that are not valid `{ pages, pageParams }` InfiniteData before hydrate (unknown keys, including credentials with a `pages` extension, are left alone), and every `useInfiniteQuery` hook (including managed boosts) drops a bad in-memory entry and refetches instead of crashing on `pages.length`.

- [#2029](https://github.com/learningeconomy/LearnCard/pull/2029) [`928d25ea984d27626a7de6a2a421d66136e1f470`](https://github.com/learningeconomy/LearnCard/commit/928d25ea984d27626a7de6a2a421d66136e1f470) Thanks [@rhen92](https://github.com/rhen92)! - LC-2254: Route OpenSALT issuer-registry lookups through an allowlisted same-origin Netlify edge proxy (`/api/registry-proxy`) on web and native, so OpenSALT-listed issuers no longer show as unknown because of CORS. Falls back to the direct request, and never marks an issuer trusted on failure.

- Updated dependencies [[`7f430656d7ff8c780b375f109e870dd07b5b9bf2`](https://github.com/learningeconomy/LearnCard/commit/7f430656d7ff8c780b375f109e870dd07b5b9bf2)]:
    - @learncard/lca-api-plugin@2.1.0
    - @learncard/helpers@1.8.1
    - @learncard/react@3.0.6
    - @learncard/sss-key-manager@0.3.1

## 1.90.50

### Patch Changes

- [#1988](https://github.com/learningeconomy/LearnCard/pull/1988) [`b40737bd683efb7ce66bb1e205f002b13cda3b4e`](https://github.com/learningeconomy/LearnCard/commit/b40737bd683efb7ce66bb1e205f002b13cda3b4e) Thanks [@gerardopar](https://github.com/gerardopar)! - Fix Web3Auth sign-in on browser localhost by skipping the SDK session write rejected by the session server's CORS policy. Preserve key derivation and session persistence on other web hosts.

- [#1871](https://github.com/learningeconomy/LearnCard/pull/1871) [`a7923d7deaf0baf7205bbae1f6fe132e846fed44`](https://github.com/learningeconomy/LearnCard/commit/a7923d7deaf0baf7205bbae1f6fe132e846fed44) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2294] Search complete credential collections, keep visible totals stable, and recover from incomplete loading without misleading empty states.

    Keep searching other records and metadata pages when one legacy credential cannot load, while preserving an incomplete, retryable result. Scope shared-credential metadata caches to the reader account, and translate collection status and recovery feedback in LearnCard and ScoutPass with accessible dashboard contrast.

    Search older wrapped credentials by displayed and achievement names, keep scrolling after collection totals finish, and refresh only the originating account's affected lists once per bulk save. Localize LearnCard's unavailable category counts with narrow, right-to-left-safe layouts, and preserve live ScoutPass managed-list localization.

    Await optimistic list/count updates after saving without making claim completion or contract sync wait for background paginated rescans.

- [#1957](https://github.com/learningeconomy/LearnCard/pull/1957) [`95f865a4c259b85001687703540fbd3b2247e48a`](https://github.com/learningeconomy/LearnCard/commit/95f865a4c259b85001687703540fbd3b2247e48a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - React Query cache fixes (LC-2349 to LC-2355): managed-boost writes use the same key as the list, LearnCard App drops saved caches from other app versions, ScoutPass waits for SQLite instead of dropping saves, malformed cached lists no longer crash readers, web logout deletes the saved cache before redirect, profile switches reset non-profile-scoped queries, and delete restores stale-time on the profile it pinned.

- [#1948](https://github.com/learningeconomy/LearnCard/pull/1948) [`d06b1422e3c58ca151b89f8bf4e55c0354f01e36`](https://github.com/learningeconomy/LearnCard/commit/d06b1422e3c58ca151b89f8bf4e55c0354f01e36) Thanks [@Custard7](https://github.com/Custard7)! - Fix ScoutPass's SSS key-derivation factory never receiving the resolved tenant. `getResolvedTenantConfig` was called without being imported, and a catch-all swallowed the resulting `ReferenceError`, so the SSS strategy always ran with no `tenantId`. It now sends `X-Tenant-Id: scoutpass` to lca-api, so recovery / OTP emails are ScoutPass-branded even from native builds (whose `localhost` origin otherwise resolves to LearnCard). Escrow stays off. ScoutPass currently ships with `keyDerivation: 'web3auth'`, so this only takes effect once ScoutPass switches to SSS.

- [#1992](https://github.com/learningeconomy/LearnCard/pull/1992) [`18451f510c3d8a91343e6cbc6ffd5d129d771119`](https://github.com/learningeconomy/LearnCard/commit/18451f510c3d8a91343e6cbc6ffd5d129d771119) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2294] Remove routine credential loading text and continuation buttons while preserving automatic pagination and retry.

    Keep screen-reader announcement regions mounted while idle so search and loading failures can be announced without restoring routine visible status text.

    Keep automatic pagination connected when switching between Card and List views so older credentials remain reachable.

- [#1987](https://github.com/learningeconomy/LearnCard/pull/1987) [`278e88258bb918c3e794f9ec3bd148b6e40afeec`](https://github.com/learningeconomy/LearnCard/commit/278e88258bb918c3e794f9ec3bd148b6e40afeec) Thanks [@Custard7](https://github.com/Custard7)! - Fix "no such table: users" when creating an account on web after signing out in the same tab. Logout deletes the browser's SQLite store, but table setup was remembered for the whole page load; it is now re-checked each time the database is opened. Onboarding no longer fails when only the local user cache write fails.

- Updated dependencies [[`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2), [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48), [`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2)]:
    - @learncard/sss-key-manager@0.3.0
    - @learncard/helpers@1.8.0
    - @learncard/lca-api-plugin@2.0.16
    - @learncard/react@3.0.5

## 1.90.49

### Patch Changes

- [#1929](https://github.com/learningeconomy/LearnCard/pull/1929) [`2c75125b4e03dfb2cc7579cfa5b796b3519e3ac4`](https://github.com/learningeconomy/LearnCard/commit/2c75125b4e03dfb2cc7579cfa5b796b3519e3ac4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix native sign-in failing at Web3Auth account setup. Web3Auth's session server rejects CORS from Capacitor's localhost origin, so native builds now derive the key without saving an SDK session there. Web behavior is unchanged.

- [#1928](https://github.com/learningeconomy/LearnCard/pull/1928) [`e6ce315cf2fa13247b41952977649ca265dfec54`](https://github.com/learningeconomy/LearnCard/commit/e6ce315cf2fa13247b41952977649ca265dfec54) Thanks [@Custard7](https://github.com/Custard7)! - Restore quiet retry for Web3Auth sign-in network failures. Since the multi-tab sign-in fix, every Web3Auth error was rewritten to a generic message before the auth coordinator saw it, so connectivity failures showed the "We couldn't finish signing you in" error screen instead of returning to idle and retrying.

    Record which Web3Auth setup step failed (init, connect, identity check, private key, ...) and a redacted error type, code and message in the "Web3Auth account setup failed" log, so production sign-in failures can be diagnosed.

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/sss-key-manager@0.2.7
    - @learncard/helpers@1.7.3
    - @learncard/lca-api-plugin@2.0.15
    - @learncard/react@3.0.4

## 1.90.48

### Patch Changes

- Updated dependencies [[`372c1431e78a9708454f9c4c2f2c99dd5486b8e9`](https://github.com/learningeconomy/LearnCard/commit/372c1431e78a9708454f9c4c2f2c99dd5486b8e9), [`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/sss-key-manager@0.2.6
    - @learncard/helpers@1.7.2
    - @learncard/lca-api-plugin@2.0.14
    - @learncard/react@3.0.3

## 1.90.47

### Patch Changes

- [#1888](https://github.com/learningeconomy/LearnCard/pull/1888) [`39dc0d73fbb51a9e2101988e59c047fccd772f9d`](https://github.com/learningeconomy/LearnCard/commit/39dc0d73fbb51a9e2101988e59c047fccd772f9d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop `useGetCredentialList` from crashing on a malformed cached entry (LC-2330). The hook now drops a cache entry that isn't valid infinite-query data and refetches, `useGetRecordForUri` and `insertItem` skip or replace malformed entries, `insertItem` now prepends to the first page without disturbing later pages' cursors (so `hasNextPage` survives a failed refetch), Scouts busts its persisted query cache on each app version, and Scouts' add-credential mutation now targets the real `useGetCredentialList` / `useGetCredentialCount` keys.

- [#1885](https://github.com/learningeconomy/LearnCard/pull/1885) [`b1e3bbf58d89de8a28d13d35f047e8ac85ecf55d`](https://github.com/learningeconomy/LearnCard/commit/b1e3bbf58d89de8a28d13d35f047e8ac85ecf55d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Account Recovery and Edit Card crashing in the My Scouts modal by restoring the current user and wallet hooks removed during SSS hardening.

- [#1837](https://github.com/learningeconomy/LearnCard/pull/1837) [`9ca23fb866dcfa7c9cc1c63db3dd5f3c25917334`](https://github.com/learningeconomy/LearnCard/commit/9ca23fb866dcfa7c9cc1c63db3dd5f3c25917334) Thanks [@goblincore](https://github.com/goblincore)! - Coordinate shared SQLite connection and schema ownership, preserve successful operations when cleanup fails, and clear existing logout tables without requiring eagerly initialized schemas. Load web SQLite locally in LearnCard App and ScoutPass.

- Updated dependencies [[`b0c7891371fa621a1c2c4a419a1d4f330ed2993a`](https://github.com/learningeconomy/LearnCard/commit/b0c7891371fa621a1c2c4a419a1d4f330ed2993a)]:
    - @learncard/sss-key-manager@0.2.5
    - @learncard/lca-api-plugin@2.0.13
    - @learncard/react@3.0.2

## 1.90.46

### Patch Changes

- [#1738](https://github.com/learningeconomy/LearnCard/pull/1738) [`877f16ed99043133febc23115f7887b0f46c2f67`](https://github.com/learningeconomy/LearnCard/commit/877f16ed99043133febc23115f7887b0f46c2f67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix the ScoutPass earned badge card crashing when a credential has a missing or unknown category. The card now uses the shared category fallback from learn-card-base.

- [#1759](https://github.com/learningeconomy/LearnCard/pull/1759) [`08381b41d544d2207517f277d8027cf0adb38c33`](https://github.com/learningeconomy/LearnCard/commit/08381b41d544d2207517f277d8027cf0adb38c33) Thanks [@goblincore](https://github.com/goblincore)! - Use the shared credential footer for standalone credentials and earned IDs in ScoutPass, including Details/Back, Share, close, and options controls.

- [#1763](https://github.com/learningeconomy/LearnCard/pull/1763) [`eabb09dd327580b6157e65a20c2533ddea1f7b47`](https://github.com/learningeconomy/LearnCard/commit/eabb09dd327580b6157e65a20c2533ddea1f7b47) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2263] - Add Stories & Iframe in-app message presentations

- Updated dependencies [[`616d4e3bf506aa14852e66c0423f232906e2c339`](https://github.com/learningeconomy/LearnCard/commit/616d4e3bf506aa14852e66c0423f232906e2c339), [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/react@3.0.1
    - @learncard/helpers@1.7.1
    - @learncard/lca-api-plugin@2.0.12
    - @learncard/sss-key-manager@0.2.4

## 1.90.45

### Patch Changes

- [#1694](https://github.com/learningeconomy/LearnCard/pull/1694) [`5005858e8ffaebb83ae6be53908cd36b9ff3adf8`](https://github.com/learningeconomy/LearnCard/commit/5005858e8ffaebb83ae6be53908cd36b9ff3adf8) Thanks [@goblincore](https://github.com/goblincore)! - Prevent login from stalling after logout while other app tabs remain open. Preserve Firebase-managed database connections and clear authenticated sessions through Firebase sign-out. Add safe ScoutPass login diagnostics.

    Coordinate Web3Auth account setup across browser tabs so Firebase sign-in propagation does not reuse a token concurrently. Validate restored account identity and replace raw provider errors with safe sign-in messages.

    Clear stale account state when sign-out propagates to an already-open tab, without reopening its cached account or changing cold offline startup behavior.

    Bound queued Web3Auth lock acquisition without interrupting an active SDK operation, and verify Firebase sign-out removed this app's persisted user with a bounded, read-only diagnostic check.

- [#1743](https://github.com/learningeconomy/LearnCard/pull/1743) [`7ff06628cd51fdb19ab66db335284fec143d249c`](https://github.com/learningeconomy/LearnCard/commit/7ff06628cd51fdb19ab66db335284fec143d249c) Thanks [@goblincore](https://github.com/goblincore)! - Migrate styles to Tailwind 4.3. The published React styles now require Safari/iOS 16.4+, Chrome/Edge/Android WebView 111+, or Firefox 128+; this raises the supported browser floor and requires a major release of `@learncard/react`.

    Keep importing `dist/main.css` for card styles and optionally `dist/base.css` for the global reset. Card palette and font utilities retain literal values rather than inheriting host Tailwind tokens. Existing global utility class names remain subject to the normal stylesheet cascade. See the package README for migration and native release requirements.

- Updated dependencies [[`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c), [`7ff06628cd51fdb19ab66db335284fec143d249c`](https://github.com/learningeconomy/LearnCard/commit/7ff06628cd51fdb19ab66db335284fec143d249c)]:
    - @learncard/helpers@1.7.0
    - @learncard/react@3.0.0
    - @learncard/lca-api-plugin@2.0.11
    - @learncard/sss-key-manager@0.2.3

## 1.90.44

### Patch Changes

- [#1757](https://github.com/learningeconomy/LearnCard/pull/1757) [`e8fc3ba93e289521b281ceb5dd87c39450244413`](https://github.com/learningeconomy/LearnCard/commit/e8fc3ba93e289521b281ceb5dd87c39450244413) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: make names optional after Apple sign-in in LearnCard and ScoutPass

- [#1750](https://github.com/learningeconomy/LearnCard/pull/1750) [`2c3a865d79f9b98e6eda0ffe8a9146f7f1f14f2f`](https://github.com/learningeconomy/LearnCard/commit/2c3a865d79f9b98e6eda0ffe8a9146f7f1f14f2f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Only run the contacts search when there is a search term. The address book used to send an empty profile search on every open even though results are only shown while searching.

## 1.90.43

### Patch Changes

- [#1754](https://github.com/learningeconomy/LearnCard/pull/1754) [`7f68afd7f3bf30a07d42c18929ca90e1983825b7`](https://github.com/learningeconomy/LearnCard/commit/7f68afd7f3bf30a07d42c18929ca90e1983825b7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LC-2284: perf(scouts): only look up troop ID status when the boost menu opens, and cache recipient lists

## 1.90.42

### Patch Changes

- [#1736](https://github.com/learningeconomy/LearnCard/pull/1736) [`58b7eeb1adde1a16d15ccaff9c85acf8e99b0168`](https://github.com/learningeconomy/LearnCard/commit/58b7eeb1adde1a16d15ccaff9c85acf8e99b0168) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Keep the consent-flow sync running after its first save, and stop one unreadable credential or one failed accept from blocking the rest of the sync. ScoutPass also re-syncs when the native app resumes.

- [#1721](https://github.com/learningeconomy/LearnCard/pull/1721) [`dc780c9ebf94cecec66116da7faa8f2f9482d3c4`](https://github.com/learningeconomy/LearnCard/commit/dc780c9ebf94cecec66116da7faa8f2f9482d3c4) Thanks [@Custard7](https://github.com/Custard7)! - Fix crashes when a credential has a missing or unknown category. Category metadata lookups now fall back to Achievement.

- Updated dependencies []:
    - @learncard/helpers@1.6.3
    - @learncard/lca-api-plugin@2.0.10
    - @learncard/react@2.12.11
    - @learncard/sss-key-manager@0.2.2

## 1.90.41

### Patch Changes

- [#1716](https://github.com/learningeconomy/LearnCard/pull/1716) [`9cbeeb916a77d787be9a31e755269daf498478a1`](https://github.com/learningeconomy/LearnCard/commit/9cbeeb916a77d787be9a31e755269daf498478a1) Thanks [@goblincore](https://github.com/goblincore)! - Restrict ScoutPass competency framework administration to accounts with a Global Admin ID. Hide the Admin Panel and management actions for other users, guard editor entry points, and preserve competency selection when creating badges. Document the remaining shared API authorization gap.

    Provide modal instance ownership to modal content so revoked competency access closes only the affected modal, including its fullscreen shell, without closing unrelated overlays or invoking save callbacks.

- Updated dependencies []:
    - @learncard/lca-api-plugin@2.0.9
    - @learncard/react@2.12.10

## 1.90.40

### Patch Changes

- [#1648](https://github.com/learningeconomy/LearnCard/pull/1648) [`5a4ac5697efd3993f78182aa8563d7ebbc0cba8a`](https://github.com/learningeconomy/LearnCard/commit/5a4ac5697efd3993f78182aa8563d7ebbc0cba8a) Thanks [@gerardopar](https://github.com/gerardopar)! - fix(LC-2237): adopt Capacitor iOS scene lifecycle

- [#1632](https://github.com/learningeconomy/LearnCard/pull/1632) [`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad) Thanks [@goblincore](https://github.com/goblincore)! - Add explicit consent contract data recipients and audience version acknowledgements. Enforce current consent status, expiry, category sharing, and recipient membership on consented data reads. Recipient additions freeze after first consent; removals immediately revoke API access and invalidate stale consent/update/sync acknowledgements.

    Update existing app consent paths to review the current data audience, encrypt for all recipients, and cache copies by the full audience. Background synchronization reloads recipients and acknowledges the current version.

- [#1643](https://github.com/learningeconomy/LearnCard/pull/1643) [`c2c1d4617459f4b255ab27e4e1f4fa410782a317`](https://github.com/learningeconomy/LearnCard/commit/c2c1d4617459f4b255ab27e4e1f4fa410782a317) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2208] Clean up prod console noise

- [#1697](https://github.com/learningeconomy/LearnCard/pull/1697) [`11d788511a39ff1f9416e37c3626da2a7e02cdfe`](https://github.com/learningeconomy/LearnCard/commit/11d788511a39ff1f9416e37c3626da2a7e02cdfe) Thanks [@goblincore](https://github.com/goblincore)! - Keep membership ID storage URIs separate from signed credentials so direct Boost IDs verify without JSON-LD data-loss errors. Preserve legacy wrapped IDs and avoid restoring the old combined objects from the persisted query cache.

- [#1683](https://github.com/learningeconomy/LearnCard/pull/1683) [`3ed6051cbb83f04f15792ed7d4d94ccbf1ceecef`](https://github.com/learningeconomy/LearnCard/commit/3ed6051cbb83f04f15792ed7d4d94ccbf1ceecef) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-2243] - Fix unresponsive QR code scanner (QRCode)

- Updated dependencies [[`aaeca3dad4a899a4ce7e96009ba211b4c27af7a2`](https://github.com/learningeconomy/LearnCard/commit/aaeca3dad4a899a4ce7e96009ba211b4c27af7a2), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5)]:
    - @learncard/react@2.12.9
    - @learncard/sss-key-manager@0.2.1
    - @learncard/helpers@1.6.2
    - @learncard/lca-api-plugin@2.0.8

## 1.90.39

### Patch Changes

- Bump the ScoutPass release version to unblock deployment of the Web3Auth RPC configuration fix.
- Automatically allocate a fresh CapGo patch version for ScoutPass deployments so redeploys do not reuse an existing bundle.

## 1.90.38

### Patch Changes

- Bump the ScoutPass release version to avoid reusing an existing CapGo bundle.

## 1.90.37

### Patch Changes

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`f7b54c45cf495e14cc7b2824653c8f0a63b61660`](https://github.com/learningeconomy/LearnCard/commit/f7b54c45cf495e14cc7b2824653c8f0a63b61660), [`dab95a1313b10f0339a4284cb5dcdc2f459dcdd5`](https://github.com/learningeconomy/LearnCard/commit/dab95a1313b10f0339a4284cb5dcdc2f459dcdd5), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f), [`ae10525fbd0ef284aabe1b03d12db147a1922f2c`](https://github.com/learningeconomy/LearnCard/commit/ae10525fbd0ef284aabe1b03d12db147a1922f2c), [`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb)]:
    - @learncard/sss-key-manager@0.2.0
    - @learncard/react@2.12.8
    - @learncard/helpers@1.6.1
    - @learncard/lca-api-plugin@2.0.7

## 1.90.36

### Patch Changes

- Updated dependencies [[`59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4`](https://github.com/learningeconomy/LearnCard/commit/59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`e6f4524139f98b2ffb705a3e28df1f450fd3afe7`](https://github.com/learningeconomy/LearnCard/commit/e6f4524139f98b2ffb705a3e28df1f450fd3afe7)]:
    - @learncard/lca-api-plugin@2.0.6
    - @learncard/helpers@1.6.0
    - @learncard/react@2.12.7
    - @learncard/sss-key-manager@0.1.24

## 1.90.35

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@2.0.5
    - @learncard/helpers@1.5.1
    - @learncard/react@2.12.6
    - @learncard/sss-key-manager@0.1.23

## 1.90.34

### Patch Changes

- Updated dependencies [[`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce)]:
    - @learncard/helpers@1.5.0
    - @learncard/lca-api-plugin@2.0.4
    - @learncard/react@2.12.5
    - @learncard/sss-key-manager@0.1.22

## 1.90.33

### Patch Changes

- Updated dependencies [[`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf)]:
    - @learncard/helpers@1.4.1
    - @learncard/react@2.12.4
    - @learncard/lca-api-plugin@2.0.3

## 1.90.32

### Patch Changes

- [#1505](https://github.com/learningeconomy/LearnCard/pull/1505) [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Standardize the Node and Bun toolchain and validate app and service environment configuration before startup.

- Updated dependencies [[`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd)]:
    - @learncard/helpers@1.4.0
    - @learncard/sss-key-manager@0.1.21
    - @learncard/lca-api-plugin@2.0.2
    - @learncard/react@2.12.3

## 1.90.31

### Patch Changes

- [#1474](https://github.com/learningeconomy/LearnCard/pull/1474) [`a1ac82e44d56f1fecd6f39e1a4e4c1ba29ff005d`](https://github.com/learningeconomy/LearnCard/commit/a1ac82e44d56f1fecd6f39e1a4e4c1ba29ff005d) Thanks [@Custard7](https://github.com/Custard7)! - fix: bump vite, sharp, nx dev deps (high Dependabot alerts)

- Updated dependencies [[`a1ac82e44d56f1fecd6f39e1a4e4c1ba29ff005d`](https://github.com/learningeconomy/LearnCard/commit/a1ac82e44d56f1fecd6f39e1a4e4c1ba29ff005d)]:
    - @learncard/react@2.12.2
    - @learncard/helpers@1.3.13
    - @learncard/lca-api-plugin@2.0.1
    - @learncard/sss-key-manager@0.1.20

## 1.90.30

### Patch Changes

- [#1488](https://github.com/learningeconomy/LearnCard/pull/1488) [`19c8c6564d38d8aa92721704a40980cf209f42d3`](https://github.com/learningeconomy/LearnCard/commit/19c8c6564d38d8aa92721704a40980cf209f42d3) Thanks [@goblincore](https://github.com/goblincore)! - Restore live ScoutPass network search in the BoostCMS recipient picker.

## 1.90.29

### Patch Changes

- [#1467](https://github.com/learningeconomy/LearnCard/pull/1467) [`acacc07ad13696776d72265bf9bbce46c68a45ca`](https://github.com/learningeconomy/LearnCard/commit/acacc07ad13696776d72265bf9bbce46c68a45ca) Thanks [@goblincore](https://github.com/goblincore)! - Keep ScoutPass account locales synchronized for translated backend notifications without carrying language choices across accounts on shared devices.

- [#1481](https://github.com/learningeconomy/LearnCard/pull/1481) [`e8f3934e12cc6fd8550db6539e637bf4aea75c87`](https://github.com/learningeconomy/LearnCard/commit/e8f3934e12cc6fd8550db6539e637bf4aea75c87) Thanks [@smurflo2](https://github.com/smurflo2)! - Remove stale LaunchDarkly gates and keep the shipped LearnCard and ScoutPass experiences as the permanent paths.

- [#1483](https://github.com/learningeconomy/LearnCard/pull/1483) [`0ba6da5ede21c585966cd058864e70b7af398a20`](https://github.com/learningeconomy/LearnCard/commit/0ba6da5ede21c585966cd058864e70b7af398a20) Thanks [@gerardopar](https://github.com/gerardopar)! - Sync ScoutPass Pods

- [#1461](https://github.com/learningeconomy/LearnCard/pull/1461) [`3d7ac1b68478116242ded6437405bfafcd85c450`](https://github.com/learningeconomy/LearnCard/commit/3d7ac1b68478116242ded6437405bfafcd85c450) Thanks [@goblincore](https://github.com/goblincore)! - Surface-owned safe-area insets (LC-1962): AppModal primitive owns device insets for all modal variants; canonical --lc-safe-\* tokens reconcile iOS env() and Android SystemBars; raw IonModal usage removed or migrated to useModal; per-component safe-area handling swept from modal content; CI gate prevents regressions; ?insets dev simulator for desktop verification.

- [#1417](https://github.com/learningeconomy/LearnCard/pull/1417) [`c2b599ab13e2ccaff84dcb96c590e787b7040a9e`](https://github.com/learningeconomy/LearnCard/commit/c2b599ab13e2ccaff84dcb96c590e787b7040a9e) Thanks [@goblincore](https://github.com/goblincore)! - Add Paraglide localization for ScoutPass in English, Spanish, French, and Arabic, including locale-aware UI copy, dates, RTL behavior, and stable localized Boost presets.

- [#1479](https://github.com/learningeconomy/LearnCard/pull/1479) [`848d7130e57f9306f9f55491d4c48f31fd8d856e`](https://github.com/learningeconomy/LearnCard/commit/848d7130e57f9306f9f55491d4c48f31fd8d856e) Thanks [@smurflo2](https://github.com/smurflo2)! - Bump the ScoutPass app version.

## 1.90.27

### Patch Changes

- [#1466](https://github.com/learningeconomy/LearnCard/pull/1466) [`454793da3e4ef151a6e3bab129392df2004990b1`](https://github.com/learningeconomy/LearnCard/commit/454793da3e4ef151a6e3bab129392df2004990b1) Thanks [@Custard7](https://github.com/Custard7)! - fix: Web Version #

- Updated dependencies [[`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575), [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/lca-api-plugin@2.0.0
    - @learncard/helpers@1.3.12
    - @learncard/react@2.12.1

## 1.90.26

### Patch Changes

- [#1440](https://github.com/learningeconomy/LearnCard/pull/1440) [`54bdfbee2960f0c38c7faa801ca82911fb3fcf03`](https://github.com/learningeconomy/LearnCard/commit/54bdfbee2960f0c38c7faa801ca82911fb3fcf03) Thanks [@gerardopar](https://github.com/gerardopar)! - Keep credential-card padding aligned with the rendered card variant and improve responsive ribbon-title fitting.

- [#1431](https://github.com/learningeconomy/LearnCard/pull/1431) [`ddc5662b01d3c4f2f684357d939544ddaf2b90de`](https://github.com/learningeconomy/LearnCard/commit/ddc5662b01d3c4f2f684357d939544ddaf2b90de) Thanks [@smurflo2](https://github.com/smurflo2)! - Improve Network/Troop -> Badge/Boost creation flow

- Updated dependencies [[`b61fb6c6ae83838549078a538ca765776ba46b5e`](https://github.com/learningeconomy/LearnCard/commit/b61fb6c6ae83838549078a538ca765776ba46b5e), [`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`54bdfbee2960f0c38c7faa801ca82911fb3fcf03`](https://github.com/learningeconomy/LearnCard/commit/54bdfbee2960f0c38c7faa801ca82911fb3fcf03), [`306855bd45eacd131f5803ba74c87519ab316ff5`](https://github.com/learningeconomy/LearnCard/commit/306855bd45eacd131f5803ba74c87519ab316ff5)]:
    - @learncard/react@2.12.0
    - @learncard/helpers@1.3.11
    - @learncard/lca-api-plugin@1.2.23
    - @learncard/sss-key-manager@0.1.19

## 1.90.25

### Patch Changes

- [#1432](https://github.com/learningeconomy/LearnCard/pull/1432) [`0ec072538d67ebf48af55e427426717420de6e62`](https://github.com/learningeconomy/LearnCard/commit/0ec072538d67ebf48af55e427426717420de6e62) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1970] - hide sidenav scroll bar

- [#1400](https://github.com/learningeconomy/LearnCard/pull/1400) [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24) Thanks [@Custard7](https://github.com/Custard7)! - feat: inAppMessage Nudge

- [#1425](https://github.com/learningeconomy/LearnCard/pull/1425) [`378217a4923e5ea4dc70ff0acff0463534810307`](https://github.com/learningeconomy/LearnCard/commit/378217a4923e5ea4dc70ff0acff0463534810307) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: Deploy ScoutPass Staging from `main`

- [#1436](https://github.com/learningeconomy/LearnCard/pull/1436) [`3fb7cc7a994e39985151ed9020922e8a59bee347`](https://github.com/learningeconomy/LearnCard/commit/3fb7cc7a994e39985151ed9020922e8a59bee347) Thanks [@smurflo2](https://github.com/smurflo2)! - Polish loading states across LearnCard and ScoutPass with credential skeletons and accessible spinners

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f)]:
    - @learncard/react@2.11.0
    - @learncard/lca-api-plugin@1.2.22
    - @learncard/helpers@1.3.10
    - @learncard/sss-key-manager@0.1.18

## 1.90.24

### Patch Changes

- [#1419](https://github.com/learningeconomy/LearnCard/pull/1419) [`2e5f5dba1b8b95a0fbdc24cd431d8826dc180852`](https://github.com/learningeconomy/LearnCard/commit/2e5f5dba1b8b95a0fbdc24cd431d8826dc180852) Thanks [@smurflo2](https://github.com/smurflo2)! - Implement logged out claim flow for Scouts, fix network join prompt, and various Scouts bugs

- [#1411](https://github.com/learningeconomy/LearnCard/pull/1411) [`b52a22224f41c61c180668893fc7055c5fdbd976`](https://github.com/learningeconomy/LearnCard/commit/b52a22224f41c61c180668893fc7055c5fdbd976) Thanks [@gerardopar](https://github.com/gerardopar)! - [LC-1956][LC-1957] - Setup Scouts Staging

- [#1315](https://github.com/learningeconomy/LearnCard/pull/1315) [`9b853ae7aace370a527ac11ba2ae46ae025f22dd`](https://github.com/learningeconomy/LearnCard/commit/9b853ae7aace370a527ac11ba2ae46ae025f22dd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add tenant-configured image upload providers and replace Filestack-specific upload hook usage with `useImageUpload`.

- Updated dependencies [[`2e5f5dba1b8b95a0fbdc24cd431d8826dc180852`](https://github.com/learningeconomy/LearnCard/commit/2e5f5dba1b8b95a0fbdc24cd431d8826dc180852)]:
    - @learncard/react@2.10.8
    - @learncard/lca-api-plugin@1.2.21

## 1.90.23

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.20
    - @learncard/react@2.10.7

## 1.90.22

### Patch Changes

- [#1401](https://github.com/learningeconomy/LearnCard/pull/1401) [`86557d270445ebc7cdb192adf2256306e6ab84fe`](https://github.com/learningeconomy/LearnCard/commit/86557d270445ebc7cdb192adf2256306e6ab84fe) Thanks [@Custard7](https://github.com/Custard7)! - feat: Rich Tags

## 1.90.21

### Patch Changes

- [#1354](https://github.com/learningeconomy/LearnCard/pull/1354) [`1164a61bc9e43c76b4a13960f6c6a3c2a9d0900e`](https://github.com/learningeconomy/LearnCard/commit/1164a61bc9e43c76b4a13960f6c6a3c2a9d0900e) Thanks [@goblincore](https://github.com/goblincore)! - Add tenant/stage environment support to the ScoutPass lc CLI (LC-1943)

    - New `environments/scoutpass/` config with a base (production) config and a `local` stage overlay, mirroring learn-card-app's environments schema
    - `bun run lc dev|start|docker-start` accept an optional stage arg and inject the resolved env (LCN_URL, LCN_API_URL, CLOUD_URL, LEARN_CLOUD_XAPI_URL, API_URL, SENTRY_ENV); dev commands default to the `local` stage
    - New `bun run lc resolve [stage]` prints the merged config and the env vars that would be injected
    - compose.yaml / compose-local.yaml env now uses `${VAR:-default}` substitution so lc-injected env flows through while bare `docker compose up` keeps today's defaults

- [#1367](https://github.com/learningeconomy/LearnCard/pull/1367) [`f1e7b459a4650cf2fb9236369950efcaea935c3f`](https://github.com/learningeconomy/LearnCard/commit/f1e7b459a4650cf2fb9236369950efcaea935c3f) Thanks [@smurflo2](https://github.com/smurflo2)! - Revive Scouts, fix various bugs

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba)]:
    - @learncard/react@2.10.6
    - @learncard/helpers@1.3.9
    - @learncard/lca-api-plugin@1.2.19
    - @learncard/sss-key-manager@0.1.17

## 1.90.20

### Patch Changes

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/helpers@1.3.8
    - @learncard/react@2.10.5
    - @learncard/sss-key-manager@0.1.16
    - @learncard/lca-api-plugin@1.2.18

## 1.90.19

### Patch Changes

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299)]:
    - @learncard/helpers@1.3.7
    - @learncard/lca-api-plugin@1.2.17
    - @learncard/react@2.10.4
    - @learncard/sss-key-manager@0.1.15

## 1.90.18

### Patch Changes

- Updated dependencies [[`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/helpers@1.3.6
    - @learncard/lca-api-plugin@1.2.16
    - @learncard/react@2.10.3
    - @learncard/sss-key-manager@0.1.14

## 1.90.17

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.3.5
    - @learncard/lca-api-plugin@1.2.15
    - @learncard/react@2.10.2
    - @learncard/sss-key-manager@0.1.13

## 1.90.16

### Patch Changes

- [#1305](https://github.com/learningeconomy/LearnCard/pull/1305) [`a8d215a8eccaf3781b02d1c1b5df67ef1c315340`](https://github.com/learningeconomy/LearnCard/commit/a8d215a8eccaf3781b02d1c1b5df67ef1c315340) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1895] - Issuer Detail Popover

- Updated dependencies [[`ff998efc079ad82dec633353927dfa0dd3f6054c`](https://github.com/learningeconomy/LearnCard/commit/ff998efc079ad82dec633353927dfa0dd3f6054c), [`f77abec6b108d931e566c573f0694f2197e73eb9`](https://github.com/learningeconomy/LearnCard/commit/f77abec6b108d931e566c573f0694f2197e73eb9), [`ed44808fad96e9cba5c019fffa3780aba35f4095`](https://github.com/learningeconomy/LearnCard/commit/ed44808fad96e9cba5c019fffa3780aba35f4095), [`a8d215a8eccaf3781b02d1c1b5df67ef1c315340`](https://github.com/learningeconomy/LearnCard/commit/a8d215a8eccaf3781b02d1c1b5df67ef1c315340)]:
    - @learncard/react@2.10.1
    - @learncard/lca-api-plugin@1.2.14

## 1.90.15

### Patch Changes

- [#1283](https://github.com/learningeconomy/LearnCard/pull/1283) [`4bf986418f6477a7659faa348307ae7af199182a`](https://github.com/learningeconomy/LearnCard/commit/4bf986418f6477a7659faa348307ae7af199182a) Thanks [@smurflo2](https://github.com/smurflo2)! - Add commands for seeding skill-frameworks (locally + staging)

- Updated dependencies [[`e4e315614f49ff96190c7ef60e9796a486d3e661`](https://github.com/learningeconomy/LearnCard/commit/e4e315614f49ff96190c7ef60e9796a486d3e661), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`fd0cac0b78add9150cc5256a984188c32b6f4b2f`](https://github.com/learningeconomy/LearnCard/commit/fd0cac0b78add9150cc5256a984188c32b6f4b2f), [`fb74ceeea96438ddff92a78bbaf08806fa3147a4`](https://github.com/learningeconomy/LearnCard/commit/fb74ceeea96438ddff92a78bbaf08806fa3147a4), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c93e603d42c7aeb7e433bb4ba6a3374af18dde74`](https://github.com/learningeconomy/LearnCard/commit/c93e603d42c7aeb7e433bb4ba6a3374af18dde74), [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929)]:
    - @learncard/react@2.10.0
    - @learncard/helpers@1.3.4
    - @learncard/lca-api-plugin@1.2.13
    - @learncard/sss-key-manager@0.1.12

## 1.90.14

### Patch Changes

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/helpers@1.3.3
    - @learncard/lca-api-plugin@1.2.12
    - @learncard/react@2.9.29
    - @learncard/sss-key-manager@0.1.11

## 1.90.13

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278)]:
    - @learncard/helpers@1.3.2
    - @learncard/lca-api-plugin@1.2.11
    - @learncard/react@2.9.28
    - @learncard/sss-key-manager@0.1.10

## 1.90.12

### Patch Changes

- [#1261](https://github.com/learningeconomy/LearnCard/pull/1261) [`57d7724515a064256037827dffc3e79b72b9186f`](https://github.com/learningeconomy/LearnCard/commit/57d7724515a064256037827dffc3e79b72b9186f) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: LC-1844 - Central Logging System (LCA/ScoutPass)

## 1.90.11

### Patch Changes

- [#1201](https://github.com/learningeconomy/LearnCard/pull/1201) [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1794]

- Updated dependencies [[`cf6c5db6aa03842674427441301cf4a8633bbe88`](https://github.com/learningeconomy/LearnCard/commit/cf6c5db6aa03842674427441301cf4a8633bbe88)]:
    - @learncard/react@2.9.27
    - @learncard/helpers@1.3.1
    - @learncard/lca-api-plugin@1.2.10
    - @learncard/sss-key-manager@0.1.9

## 1.90.10

### Patch Changes

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/helpers@1.3.0
    - @learncard/lca-api-plugin@1.2.9
    - @learncard/react@2.9.26
    - @learncard/sss-key-manager@0.1.8

## 1.90.9

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.8
    - @learncard/react@2.9.25

## 1.90.8

### Patch Changes

- [#1150](https://github.com/learningeconomy/LearnCard/pull/1150) [`66979075bf3a39fe76435f31bdc582f7f25009c0`](https://github.com/learningeconomy/LearnCard/commit/66979075bf3a39fe76435f31bdc582f7f25009c0) Thanks [@dependabot](https://github.com/apps/dependabot)! - chore(deps): bump the npm_and_yarn group across 3 directories with 6 updates

- [#1203](https://github.com/learningeconomy/LearnCard/pull/1203) [`a5382de5e8dec3d3c3128e00c93be3b162babe45`](https://github.com/learningeconomy/LearnCard/commit/a5382de5e8dec3d3c3128e00c93be3b162babe45) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1803] - Add IOS(26) native support

- Updated dependencies [[`66979075bf3a39fe76435f31bdc582f7f25009c0`](https://github.com/learningeconomy/LearnCard/commit/66979075bf3a39fe76435f31bdc582f7f25009c0)]:
    - @learncard/react@2.9.24
    - @learncard/helpers@1.2.17
    - @learncard/lca-api-plugin@1.2.7
    - @learncard/sss-key-manager@0.1.7

## 1.90.7

### Patch Changes

- Updated dependencies [[`98edecaa4348a95b67753b084da91ee38a3813d2`](https://github.com/learningeconomy/LearnCard/commit/98edecaa4348a95b67753b084da91ee38a3813d2)]:
    - @learncard/sss-key-manager@0.1.6
    - @learncard/helpers@1.2.16
    - @learncard/lca-api-plugin@1.2.6
    - @learncard/react@2.9.23

## 1.90.6

### Patch Changes

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d)]:
    - @learncard/lca-api-plugin@1.2.5
    - @learncard/helpers@1.2.15
    - @learncard/react@2.9.22
    - @learncard/sss-key-manager@0.1.5

## 1.90.5

### Patch Changes

- [#1137](https://github.com/learningeconomy/LearnCard/pull/1137) [`73e56c14d03c7117ab509c025170c88f5a0cc989`](https://github.com/learningeconomy/LearnCard/commit/73e56c14d03c7117ab509c025170c88f5a0cc989) Thanks [@goblincore](https://github.com/goblincore)! - chore: [LC-1727] Update @capgo/capacitor-updater from 8.41.12 to 8.45.0

## 1.90.4

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.14
    - @learncard/lca-api-plugin@1.2.4
    - @learncard/react@2.9.21
    - @learncard/sss-key-manager@0.1.4

## 1.90.3

### Patch Changes

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/lca-api-plugin@1.2.3
    - @learncard/helpers@1.2.13
    - @learncard/react@2.9.20
    - @learncard/sss-key-manager@0.1.3

## 1.90.2

### Patch Changes

- [#1120](https://github.com/learningeconomy/LearnCard/pull/1120) [`00976e097128d18c25c8016a75be9580cd3a7050`](https://github.com/learningeconomy/LearnCard/commit/00976e097128d18c25c8016a75be9580cd3a7050) Thanks [@smurflo2](https://github.com/smurflo2)! - OpenSALT import enhancements - proper classification of tier/competency, icons, pagination, and more!

- Updated dependencies []:
    - @learncard/helpers@1.2.12
    - @learncard/lca-api-plugin@1.2.2
    - @learncard/react@2.9.19
    - @learncard/sss-key-manager@0.1.2

## 1.90.1

### Patch Changes

- Updated dependencies [[`26de4ce53c2e8b6c2bb3e461789e976178250179`](https://github.com/learningeconomy/LearnCard/commit/26de4ce53c2e8b6c2bb3e461789e976178250179)]:
    - @learncard/react@2.9.18
    - @learncard/helpers@1.2.11
    - @learncard/lca-api-plugin@1.2.1
    - @learncard/sss-key-manager@0.1.1

## 1.90.0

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

- [#1054](https://github.com/learningeconomy/LearnCard/pull/1054) [`b8f9581422406f78d3738c4c3a6d9f335725b745`](https://github.com/learningeconomy/LearnCard/commit/b8f9581422406f78d3738c4c3a6d9f335725b745) Thanks [@goblincore](https://github.com/goblincore)! - chore: [LC-1603} Add playwright tests for app listings + fix broken credential tests + clean up agents project context

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/helpers@1.2.10
    - @learncard/sss-key-manager@0.1.0
    - @learncard/lca-api-plugin@1.2.0
    - @learncard/react@2.9.17

## 1.89.26

### Patch Changes

- [#1051](https://github.com/learningeconomy/LearnCard/pull/1051) [`e15dafbc571e8c63fa4fddcfbb03e87d495b01ff`](https://github.com/learningeconomy/LearnCard/commit/e15dafbc571e8c63fa4fddcfbb03e87d495b01ff) Thanks [@Custard7](https://github.com/Custard7)! - fix: Category Map Error

## 1.89.25

### Patch Changes

- [#1048](https://github.com/learningeconomy/LearnCard/pull/1048) [`22aafd3b8764ed0bac2f48d870ab8421fab13978`](https://github.com/learningeconomy/LearnCard/commit/22aafd3b8764ed0bac2f48d870ab8421fab13978) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Add optional chaining to CATEGORY_TO_SUBCATEGORY_LIST lookups

## 1.89.24

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.9
    - @learncard/lca-api-plugin@1.1.17
    - @learncard/react@2.9.16

## 1.89.23

### Patch Changes

- [#1038](https://github.com/learningeconomy/LearnCard/pull/1038) [`49b6234b0b2874ee1e7eaaa8e1c15c2a27549537`](https://github.com/learningeconomy/LearnCard/commit/49b6234b0b2874ee1e7eaaa8e1c15c2a27549537) Thanks [@Custard7](https://github.com/Custard7)! - fix: [LC-1647] Add checks to prevent invalid QR state

- [#1031](https://github.com/learningeconomy/LearnCard/pull/1031) [`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-982][LC-1625] - extend default boost permissions, add "canView"

- Updated dependencies []:
    - @learncard/helpers@1.2.8
    - @learncard/lca-api-plugin@1.1.16
    - @learncard/react@2.9.15

## 1.89.22

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.7
    - @learncard/lca-api-plugin@1.1.15
    - @learncard/react@2.9.14

## 1.89.21

### Patch Changes

- [#1021](https://github.com/learningeconomy/LearnCard/pull/1021) [`49ec0cf1b1569c9bf94bdc0a7d34bf32f588f6ca`](https://github.com/learningeconomy/LearnCard/commit/49ec0cf1b1569c9bf94bdc0a7d34bf32f588f6ca) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1598 & LC-1593] Rename "Launchpad" to "Apps" and Remove feedback button entirely

- [#973](https://github.com/learningeconomy/LearnCard/pull/973) [`5b76830d328bd38b4f184458414ef478c9cc118a`](https://github.com/learningeconomy/LearnCard/commit/5b76830d328bd38b4f184458414ef478c9cc118a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1510] [LC-1508] Replace temporary revoke for scouts with a more comprehensive solution

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.14
    - @learncard/react@2.9.13

## 1.89.20

### Patch Changes

- [#989](https://github.com/learningeconomy/LearnCard/pull/989) [`4d4f0d30a69f6228ff66a5ebfe891331670ffc6b`](https://github.com/learningeconomy/LearnCard/commit/4d4f0d30a69f6228ff66a5ebfe891331670ffc6b) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1423] Move xAPI statements into "Manage Data Sharing" based on contract

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.13
    - @learncard/react@2.9.12

## 1.89.19

### Patch Changes

- [#987](https://github.com/learningeconomy/LearnCard/pull/987) [`f9e1902456c88b5db3fcd7b934956b139796fa0c`](https://github.com/learningeconomy/LearnCard/commit/f9e1902456c88b5db3fcd7b934956b139796fa0c) Thanks [@smurflo2](https://github.com/smurflo2)! - [LC-1578] Optimize skill framework uploads (aka fix timeout error)

- Updated dependencies [[`f9e1902456c88b5db3fcd7b934956b139796fa0c`](https://github.com/learningeconomy/LearnCard/commit/f9e1902456c88b5db3fcd7b934956b139796fa0c)]:
    - @learncard/react@2.9.11
    - @learncard/helpers@1.2.6
    - @learncard/lca-api-plugin@1.1.12

## 1.89.18

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.5
    - @learncard/lca-api-plugin@1.1.11
    - @learncard/react@2.9.10

## 1.89.16

### Patch Changes

- [#965](https://github.com/learningeconomy/LearnCard/pull/965) [`4e87c9cee7fdab315f95f367b66752883cb4575d`](https://github.com/learningeconomy/LearnCard/commit/4e87c9cee7fdab315f95f367b66752883cb4575d) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1478] Archive All button does not archive for my account

- Updated dependencies [[`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6), [`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6)]:
    - @learncard/lca-api-plugin@1.1.10
    - @learncard/react@2.9.9

## 1.89.15

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.9

## 1.89.14

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.8

## 1.89.13

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.7
    - @learncard/react@2.9.8

## 1.89.12

### Patch Changes

- [#947](https://github.com/learningeconomy/LearnCard/pull/947) [`9183cdf03644bdedea3140913a49332a02417ecf`](https://github.com/learningeconomy/LearnCard/commit/9183cdf03644bdedea3140913a49332a02417ecf) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1388] Save full name once creating an account

- [#928](https://github.com/learningeconomy/LearnCard/pull/928) [`d9950fd5c1bf6be9ccf4f661f2df85acf747fa83`](https://github.com/learningeconomy/LearnCard/commit/d9950fd5c1bf6be9ccf4f661f2df85acf747fa83) Thanks [@goblincore](https://github.com/goblincore)! - feat:[LC-1512] Add role-based gating in boost CMS for image uploads

- [#933](https://github.com/learningeconomy/LearnCard/pull/933) [`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1511] Override unknown issuer verifier state text and use roles in Scouts app

- [#933](https://github.com/learningeconomy/LearnCard/pull/933) [`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1511] Override unknown issuer verifier state text and use roles in Scouts app

- [#938](https://github.com/learningeconomy/LearnCard/pull/938) [`20c48c727aade41921e226e3f26922d3798c7b5e`](https://github.com/learningeconomy/LearnCard/commit/20c48c727aade41921e226e3f26922d3798c7b5e) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1498] - 🚀 Migrate Capacitor & Plugins from v7 → v8 + 🔥 Firebase v12

- Updated dependencies [[`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be), [`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be)]:
    - @learncard/react@2.9.7

## 1.89.11

### Patch Changes

- [#929](https://github.com/learningeconomy/LearnCard/pull/929) [`5e9c8f9d79f8df6b9285cff7ad0ff588bbcc413e`](https://github.com/learningeconomy/LearnCard/commit/5e9c8f9d79f8df6b9285cff7ad0ff588bbcc413e) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1507] Add "Troop/Network" label on Id

- Updated dependencies []:
    - @learncard/helpers@1.2.4
    - @learncard/lca-api-plugin@1.1.6
    - @learncard/react@2.9.6

## 1.89.10

### Patch Changes

- [#920](https://github.com/learningeconomy/LearnCard/pull/920) [`49abe4ecae0e9eaa446668dbb23abc6ff64793e5`](https://github.com/learningeconomy/LearnCard/commit/49abe4ecae0e9eaa446668dbb23abc6ff64793e5) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1505] Change skills to competencies for ScoutPass

- Updated dependencies []:
    - @learncard/helpers@1.2.3
    - @learncard/lca-api-plugin@1.1.5
    - @learncard/react@2.9.5

## 1.89.9

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.2
    - @learncard/react@2.9.4
    - @learncard/lca-api-plugin@1.1.4

## 1.89.8

### Patch Changes

- Updated dependencies []:
    - @learncard/react@2.9.3
    - @learncard/lca-api-plugin@1.1.3

## 1.89.7

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.1
    - @learncard/react@2.9.2
    - @learncard/lca-api-plugin@1.1.2

## 1.89.6

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.1
    - @learncard/react@2.9.1

## 1.89.5

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/lca-api-plugin@1.1.0
    - @learncard/helpers@1.2.0
    - @learncard/react@2.9.0

## 1.89.4

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.0.1

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

## [1.89.3](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.89.2...scouts@v1.89.3) (2025-11-14)

## [1.89.2](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.89.1...scouts@v1.89.2) (2025-11-07)

### Bug Fixes

- [LC-1413] [LC-1456] Fix Troops page share error and Boost CMS white screen error ([#1065](https://github.com/WeLibraryOS/learncardapp/issues/1065)) ([a602850](https://github.com/WeLibraryOS/learncardapp/commit/a60285076337cf83b607af1f1f174e78d3f4a9ed))

## [1.89.1](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.89.0...scouts@v1.89.1) (2025-11-03)

### Bug Fixes

- [LC-1303] Remove Seed from LocalStorage ([#974](https://github.com/WeLibraryOS/learncardapp/issues/974)) ([35252d9](https://github.com/WeLibraryOS/learncardapp/commit/35252d9692bdad4e43095845b24b0ec83b85ce27))
- [LC-1425] Prompt unauthenticated users to create an account for gated flows ([#1059](https://github.com/WeLibraryOS/learncardapp/issues/1059)) ([f4d12c9](https://github.com/WeLibraryOS/learncardapp/commit/f4d12c90409b9c3b214b691b359280601421a9df))
- [LC-1449] Fix error text from not showing up on Brave browser ([#1063](https://github.com/WeLibraryOS/learncardapp/issues/1063)) ([215a34e](https://github.com/WeLibraryOS/learncardapp/commit/215a34edf0a862bd85401f13742f10b5dcbe4f62))

## [1.89.0](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.88.0...scouts@v1.89.0) (2025-10-31)

### Features

- [LC-914] Scouts TroopCMS Network Fields ([#978](https://github.com/WeLibraryOS/learncardapp/issues/978)) ([9df342a](https://github.com/WeLibraryOS/learncardapp/commit/9df342a943ec6928bd8b6b8c751b11d37674a2c7))

### Bug Fixes

- [LC-1424] - Google Play photo permissions ([#1049](https://github.com/WeLibraryOS/learncardapp/issues/1049)) ([5212b11](https://github.com/WeLibraryOS/learncardapp/commit/5212b1107a82411b0724a6eef5cf646e46c50a01))
- [LC-1426] Deleting Account working properly for LC & SP ([#1053](https://github.com/WeLibraryOS/learncardapp/issues/1053)) ([311d9a9](https://github.com/WeLibraryOS/learncardapp/commit/311d9a9575d8d6e78d6c404a087729c6ebf303a4))
- [LC-1427] Fix fallback version number in SideMenu ([#1055](https://github.com/WeLibraryOS/learncardapp/issues/1055)) ([ed076a9](https://github.com/WeLibraryOS/learncardapp/commit/ed076a9942b550e0e2683384958d7c0acb1374cf))

## [1.88.0](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.11...scouts@v1.88.0) (2025-10-16)

### Features

- LC-1398 - Support Android 16kb pages ([#1037](https://github.com/WeLibraryOS/learncardapp/issues/1037)) ([ab89fd3](https://github.com/WeLibraryOS/learncardapp/commit/ab89fd31f845554faedb6f380e715700397d5cda))

### Bug Fixes

- [LC-1404] Fix troops count on wallet page ([#1042](https://github.com/WeLibraryOS/learncardapp/issues/1042)) ([e71faf0](https://github.com/WeLibraryOS/learncardapp/commit/e71faf0dcc70a9d321d459284ca1eb69f7ca57e5))
- [LC-1417] Fix iOS App Store Camera Permission Issue ([#1048](https://github.com/WeLibraryOS/learncardapp/issues/1048)) ([f6b46b2](https://github.com/WeLibraryOS/learncardapp/commit/f6b46b21f03ef9eebe4c8e0aefdc99c216904eaa))
- title from running off badge ([#1040](https://github.com/WeLibraryOS/learncardapp/issues/1040)) ([19105e7](https://github.com/WeLibraryOS/learncardapp/commit/19105e71665cf92885f567cdeddc86d2a5608970))

## [1.87.11](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.10...scouts@v1.87.11) (2025-10-07)

### Bug Fixes

- [LC-1385] [LC-1397] [LC-1393] add error message , fix continue editing button, and qr code opens qr code modal ([#1035](https://github.com/WeLibraryOS/learncardapp/issues/1035)) ([147221b](https://github.com/WeLibraryOS/learncardapp/commit/147221b35688604fc7bbb45917d566ef34466b3a))

## [1.87.10](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.9...scouts@v1.87.10) (2025-10-06)

### Bug Fixes

- [LC-1386] Fix style packs for merit badge and boost on Scouts ([#1036](https://github.com/WeLibraryOS/learncardapp/issues/1036)) ([4385ecb](https://github.com/WeLibraryOS/learncardapp/commit/4385ecb7404fd838d315d361b9bea86bdd4b3133))

## [1.87.9](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.8...scouts@v1.87.9) (2025-09-25)

## [1.87.8](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.7...scouts@v1.87.8) (2025-09-20)

### Bug Fixes

- LC-1365 - Claim Boost visual glitch ([#1023](https://github.com/WeLibraryOS/learncardapp/issues/1023)) ([47b3150](https://github.com/WeLibraryOS/learncardapp/commit/47b31508699e653afc48298b86b17f5b4cd4232a))

## [1.87.7](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.6...scouts@v1.87.7) (2025-09-12)

## [1.87.6](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.5...scouts@v1.87.6) (2025-09-11)

## [1.87.5](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.4...scouts@v1.87.5) (2025-09-10)

## [1.87.4](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.3...scouts@v1.87.4) (2025-09-08)

## [1.87.3](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.2...scouts@v1.87.3) (2025-08-29)

## [1.87.2](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.1...scouts@v1.87.2) (2025-08-29)

## [1.87.1](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.87.0...scouts@v1.87.1) (2025-08-29)

## [1.87.0](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.86.0...scouts@v1.87.0) (2025-08-28)

### Features

- [LC-680] Analytics embed ([#676](https://github.com/WeLibraryOS/learncardapp/issues/676)) ([19853ae](https://github.com/WeLibraryOS/learncardapp/commit/19853ae0f702333f691fe97e16e0497e6f6ed902))

### Bug Fixes

- Support delete for Revoked or Non-Troop Credentials ([#720](https://github.com/WeLibraryOS/learncardapp/issues/720)) ([9292f3f](https://github.com/WeLibraryOS/learncardapp/commit/9292f3f836844ee9b58c1b4d1ed1e9cbcad3307b))

## [1.85.0](https://github.com/WeLibraryOS/learncardapp/compare/scouts@v1.84.0...scouts@v1.85.0) (2025-08-28)

### Features

- [LC-680] Analytics embed ([#676](https://github.com/WeLibraryOS/learncardapp/issues/676)) ([19853ae](https://github.com/WeLibraryOS/learncardapp/commit/19853ae0f702333f691fe97e16e0497e6f6ed902))

### Bug Fixes

- Support delete for Revoked or Non-Troop Credentials ([#720](https://github.com/WeLibraryOS/learncardapp/issues/720)) ([9292f3f](https://github.com/WeLibraryOS/learncardapp/commit/9292f3f836844ee9b58c1b4d1ed1e9cbcad3307b))

### [1.0.12](https://github.com/WeLibraryOS/learncardapp/compare/1.0.11...1.0.12) (2024-08-20)

### [1.0.11](https://github.com/WeLibraryOS/learncardapp/compare/1.0.2...1.0.11) (2024-08-20)

### [1.0.2](https://github.com/WeLibraryOS/learncardapp/compare/1.0.1...1.0.2) (2024-08-19)

### [1.0.1](https://github.com/WeLibraryOS/learncardapp/compare/0.0.31...1.0.1) (2024-08-19)

### [0.0.31](https://github.com/WeLibraryOS/learncardapp/compare/0.0.30...0.0.31) (2024-08-19)

### [0.0.30](https://github.com/WeLibraryOS/learncardapp/compare/0.0.29...0.0.30) (2024-08-19)

### [0.0.29](https://github.com/WeLibraryOS/learncardapp/compare/0.0.28...0.0.29) (2024-08-19)

### [0.0.28](https://github.com/WeLibraryOS/learncardapp/compare/0.0.27...0.0.28) (2024-08-19)

### [0.0.27](https://github.com/WeLibraryOS/learncardapp/compare/0.0.26...0.0.27) (2024-08-19)

### [0.0.26](https://github.com/WeLibraryOS/learncardapp/compare/4.9.1...0.0.26) (2024-08-19)
