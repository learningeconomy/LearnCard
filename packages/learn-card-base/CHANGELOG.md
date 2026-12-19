# learn-card-base

## 0.12.0

### Minor Changes

- [#2285](https://github.com/learningeconomy/LearnCard/pull/2285) [`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - The person now picks how long an app can use their info when it connects through Consent Flow (LC-2462): 1 hour (the default for an MCP sign-in), 4 hours, 24 hours, or until they stop sharing. The pick goes to `hcp.v1.grants.create` as `duration` and the grant lasts that long: once it passes, every call and refresh is refused, and "until you stop sharing" is a persistent grant with no expiry. A contract's `hcp.duration` is now the longest a person may pick; an MCP host's sign-in contract offers up to `ongoing` instead of a fixed 4 hours. Without `duration`, a contract grant still gets the contract's own duration. Continue (signing in again with saved terms) shows the picker too. `learn-card-base/hcp/grantDuration` and the app's `GrantDurationPicker` hold the options, labels, default and expiry math for reuse.

- [#2285](https://github.com/learningeconomy/LearnCard/pull/2285) [`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - MCP sign-in to HCP now goes through ConsentFlow (LC-2461). When a host such as Claude Code signs in, the brain finds or creates that client's own ConsentFlow contract (`hcp.v1.oauth.contract`), and the app shows the standard ConsentFlow confirmation with category toggles, purpose and duration in place of the duration picker. Accepting creates the person's terms and a grant from them; `hcp.v1.oauth.approveFromTerms` then completes the sign-in for that grant. The token's scope is everything the host asked for and the live grant decides each call, so narrowing or withdrawing the terms in Privacy & data takes effect on the next MCP call and refresh, and a category the host asked for but the person left off at sign-in works on the same token once it is switched on. A requested write stays a write (suggest-write) and is never turned into a read. `ConsentFlowContractHcp` accepts `write` in `actions` and an optional `categoryActions`. HCP now reads a blank ConsentFlow terms expiry as no expiry, as ConsentFlow does, so saving edited terms in Privacy & data no longer cuts an HCP app off. Privacy & data counts and lists the HCP categories an app can read. The contract owner is a private service profile whose ID prefix `hcp-oauth-` is now reserved. `learn-card-base` replaces `useHcpOAuthApprove` with `useHcpOAuthContract` and `useHcpOAuthApproveFromTerms`. The HCP E2E stack ports can be moved with `HCP_E2E_*_PORT`. The HCP MCP tools make suggest-only plain: `hcp://grant` lists each category's `access` as read, suggest or write; a write to a suggest-only category returns `status: "pending_suggestion"` with a note; reading its own pending suggestion by ref returns that status instead of scope-denied; a model-inferred write defaults `assertedBy` to the client.

- [#2177](https://github.com/learningeconomy/LearnCard/pull/2177) [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP v1: a person can add a credential they hold to My info (LC-2419). The brain verifies the credential and that it was issued to them, picks the category from the credential's own type, and adds one person-declared entry with no credential in its evidence. Adding the same credential twice returns the first entry. A revoked credential withdraws its entry before any agent reads it, a suspended one shows a banner with Remove, and deleting the credential from the wallet withdraws its entry. If that withdrawal fails, it stays in a saved queue and is retried on app start, when back online, and on a timer; if retries keep failing, My info says the info is still shared and how to remove it. The withdrawal is saved as an intent before the wallet's remote delete is sent, so if the app stops after the delete commits, the next start checks the wallet and withdraws only credentials that are gone. If that intent can't be saved, the delete is refused. A check in another tab that still sees the credential no longer drops the intent. The delete itself drops it only when the server rejected the delete (a 4xx answer) or no request was sent; a timeout, connection error, 5xx or anything unclear keeps it until the credential is gone, so a delete the server finishes later still withdraws. A confirmed delete recreates its withdrawal if the queue entry was removed. Whether a credential is gone is read page by page with the cache skipped on every page, since `LearnCloud.get` can still return a cached page; a failed or incomplete read counts as unknown and keeps the intent. Each intent and queued withdrawal is its own saved record, so two tabs can't overwrite each other's, and a delete flushes under the profile that started it, so switching profiles mid-delete leaves the other profile's queue alone. The brain keeps the wallet URI and every network URI it found for a credential on the link, so deleting either copy withdraws the entry and revoking any copy does too. Re-adds of one dismissed credential are serialized in Neo4j. The held-credential lookup for a credential without an id pages past 2,000 matches and refuses the add if it still can't finish. My info's credential lookups survive a reload of the saved query cache. My info suggests credentials from the wallet behind a banner and adds nothing until the person picks Add. Suggestions are built on the device with the credential mapping now shared in `@learncard/helpers` (`mapHcpCredential`, `hcpCredentialSourceKey`); the brain's new `credentials.lookup` takes only source keys, replacing `credentials.preview`, which took whole credentials. Only the picked credential is sent, on Add, resolved from the wallet then; the cached suggestions hold display text and the wallet URI only. The check and add mutations carry only the wallet URI, since the app persists paused mutations with their variables; the credential on screen is held in memory for them, keyed by profile and wallet URI, and each action is bound to the profile that started it: if the profile changed (a paused Add resumed after a switch), nothing is sent, and the held copy is released when the flow ends, the dialog is declined, the screen goes away, or the profile switches. The health confirmation keeps the profile that opened it, so confirming after a switch sends nothing. Adding held credentials to My info is behind a new LaunchDarkly boolean flag, `enableHcpHeldCredentials` (off when missing; it also needs `enableHcp`; always on in `vite` dev builds). Off hides "Add to My info", the suggestions banner and list, and the "From your credential" label, and stops every brain call they make. Withdrawing entries that already exist is not behind it: a credential delete always saves a withdrawal intent and sends it, flag on or off, marker or not (the brain matches the account's links, so it does nothing when there is no entry, and an entry added on another device is withdrawn too), and queued ones keep retrying. If that intent can't be saved to disk, whatever the flag or this device's history, the delete is refused before the wallet or the brain changes anything. The suggestions banner now reads "N of your credentials could go in My info" instead of "... Count: N". Writes now reject `role: content` evidence and drop any client `verification` (Draft 3 §4.2.2), and discovery declares the credential category. When a credential's issuer is known only by a raw DID (no display name), the entry statement leaves out "from …", so it reads `Earned "<Title>" (<Type>)` instead of `… from did:…`.

### Patch Changes

- [#2354](https://github.com/learningeconomy/LearnCard/pull/2354) [`54eb3b892e4babedc9bcc9b986cbe1e6f302b50b`](https://github.com/learningeconomy/LearnCard/commit/54eb3b892e4babedc9bcc9b986cbe1e6f302b50b) Thanks [@Custard7](https://github.com/Custard7)! - Show a CLR record whose start date (`validFrom`) is still in the future as verified, with a neutral "Valid from <date>" note, instead of a "not yet valid" warning. Shared-link checks for CLRs treat it the same way. Expired, revoked and badly signed records still fail.

- [#2359](https://github.com/learningeconomy/LearnCard/pull/2359) [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c) Thanks [@Custard7](https://github.com/Custard7)! - Tier how an arriving transcript is judged: first whether it is this request's transcript (sender profile, issuer DID, `ClrCredential`, delivered after the request, request-ID echo), then how well it verifies. A transient or inconclusive verification problem (DID resolution, status-list fetch, network, JSON-LD context load, unrecognized errors) is retried and never cached as a rejection; after 3 inconclusive checks over at least 30 seconds the transcript is accepted anyway, and the viewer shows each record's verification status. A definitive problem (wrong subject, missing or bad signature, revoked, suspended, expired) is never claimed: the card and request flow say "We received a record from your school but couldn't confirm it" and offer **Request Again**, which replaces that request inside the dedupe window (`transcripts.request` takes an optional `replaceRequestId`; budget and lock still apply). `classifyVerificationProblems` in `learn-card-base` is the shared classifier, using the same evidence rules as the CLR viewer.

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c), [`d531879761ef2dba8eed48eaffa602f315c4c488`](https://github.com/learningeconomy/LearnCard/commit/d531879761ef2dba8eed48eaffa602f315c4c488), [`489f35945287f8a8d67e0af01044b9257ddb5f1c`](https://github.com/learningeconomy/LearnCard/commit/489f35945287f8a8d67e0af01044b9257ddb5f1c)]:
    - @learncard/types@7.7.0
    - @learncard/helpers@2.2.0
    - @learncard/lca-api-plugin@6.0.3
    - @learncard/didkit-plugin@2.0.7
    - @learncard/learn-card-plugin@2.0.7
    - @learncard/ler-rs-plugin@1.0.7
    - @learncard/render-method-plugin@24.0.0
    - @learncard/sss-key-manager@1.1.5

## 0.11.4

### Patch Changes

- [#2286](https://github.com/learningeconomy/LearnCard/pull/2286) [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

    List the learning record endorsement methods in `learncard call --list`.

    Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/helpers@2.1.5
    - @learncard/didkit-plugin@2.0.6
    - @learncard/lca-api-plugin@6.0.2
    - @learncard/learn-card-plugin@2.0.6
    - @learncard/ler-rs-plugin@1.0.6
    - @learncard/render-method-plugin@23.0.0
    - @learncard/sss-key-manager@1.1.4

## 0.11.3

### Patch Changes

- [#2157](https://github.com/learningeconomy/LearnCard/pull/2157) [`6fb503604f7848ffd46acfb24eb6b390328dd7dc`](https://github.com/learningeconomy/LearnCard/commit/6fb503604f7848ffd46acfb24eb6b390328dd7dc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix: address post-Ionic-removal regressions across `learn-card-base`, `learn-card-app`, and `scoutpass-app`:
    - Define `--app-safe-area-*` tokens and modal/chrome safe-area rules in ScoutPass `variables.css` and add `, 0px` fallbacks in `learn-card-base/ui` stylesheets.
    - Fix mobile tab bar selectors in ScoutPass and LearnCard App `nav.scss`, plus dead `ion-grid`/`ion-spinner` selectors in ScoutPass troop and logout modals.
    - Fix `AppContent` ancestor detection for `.app-menu`/`.app-popover`, restore `--app-color-primary`/`--app-color-danger` fallback tokens in `overlays.css`, and repair remaining dead `ion-*` CSS rules in `learn-card-base/ui`.
    - Keep overlay hidden state in React state across prop re-renders, compute popover/toast/loading stack z-index on present, blur focused `<textarea>` elements, fix `CredentialIssuerPopover` dismiss via `dismissClosestOverlay`, and mark `overlayStack.ts` and UI stylesheets in `learn-card-base` `sideEffects`.
    - Pause `.app-spinner` via `@media (prefers-reduced-motion: reduce)`, remove dead `ReducedMotionManager`, load theme variables and `AppOverlayManager` in Storybook preview, and clean up leftover `@ionic/react` test mocks and `ion-*` E2E selectors.

- [#2287](https://github.com/learningeconomy/LearnCard/pull/2287) [`339998a8d6bc68e9615fec536d93642b6067b873`](https://github.com/learningeconomy/LearnCard/commit/339998a8d6bc68e9615fec536d93642b6067b873) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2443] Display credential evidence in shared credential details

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

- [#2254](https://github.com/learningeconomy/LearnCard/pull/2254) [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c) Thanks [@goblincore](https://github.com/goblincore)! - Let an organization owner configure approval for new Friday Recognition nominations. Automatic approval applies only to the selected published badge revisions and enrolled recipients, within the weekly limit. Recipients claim through the existing signed badge flow. Automatic approvals leave a durable audit and notify the organization owner.

- [#2157](https://github.com/learningeconomy/LearnCard/pull/2157) [`6fb503604f7848ffd46acfb24eb6b390328dd7dc`](https://github.com/learningeconomy/LearnCard/commit/6fb503604f7848ffd46acfb24eb6b390328dd7dc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - refactor: remove Ionic. learn-card-base, learn-card-app and scouts now run on the app-owned `learn-card-base/ui` components (AppRoot, AppShellRouter, AppTabs, overlays, controls, layout) with Ionic's global CSS vendored under `learn-card-base/ui/global`; `@ionic/react`, `@ionic/react-router`, `@ionic/core`, `ionicons` and `@ionic/cli` are no longer dependencies.

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/helpers@2.1.4
    - @learncard/didkit-plugin@2.0.5
    - @learncard/lca-api-plugin@6.0.1
    - @learncard/learn-card-plugin@2.0.5
    - @learncard/ler-rs-plugin@1.0.5
    - @learncard/render-method-plugin@22.0.0
    - @learncard/sss-key-manager@1.1.3

## 0.11.2

### Patch Changes

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/lca-api-plugin@6.0.0
    - @learncard/didkit-plugin@2.0.4
    - @learncard/types@7.4.0
    - @learncard/helpers@2.1.3
    - @learncard/learn-card-plugin@2.0.4
    - @learncard/ler-rs-plugin@1.0.4
    - @learncard/render-method-plugin@21.0.0
    - @learncard/sss-key-manager@1.1.2

## 0.11.1

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/helpers@2.1.2
    - @learncard/didkit-plugin@2.0.3
    - @learncard/lca-api-plugin@5.0.1
    - @learncard/learn-card-plugin@2.0.3
    - @learncard/ler-rs-plugin@1.0.3
    - @learncard/render-method-plugin@20.0.0
    - @learncard/sss-key-manager@1.1.1

## 0.11.0

### Minor Changes

- [#2083](https://github.com/learningeconomy/LearnCard/pull/2083) [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713) Thanks [@Custard7](https://github.com/Custard7)! - Re-seal the escrow recovery contact after the sign-in email changes (LC-2409). Key-derivation strategies can implement `confirmEscrowPin` (prove the current PIN; `replace` + `pinAction: 'keep'`, no new salt) and `resealEscrowContact` (with a PIN the same, without one the forced rotation of an account with no PIN). The SSS strategy implements both: a wrong PIN is `EscrowPinMismatchError`, and lca-api's confirm limits, a locked or stale PIN or a PIN that fails today's rules are the new `PinChangeRequiredError` (`@learncard/types`); a wrong-PIN retry in the same session reuses the pending share rotation. The AuthCoordinator adds `refreshAccountContact` (re-authenticate with lca-api's custom token, check the new email, then refresh escrow), `confirmEscrowPin` and `resealEscrowContact`, which only run from the login that holds the sign-in email and only for an address confirmed on this device (`rememberConfirmedContact`, or re-typed).

- [#2083](https://github.com/learningeconomy/LearnCard/pull/2083) [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713) Thanks [@Custard7](https://github.com/Custard7)! - ClassLink account continuity (LC-2409), app side. A "Keep your LearnCard after school" step (personal email, code, then a passkey or recovery phrase) appears at transcript arrival, on School Connect and as a dashboard banner, behind the new `classlinkKeepAccount` feature flag (off by default). `PersonalEmailPrompt` now follows the server's account-continuity decision instead of client-only student and minor checks. `useClassLinkAccountContinuity` undoes a pending sign-in email change (`reconcilePending`) while loading, at most once a minute per account, and signs the device back in with its custom token (`applySignInToken`). A change refused for want of a recent sign-in says so and offers "Sign in again". The login page's personal-email hint shows only with the keep-account flags on.

### Patch Changes

- Updated dependencies [[`e5c660c32b04275f25975a2a350176fd395d93fb`](https://github.com/learningeconomy/LearnCard/commit/e5c660c32b04275f25975a2a350176fd395d93fb), [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/lca-api-plugin@5.0.0
    - @learncard/types@7.2.0
    - @learncard/sss-key-manager@1.1.0
    - @learncard/helpers@2.1.1
    - @learncard/didkit-plugin@2.0.2
    - @learncard/learn-card-plugin@2.0.2
    - @learncard/ler-rs-plugin@1.0.2
    - @learncard/render-method-plugin@19.0.0

## 0.10.0

### Minor Changes

- [#2176](https://github.com/learningeconomy/LearnCard/pull/2176) [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP access is chosen in ConsentFlow terms. `terms.hcp.categories` is the person's pick from the contract's HCP section, and HCP grants made from a ConsentFlow contract follow it. The confirmation screen for a `?contract=` link has category toggles, and consenting issues the grant from those terms. Terms with no `hcp` keep the contract's access.

### Patch Changes

- [#2253](https://github.com/learningeconomy/LearnCard/pull/2253) [`122e2a09614769421d7c82af782523b672391e72`](https://github.com/learningeconomy/LearnCard/commit/122e2a09614769421d7c82af782523b672391e72) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2452] Remove Userflow from LearnCard entirely

- [#2193](https://github.com/learningeconomy/LearnCard/pull/2193) [`9b171e7fa5c5ee933c9b6b9f0465ae0bfbdc1f6f`](https://github.com/learningeconomy/LearnCard/commit/9b171e7fa5c5ee933c9b6b9f0465ae0bfbdc1f6f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let MCP hosts sign in to HCP in production (LC-2464). The brain gets an `hcpAuth` Lambda that serves an OAuth authorization server and the MCP endpoint on each `auth.<tenant>` host listed in `HCP_OAUTH_TENANTS` (none by default). Access tokens are ES256 `at+jwt` signed by a KMS key, with a JWKS published from its public key. Clients can identify themselves with a Client ID Metadata Document URL, or register dynamically while `HCP_OAUTH_DCR_ENABLED` is on. Pending sign-ins and codes live in Redis. Rotating refresh tokens are stored hashed in Neo4j: a new refresh token is handed out only once its rotation has committed, a retried refresh within 30 seconds gets the same answer while the grant is still live, other reuse revokes that token family, and refresh never outlives the grant. A retried refresh within that window only gets the cached pair when it asks for the same scope; otherwise it is `invalid_scope`. CIMD fetches refuse `client_id` URLs whose host is a special-use IP literal before connecting. A tenant record must be an `auth.<tenant>` host with its MCP endpoint at `/mcp` and an https consent origin. The app adds a `/connect-app` consent page where the person picks 1, 4 (the default) or 24 hours, or opts in separately to ongoing access.

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/types@7.1.0
    - @learncard/helpers@2.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/lca-api-plugin@4.0.1
    - @learncard/learn-card-plugin@2.0.1
    - @learncard/ler-rs-plugin@1.0.1
    - @learncard/render-method-plugin@18.0.0
    - @learncard/sss-key-manager@1.0.1

## 0.9.0

### Minor Changes

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let people choose whether an app adds credentials directly or only suggests them (LC-2423). A contract write category may set `canWrite: false` (missing means true); terms keep the per-category boolean and add `write.credentials.canWrite[category]`. A write lands directly only when the person allowed the category, their `canWrite` is not false, and the contract's is not false; otherwise it lands as a suggestion: a pending credential with a `suggest` transaction and a `CREDENTIAL_SUGGESTED` notification. This covers writes, auto-boosts and refreshes. Senders can force a suggestion with `writeCredentialToContract(..., { mode: 'suggest' })`. Holders accept with `acceptCredential` or dismiss with the new `dismissContractSuggestion(credentialUri)` (a `dismiss` transaction). `getConsentFlowCredentials` returns only direct writes unless `actions` asks for suggestions, so the app's sync never accepts a suggestion. `contractWriteMode` in `@learncard/helpers` gives the effective mode, and a `canWrite` change is classified (true to false is relaxed, false to true is expanded_optional, with existing holders kept at suggest). The consent screen shows Off / Suggest only / Add directly per write category and starts new consents at Suggest only; the contract builder adds write categories with `canWrite: false` and an "Add directly" setting.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth consent is now DID-authenticated. `/oauth/authorize` hands off to the LearnCard app's `/hcp/connect?oauth_request=<ticket>` (an HS256 ticket naming the client, its derived DID and the scopes). Allow calls the new `hcp.v1.oauth.approve({ ticket })` (DID auth), which issues a fresh 1-hour grant from the signed-in subject to the OAuth client's keyless DID `did:web:<AS host>:hcp:oauth-clients:<client_id>` (superseding an earlier one to the same client with the same scopes, so a re-login gets a full hour) and returns the AS's `/oauth/consent/complete?assertion=` URL. Don't allow calls the new `hcp.v1.oauth.deny({ ticket })`. The AS binds the code only from that signed assertion. Once the client and its registered redirect_uri are validated, consent errors (including Don't allow) redirect there with `error` and `state` (RFC 6749 §4.1.2.1) instead of a JSON 400, so `claude mcp login` fails fast. The typed subject/grant form is dev-only (`devTypedConsent`, refused in production). Adds `useHcpOAuthApprove`, `useHcpOAuthDeny` and an OAuth mode for the consent screen, and `HCP_MCP_DEV_STORE=neo4j` and `HCP_OAUTH_ISSUER_URL` for the local MCP dev server.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - `hcp.v1.entries.accept` now takes the `version` the person reviewed and, in both stores, only activates the entry if it is still `suggested` at that version. A suggestion revised mid-review fails with `version-conflict` instead of activating different content, and the suggestion-accepted audit event names the version actually accepted. My info passes the displayed version.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add the HCP management screens behind the `enableHcp` LaunchDarkly flag (LC-2424). Dev builds always show them. From Privacy & data, "Apps that can see your info" opens three tabs:

    - My info: add, edit and remove what apps may know, grouped by topic.
    - Apps with access: who can see what, why, and until when, with Stop sharing.
    - Activity: the log in plain sentences.

    `/hcp/connect?client=…&name=…&categories=…&purpose=…` asks the person to allow an app read-only access.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Issue HCP grants from ConsentFlow contracts (LC-2421). A contract may carry an optional HCP section (`contract.hcp`: the agent DIDs allowed to act under it, categories, read actions, purposes and a duration). `hcp.v1.grants.offer` resolves what allowing would grant, with the contract's name and owner profile; `hcp.v1.grants.create` with `source: { type: 'consentflow', contractUri, contractVersion }` issues a grant that stores the resolved access and pins the contract version. A narrowing contract version applies to existing grants at once; a widening one waits until the person allows the contract again, which replaces the earlier grant. HCP grants create no ConsentFlow terms, and HCP changes never move terms holders. `classifyHcpChange` in `@learncard/helpers` classifies HCP section changes. The app's `/hcp/connect?contract=<uri>` link shows the contract owner's name instead of the unverified warning; the existing parameter link still works.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP writes from apps land as suggestions by default (LC-2423). A grant gets `canWrite` (direct grants only, with a `write` action; contract grants never); without it a client's create stores the entry as `suggested`, which no client can read until the person accepts it with the new `hcp.v1.entries.accept`, and the client's disclosure says `suggested: true`. Dismissing is a withdraw. The app's My info shows suggestions with Accept and Dismiss, and Activity says when an app suggested something and when it was accepted.

### Patch Changes

- [#2119](https://github.com/learningeconomy/LearnCard/pull/2119) [`bd042b460e5109f0b3fc49baedb48314194c61a5`](https://github.com/learningeconomy/LearnCard/commit/bd042b460e5109f0b3fc49baedb48314194c61a5) Thanks [@smurflo2](https://github.com/smurflo2)! - Verify signed records inside learner record collections independently, with separate signature, validity, lifecycle and learner-match results. Show issuer-specific verification in wallet and shared views, including wrapped transcripts, without losing endorsements or original credential data. Add signed multi-issuer test fixtures and preserve conservative verification for ordinary shares.

    Verify wrapped transcript signatures and status separately from Boost authenticity. Require matching Boost IDs and a trusted wrapper issuer before showing an all-clear for the share; let readers retry inconclusive proof, status, and registry checks. The network plugin exposes `checkBoostAuthenticity` so callers can check association and registry trust without rerunning credential proofs.

- [#2124](https://github.com/learningeconomy/LearnCard/pull/2124) [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade the monorepo to React 19.3.1 (Ionic 8.7.2 and React Router 5.3.3 unchanged); every app and shared package now resolves one React. Replace the unmaintained react-code-input (it bundles React 16, whose elements React 19 rejects) with an in-repo code-entry input in learn-card-app and scouts that keeps paste, auto-advance, backspace and the numeric keypad. learn-card-base moves to Radix Popover 1.3 / Slot 1.5 and use-immer 0.11, which support React 19; scouts moves to qrcode.react 4, react-lottie-player 2 and use-immer 0.11.

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d)]:
    - @learncard/types@7.0.0
    - @learncard/helpers@2.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/lca-api-plugin@4.0.0
    - @learncard/learn-card-plugin@2.0.0
    - @learncard/ler-rs-plugin@1.0.0
    - @learncard/render-method-plugin@17.0.0
    - @learncard/sss-key-manager@1.0.0

## 0.8.4

### Patch Changes

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Route the remaining credential writers (add-to-wallet mutations, raw JSON imports, checklist delete/recategorize, consent-flow rollback, inbox finalize) through the shared index invalidator for the active profile, and refresh the unfiltered credential count after a claim (LC-2383).

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Keep credential-index React Query results fresh across route mounts, and invalidate those keys from credential add/delete/revoke writers (LC-2383).

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Refresh credential list, count, skills, and ID caches after Partner Connect (skipLCNUser) saves.

- [#2014](https://github.com/learningeconomy/LearnCard/pull/2014) [`6d1ed7b28960dc3e4cda8721aecbd5a2b276d947`](https://github.com/learningeconomy/LearnCard/commit/6d1ed7b28960dc3e4cda8721aecbd5a2b276d947) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Credential-index refreshes no longer block the operation that triggered them (LC-2383). Raw JSON imports resolve as soon as the index write lands, inbox finalize/recovery completes its sync without waiting on the skills and IDs refetches (the list and counts are still awaited), and revoked-credential cleanup finishes its troop-ID refresh while the index refetches run in the background.

- [#2110](https://github.com/learningeconomy/LearnCard/pull/2110) [`f29f91012022057bf6b4b5890c61de2bdd66a38a`](https://github.com/learningeconomy/LearnCard/commit/f29f91012022057bf6b4b5890c61de2bdd66a38a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LC-2435: switch default AI Sol model from gpt-6.1-sol to gpt-6.2-sol (OpenAI id and Bedrock us.openai / openai profiles).

- [#2078](https://github.com/learningeconomy/LearnCard/pull/2078) [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305) Thanks [@Custard7](https://github.com/Custard7)! - [LC-2448] Let accounts that never had a legacy key finish setup instead of staying on "Account Upgrade Needed", without risking a new identity for an existing user.

    - `POST /keys/archived-key` adds `reason: 'not_archived'` to `{ available: false }` only when storage confirms no archive object exists for the login. Older clients ignore the field.
    - `fetchArchivedKey` returns an `ArchivedKeyLookup` (`found` / `absent` / `failed`) instead of `null`. Only `reason: 'not_archived'` maps to `absent`; HTTP errors, timeouts, malformed data and unreleasable archives are `failed`.
    - `AuthCoordinator.handleMigrationKeyError(error, archivedKey)` enters `needs_setup` on `LegacyKeyUnassignedError` only after an `absent` lookup. After a `failed` lookup it stays a retryable error.

- [#2163](https://github.com/learningeconomy/LearnCard/pull/2163) [`add0fcc56aee57fb3d3bc5480e50d6fa9c75db76`](https://github.com/learningeconomy/LearnCard/commit/add0fcc56aee57fb3d3bc5480e50d6fa9c75db76) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Show skeletons for the signed-in user's name, avatar, role and role-dependent UI while their profile loads on app start, instead of an empty "Good evening, Welcome", a `#` avatar, a default "Learner" role or the empty "Set your direction" card. The app is usable as soon as the wallet is built, exactly as before; nothing waits on the profile. New `useIsProfileRestoring` hook and `SkeletonBlock` in `learn-card-base`; the dashboard header, role switcher and hero card, the Skills tab row and plus button, the admin tools list, the launchpad action modal, the ID card and `ProfilePicture` use them. Skeletons stop on error, offline and signed out, which keep their current behavior. That includes a returning user who is offline with no cached profile: React Query pauses that request until reconnect, and a paused request doesn't count as restoring, so the skeletons don't stay up forever (the onboarding gate still holds). The role switcher also no longer renders its Learner fallback for a frame right after the profile arrives.

- [#2134](https://github.com/learningeconomy/LearnCard/pull/2134) [`f1ff9e4588f600b300d2aab5643b352429b650f9`](https://github.com/learningeconomy/LearnCard/commit/f1ff9e4588f600b300d2aab5643b352429b650f9) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2406] List view shows incorrect display names for credentials

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`ce5c1275dc9dcf0e8b5e64651fc999658478ff45`](https://github.com/learningeconomy/LearnCard/commit/ce5c1275dc9dcf0e8b5e64651fc999658478ff45), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/helpers@1.8.4
    - @learncard/sss-key-manager@0.3.4
    - @learncard/lca-api-plugin@3.0.1
    - @learncard/didkit-plugin@1.11.1
    - @learncard/learn-card-plugin@1.2.48
    - @learncard/ler-rs-plugin@0.1.39
    - @learncard/render-method-plugin@16.0.0

## 0.8.3

### Patch Changes

- [#2094](https://github.com/learningeconomy/LearnCard/pull/2094) [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81) Thanks [@goblincore](https://github.com/goblincore)! - **Breaking:** `sendContractRequest` now returns `{ requestId, status }` instead of `true`.

    Add `getContractRequest(contractUri, requestId)` to read one contract request by its request ID, and let `cancelContractRequest` take `{ requestId }` instead of a target profile ID. `getContractSentRequests` rows gain `target` and may omit `profile`.

    Prepare for requests addressed to an email: a request marked `addressedByEmail` shows only the email to other parties until it is accepted, in `getContractRequest`, `getContractSentRequests`, `getRequestStatusForProfile` and the decision notifications. Request status gains `expired`.

- [#2038](https://github.com/learningeconomy/LearnCard/pull/2038) [`13dff3c7d32e9499944aa7c7e31c8db8a2bd40f7`](https://github.com/learningeconomy/LearnCard/commit/13dff3c7d32e9499944aa7c7e31c8db8a2bd40f7) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2371] Sync uploaded, pasted, and Partner Connect credentials to live consent contracts. Shared store/add/bulk-save callers retain successful saves when consent discovery or sharing fails, with durable, account-scoped retries. Partner Connect returns after queuing delivery; AI Topic/Session saves keep their previous sharing opt-out. Persist acknowledged terms to avoid duplicate mutations on retry and cancel retries after recategorization. Automatic sharing remains limited to LearnCloud-indexed credentials; SQLite-only sharing is not supported.

    Keep background discovery out of contract-sync banners, and keep contract-scoped Partner Connect status syncing until that account's queued credential deliveries finish. Persist only credential identifiers and category in delivery jobs.

    Persist failed contract destinations so an exhausted credential delivery reports an error only to affected partners. Unattributed failures remain visible in account-wide status without blocking unrelated contracts indefinitely.

    Guard automatic deliveries against current category consent at the server write while preserving explicit selective sharing. Uploads persist account-scoped delivery jobs immediately after successful indexing, before network sharing starts.

    Treat blank legacy category expiries as no expiry while preserving the server's automatic-sharing consent and expiry guards.

    Persist pending delivery updates transactionally across tabs, retain legacy retry checkpoints, and recover abandoned attempts without losing other saved credentials. Successful background delivery reports completed progress.

    Initialize cross-tab notifications only when browser event APIs are available, preserving credential-helper imports in storage-only environments.

    Keep committed credential saves and consent successful if retry persistence fails, while still awaiting a healthy durable handoff. Import late jobs from older tabs without resurrecting removed deliveries, and update progress without repeatedly scanning the whole queue.

    Retain personal uploads across key-to-network identity resolution without crossing switched profiles. Skip contended job locks so other deliveries can proceed, and stop future sharing mutations when an attempt loses its lease.

    Preserve newer unfinished deliveries from older tabs even while a completed job with the same identity is retained.

- [#2063](https://github.com/learningeconomy/LearnCard/pull/2063) [`6d4be59b2aa76c609149658480a0731c5f49ed9b`](https://github.com/learningeconomy/LearnCard/commit/6d4be59b2aa76c609149658480a0731c5f49ed9b) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Passport/Home counts and the visibility backfill now read the whole wallet index in 100-record pages instead of 1000, matching LearnCloud's new `index.get` page limit. 1000-record pages could exceed the 6 MB response limit on large accounts (LC-2428).

- [#1631](https://github.com/learningeconomy/LearnCard/pull/1631) [`e8cd62004079c24bdb5b09e8ebbea9b6ce927417`](https://github.com/learningeconomy/LearnCard/commit/e8cd62004079c24bdb5b09e8ebbea9b6ce927417) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Keep AI chat running when optional credential or topic preloading fails (LC-2118). Show a localized nonfatal notice instead of treating the miss as a failed session, and clear it when credentials recover or the account or socket changes.

- [#2015](https://github.com/learningeconomy/LearnCard/pull/2015) [`f071d44b47d04ed50e148d72bb267e1ff7d326cf`](https://github.com/learningeconomy/LearnCard/commit/f071d44b47d04ed50e148d72bb267e1ff7d326cf) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Batch /wallet credential resolution through LearnCloud storage.batchResolve so Passport no longer fires one storage.resolve POST per URI (LC-2382). storage.batchResolve now resolves Redis misses from MongoDB by credential ID and rejects URIs for other hosts.
  Also fix in-app credential facts: look up the account-scoped resolved-credential RQ key, and on miss join fetchResolvedCredential (batch coalescer) instead of raw wallet.read.get so a cold facts backfill cannot race the wallet warmer with standalone storage.resolve.
  Also: prefetch shares per-URI in-flight React Query work with individual readers; failed refreshes of invalidated entries return unresolved slots; same-host batches run independently of foreign/network reads; and batchResolve cold-miss lookups skip malformed IDs so they cannot empty the rest of the batch.
  Also fix the qualification-category backfill: when a QueryClient is provided, resolve legacy records through tryFetchResolvedCredential (join the batch coalescer / reuse a warm RQ cache) instead of serial wallet.read.get, which re-issued standalone storage.resolve after a successful batchResolve (LC-2382 retake3).
  Also: null-slot read.get retries for one 64-URI batch chunk no longer block later chunks, so a slow or stuck fallback cannot stall otherwise valid credentials.

- [#2077](https://github.com/learningeconomy/LearnCard/pull/2077) [`1fe2450d45aa1f5e038b7bbb02f61965e72671fc`](https://github.com/learningeconomy/LearnCard/commit/1fe2450d45aa1f5e038b7bbb02f61965e72671fc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-2433] Identify the LaunchDarkly user once per context instead of on every app render, so a cold start no longer cancels its own flag requests and user-targeted flags load.

- [#2073](https://github.com/learningeconomy/LearnCard/pull/2073) [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Ship a much smaller startup bundle (LC-2432). Production builds compile `@learncard/*` workspace packages from source so shared code is deduped and tree-shaken, and heavy features load when first used instead of at startup: PDF, Lottie, emoji picker, Web3Auth, date picker, Typeform form, big modal bodies, the embedded-app modal, intro slides, theme building, and the wallet stack. The entry chunk drops from about 4.1 MB to 0.85 MB gzip. While the app shell downloads, the web app now shows the sign-in loader instead of a blank page. If an OpenID4VC exchange fails because its code chunk is gone after a deploy, the error screen reloads the app within the same reload budget the error boundaries use.

- [#2048](https://github.com/learningeconomy/LearnCard/pull/2048) [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Faster LCA cold start on the cached-key path:

    - `@learncard/didkey-plugin`: add `getEd25519DidKeyFromSeed`, a plain-JS (`@noble/ed25519`) did:key derivation that matches the DIDKit path, and derive the secp256k1 keypair only on first use.
    - `@learncard/didkit-plugin`: concurrent and repeated `init()` calls share one WASM init (no 250 ms polling); a failed init clears so the next call retries. Add `initDidKit` to start that init without building a plugin.
    - `learn-card-app` / `learn-card-base`: the auth coordinator derives the DID in JS instead of building a signing wallet, and app entry warms DIDKit without awaiting it.

- [#2073](https://github.com/learningeconomy/LearnCard/pull/2073) [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Load filestack-js on first upload and html2canvas on first feedback screenshot instead of in the startup bundle.

- [#2050](https://github.com/learningeconomy/LearnCard/pull/2050) [`7f4c6f1b001370569030024216c97fb7a134cad7`](https://github.com/learningeconomy/LearnCard/commit/7f4c6f1b001370569030024216c97fb7a134cad7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop Capacitor from logging plugin payloads to device logs. Debuggable builds of LearnCard (every tenant) and ScoutPass used to print SQLite query rows, including the stored private key, to logcat and the iOS console. Native bridge logging is now off for every build, and LearnCard debug builds log a redacted line per plugin call (plugin, method, SQL operation keyword such as `INSERT`, value and row counts) instead. The SQL statement text and bound values are never logged, so a key or seed inside a statement cannot reach the log.

- [#2073](https://github.com/learningeconomy/LearnCard/pull/2073) [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Start native SQLite initialization at app entry (`startNativeSQLiteInit`) instead of after the lazy app shell's first commit, so the cached-key read on the auth cold-start path doesn't wait behind it. `sqliteInit()` joins the in-flight attempt or retries a failed one.

- [#2073](https://github.com/learningeconomy/LearnCard/pull/2073) [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Native SQLite startup creates its tables in one batched `execute` (`ensureSQLiteSchemas`) and keeps the connection open briefly so the cached-key read reuses it.

- [#2052](https://github.com/learningeconomy/LearnCard/pull/2052) [`e473064a8f53262519f40926a67c08c44ccf7d91`](https://github.com/learningeconomy/LearnCard/commit/e473064a8f53262519f40926a67c08c44ccf7d91) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fresh-device Passport/Home counts: the visibility backfill and its marker now run once per wallet per app session, whichever starts it and even when the wallet's DID turns from did:key into did:web as the profile loads. Every caller shares one marker read, so a counts request carries one marker read. A run that doesn't leave the marker can be retried in the same session (LC-2413).

- [#2059](https://github.com/learningeconomy/LearnCard/pull/2059) [`b6d5270114d7865c4acde540433ff819e36caccf`](https://github.com/learningeconomy/LearnCard/commit/b6d5270114d7865c4acde540433ff819e36caccf) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop two false reports at app start. Campaign messages no longer fail with "Campaign profile changed" when the wallet's DID turns from did:key into the profile's did:web as the profile loads (LEARN-CARD-APP-M7A). Credential list and count reads that React Query cancels (key change or unmount) are no longer reported as errors (LEARN-CARD-APP-M6W, M6T, M70).

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97), [`9ea97f319158a461ec42b4256c63b81ed53afe97`](https://github.com/learningeconomy/LearnCard/commit/9ea97f319158a461ec42b4256c63b81ed53afe97), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`98674f16ea4ff1b8407749da2edcfbe5e023a7ac`](https://github.com/learningeconomy/LearnCard/commit/98674f16ea4ff1b8407749da2edcfbe5e023a7ac), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/types@6.2.0
    - @learncard/didkit-plugin@1.11.0
    - @learncard/lca-api-plugin@3.0.0
    - @learncard/sss-key-manager@0.3.3
    - @learncard/helpers@1.8.3
    - @learncard/learn-card-plugin@1.2.47
    - @learncard/ler-rs-plugin@0.1.38
    - @learncard/render-method-plugin@15.0.0

## Unreleased

### Patch Changes

- LC-2371: Shared store/add/bulk-save callers retain successful saves when consent discovery or sharing fails. Persist account-scoped retries and acknowledged terms so retries do not repeat successful contract mutations. Queue Partner Connect delivery before returning, pause stale-account attempts without consuming retries, and cancel retries after recategorization. Automatic sharing remains limited to LearnCloud-indexed credentials; the audience-copy cache and retry worker do not support SQLite-only sources.
- LC-2371: Persist only credential identifiers and category in automatic delivery jobs, without optional display or network metadata.
- LC-2371: Persist the latest failed contract destinations alongside delivery checkpoints and replace that snapshot after each completed discovery pass.

## 0.8.2

### Patch Changes

- [#1875](https://github.com/learningeconomy/LearnCard/pull/1875) [`0cd204d5d1d9af393001a17b772339bfd9a5b6dd`](https://github.com/learningeconomy/LearnCard/commit/0cd204d5d1d9af393001a17b772339bfd9a5b6dd) Thanks [@Custard7](https://github.com/Custard7)! - Point Terms of Service and Privacy Policy links at https://learncard.com/terms-of-service and https://learncard.com/privacy-policy (LearnCard production config, tenant defaults used by VetPass, and fallback constants).

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fresh-device Passport/Home counts: the counts start the visibility backfill when its marker is missing, so a sign-in that skips the auth coordinator still writes it, and the marker read goes in the same batched request as the counts (LC-2413).

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud index `getPage`/`getCount` accept `$ne`, `$nin` and `$in` on encrypted fields (sent as `fields.$nin` / `fields.$in` hashes; equality-only queries are unchanged). Internal index records (verifiable data, Self-Assigned Skills, internal categories) are written with `hidden: true`, a one-time per-account client backfill marks existing ones, and Passport and Home counts come from one index count request per tile instead of walking the whole index once the backfill is done (LC-2412, LC-2413).

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LearnCloud `index.add` skips a record whose `uri` is already indexed (one count lookup per add, by the existing `uri` field hash) and returns `true`, so new duplicate uri rows can't inflate index counts. Passport and Home counts no longer wait for this device's visibility backfill: a finished backfill leaves a LearnCloud marker, a fresh device reads it in the same batched request as the counts, and accounts with no marker count from one 1000-record index read instead of the paged walk (LC-2413).

- [#2044](https://github.com/learningeconomy/LearnCard/pull/2044) [`ae4eb0ffc9c23119c469af38e8866b5086179b70`](https://github.com/learningeconomy/LearnCard/commit/ae4eb0ffc9c23119c469af38e8866b5086179b70) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Keep Passport and Home counts visible from the cached index walk during background refetches and after a failed refresh (LC-2412), reuse the walk for 5 minutes, and take 100-record pages after the first page so the complete walk needs far fewer round trips (LC-2413).

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1
    - @learncard/sss-key-manager@0.3.2
    - @learncard/helpers@1.8.2
    - @learncard/didkit-plugin@1.10.12
    - @learncard/lca-api-plugin@2.1.1
    - @learncard/learn-card-plugin@1.2.46
    - @learncard/ler-rs-plugin@0.1.37
    - @learncard/render-method-plugin@14.0.1

## 0.8.1

### Patch Changes

- [#2005](https://github.com/learningeconomy/LearnCard/pull/2005) [`439a7115220eff2d221ae5dd63d7c5306f7cc778`](https://github.com/learningeconomy/LearnCard/commit/439a7115220eff2d221ae5dd63d7c5306f7cc778) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Recover from malformed persisted infinite-query cache entries (LC-2352). A shared restore-boundary guard drops known infinite-query roots that are not valid `{ pages, pageParams }` InfiniteData before hydrate (unknown keys, including credentials with a `pages` extension, are left alone), and every `useInfiniteQuery` hook (including managed boosts) drops a bad in-memory entry and refetches instead of crashing on `pages.length`.

- [#2029](https://github.com/learningeconomy/LearnCard/pull/2029) [`928d25ea984d27626a7de6a2a421d66136e1f470`](https://github.com/learningeconomy/LearnCard/commit/928d25ea984d27626a7de6a2a421d66136e1f470) Thanks [@rhen92](https://github.com/rhen92)! - LC-2254: Route OpenSALT issuer-registry lookups through an allowlisted same-origin Netlify edge proxy (`/api/registry-proxy`) on web and native, so OpenSALT-listed issuers no longer show as unknown because of CORS. Falls back to the direct request, and never marks an issuer trusted on failure.

- [#1983](https://github.com/learningeconomy/LearnCard/pull/1983) [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2288] Recover credential claims in place without false expiration errors or duplicate issuance, preserving confirmed save and refresh progress.

    Expose claim reconciliation in CLI method and capability discovery, and require `call --write` because reconciliation can finish acceptance and usage accounting.

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7f430656d7ff8c780b375f109e870dd07b5b9bf2`](https://github.com/learningeconomy/LearnCard/commit/7f430656d7ff8c780b375f109e870dd07b5b9bf2), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/types@6.1.0
    - @learncard/lca-api-plugin@2.1.0
    - @learncard/helpers@1.8.1
    - @learncard/learn-card-plugin@1.2.45
    - @learncard/ler-rs-plugin@0.1.36
    - @learncard/render-method-plugin@14.0.0
    - @learncard/sss-key-manager@0.3.1

## 0.8.0

### Minor Changes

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

### Patch Changes

- [#1904](https://github.com/learningeconomy/LearnCard/pull/1904) [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d) Thanks [@gerardopar](https://github.com/gerardopar)! - Add branded campaign broadcast emails, duplicate-safe reservations, signed public unsubscribe, and private announcement email/push preferences.

- [#1925](https://github.com/learningeconomy/LearnCard/pull/1925) [`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2) Thanks [@Custard7](https://github.com/Custard7)! - Let the escrow enclave's own recovery emails (code, recovery started, release warning) carry the app's brand. The owner's device seals a display name into the escrow blob at enrollment (`recoveryBrand`), the same way it seals the recovery email and language. This needs the brand-aware enclave image, and stays off until a tenant turns it on (SECURITY.md D21).

    - **sss-key-manager:** new optional `escrow.emailBrand`. It is sealed as `recoveryBrand` only when the recovery contact is sealed (nitro enroll/replace), never on a carry. `createSSSStrategy` throws if the value is invalid. New export `canonicalEscrowEmailBrand` (ASCII letters, digits, space, `-`, `'`, `&`; 1-32 characters, starting with a letter; at most 3 digits in total and no `http`/`www`), plus `MAX_ESCROW_EMAIL_BRAND_LENGTH` and `MAX_ESCROW_EMAIL_BRAND_DIGITS`. `EscrowBlobPlaintext` gains `recoveryBrand?`. The blob and release parsers keep a valid brand and drop an invalid one without failing; before this change they dropped the field entirely. `violatesCarryContactRule` also flags a target that claims a brand.
    - **learn-card-base:** new tenant config flag `auth.sss.escrowSealEmailBrand` (default false). When it is on, `getEscrowStrategyConfig(sss, { appBrandName })` forwards the canonical app name as `emailBrand`. An invalid name is logged and omitted, and escrow stays enabled. `getEscrowEmailSender` now returns `mixed`, which is true when this app seals its brand. New optional `auth.sss.escrowSharedEmailBrands` (the other apps sharing this app's DIDs): with sealing on, an app whose fallback brand is its own (LearnCard) gets a `shared` note naming them, since a shared DID's brand is "last writer wins". New `getTenantEscrowStrategyConfig(sss, tenant)`, used by both apps' `sss` factories, forwards `branding.name`.
    - **learn-card-app:** passes `branding.name` through `getTenantEscrowStrategyConfig`. While sealing is on, the recovery screens say the code and updates may come from either brand, or, in LearnCard, from VetPass if the user also uses it (4 new keys in each of the 4 locales).
    - **lca-api:** no code change. The software enclave now keeps the sealed brand through carry and rewrap because it uses the updated parser (covered by a test).

- [#1945](https://github.com/learningeconomy/LearnCard/pull/1945) [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0) Thanks [@smurflo2](https://github.com/smurflo2)! - Enforce current profile age rules in analytics preferences and keep optional telemetry off until account and tenant permission resolve. Retire SDK sessions on opt-out without replaying queued data, while preserving necessary security error reporting.

    Keep ordinary preferences available during profile-authority outages without erasing saved analytics consent. Share session-bound preference reads, preserve legacy ISO birth-date formats and avoid initializing web Firebase merely to disable collection.

    Report unavailable analytics opt-in instead of silently accepting it, keep age-enforced reads available when a repair cannot be saved, and ensure preference writes target the newly selected account.

    Use checked-in Lambda stage configuration for the profile authority URL instead of forwarding stale deployment-environment values as secrets.

    Normalize the shared Brain URL for login-email locale lookups and preserve onboarding AI and bug-report choices when analytics authority is unavailable. Keep the Firebase logger import independent of the wallet barrel.

- [#1988](https://github.com/learningeconomy/LearnCard/pull/1988) [`b40737bd683efb7ce66bb1e205f002b13cda3b4e`](https://github.com/learningeconomy/LearnCard/commit/b40737bd683efb7ce66bb1e205f002b13cda3b4e) Thanks [@gerardopar](https://github.com/gerardopar)! - Fix Web3Auth sign-in on browser localhost by skipping the SDK session write rejected by the session server's CORS policy. Preserve key derivation and session persistence on other web hosts.

- [#1871](https://github.com/learningeconomy/LearnCard/pull/1871) [`a7923d7deaf0baf7205bbae1f6fe132e846fed44`](https://github.com/learningeconomy/LearnCard/commit/a7923d7deaf0baf7205bbae1f6fe132e846fed44) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2294] Search complete credential collections, keep visible totals stable, and recover from incomplete loading without misleading empty states.

    Keep searching other records and metadata pages when one legacy credential cannot load, while preserving an incomplete, retryable result. Scope shared-credential metadata caches to the reader account, and translate collection status and recovery feedback in LearnCard and ScoutPass with accessible dashboard contrast.

    Search older wrapped credentials by displayed and achievement names, keep scrolling after collection totals finish, and refresh only the originating account's affected lists once per bulk save. Localize LearnCard's unavailable category counts with narrow, right-to-left-safe layouts, and preserve live ScoutPass managed-list localization.

    Await optimistic list/count updates after saving without making claim completion or contract sync wait for background paginated rescans.

- [#1957](https://github.com/learningeconomy/LearnCard/pull/1957) [`95f865a4c259b85001687703540fbd3b2247e48a`](https://github.com/learningeconomy/LearnCard/commit/95f865a4c259b85001687703540fbd3b2247e48a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - React Query cache fixes (LC-2349 to LC-2355): managed-boost writes use the same key as the list, LearnCard App drops saved caches from other app versions, ScoutPass waits for SQLite instead of dropping saves, malformed cached lists no longer crash readers, web logout deletes the saved cache before redirect, profile switches reset non-profile-scoped queries, and delete restores stale-time on the profile it pinned.

- [#1925](https://github.com/learningeconomy/LearnCard/pull/1925) [`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2) Thanks [@Custard7](https://github.com/Custard7)! - Prepare VetPass to use escrow recovery on LearnCard's escrow enclave. The enclave serves one tenant: it signs and checks its own authority tenant label (`learncard`). Before this change VetPass sent its app tenant (`vetpass`) instead, so its first authority-state read failed.

    - **sss-key-manager:** new optional `escrow.authorityTenant`, used for everything the enclave signs or checks (intent tenant, authority state, hold and code-delivery records, persisted recovery expectations). `tenantId` is still sent as `X-Tenant-Id` and used for branding. It defaults to `tenantId`, so LearnCard and ScoutPass behave as before. If signed evidence carries another label, the client throws the new `EscrowAuthorityTenantMismatchError` (a subclass of `EscrowEvidenceError` that names both labels) before rotating shares or taking any recovery step. A malformed label throws in `createSSSStrategy`.
    - **learn-card-base:** new tenant config field `auth.sss.escrowAuthorityTenant` (validated), forwarded with the escrow trust policy by `getEscrowStrategyConfig`. Also adds the helpers `getEscrowAuthorityTenant`, `escrowAuthorityBrandName`, `getEscrowEmailSenderBrand` and `getEscrowEmailSender` (compares the app's `branding.name` with the enclave brand).
    - **lca-api:** checks escrow intents and authority state against the new `ESCROW_AUTHORITY_TENANT` setting (default `learncard`, so no infrastructure change), not the client-supplied `X-Tenant-Id`. It also refuses an enroll when the authority state it reads carries a different tenant. Holds, emails and links still use the app tenant. The default is global, so the ScoutPass deployment (escrow off) must set its own value before it turns escrow on.
    - **learn-card-app:** no VetPass config change: VetPass escrow stays off at every stage until the SSS switch turns it on together with LearnCard production. A new test keeps it off until then, and afterwards fails if VetPass and LearnCard differ in key derivation, escrow mode, pins or authority tenant at any deployed stage. When the enclave's email brand differs from the app's, the recovery screens explain that the code and some other emails come from LearnCard (4 locales).
    - **escrow-canary:** tier 3 reports any `EscrowEvidenceError` subclass, including the new tenant mismatch, as `evidence` rather than `unexpected`.

- [#1992](https://github.com/learningeconomy/LearnCard/pull/1992) [`18451f510c3d8a91343e6cbc6ffd5d129d771119`](https://github.com/learningeconomy/LearnCard/commit/18451f510c3d8a91343e6cbc6ffd5d129d771119) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2294] Remove routine credential loading text and continuation buttons while preserving automatic pagination and retry.

    Keep screen-reader announcement regions mounted while idle so search and loading failures can be announced without restoring routine visible status text.

    Keep automatic pagination connected when switching between Card and List views so older credentials remain reachable.

- [#1987](https://github.com/learningeconomy/LearnCard/pull/1987) [`278e88258bb918c3e794f9ec3bd148b6e40afeec`](https://github.com/learningeconomy/LearnCard/commit/278e88258bb918c3e794f9ec3bd148b6e40afeec) Thanks [@Custard7](https://github.com/Custard7)! - Fix "no such table: users" when creating an account on web after signing out in the same tab. Logout deletes the browser's SQLite store, but table setup was remembered for the whole page load; it is now re-checked each time the database is opened. Onboarding no longer fails when only the local user cache write fails.

- [#1971](https://github.com/learningeconomy/LearnCard/pull/1971) [`03e81d9908d3ba9eae473103ead4fff6099b7f02`](https://github.com/learningeconomy/LearnCard/commit/03e81d9908d3ba9eae473103ead4fff6099b7f02) Thanks [@Custard7](https://github.com/Custard7)! - Web3Auth sign-in now checks which method the account signs in with before deriving a key. If the account uses SSS and this login would derive a different key, sign-in stops and asks the user to update the app instead of creating a different, empty identity. Accounts migrated from Web3Auth keep signing in with Web3Auth through the login they migrated with: lca-api records that login at `/keys/migrate` (`web3AuthLogin`, only when it is the account's sole login) and reports `isWeb3AuthLogin` from `/keys/auth-share`. Migrations from before this change have no recorded login and are stopped on Web3Auth builds.

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2), [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48), [`13e0809239cd73c5153a3ff82b268afb21b665b2`](https://github.com/learningeconomy/LearnCard/commit/13e0809239cd73c5153a3ff82b268afb21b665b2)]:
    - @learncard/types@6.0.0
    - @learncard/sss-key-manager@0.3.0
    - @learncard/helpers@1.8.0
    - @learncard/lca-api-plugin@2.0.16
    - @learncard/learn-card-plugin@1.2.44
    - @learncard/ler-rs-plugin@0.1.35
    - @learncard/render-method-plugin@13.0.0

## Unreleased

### Patch Changes

- Add progressive, account-scoped credential collection queries with shared visibility, metadata-only totals/title search, and bounded legacy-title resolution (LC-2294). Backfill index metadata only for documents already opened instead of downloading every indexed credential during pagination.
- Keep credential claim completion and contract sync independent of background paginated list rescans while awaiting optimistic category/count updates (LC-2294).

## 0.7.9

### Patch Changes

- [#1929](https://github.com/learningeconomy/LearnCard/pull/1929) [`2c75125b4e03dfb2cc7579cfa5b796b3519e3ac4`](https://github.com/learningeconomy/LearnCard/commit/2c75125b4e03dfb2cc7579cfa5b796b3519e3ac4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix native sign-in failing at Web3Auth account setup. Web3Auth's session server rejects CORS from Capacitor's localhost origin, so native builds now derive the key without saving an SDK session there. Web behavior is unchanged.

- [#1923](https://github.com/learningeconomy/LearnCard/pull/1923) [`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6) Thanks [@Custard7](https://github.com/Custard7)! - PIN sign-in: wrong PIN entries made during the same sign-in on the same device are now treated as the user's own typos (own-typos rule, approved). They no longer trigger the "someone may have tried your PIN" warning, and they no longer block the same-PIN budget refresh. Only wrong entries recorded before the sign-in started, or entries from anywhere else during it, still count. The coordinator records the PIN status when the flow starts, counts its own mismatch responses, and passes both to the strategy (`input.pinAttempts`). The strategy refreshes the PIN only when nothing was recorded before the flow and every status read shows exactly the flow's own entries. lca-api now accepts a non-zero `expectedPinCharges.wrongAttempts`, but still writes only while the PIN shows exactly those charges, so a foreign entry that lands at any point still blocks the refresh. A flow is bound to one PIN generation and ends at any sign-in, and lca-api answers "Incorrect PIN." only for a wrong entry it actually recorded (otherwise CONFLICT). Sign-up now requires a recovery PIN ("Create your PIN": "You'll use it to sign in on new devices."), but it fails open. The step is skipped when escrow is not confirmed available in time. A save that errors or hangs (30s deadline) shows the error and allows a retry, and "Skip for now" appears from the second failed save (the announced error then says so, and focus returns to the PIN boxes); that skip writes no prompt flag, so the first-time PIN prompt asks again on a later start.

    App copy and layout: the new-device PIN screen is now "Confirm it's you" ("Enter your 6-digit PIN to finish signing in."), without the tinted panel behind the PIN boxes, with "Other ways to confirm", "Approve from another device", "Show N more", and one quiet "Trouble signing in?" link to the 7-day path (accounts without a PIN keep their existing screen). The post-PIN-sign-in sheet replaces its yes/no question with "You're signed in" / "Done" plus a quiet "Lost a device? Secure your account" link, or, when wrong entries other than the user's own typos are recorded, an amber "Someone may have tried your PIN" warning leading with "Choose a new PIN" (with "Not now"). Account Recovery settings replace the boxed "Signed in somewhere you don't recognize?" card with a quiet "Sign out of other devices" row under "Security" at the end, marked with an amber dot while wrong PIN entries other than the user's excused own typos are recorded against the current PIN (`ready.escrowPinAttention`); the secure flow's confirm screen keeps the full explanation, now uses a red destructive button, and focuses Cancel first. Translated into es, fr and ar.

- [#1928](https://github.com/learningeconomy/LearnCard/pull/1928) [`e6ce315cf2fa13247b41952977649ca265dfec54`](https://github.com/learningeconomy/LearnCard/commit/e6ce315cf2fa13247b41952977649ca265dfec54) Thanks [@Custard7](https://github.com/Custard7)! - Restore quiet retry for Web3Auth sign-in network failures. Since the multi-tab sign-in fix, every Web3Auth error was rewritten to a generic message before the auth coordinator saw it, so connectivity failures showed the "We couldn't finish signing you in" error screen instead of returning to idle and retrying.

    Record which Web3Auth setup step failed (init, connect, identity check, private key, ...) and a redacted error type, code and message in the "Web3Auth account setup failed" log, so production sign-in failures can be diagnosed.

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/sss-key-manager@0.2.7
    - @learncard/types@5.24.2
    - @learncard/helpers@1.7.3
    - @learncard/lca-api-plugin@2.0.15
    - @learncard/learn-card-plugin@1.2.43
    - @learncard/ler-rs-plugin@0.1.34
    - @learncard/render-method-plugin@12.0.2

## 0.7.8

### Patch Changes

- [#1897](https://github.com/learningeconomy/LearnCard/pull/1897) [`372c1431e78a9708454f9c4c2f2c99dd5486b8e9`](https://github.com/learningeconomy/LearnCard/commit/372c1431e78a9708454f9c4c2f2c99dd5486b8e9) Thanks [@Custard7](https://github.com/Custard7)! - Keep the user's recovery PIN after a PIN recovery: the post-recovery re-enrollment now re-sets the PIN the user just entered (fresh attempt budget) instead of clearing it. Hold recovery, resumed recoveries and failed re-enrollment still clear the PIN, and the app only asks for a new PIN when it was cleared.

- [#1905](https://github.com/learningeconomy/LearnCard/pull/1905) [`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0) Thanks [@Custard7](https://github.com/Custard7)! - Make the recovery PIN the main way to sign in on a new device, without resetting the account. A PIN sign-in now keeps the account's shares, history, recovery methods and escrow: the device stores the released recovery piece at the current version and re-sets the same PIN for a fresh attempt budget only when no wrong entry is recorded against it; otherwise the PIN keeps its reduced budget and the app asks for a new, different PIN (refusing the PIN just used, also after a restart on that device, via a tag keyed by the account key), asking again on each app start until one is chosen; the same-PIN refresh is skipped when another charge landed during the release, and lca-api writes it only while the PIN still shows the charges the client saw (`expectedPinCharges`) (a lost login is linked with the new `POST /keys/recovery-session/pin-sign-in`, accepted only after a PIN release). The server emails the account's verified addresses on every PIN sign-in ("New device signed in with your PIN. Not you? Secure your account."), and the PIN status reports earlier wrong entries. The app leads its recovery screen with PIN entry (no sign-out warnings on that path; the 7-day hold keeps them), asks once after signing in whether a device was lost or the PIN is known to someone else (warning about earlier wrong entries), and adds "Secure my account" / "Sign out of all other devices" (`POST /keys/revoke-other-devices`), reachable from that question, Account Recovery settings and the email link `/account/secure`. That action re-splits the key, purges older versions and unlinks every login except the current one; it does not change the key itself, so a device that is already signed in may keep working until it signs out (the app says so). The revoke emails the account's contact and verified recovery addresses (new `account-secured` template, written for an owner who did not do it and may have lost their login: it says the recovery methods were reset and points to the tenant's support address, or to the organization when there is none). Every recovery token (recovery-email code, phrase, passkey, backup, waiting-period hold and PIN) is now bound to an account security epoch that every revoke and wiping rebind advances, so no token minted before one can rebind or re-link after it. Recovery is one-at-a-time: the coordinator rejects a second recovery while one is pending (`RecoveryInProgressError`; after a cancel, a new recovery-email code can be requested at once) and the app disables switching methods while a PIN sign-in is in flight. `@learncard/email-templates` omits an absent `locale` rather than passing `undefined` (`exactOptionalPropertyTypes`-safe) and exports each template from one declaration.

- Updated dependencies [[`372c1431e78a9708454f9c4c2f2c99dd5486b8e9`](https://github.com/learningeconomy/LearnCard/commit/372c1431e78a9708454f9c4c2f2c99dd5486b8e9), [`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/sss-key-manager@0.2.6
    - @learncard/types@5.24.1
    - @learncard/helpers@1.7.2
    - @learncard/lca-api-plugin@2.0.14
    - @learncard/learn-card-plugin@1.2.42
    - @learncard/ler-rs-plugin@0.1.33
    - @learncard/render-method-plugin@12.0.1

## 0.7.7

### Patch Changes

- [#1843](https://github.com/learningeconomy/LearnCard/pull/1843) [`41e3202735655982a2c2c9102681b2cc484b2c78`](https://github.com/learningeconomy/LearnCard/commit/41e3202735655982a2c2c9102681b2cc484b2c78) Thanks [@goblincore](https://github.com/goblincore)! - Bundle the browser SQLite custom element through its explicit component entry so production builds include all required JavaScript without a CDN script.

- [#1888](https://github.com/learningeconomy/LearnCard/pull/1888) [`39dc0d73fbb51a9e2101988e59c047fccd772f9d`](https://github.com/learningeconomy/LearnCard/commit/39dc0d73fbb51a9e2101988e59c047fccd772f9d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop `useGetCredentialList` from crashing on a malformed cached entry (LC-2330). The hook now drops a cache entry that isn't valid infinite-query data and refetches, `useGetRecordForUri` and `insertItem` skip or replace malformed entries, `insertItem` now prepends to the first page without disturbing later pages' cursors (so `hasNextPage` survives a failed refetch), Scouts busts its persisted query cache on each app version, and Scouts' add-credential mutation now targets the real `useGetCredentialList` / `useGetCredentialCount` keys.

- [#1884](https://github.com/learningeconomy/LearnCard/pull/1884) [`b4dcc259f4156c03d133b1a5e3563df69e45c2f4`](https://github.com/learningeconomy/LearnCard/commit/b4dcc259f4156c03d133b1a5e3563df69e45c2f4) Thanks [@goblincore](https://github.com/goblincore)! - Cancel modal-removal timers when their provider unmounts so delayed close callbacks cannot update a destroyed app or test environment.

- [#1860](https://github.com/learningeconomy/LearnCard/pull/1860) [`b0c7891371fa621a1c2c4a419a1d4f330ed2993a`](https://github.com/learningeconomy/LearnCard/commit/b0c7891371fa621a1c2c4a419a1d4f330ed2993a) Thanks [@goblincore](https://github.com/goblincore)! - Reconcile stale account shares that reuse the same share coordinate instead of stopping sign-in with an error. Preserve pending writes for a delayed server commit and retain existing handling for unrelated failures.

- [#1838](https://github.com/learningeconomy/LearnCard/pull/1838) [`095f40762b4d96ae00f5677cb46e272bb6da02a1`](https://github.com/learningeconomy/LearnCard/commit/095f40762b4d96ae00f5677cb46e272bb6da02a1) Thanks [@goblincore](https://github.com/goblincore)! - Keep native cached private-key restoration scoped to the active account. Restore duplicate rows only when they contain a single distinct key, and reject conflicting keys. If a UID lookup has no key, require authentication or recovery rather than restoring an email-only legacy key. Refresh account scope on retries and discard stale results if identity changes while reading.

- [#1882](https://github.com/learningeconomy/LearnCard/pull/1882) [`546ccf5505c4a6cbefb6b24206ece36157b87a54`](https://github.com/learningeconomy/LearnCard/commit/546ccf5505c4a6cbefb6b24206ece36157b87a54) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Skills map and skill counts now drop LearnCloud copies whose network credential was revoked on LearnNetwork with no status list. Copies record the network credential they came from (`networkUri`) and their status is checked through it. A status check that comes back unclear no longer brings back skills from a credential already seen revoked, including when the credential briefly fails to load. Only credentials that carry skills are checked, and status-list results are reused for five minutes or until a revoke or suspend clears them.

- [#1882](https://github.com/learningeconomy/LearnCard/pull/1882) [`546ccf5505c4a6cbefb6b24206ece36157b87a54`](https://github.com/learningeconomy/LearnCard/commit/546ccf5505c4a6cbefb6b24206ece36157b87a54) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Skills map and skill counts no longer include skills from revoked credentials, including LearnCloud copies and imported credentials (checked against their status list). The revoked credential still shows in the wallet with its revoked badge.

- [#1850](https://github.com/learningeconomy/LearnCard/pull/1850) [`578e831f41bc762ff12e5ad9be6ba765f2bed33d`](https://github.com/learningeconomy/LearnCard/commit/578e831f41bc762ff12e5ad9be6ba765f2bed33d) Thanks [@Custard7](https://github.com/Custard7)! - Prepare production for the Web3Auth → SSS migration: point SSS at lca-api's REST base (`/api`), refuse to migrate a key whose DID doesn't match the account (`verifyMigrationIdentity`), re-derive provisional migrations on a new device instead of stranding them, prompt escrow-enrolled accounts without a PIN once per device, and add the `sss-pilot` tenant overlays.

- [#1837](https://github.com/learningeconomy/LearnCard/pull/1837) [`9ca23fb866dcfa7c9cc1c63db3dd5f3c25917334`](https://github.com/learningeconomy/LearnCard/commit/9ca23fb866dcfa7c9cc1c63db3dd5f3c25917334) Thanks [@goblincore](https://github.com/goblincore)! - Coordinate shared SQLite connection and schema ownership, preserve successful operations when cleanup fails, and clear existing logout tables without requiring eagerly initialized schemas. Load web SQLite locally in LearnCard App and ScoutPass.

- Updated dependencies [[`b0c7891371fa621a1c2c4a419a1d4f330ed2993a`](https://github.com/learningeconomy/LearnCard/commit/b0c7891371fa621a1c2c4a419a1d4f330ed2993a)]:
    - @learncard/sss-key-manager@0.2.5
    - @learncard/lca-api-plugin@2.0.13

## 0.7.6

### Patch Changes

- [#1773](https://github.com/learningeconomy/LearnCard/pull/1773) [`eb3ff0177cfeeac012b996cae4d13622efe4053a`](https://github.com/learningeconomy/LearnCard/commit/eb3ff0177cfeeac012b996cae4d13622efe4053a) Thanks [@goblincore](https://github.com/goblincore)! - Wait and retry document uploads when extraction capacity is busy, with bounded backoff, cancellation, and localized feedback. Stop waiting on account changes or when the upload screen closes, and preserve results from requests already accepted for extraction.

- [#1788](https://github.com/learningeconomy/LearnCard/pull/1788) [`5c1cc2d52589fd3548c1f729614a1e663486dcb3`](https://github.com/learningeconomy/LearnCard/commit/5c1cc2d52589fd3548c1f729614a1e663486dcb3) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2258] Preserve Passport categories across private-link previews and shared collections, including wallet-index categories such as Work Experience, Resume, and Professional Title. Ignore unrecognized category hints and infer their display category from the original credential. Use a static own-key lookup for category hints instead of scanning the allowlist for each credential.

- [#1783](https://github.com/learningeconomy/LearnCard/pull/1783) [`8ca7c2e41ebc59c9e921fe1af9a01320483a50a9`](https://github.com/learningeconomy/LearnCard/commit/8ca7c2e41ebc59c9e921fe1af9a01320483a50a9) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2255] Improve Phone Number Login Error Handling and Verification Code Flow

- [#1729](https://github.com/learningeconomy/LearnCard/pull/1729) [`af3e0abb8e4e247c0ff1c7076b1ffa6e58256a9f`](https://github.com/learningeconomy/LearnCard/commit/af3e0abb8e4e247c0ff1c7076b1ffa6e58256a9f) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2262]: Add credential targeting and triggers to in-app messages

- [#1785](https://github.com/learningeconomy/LearnCard/pull/1785) [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104) Thanks [@gerardopar](https://github.com/gerardopar)! - feat(campaigns): add audience management and shared engagement state [LC-2265]

- [#1805](https://github.com/learningeconomy/LearnCard/pull/1805) [`84ab3b771c471ee96ccb7ddee3420ceefff6eae3`](https://github.com/learningeconomy/LearnCard/commit/84ab3b771c471ee96ccb7ddee3420ceefff6eae3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix: share one `start_topic` send across concurrent identical `startTopic` calls, and cancel the in-flight start when another session starts, the socket disconnects, or chat stores reset. A `startTopic` with different args now cancels the displaced start (last start wins), and disconnecting a pending start clears `isTyping`/`isLoading`

- [#1763](https://github.com/learningeconomy/LearnCard/pull/1763) [`eabb09dd327580b6157e65a20c2533ddea1f7b47`](https://github.com/learningeconomy/LearnCard/commit/eabb09dd327580b6157e65a20c2533ddea1f7b47) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2263] - Add Stories & Iframe in-app message presentations

- [#1777](https://github.com/learningeconomy/LearnCard/pull/1777) [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2245] Add issuer LinkedIn organization IDs, stable certification IDs, and opt-in localized social previews. Keep each preview bound to one encrypted presentation so a new share does not replace an earlier card; refresh metadata in place and recreate deleted references. Audit publisher and creation/update times, support owner/profile cleanup, preserve decryptable card URLs, and isolate private updates to their exact share record.

    Extract stable UUIDs from recognized LearnCard credential addresses to fit LinkedIn's certification ID field, retain other complete IDs only within the 80-character limit, and preserve family record identity independently of loaded pages. Use only eligible credential/achievement artwork for public previews, never recipient-photo fallbacks. Enable posting only after explicit preview publication succeeds and associate the disabled action with its consent explanation. Keep unresolved issuer placeholders out of LinkedIn organization names.

    Keep the share-preview request type in a type-only network-plugin import so consumers using `verbatimModuleSyntax` can typecheck.

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762), [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/types@5.24.0
    - @learncard/helpers@1.7.1
    - @learncard/lca-api-plugin@2.0.12
    - @learncard/learn-card-plugin@1.2.41
    - @learncard/ler-rs-plugin@0.1.32
    - @learncard/render-method-plugin@12.0.0
    - @learncard/sss-key-manager@0.2.4

## 0.7.5

### Patch Changes

- [#1727](https://github.com/learningeconomy/LearnCard/pull/1727) [`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Batch skill icon generation to fit request limits. `ai.generateSkillIcons` now rejects requests over 100 names or 2,500 total characters with BAD_REQUEST, and clients split large skill frameworks into batches under those limits.

    `@learncard/lca-api-client` now caps batched GET URLs at 8,192 characters (`maxURLLength`), so concurrent queries like those icon batches are sent as separate requests instead of being merged into one URL that API Gateway rejects with HTTP 431.

- [#1694](https://github.com/learningeconomy/LearnCard/pull/1694) [`5005858e8ffaebb83ae6be53908cd36b9ff3adf8`](https://github.com/learningeconomy/LearnCard/commit/5005858e8ffaebb83ae6be53908cd36b9ff3adf8) Thanks [@goblincore](https://github.com/goblincore)! - Prevent login from stalling after logout while other app tabs remain open. Preserve Firebase-managed database connections and clear authenticated sessions through Firebase sign-out. Add safe ScoutPass login diagnostics.

    Coordinate Web3Auth account setup across browser tabs so Firebase sign-in propagation does not reuse a token concurrently. Validate restored account identity and replace raw provider errors with safe sign-in messages.

    Clear stale account state when sign-out propagates to an already-open tab, without reopening its cached account or changing cold offline startup behavior.

    Bound queued Web3Auth lock acquisition without interrupting an active SDK operation, and verify Firebase sign-out removed this app's persisted user with a bounded, read-only diagnostic check.

- [#1769](https://github.com/learningeconomy/LearnCard/pull/1769) [`62a8c3e281e5ced669161a7144d34f3e17cbeae8`](https://github.com/learningeconomy/LearnCard/commit/62a8c3e281e5ced669161a7144d34f3e17cbeae8) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2202] Clarify extraction and confirmed save outcomes, keep saved originals accessible, avoid empty source credentials, and improve save responsiveness. Revalidate development assets to avoid stale Brave caches.

    Open empty or unreadable uploads from their feedback filename without saving a source credential. Preview supported filename extensions when device MIME types are missing or generic, while rejecting explicit HTML/SVG types.

    Keep blank files out of mixed and reopened reviews, preserve saved documents when processing is blocked, and localize extraction errors and retry actions.

    Keep readable legacy originals accessible alongside removable unavailable records, refresh document lists without stale cached results, and verify a résumé's identity before deleting it.

    Hide original-document records consistently from Recently Added and its full credential list without hiding issued credentials or published résumés.

    Preserve original-only uploads when AI is disabled, without calling the model or offering extraction retry; loading settings and service refusals leave saved originals unchanged.

    Keep CLI logging usable before SDK artifacts are built by separating operational diagnostics from SDK-backed credential validators.

- [#1743](https://github.com/learningeconomy/LearnCard/pull/1743) [`7ff06628cd51fdb19ab66db335284fec143d249c`](https://github.com/learningeconomy/LearnCard/commit/7ff06628cd51fdb19ab66db335284fec143d249c) Thanks [@goblincore](https://github.com/goblincore)! - Migrate styles to Tailwind 4.3. The published React styles now require Safari/iOS 16.4+, Chrome/Edge/Android WebView 111+, or Firefox 128+; this raises the supported browser floor and requires a major release of `@learncard/react`.

    Keep importing `dist/main.css` for card styles and optionally `dist/base.css` for the global reset. Card palette and font utilities retain literal values rather than inheriting host Tailwind tokens. Existing global utility class names remain subject to the normal stylesheet cascade. See the package README for migration and native release requirements.

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2
    - @learncard/helpers@1.7.0
    - @learncard/lca-api-plugin@2.0.11
    - @learncard/learn-card-plugin@1.2.40
    - @learncard/ler-rs-plugin@0.1.31
    - @learncard/render-method-plugin@11.0.0
    - @learncard/sss-key-manager@0.2.3

## 0.7.4

### Patch Changes

- [#1757](https://github.com/learningeconomy/LearnCard/pull/1757) [`e8fc3ba93e289521b281ceb5dd87c39450244413`](https://github.com/learningeconomy/LearnCard/commit/e8fc3ba93e289521b281ceb5dd87c39450244413) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: make names optional after Apple sign-in in LearnCard and ScoutPass

## 0.7.3

### Patch Changes

- [#1754](https://github.com/learningeconomy/LearnCard/pull/1754) [`7f68afd7f3bf30a07d42c18929ca90e1983825b7`](https://github.com/learningeconomy/LearnCard/commit/7f68afd7f3bf30a07d42c18929ca90e1983825b7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LC-2284: perf(scouts): only look up troop ID status when the boost menu opens, and cache recipient lists

## 0.7.2

### Patch Changes

- [#1712](https://github.com/learningeconomy/LearnCard/pull/1712) [`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c) Thanks [@goblincore](https://github.com/goblincore)! - Allow optional proof creation timestamps for the standardized ECDSA, EdDSA and BBS Data Integrity cryptosuites without rewriting signed payloads.

    Handle one-shot CHAPI events safely across account changes, allow cancellation during exchanges, deduplicate exact reopened offers using account-scoped fingerprints of the full signed payload, and avoid retrying consumed acknowledgements or cancellations. Preserve distinct same-ID credential revisions and explain that partial saves remain after cancellation. Keep storage diagnostics useful without logging private credential payloads or counterparty messages.

- [#1737](https://github.com/learningeconomy/LearnCard/pull/1737) [`ee6687b84f69802b3b512c65344510612b39a2a9`](https://github.com/learningeconomy/LearnCard/commit/ee6687b84f69802b3b512c65344510612b39a2a9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Store consent-flow credentials in the wallet before accepting them, so a credential whose wallet store fails stays pending and is retried on the next sync instead of being lost. A pending credential that's already in the wallet is now accepted without being stored again. If acceptance is refused because the issuer revoked or suspended the credential, the wallet record the sync just created is rolled back so it never stays in the wallet. The sync records which wallet record it's about to write before writing it, and keeps that marker across reloads until the credential is accepted, so the rollback still works if the write's response was lost or the app restarted in between. If localStorage rejects a write or stops being readable, the markers keep working from memory for the rest of the session instead of being dropped.

- [#1736](https://github.com/learningeconomy/LearnCard/pull/1736) [`58b7eeb1adde1a16d15ccaff9c85acf8e99b0168`](https://github.com/learningeconomy/LearnCard/commit/58b7eeb1adde1a16d15ccaff9c85acf8e99b0168) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Keep the consent-flow sync running after its first save, and stop one unreadable credential or one failed accept from blocking the rest of the sync. ScoutPass also re-syncs when the native app resumes.

- [#1721](https://github.com/learningeconomy/LearnCard/pull/1721) [`dc780c9ebf94cecec66116da7faa8f2f9482d3c4`](https://github.com/learningeconomy/LearnCard/commit/dc780c9ebf94cecec66116da7faa8f2f9482d3c4) Thanks [@Custard7](https://github.com/Custard7)! - Fix crashes when a credential has a missing or unknown category. Category metadata lookups now fall back to Achievement.

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1
    - @learncard/helpers@1.6.3
    - @learncard/lca-api-plugin@2.0.10
    - @learncard/learn-card-plugin@1.2.39
    - @learncard/ler-rs-plugin@0.1.30
    - @learncard/render-method-plugin@10.0.1
    - @learncard/sss-key-manager@0.2.2

## 0.7.1

### Patch Changes

- [#1693](https://github.com/learningeconomy/LearnCard/pull/1693) [`cb23aae65e6c481768f57094619ff7059af04518`](https://github.com/learningeconomy/LearnCard/commit/cb23aae65e6c481768f57094619ff7059af04518) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2209] Upgrade Registry Client & Improve useKnownDIDRegistry Caching

- [#1716](https://github.com/learningeconomy/LearnCard/pull/1716) [`9cbeeb916a77d787be9a31e755269daf498478a1`](https://github.com/learningeconomy/LearnCard/commit/9cbeeb916a77d787be9a31e755269daf498478a1) Thanks [@goblincore](https://github.com/goblincore)! - Restrict ScoutPass competency framework administration to accounts with a Global Admin ID. Hide the Admin Panel and management actions for other users, guard editor entry points, and preserve competency selection when creating badges. Document the remaining shared API authorization gap.

    Provide modal instance ownership to modal content so revoked competency access closes only the affected modal, including its fullscreen shell, without closing unrelated overlays or invoking save callbacks.

- Updated dependencies []:
    - @learncard/lca-api-plugin@2.0.9

## 0.7.0

### Minor Changes

- [#1608](https://github.com/learningeconomy/LearnCard/pull/1608) [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012) Thanks [@Custard7](https://github.com/Custard7)! - Add an injectable Keycloak auth provider and sign-in adapter using OIDC authorization-code PKCE, login-ticket brokering, native social hooks, and tenant configuration validation.

- [#1637](https://github.com/learningeconomy/LearnCard/pull/1637) [`ec321885908bab179acac7fec910bf61c42deb5f`](https://github.com/learningeconomy/LearnCard/commit/ec321885908bab179acac7fec910bf61c42deb5f) Thanks [@goblincore](https://github.com/goblincore)! - Add gated referral invitations with attributed cards, audience and permission review, confirmed decline, and pending invitation recovery after alert dismissal. Require both tenant configuration and the enableContractRequests rollout flag; preserve existing AI and owner-only consent flows. Localize the experience in English, Spanish, French, and Arabic.

    Show receiving organizations in consent and connected-app details and recheck current referral state before consent submission. Include a signed HTTP outcome acceptance lab and integration walkthrough.

    Keep the receiving organizations visible in detailed privacy settings and connected-app access editing, while preserving the existing owner-only layout.

    Bind referral acceptance to the reviewed request ID under the contract lock, reject expired contracts on consent/re-consent, and keep invitation conflicts in the review screen. Stop polling terminal invitations, localize permission summaries, retry failed dismissals, and support host-reachable webhook capture from Docker.

    Document the complete referral, auto-boost, outcome, claim, synchronization and webhook lifecycle. Add tested integrator snippets for recipient contracts, signing authority setup, scoped runtime tokens and polling recovery, including the client activity required for live sharing.

    Refine referral cards and review panels with compact typography, grouped audience and permission details, accessible actions, and lighter privacy settings. Keep invitation and consent behavior unchanged.

### Patch Changes

- [#1644](https://github.com/learningeconomy/LearnCard/pull/1644) [`37a3db8ff98a35c8e9e140569a693c9e0ed00165`](https://github.com/learningeconomy/LearnCard/commit/37a3db8ff98a35c8e9e140569a693c9e0ed00165) Thanks [@smurflo2](https://github.com/smurflo2)! - Preserve the parent's displayed profile image across account switches. Refresh the destination profile query without overwriting the source account's cache or delaying switch completion on a profile-read failure.

    Keep explicitly typed children classified as children when switching accounts, even if a legacy record has the service-profile flag.

- [#1644](https://github.com/learningeconomy/LearnCard/pull/1644) [`37a3db8ff98a35c8e9e140569a693c9e0ed00165`](https://github.com/learningeconomy/LearnCard/commit/37a3db8ff98a35c8e9e140569a693c9e0ed00165) Thanks [@smurflo2](https://github.com/smurflo2)! - Keep cached profile images visible when switching accounts. An image that finishes loading before the source-change effect must not be hidden behind the initial placeholder.

- [#1661](https://github.com/learningeconomy/LearnCard/pull/1661) [`088a94e0b8937f38f2ad6d4af05c22d78f0010a1`](https://github.com/learningeconomy/LearnCard/commit/088a94e0b8937f38f2ad6d4af05c22d78f0010a1) Thanks [@gerardopar](https://github.com/gerardopar)! - Validate and canonicalize the active locale for all callers, including backend request URLs and payloads as well as CLR date and quantity formatting. Malformed values such as `en_US` or `en--US` now fall back to `en` instead of being stripped and passed through. Valid tags use canonical casing (`EN-us` becomes `en-US`). Validation rejects crafted values containing request delimiters, preserving request-parameter safety.

- [#1632](https://github.com/learningeconomy/LearnCard/pull/1632) [`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad) Thanks [@goblincore](https://github.com/goblincore)! - Add explicit consent contract data recipients and audience version acknowledgements. Enforce current consent status, expiry, category sharing, and recipient membership on consented data reads. Recipient additions freeze after first consent; removals immediately revoke API access and invalidate stale consent/update/sync acknowledgements.

    Update existing app consent paths to review the current data audience, encrypt for all recipients, and cache copies by the full audience. Background synchronization reloads recipients and acknowledges the current version.

- [#1634](https://github.com/learningeconomy/LearnCard/pull/1634) [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085) Thanks [@goblincore](https://github.com/goblincore)! - Add attributed generic contract requests, target-only denial, retained cancellation history, and optional referral identity on consent history and exports. Preserve legacy AI request payloads and owner-only consent behavior.

    Persist correlated notification intents with consent mutations and retry via a leased Lambda/Docker worker. Fan out to the owner and current data recipients; give a requester outside that audience only a minimal decision. Recheck audience membership and current consent permissions before delivery, including queued notifications, and expose stable event and delivery IDs for downstream deduplication.

    Keep app request hooks and legacy AI component props aligned with the shared request status type, including retained generic cancellations.

- [#1638](https://github.com/learningeconomy/LearnCard/pull/1638) [`aaeca3dad4a899a4ce7e96009ba211b4c27af7a2`](https://github.com/learningeconomy/LearnCard/commit/aaeca3dad4a899a4ce7e96009ba211b4c27af7a2) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2111] Add Qualifications across LearnCard navigation, credential organization, issuance, sharing, and resumes. Reclassify eligible automatic categories while preserving explicit choices, default qualifications to certificate displays, and keep expired credentials visible and shareable. Add illustrated test credentials and viewer support for preserving their expiration dates.

    Fix Boost notification render loops by reusing URI-keyed cached Boost details.

    Preserve indexed categories in sharing and classify preselected credentials once, reusing cached Boost lookups when index metadata is unavailable.

    Give Qualifications a distinct navigation identity so it does not reuse another menu item's React key.

    Retry truncated category scans on the next session and refresh open sharing lists after reclassification.

    Keep available credentials selectable when another indexed credential cannot be loaded.

    Replace Qualifications trophy placeholders with the supplied Figma SVG artwork across wallet tiles, navigation, selectors, activity filters, credential corners, and image fallbacks. Keep Colorful and Formal variants independent and preserve the existing Formal empty-state fallback.

    Use an orange Qualifications palette across Passport tiles, category pages, Boost previews, notifications, and certificate displays. Match the existing section shades with orange-300 tiles and tabs, orange-400 headers, orange-200 page backgrounds, and orange-500 count badges with dark text. Keep Neutral Mode surfaces neutral while using the supplied Colorful Solid Color Qualifications icon in both Passport layouts.

    Fix About Qualifications to display Qualifications artwork and explain professional credentials instead of falling back to Skills. Select descriptor content by category rather than the translated title, add the description in every supported language, and present the modal through the shared inset-owning surface.

    Use white Passport category-card backgrounds in Neutral Mode for both tile and list views. Preserve the existing Colorful category backgrounds and icons.

    Recognize French Qualification and Qualifications labels as legitimate cognates in the untranslated-value guard, and normalize the changed-file formatting required by CI. Resolve existing Boost helper lint errors without changing credential updates, template ordering, recipient filtering, query parameters, or image selection.

- [#1643](https://github.com/learningeconomy/LearnCard/pull/1643) [`c2c1d4617459f4b255ab27e4e1f4fa410782a317`](https://github.com/learningeconomy/LearnCard/commit/c2c1d4617459f4b255ab27e4e1f4fa410782a317) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2208] Clean up prod console noise

- [#1621](https://github.com/learningeconomy/LearnCard/pull/1621) [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5) Thanks [@Custard7](https://github.com/Custard7)! - Add PCR pinning, production guard, and staged rollout support for escrow recovery.

- [#1609](https://github.com/learningeconomy/LearnCard/pull/1609) [`cc653de8bda6f7ceda98ed8910e46901877a6f20`](https://github.com/learningeconomy/LearnCard/commit/cc653de8bda6f7ceda98ed8910e46901877a6f20) Thanks [@Custard7](https://github.com/Custard7)! - Honor reauthentication intent for Keycloak login tickets and validate returning identities before publishing redirect results.

- [#1608](https://github.com/learningeconomy/LearnCard/pull/1608) [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012) Thanks [@Custard7](https://github.com/Custard7)! - Tighten types in the Keycloak auth provider and sign-in adapter: guard the nullable `ErrorResponse.error` code before comparing it, and give the pending sign-in attempt an explicit accessor so TypeScript doesn't narrow it to `never` across the redirect-completion closure.

- [#1608](https://github.com/learningeconomy/LearnCard/pull/1608) [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012) Thanks [@Custard7](https://github.com/Custard7)! - Replace the regex-based trailing-slash trim in the Keycloak auth provider's authority-URL construction with a linear-time character loop, resolving a CodeQL polynomial-ReDoS finding. Behavior is unchanged.

- [#1609](https://github.com/learningeconomy/LearnCard/pull/1609) [`cc653de8bda6f7ceda98ed8910e46901877a6f20`](https://github.com/learningeconomy/LearnCard/commit/cc653de8bda6f7ceda98ed8910e46901877a6f20) Thanks [@Custard7](https://github.com/Custard7)! - Keycloak auth provider: add an optional `navigate` redirect-navigator seam so native hosts can complete sign-in through a system auth sheet instead of a page redirect, and best-effort revoke the refresh token on sign-out paths that never reach Keycloak's `end_session` endpoint (e.g. native).

- [#1609](https://github.com/learningeconomy/LearnCard/pull/1609) [`cc653de8bda6f7ceda98ed8910e46901877a6f20`](https://github.com/learningeconomy/LearnCard/commit/cc653de8bda6f7ceda98ed8910e46901877a6f20) Thanks [@Custard7](https://github.com/Custard7)! - Add authBridgeUrl to tenantKeycloakConfigSchema for native branded sign-in transitions

- [#1697](https://github.com/learningeconomy/LearnCard/pull/1697) [`11d788511a39ff1f9416e37c3626da2a7e02cdfe`](https://github.com/learningeconomy/LearnCard/commit/11d788511a39ff1f9416e37c3626da2a7e02cdfe) Thanks [@goblincore](https://github.com/goblincore)! - Keep membership ID storage URIs separate from signed credentials so direct Boost IDs verify without JSON-LD data-loss errors. Preserve legacy wrapped IDs and avoid restoring the old combined objects from the persisted query cache.

- [#1608](https://github.com/learningeconomy/LearnCard/pull/1608) [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012) Thanks [@Custard7](https://github.com/Custard7)! - Honor Shared Computer session persistence for Keycloak, migrate existing token records between browser stores, and retain the selected mode across redirects and reloads. Safely construct providers outside browsers and simplify callback error handling.

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012)]:
    - @learncard/types@5.23.0
    - @learncard/sss-key-manager@0.2.1
    - @learncard/ler-rs-plugin@0.1.29
    - @learncard/helpers@1.6.2
    - @learncard/lca-api-plugin@2.0.8
    - @learncard/learn-card-plugin@1.2.38
    - @learncard/render-method-plugin@10.0.0

## 0.6.0

### Minor Changes

- [#1529](https://github.com/learningeconomy/LearnCard/pull/1529) [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f) Thanks [@Custard7](https://github.com/Custard7)! - SSS prod hardening: confirmed recovery enrollment, lost-login identity rebind, and an isolated email relay.

    - Recovery methods now carry `confirmedAt` and must be proven before they count (email confirmation code, phrase challenge words, backup re-decrypt, passkey round trip). New SSS accounts are `active` immediately; web3auth migrations stay `provisional` until a method is confirmed.
    - New recovery-session flow lets a user whose sign-in identity is gone recover via a verified personal email and bind a new sign-in.
    - Email recovery shares are encrypted on the client to an isolated relay's public key; `lca-api` never sees plaintext. Provider tokens move from query strings to the `X-Auth-Token` header.
    - Sensitive key routes require a single-use DID challenge; key records are keyed by immutable provider ID.
    - `recovery-key` email template now requires `confirmationCode`.
    - Auth-share initialization requires the provider uniqueness index before inserting, preventing competing first writes from creating duplicate accounts. Existing records with missing or BSON-null auth material retain atomic update protection.
    - Automatic stale-key cleanup preserves unresolved pending shares for delayed commits; explicit device forgetting still removes them. Custom SSS storage adapters now implement `deleteDeviceShare(id?)` to remove only the selected share and its version.

### Patch Changes

- [#1601](https://github.com/learningeconomy/LearnCard/pull/1601) [`3850da277fe17d421bc055cef3cac65616b7626d`](https://github.com/learningeconomy/LearnCard/commit/3850da277fe17d421bc055cef3cac65616b7626d) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2207] Limit wrong code attempts on email login verification

- [#1565](https://github.com/learningeconomy/LearnCard/pull/1565) [`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd) Thanks [@Custard7](https://github.com/Custard7)! - Escrow PIN fast release: an optional PIN release policy on the existing escrow-recovery substrate.

    - The escrow recovery share now supports a second release policy alongside the 7-day hold: `pin`. A user who sets an optional 6-12 digit PIN can recover immediately by presenting it, instead of waiting for the hold. Custodianship is unchanged — this adds a release policy on the already-sealed blob, not a second custodial share.
    - PIN verifier lives inside the enclave-sealed envelope (`EscrowBlobPlaintext.pinVerifier`); a leaked DB alone yields nothing to brute force. Client derives the proof with Argon2id and the enclave constant-time compares.
    - 10 lifetime failed attempts locks the PIN (`EscrowPinLockedError`); the 7-day hold path is always available as a fallback. Setting/changing a PIN rotates the escrow share.
    - Carry the sealed PIN verifier across share rotations while preserving its salt and attempt counters; explicit removal and unavailable carry still enroll without a PIN.
    - New app UI: recovery PIN setup overlay after first setup (skippable), a Recovery PIN row in recovery settings (set/change/remove), and a PIN-first step in the recovery flow with fallback to the existing hold.

- [#1559](https://github.com/learningeconomy/LearnCard/pull/1559) [`f7b54c45cf495e14cc7b2824653c8f0a63b61660`](https://github.com/learningeconomy/LearnCard/commit/f7b54c45cf495e14cc7b2824653c8f0a63b61660) Thanks [@Custard7](https://github.com/Custard7)! - Escrow recovery client hardening.

    - `logout()` / `forgetDevice()` wait at most 10s for in-flight escrow writes; escrow, DID-challenge and auth-share requests carry a 30s abort timeout so a stalled socket can no longer block session end.
    - Share rotations are serialized behind a single lock (`withRotationLock`) and concurrent enrollment repairs share one rotation; a failed escrow enrollment POST is retried with the same shares instead of burning another share version.
    - Pending 7-day recovery requests use the same device-secret storage as the SSS device share (`createDeviceShareStorage`: encrypted SQLite on native Capacitor, adaptive IndexedDB/sessionStorage on web). New optional `clearPendingEscrowRecovery` coordinator hook lets apps wipe it on forget-device.
    - Email-link completion rotates through `atomicUpdateShares` instead of separate device/server writes.
    - Recovery UI: "Keep this page open until your account is restored." hint while finishing a hold; automatic-recovery card shows contextual turning on/off copy and "Not turned on" instead of a static "Setting up...".

- [#1623](https://github.com/learningeconomy/LearnCard/pull/1623) [`06649f1f9995c0a0eeee91b793fc174cf5e4a239`](https://github.com/learningeconomy/LearnCard/commit/06649f1f9995c0a0eeee91b793fc174cf5e4a239) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2193] Change technical url to "Resume Builder"

- [#1612](https://github.com/learningeconomy/LearnCard/pull/1612) [`6c27d772ae41ccbd8fdac6f9d40f93ed22569416`](https://github.com/learningeconomy/LearnCard/commit/6c27d772ae41ccbd8fdac6f9d40f93ed22569416) Thanks [@goblincore](https://github.com/goblincore)! - fix(LC-2182): verify connectivity and warn on slow or unstable connections

- [#1614](https://github.com/learningeconomy/LearnCard/pull/1614) [`ae10525fbd0ef284aabe1b03d12db147a1922f2c`](https://github.com/learningeconomy/LearnCard/commit/ae10525fbd0ef284aabe1b03d12db147a1922f2c) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2191] Replace Demo School with standards-pure sample personas, including plain OBv3 ConsentFlow issuance without proprietary `boostId` fields.

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`f7b54c45cf495e14cc7b2824653c8f0a63b61660`](https://github.com/learningeconomy/LearnCard/commit/f7b54c45cf495e14cc7b2824653c8f0a63b61660), [`dab95a1313b10f0339a4284cb5dcdc2f459dcdd5`](https://github.com/learningeconomy/LearnCard/commit/dab95a1313b10f0339a4284cb5dcdc2f459dcdd5), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f), [`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb)]:
    - @learncard/sss-key-manager@0.2.0
    - @learncard/types@5.22.0
    - @learncard/helpers@1.6.1
    - @learncard/lca-api-plugin@2.0.7
    - @learncard/learn-card-plugin@1.2.37
    - @learncard/ler-rs-plugin@0.1.28
    - @learncard/render-method-plugin@9.0.0

## 0.5.0

### Minor Changes

- [#1587](https://github.com/learningeconomy/LearnCard/pull/1587) [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba) Thanks [@Custard7](https://github.com/Custard7)! - Route all sign-in flows through the provider-agnostic `SignInAdapter` and gate Firebase initialization on the configured auth provider.

    - `SignInAdapter` gains `capabilities` and a complete method set (email link, phone OTP with adapter-held state and native event subscriptions, Google/Apple with a `reauthenticate` intent, custom token, OIDC credential, profile update, session persistence, delete account). The Firebase implementation moves the phone flow into `createFirebasePhoneAuth` and preloads `firebase/auth` at construction so social popups are not blocked by a cold chunk load.
    - New `registerAuthProviderInitializer` / `initializeAuthProvider` in the provider registry: an app registers per-provider bootstrap and only the initializer matching `authProvider` runs.
    - Both apps replace every direct `firebase/auth` and `@capacitor-firebase/authentication` call with adapter calls, drop `firebaseAuthStore` in favour of `authUserStore`, and move Firebase bootstrap into `src/auth/firebaseProviderInit.ts`. No behavior change for Firebase tenants; a tenant on another provider never initializes Firebase (`initializeApp` is gated behind the registered provider initializer).

### Patch Changes

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Wait for direct sign-in wallet initialization before deciding whether onboarding is required. Preserve the developer account-switch handoff across remounts until sign-in succeeds.

- [#1600](https://github.com/learningeconomy/LearnCard/pull/1600) [`3aa4f5553ef92bc8a36a4bba50eeeba280d57441`](https://github.com/learningeconomy/LearnCard/commit/3aa4f5553ef92bc8a36a4bba50eeeba280d57441) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2085] Display accepted endorsements on their original credentials.

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Honor delegated boost issuance permissions for managed refresh delivery. Expire saved post-login destinations after 30 minutes, discard legacy untimed destinations, and clear superseded claim redirects during sign-in.

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Recognize initialized demo and seed sessions in the profile gate while the identity-provider coordinator is idle. Keep incomplete, persisted-only, and recovery sessions blocked, and let the login page finish onboarding before redirecting demo users.

- [#1537](https://github.com/learningeconomy/LearnCard/pull/1537) [`e6f4524139f98b2ffb705a3e28df1f450fd3afe7`](https://github.com/learningeconomy/LearnCard/commit/e6f4524139f98b2ffb705a3e28df1f450fd3afe7) Thanks [@smurflo2](https://github.com/smurflo2)! - Improve keyboard and screen reader accessibility across shared form controls, dialogs, onboarding, and credential flows.

- [#1572](https://github.com/learningeconomy/LearnCard/pull/1572) [`2e0bce4bb25b412c9c8f82fecc2894e2f5f693b4`](https://github.com/learningeconomy/LearnCard/commit/2e0bce4bb25b412c9c8f82fecc2894e2f5f693b4) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2109] & LC-2168 Various Updates to Transcripts

- [#1611](https://github.com/learningeconomy/LearnCard/pull/1611) [`13e5c733a7ffe3967b3b749fdd25de9e1201a313`](https://github.com/learningeconomy/LearnCard/commit/13e5c733a7ffe3967b3b749fdd25de9e1201a313) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2197] Remove deprecated Admin Tools

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4`](https://github.com/learningeconomy/LearnCard/commit/59d2c92fa58ce1b864e0bf4e2aa60c85d3f8a9a4), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0
    - @learncard/lca-api-plugin@2.0.6
    - @learncard/helpers@1.6.0
    - @learncard/learn-card-plugin@1.2.36
    - @learncard/ler-rs-plugin@0.1.27
    - @learncard/render-method-plugin@8.0.0
    - @learncard/sss-key-manager@0.1.24

## 0.4.9

### Patch Changes

- [#1536](https://github.com/learningeconomy/LearnCard/pull/1536) [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Return live, unexpired consent metadata for server-side AI authorization, preserving original adult grants and exposing current manager-backed guardian approval for child profiles. Record verified guardian approval with consent terms and audit transactions; require reapproval for legacy child grants or changed contracts. Bind client approval caching and request headers to the specific child, and prevent failed signing from authorizing a guarded action.

    Require current app-owned consent when resolving learner context, including credential sharing exclusions and withdrawn or expired grants. The formatter client sends only selected storage URIs and personal-field names to the configured AI service, refreshes consented data for each request, and exposes the server's consent revision and cache metadata. Remove browser prompt caching and legacy DID-based AI authentication; invalidate sessions and WebSocket tickets across wallet or service changes, including in-flight negotiations.

    Refresh guardian approval at final consent submission if it expired while editing. Issue standards-valid signed credentials in the learner-context benchmark so the formatter exercises real proof verification rather than accepting unverifiable fixtures.

    Breaking partner-connect change (minor release while on 0.x): `LearnerContextCacheStatus` no longer includes `browser-hit` or `browser-miss`, and `LearnerContextTimingBreakdown` no longer exposes `cacheLookupMs` or `prewarmAgeMs`. Remove those browser-cache branches and timing reads. Use `backend-hit` / `backend-miss` for prompt responses and `structured` for structured-only responses; use `totalMs` / `sdkRoundTripMs` for end-to-end timing. Server cache hits still require current consent authorization; do not use cache status as permission to reuse a previous response.

- [#1574](https://github.com/learningeconomy/LearnCard/pull/1574) [`6f4283ff8bc0f0e8939a6f65a390015c18cf0835`](https://github.com/learningeconomy/LearnCard/commit/6f4283ff8bc0f0e8939a6f65a390015c18cf0835) Thanks [@Custard7](https://github.com/Custard7)! - fix: tenant config overlays with a partial `auth` block no longer fail validation before merge

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb)]:
    - @learncard/types@5.20.0
    - @learncard/lca-api-plugin@2.0.5
    - @learncard/helpers@1.5.1
    - @learncard/learn-card-plugin@1.2.35
    - @learncard/ler-rs-plugin@0.1.26
    - @learncard/render-method-plugin@7.0.0
    - @learncard/sss-key-manager@0.1.23

## 0.4.8

### Patch Changes

- [#1533](https://github.com/learningeconomy/LearnCard/pull/1533) [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce) Thanks [@goblincore](https://github.com/goblincore)! - Managed credential refresh (LC-2117, LC-2135, LC-2136)

    - Holder refresh through the W3C `refreshService` extension point: standard `1EdTechCredentialRefresh` signed JSON responses and a separate `LearnCardCredentialRefresh2026` encrypted, DID-authenticated managed protocol. Includes SSRF guards, proof/issuer/subject/ID/freshness validation, and typed failures. Compact VC-JWT support is deferred to LC-2195; full 1EdTech protocol conformance is not claimed. Previously issued managed QA credentials must be reissued with the new signed service type.
    - Managed issuer refresh service in brain-service: allocate-before-signing, issuer-signed and signing-authority publication, immutable holder-encrypted (JWE-only) version chain, holder-authenticated `/refresh/:refreshId` endpoint with ETag/304, history, and revocation gating.
    - In-place holder wallet replacement with encrypted previous-version history, foreground-only staleness scanning (24h default, configurable), and per-record concurrency safety.
    - Privacy-safe `CREDENTIAL_REFRESHED` notifications with materiality detection, issuer overrides, and one collapsed record per configurable delivery window.
    - App surfaces: refresh listener, Updated indicator, notification card, and previous-versions history UI; provisional-to-final CLR demo in the credential viewer.

- Updated dependencies [[`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/types@5.19.0
    - @learncard/helpers@1.5.0
    - @learncard/lca-api-plugin@2.0.4
    - @learncard/learn-card-plugin@1.2.34
    - @learncard/ler-rs-plugin@0.1.25
    - @learncard/render-method-plugin@6.0.0
    - @learncard/sss-key-manager@0.1.22

## 0.4.7

### Patch Changes

- [#1567](https://github.com/learningeconomy/LearnCard/pull/1567) [`44bc3039b34a7c2940cd77ff2b1839285552a8e0`](https://github.com/learningeconomy/LearnCard/commit/44bc3039b34a7c2940cd77ff2b1839285552a8e0) Thanks [@Custard7](https://github.com/Custard7)! - fix: native apps no longer fail to boot with "TenantConfig endpoint /__tenant-config returned invalid JSON"

    Native builds skip the relative `/__tenant-config` overlay fetch (it only exists as a web edge function; Capacitor SPA-fallbacks it to `index.html` with HTTP 200) and boot from the baked config. As a safety net, `resolveTenantConfig` now treats a non-JSON overlay response as non-fatal whenever a baked config exists.

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

- Updated dependencies [[`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf)]:
    - @learncard/helpers@1.4.1
    - @learncard/lca-api-plugin@2.0.3
    - @learncard/render-method-plugin@5.0.1
    - @learncard/learn-card-plugin@1.2.33
    - @learncard/ler-rs-plugin@0.1.24

## 0.4.6

### Patch Changes

- [#1508](https://github.com/learningeconomy/LearnCard/pull/1508) [`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2091] - Redesign Contact Card

- [#1495](https://github.com/learningeconomy/LearnCard/pull/1495) [`092b1d36edff06595137715c971696fd32cad796`](https://github.com/learningeconomy/LearnCard/commit/092b1d36edff06595137715c971696fd32cad796) Thanks [@goblincore](https://github.com/goblincore)! - feat: [LC-2086] Add privacy-safe feedback and native reporting triggers.

- [#1530](https://github.com/learningeconomy/LearnCard/pull/1530) [`896786478a2cd55813e89e7b349543d0ae0f3c5e`](https://github.com/learningeconomy/LearnCard/commit/896786478a2cd55813e89e7b349543d0ae0f3c5e) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2070] - Move recovery setup prompt to the Dashboard

- [#1525](https://github.com/learningeconomy/LearnCard/pull/1525) [`daeba4871125a9134d249a6f1bfbdf5b3348693f`](https://github.com/learningeconomy/LearnCard/commit/daeba4871125a9134d249a6f1bfbdf5b3348693f) Thanks [@goblincore](https://github.com/goblincore)! - fix: reconcile stale connection prompts after refresh

- [#1505](https://github.com/learningeconomy/LearnCard/pull/1505) [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Standardize the Node and Bun toolchain and validate app and service environment configuration before startup.

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a), [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd)]:
    - @learncard/types@5.18.3
    - @learncard/helpers@1.4.0
    - @learncard/sss-key-manager@0.1.21
    - @learncard/lca-api-plugin@2.0.2
    - @learncard/learn-card-plugin@1.2.32
    - @learncard/ler-rs-plugin@0.1.23
    - @learncard/render-method-plugin@5.0.0

## 0.4.5

### Patch Changes

- [#1501](https://github.com/learningeconomy/LearnCard/pull/1501) [`059d0869c2831deafa03244b1800aa65b46f3561`](https://github.com/learningeconomy/LearnCard/commit/059d0869c2831deafa03244b1800aa65b46f3561) Thanks [@Custard7](https://github.com/Custard7)! - fix: bump axios to ^0.33.0 to resolve Dependabot alerts (formToJSON DoS, NO_PROXY bypass, prototype pollution)

- [#1494](https://github.com/learningeconomy/LearnCard/pull/1494) [`1b5a39f78e0c121516e04f0cffba91e0676a762b`](https://github.com/learningeconomy/LearnCard/commit/1b5a39f78e0c121516e04f0cffba91e0676a762b) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2110] Add profile/notification icon to Dashboard Page

- [#1490](https://github.com/learningeconomy/LearnCard/pull/1490) [`e6bba21a77adcf50ab9672c196239555f60f38c0`](https://github.com/learningeconomy/LearnCard/commit/e6bba21a77adcf50ab9672c196239555f60f38c0) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2061] Design Change for passport discovery filter & mobile header behavior

- [#1493](https://github.com/learningeconomy/LearnCard/pull/1493) [`6618bd588eafbf3be8da10cc93e066f877c91842`](https://github.com/learningeconomy/LearnCard/commit/6618bd588eafbf3be8da10cc93e066f877c91842) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: Add recipients with native QR scanning

- [#1498](https://github.com/learningeconomy/LearnCard/pull/1498) [`5a3b9f202619f54370f7a3b315b267ad9ef1eab4`](https://github.com/learningeconomy/LearnCard/commit/5a3b9f202619f54370f7a3b315b267ad9ef1eab4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add challenge-based AI Passport authentication with backward-compatible rollout handling for legacy backends and cross-site bearer sessions.

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2
    - @learncard/helpers@1.3.13
    - @learncard/lca-api-plugin@2.0.1
    - @learncard/learn-card-plugin@1.2.31
    - @learncard/ler-rs-plugin@0.1.22
    - @learncard/render-method-plugin@4.0.4
    - @learncard/sss-key-manager@0.1.20

## 0.4.4

### Patch Changes

- [#1488](https://github.com/learningeconomy/LearnCard/pull/1488) [`19c8c6564d38d8aa92721704a40980cf209f42d3`](https://github.com/learningeconomy/LearnCard/commit/19c8c6564d38d8aa92721704a40980cf209f42d3) Thanks [@goblincore](https://github.com/goblincore)! - Restore live ScoutPass network search in the BoostCMS recipient picker.

## 0.4.3

### Patch Changes

- [#1477](https://github.com/learningeconomy/LearnCard/pull/1477) [`148b5ea6a26e03c1e7522048881871016fc45f27`](https://github.com/learningeconomy/LearnCard/commit/148b5ea6a26e03c1e7522048881871016fc45f27) Thanks [@smurflo2](https://github.com/smurflo2)! - Warn before adding a duplicate credential, let learners skip or save another copy, make repeated credential acceptance return success instead of a 400 error, and prevent completed claim links from reopening on Back.

- [#1481](https://github.com/learningeconomy/LearnCard/pull/1481) [`e8f3934e12cc6fd8550db6539e637bf4aea75c87`](https://github.com/learningeconomy/LearnCard/commit/e8f3934e12cc6fd8550db6539e637bf4aea75c87) Thanks [@smurflo2](https://github.com/smurflo2)! - Remove stale LaunchDarkly gates and keep the shipped LearnCard and ScoutPass experiences as the permanent paths.

- [#1461](https://github.com/learningeconomy/LearnCard/pull/1461) [`3d7ac1b68478116242ded6437405bfafcd85c450`](https://github.com/learningeconomy/LearnCard/commit/3d7ac1b68478116242ded6437405bfafcd85c450) Thanks [@goblincore](https://github.com/goblincore)! - Surface-owned safe-area insets (LC-1962): AppModal primitive owns device insets for all modal variants; canonical --lc-safe-\* tokens reconcile iOS env() and Android SystemBars; raw IonModal usage removed or migrated to useModal; per-component safe-area handling swept from modal content; CI gate prevents regressions; ?insets dev simulator for desktop verification.

- [#1485](https://github.com/learningeconomy/LearnCard/pull/1485) [`f45a578a123edaa2ada5e145f98b15e92183b19f`](https://github.com/learningeconomy/LearnCard/commit/f45a578a123edaa2ada5e145f98b15e92183b19f) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2058, LC-2059, LC-2060] Dashboard Design Changes

- [#1471](https://github.com/learningeconomy/LearnCard/pull/1471) [`e0e712fce148a8fd997d18331408f85184780bd4`](https://github.com/learningeconomy/LearnCard/commit/e0e712fce148a8fd997d18331408f85184780bd4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Handle typed AI provider failures with localized, claim-free guidance, clear stale loading state, and stop terminal errors from repeatedly retrying.

- Updated dependencies [[`e8f3934e12cc6fd8550db6539e637bf4aea75c87`](https://github.com/learningeconomy/LearnCard/commit/e8f3934e12cc6fd8550db6539e637bf4aea75c87)]:
    - @learncard/render-method-plugin@4.0.3

## 0.4.2

### Patch Changes

- [#1458](https://github.com/learningeconomy/LearnCard/pull/1458) [`017225676f8bed7640f7222bebd32aa164d80ede`](https://github.com/learningeconomy/LearnCard/commit/017225676f8bed7640f7222bebd32aa164d80ede) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-2078] - 🐞 Fix toast status icons and text overflow

- [#1463](https://github.com/learningeconomy/LearnCard/pull/1463) [`9ae364deb8d3b33a9147a7b46b868791e8d5e4b9`](https://github.com/learningeconomy/LearnCard/commit/9ae364deb8d3b33a9147a7b46b868791e8d5e4b9) Thanks [@smurflo2](https://github.com/smurflo2)! - Keep credential preview option menus clickable, remove duplicate overflow controls, and show pointer cursors on clickable credential rows.

- Updated dependencies [[`7427cf62082e753eeeaa815f392b6fac39315575`](https://github.com/learningeconomy/LearnCard/commit/7427cf62082e753eeeaa815f392b6fac39315575), [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/lca-api-plugin@2.0.0
    - @learncard/helpers@1.3.12
    - @learncard/render-method-plugin@4.0.2
    - @learncard/learn-card-plugin@1.2.30
    - @learncard/ler-rs-plugin@0.1.21

## 0.4.1

### Patch Changes

- [#1445](https://github.com/learningeconomy/LearnCard/pull/1445) [`02645191fd1825833a66b1127150bfdfbd850ec7`](https://github.com/learningeconomy/LearnCard/commit/02645191fd1825833a66b1127150bfdfbd850ec7) Thanks [@gerardopar](https://github.com/gerardopar)! - Add a shared skill and competency card for CLR, course alignment, and credential preview views.

- [#1440](https://github.com/learningeconomy/LearnCard/pull/1440) [`54bdfbee2960f0c38c7faa801ca82911fb3fcf03`](https://github.com/learningeconomy/LearnCard/commit/54bdfbee2960f0c38c7faa801ca82911fb3fcf03) Thanks [@gerardopar](https://github.com/gerardopar)! - Keep credential-card padding aligned with the rendered card variant and improve responsive ribbon-title fitting.

- [#1454](https://github.com/learningeconomy/LearnCard/pull/1454) [`306855bd45eacd131f5803ba74c87519ab316ff5`](https://github.com/learningeconomy/LearnCard/commit/306855bd45eacd131f5803ba74c87519ab316ff5) Thanks [@goblincore](https://github.com/goblincore)! - fix: [LC-1964] YouTube embeds fail with Error 153 on iOS native

- [#1443](https://github.com/learningeconomy/LearnCard/pull/1443) [`d9d679fa12134b5d11757e5fbb7f72714b0b8a4d`](https://github.com/learningeconomy/LearnCard/commit/d9d679fa12134b5d11757e5fbb7f72714b0b8a4d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Open AI Insights prompt chats on desktop, allow them to reopen after dismissal, and surface chat startup failures.

- [#1434](https://github.com/learningeconomy/LearnCard/pull/1434) [`f3e6e77f96b6a7659de07aeda05a5c0cb32adddb`](https://github.com/learningeconomy/LearnCard/commit/f3e6e77f96b6a7659de07aeda05a5c0cb32adddb) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1973] - Fix Android Footer Overlap and Standardize Safe-Area Layouts

- [#1445](https://github.com/learningeconomy/LearnCard/pull/1445) [`02645191fd1825833a66b1127150bfdfbd850ec7`](https://github.com/learningeconomy/LearnCard/commit/02645191fd1825833a66b1127150bfdfbd850ec7) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: LC-1961 - Unify skill and competency card rendering

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4)]:
    - @learncard/helpers@1.3.11
    - @learncard/learn-card-plugin@1.2.29
    - @learncard/types@5.18.1
    - @learncard/lca-api-plugin@1.2.23
    - @learncard/render-method-plugin@4.0.1
    - @learncard/ler-rs-plugin@0.1.20
    - @learncard/sss-key-manager@0.1.19

## 0.4.0

### Minor Changes

- [#1366](https://github.com/learningeconomy/LearnCard/pull/1366) [`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a) Thanks [@goblincore](https://github.com/goblincore)! - Revocation/suspension follow-ups (LC-1894, LC-1913)

    - Issuance now allocates a `suspension` bitstring status entry by default, so suspended credentials are externally verifiable (LC-1894).
    - `getActivityStats` returns `revoked`/`suspended` counts, surfaced in the issuer Issuances summary (LC-1894).
    - Credential-lifecycle mutations (revoke/suspend/unsuspend) now emit a holder notification, and the activity views migrated to react-query so they auto-refresh without manual callbacks (LC-1894 / LC-1913).
    - Holder wallet cards show a revoked/suspended treatment: a red/orange X seal badge (replacing the verified seal), a colored corner pill, and a desaturated card, driven by a lazy per-card status check; revoked/suspended credentials remain in the Earned tab (LC-1913).

### Patch Changes

- [#1427](https://github.com/learningeconomy/LearnCard/pull/1427) [`68b1d0e2c2354b5736a035c50a92f1bfd670613e`](https://github.com/learningeconomy/LearnCard/commit/68b1d0e2c2354b5736a035c50a92f1bfd670613e) Thanks [@smurflo2](https://github.com/smurflo2)! - Redesign build my learncard into repeatable actions. Also attach certificate to generated portfolio item.

- [#1400](https://github.com/learningeconomy/LearnCard/pull/1400) [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24) Thanks [@Custard7](https://github.com/Custard7)! - feat: inAppMessage Nudge

- [#1312](https://github.com/learningeconomy/LearnCard/pull/1312) [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1902] Localize transactional emails + SMS (en/es/fr/ar)

- [#1436](https://github.com/learningeconomy/LearnCard/pull/1436) [`3fb7cc7a994e39985151ed9020922e8a59bee347`](https://github.com/learningeconomy/LearnCard/commit/3fb7cc7a994e39985151ed9020922e8a59bee347) Thanks [@smurflo2](https://github.com/smurflo2)! - Polish loading states across LearnCard and ScoutPass with credential skeletons and accessible spinners

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158), [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f)]:
    - @learncard/types@5.18.0
    - @learncard/lca-api-plugin@1.2.22
    - @learncard/helpers@1.3.10
    - @learncard/learn-card-plugin@1.2.28
    - @learncard/ler-rs-plugin@0.1.19
    - @learncard/render-method-plugin@4.0.0
    - @learncard/sss-key-manager@0.1.18

## 0.3.5

### Patch Changes

- [#1420](https://github.com/learningeconomy/LearnCard/pull/1420) [`f19ca34c0ad6425f669304981b720619abdf0559`](https://github.com/learningeconomy/LearnCard/commit/f19ca34c0ad6425f669304981b720619abdf0559) Thanks [@Custard7](https://github.com/Custard7)! - feat: Live Notifications

- [#1419](https://github.com/learningeconomy/LearnCard/pull/1419) [`2e5f5dba1b8b95a0fbdc24cd431d8826dc180852`](https://github.com/learningeconomy/LearnCard/commit/2e5f5dba1b8b95a0fbdc24cd431d8826dc180852) Thanks [@smurflo2](https://github.com/smurflo2)! - Implement logged out claim flow for Scouts, fix network join prompt, and various Scouts bugs

- [#1411](https://github.com/learningeconomy/LearnCard/pull/1411) [`b52a22224f41c61c180668893fc7055c5fdbd976`](https://github.com/learningeconomy/LearnCard/commit/b52a22224f41c61c180668893fc7055c5fdbd976) Thanks [@gerardopar](https://github.com/gerardopar)! - [LC-1956][LC-1957] - Setup Scouts Staging

- [#1315](https://github.com/learningeconomy/LearnCard/pull/1315) [`9b853ae7aace370a527ac11ba2ae46ae025f22dd`](https://github.com/learningeconomy/LearnCard/commit/9b853ae7aace370a527ac11ba2ae46ae025f22dd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add tenant-configured image upload providers and replace Filestack-specific upload hook usage with `useImageUpload`.

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.21

## 0.3.4

### Patch Changes

- [#1394](https://github.com/learningeconomy/LearnCard/pull/1394) [`147d2a5fda49ba33f20077400ac3aae633bddb05`](https://github.com/learningeconomy/LearnCard/commit/147d2a5fda49ba33f20077400ac3aae633bddb05) Thanks [@goblincore](https://github.com/goblincore)! - perf: eliminate duplicate wallet construction during app boot. getBespokeLearnCard/getSigningLearnCard now cache in-flight promises so concurrent boot callers share one build; getWalletOrFallback checks secure storage before falling back to the dummy wallet; useGetProofOfLoginVp reuses the logged-in user's wallet instead of building a throwaway 'aaa'-seed wallet (the server route ignores the caller DID).

- [#1410](https://github.com/learningeconomy/LearnCard/pull/1410) [`daf64d05972682d6bd87b4afc7005eb0f19b0361`](https://github.com/learningeconomy/LearnCard/commit/daf64d05972682d6bd87b4afc7005eb0f19b0361) Thanks [@Custard7](https://github.com/Custard7)! - fix: Query Param Merging

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.20

## 0.3.3

### Patch Changes

- [#1404](https://github.com/learningeconomy/LearnCard/pull/1404) [`6417de04cfb15ab10eb85ba3a934b09ff7835c52`](https://github.com/learningeconomy/LearnCard/commit/6417de04cfb15ab10eb85ba3a934b09ff7835c52) Thanks [@smurflo2](https://github.com/smurflo2)! - Speed up Self Assigned Skills save

- [#1387](https://github.com/learningeconomy/LearnCard/pull/1387) [`8a14a233d2faee61151c552c3eeddc87cfbade2d`](https://github.com/learningeconomy/LearnCard/commit/8a14a233d2faee61151c552c3eeddc87cfbade2d) Thanks [@smurflo2](https://github.com/smurflo2)! - Fix pruning credentials from contracts + bug fest fixes

- [#1403](https://github.com/learningeconomy/LearnCard/pull/1403) [`948100f45b11a76c961eadf2eb3224646bd38d09`](https://github.com/learningeconomy/LearnCard/commit/948100f45b11a76c961eadf2eb3224646bd38d09) Thanks [@smurflo2](https://github.com/smurflo2)! - Fix new credential indicators

- [#1402](https://github.com/learningeconomy/LearnCard/pull/1402) [`2c6793e1570a12c0f4ecc1a7e7fb017b90addb2b`](https://github.com/learningeconomy/LearnCard/commit/2c6793e1570a12c0f4ecc1a7e7fb017b90addb2b) Thanks [@Custard7](https://github.com/Custard7)! - fix: Tests

- [#1406](https://github.com/learningeconomy/LearnCard/pull/1406) [`98584bb0af8525961d2196d4d372772480b241c3`](https://github.com/learningeconomy/LearnCard/commit/98584bb0af8525961d2196d4d372772480b241c3) Thanks [@Custard7](https://github.com/Custard7)! - feat: Peer Badges

## 0.3.2

### Patch Changes

- [#1391](https://github.com/learningeconomy/LearnCard/pull/1391) [`8272ac35f75364319d75c53887c7a9682b4eed8f`](https://github.com/learningeconomy/LearnCard/commit/8272ac35f75364319d75c53887c7a9682b4eed8f) Thanks [@goblincore](https://github.com/goblincore)! - fix: eliminate the loading-screen flash on hard refresh and cold login. The wallet now survives the auth coordinator re-initialization that follows Firebase session restore (instead of being torn down and rebuilt while flashing the loader over the rendered app), and the coordinator bridges the login provider swap with a transitional state so the login screen no longer flashes between loaders.

## 0.3.1

### Patch Changes

- [#1383](https://github.com/learningeconomy/LearnCard/pull/1383) [`0a4d7e927a922d5cd6452777cd696cb64dca7a13`](https://github.com/learningeconomy/LearnCard/commit/0a4d7e927a922d5cd6452777cd696cb64dca7a13) Thanks [@goblincore](https://github.com/goblincore)! - fix(notifications): decrement header alerts-island unread count on read

- [#1373](https://github.com/learningeconomy/LearnCard/pull/1373) [`3aa32349990c964f2c809c35643a2593a24c194d`](https://github.com/learningeconomy/LearnCard/commit/3aa32349990c964f2c809c35643a2593a24c194d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow Demo School cleanup to remove credentials from legacy contract URIs after the active contract flag changes.

- [#1385](https://github.com/learningeconomy/LearnCard/pull/1385) [`f357a1adf27917978f432c348419fb1f8a9799c8`](https://github.com/learningeconomy/LearnCard/commit/f357a1adf27917978f432c348419fb1f8a9799c8) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: Bug Fest July UI Fixes & Polishes 🐞🎉

- [#1380](https://github.com/learningeconomy/LearnCard/pull/1380) [`b898c44f924b2560e29a17e64840a138407d545d`](https://github.com/learningeconomy/LearnCard/commit/b898c44f924b2560e29a17e64840a138407d545d) Thanks [@goblincore](https://github.com/goblincore)! - chore: open notifications in right-side modal

## 0.3.0

### Minor Changes

- [#1314](https://github.com/learningeconomy/LearnCard/pull/1314) [`384ba8f265244b0f58d4859f7aad5af9bc83c887`](https://github.com/learningeconomy/LearnCard/commit/384ba8f265244b0f58d4859f7aad5af9bc83c887) Thanks [@Custard7](https://github.com/Custard7)! - feat: add canonical race-safe auth-gate selector (`useAuthStatus` / `deriveAuthStatus`)

    Introduces a single source of truth for auth/profile gating decisions so the
    "mixed login state" bug class becomes unrepresentable. Onboarding, age-gate, and
    network-join prompts now derive from a discriminated-union state where "still
    resolving" and "couldn't determine" are distinct from "confirmed no profile" — a
    prompt can only fire on a positive `ready + absent` assertion, never on absence of
    data during the resume race. `useIsCurrentUserLCNUser` is re-rooted on this selector
    so all existing consumers inherit the correct semantics. Backed by an exhaustive
    pure-selector test plus deterministic resume-race wiring tests.

### Patch Changes

- [#1356](https://github.com/learningeconomy/LearnCard/pull/1356) [`d9e9fbdadccdba92736189c9772afd8e7b929b1e`](https://github.com/learningeconomy/LearnCard/commit/d9e9fbdadccdba92736189c9772afd8e7b929b1e) Thanks [@Custard7](https://github.com/Custard7)! - Offline resiliency

- [#1359](https://github.com/learningeconomy/LearnCard/pull/1359) [`ca6760392066c4ca5daf0061e740523a63b6cf52`](https://github.com/learningeconomy/LearnCard/commit/ca6760392066c4ca5daf0061e740523a63b6cf52) Thanks [@smurflo2](https://github.com/smurflo2)! - Support more reliable and stable ai insights generation. Include Skills, Goals, and Professional Title data

- [#1367](https://github.com/learningeconomy/LearnCard/pull/1367) [`f1e7b459a4650cf2fb9236369950efcaea935c3f`](https://github.com/learningeconomy/LearnCard/commit/f1e7b459a4650cf2fb9236369950efcaea935c3f) Thanks [@smurflo2](https://github.com/smurflo2)! - Revive Scouts, fix various bugs

- [#1365](https://github.com/learningeconomy/LearnCard/pull/1365) [`1a9401eb0a51a15c413d99346bf4d04750afe7f0`](https://github.com/learningeconomy/LearnCard/commit/1a9401eb0a51a15c413d99346bf4d04750afe7f0) Thanks [@Custard7](https://github.com/Custard7)! - fix: Fix Verification Flow

- [#1355](https://github.com/learningeconomy/LearnCard/pull/1355) [`b1e554a65413116c36e6f2162410d7b7aefa1174`](https://github.com/learningeconomy/LearnCard/commit/b1e554a65413116c36e6f2162410d7b7aefa1174) Thanks [@Custard7](https://github.com/Custard7)! - fix: Tanstack Resolution

- [#1295](https://github.com/learningeconomy/LearnCard/pull/1295) [`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba) Thanks [@Custard7](https://github.com/Custard7)! - Add a streamlined "Create Credential" flow (simple send), gated behind the `enableSimpleSend` flag.

    A new `/issue` page lets users issue a standards-pure OBv3 credential from one screen — from scratch, from an imported source (link, file, JSON, or Credential Engine ID), or by resending a credential they already manage — with a live card preview and self / specific-people / claim-link recipients.

    Also includes shared credential-card fixes used across the wallet: achievement-type-aware subtitles and display types, corrected category mapping, redesigned "verified source" alignments, and image/placeholder fallbacks. `@learncard/types` gains an optional `created` field on the boost validator.

- [#1372](https://github.com/learningeconomy/LearnCard/pull/1372) [`6f0fab0dfa3f68960a180540cacec5717c32cf57`](https://github.com/learningeconomy/LearnCard/commit/6f0fab0dfa3f68960a180540cacec5717c32cf57) Thanks [@goblincore](https://github.com/goblincore)! - fix: align Boosts→Badges terminology in wallet category (LCA)

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba), [`cf94fe131249454752fa9c57edd1f356858ab3ad`](https://github.com/learningeconomy/LearnCard/commit/cf94fe131249454752fa9c57edd1f356858ab3ad)]:
    - @learncard/types@5.17.6
    - @learncard/learn-card-plugin@1.2.27
    - @learncard/helpers@1.3.9
    - @learncard/lca-api-plugin@1.2.19
    - @learncard/ler-rs-plugin@0.1.18
    - @learncard/render-method-plugin@3.0.7
    - @learncard/sss-key-manager@0.1.17

## 0.2.5

### Patch Changes

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/helpers@1.3.8
    - @learncard/sss-key-manager@0.1.16
    - @learncard/learn-card-plugin@1.2.26
    - @learncard/lca-api-plugin@1.2.18
    - @learncard/ler-rs-plugin@0.1.17
    - @learncard/render-method-plugin@3.0.6

## 0.2.4

### Patch Changes

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/helpers@1.3.7
    - @learncard/types@5.17.5
    - @learncard/lca-api-plugin@1.2.17
    - @learncard/learn-card-plugin@1.2.25
    - @learncard/ler-rs-plugin@0.1.16
    - @learncard/render-method-plugin@3.0.5
    - @learncard/sss-key-manager@0.1.15

## 0.2.3

### Patch Changes

- [#1325](https://github.com/learningeconomy/LearnCard/pull/1325) [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e) Thanks [@smurflo2](https://github.com/smurflo2)! - Zod v4

- [#1328](https://github.com/learningeconomy/LearnCard/pull/1328) [`922903508ffcd15f0644617a0ac9566c2735a68a`](https://github.com/learningeconomy/LearnCard/commit/922903508ffcd15f0644617a0ac9566c2735a68a) Thanks [@goblincore](https://github.com/goblincore)! - fix(boost): use new credential badge in LCA, hide meaningless "GENERIC" subtype label

- Updated dependencies [[`9853f6a89fa9103975ec855367e789746aee5387`](https://github.com/learningeconomy/LearnCard/commit/9853f6a89fa9103975ec855367e789746aee5387), [`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/ler-rs-plugin@0.1.15
    - @learncard/types@5.17.4
    - @learncard/helpers@1.3.6
    - @learncard/lca-api-plugin@1.2.16
    - @learncard/learn-card-plugin@1.2.24
    - @learncard/render-method-plugin@3.0.4
    - @learncard/sss-key-manager@0.1.14

## 0.2.2

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3
    - @learncard/helpers@1.3.5
    - @learncard/lca-api-plugin@1.2.15
    - @learncard/learn-card-plugin@1.2.23
    - @learncard/ler-rs-plugin@0.1.14
    - @learncard/render-method-plugin@3.0.3
    - @learncard/sss-key-manager@0.1.13

## 0.2.1

### Patch Changes

- [#1294](https://github.com/learningeconomy/LearnCard/pull/1294) [`fffb7b42fa224e1a96fba7f03c5333f5ac0121ec`](https://github.com/learningeconomy/LearnCard/commit/fffb7b42fa224e1a96fba7f03c5333f5ac0121ec) Thanks [@Custard7](https://github.com/Custard7)! - Add shared support for the Dashboard home screen: `dashboardHome` tenant config flag, `useAiInsightCredential` hook, `useVerifiableData` updates, `dashboardGetStartedDismissed` startup flag, dashboard side-nav icons, and `BoostListItem` relative-date/compact rendering options.

- [#1296](https://github.com/learningeconomy/LearnCard/pull/1296) [`d75873c16f6bb287ef4d1c3e3fcc665a0e00ffd5`](https://github.com/learningeconomy/LearnCard/commit/d75873c16f6bb287ef4d1c3e3fcc665a0e00ffd5) Thanks [@smurflo2](https://github.com/smurflo2)! - Drive seeded skill frameworks via a `features.useSeededSkillFrameworks` tenant config flag instead of a hardcoded production brain-service host allowlist

- [#1293](https://github.com/learningeconomy/LearnCard/pull/1293) [`f77abec6b108d931e566c573f0694f2197e73eb9`](https://github.com/learningeconomy/LearnCard/commit/f77abec6b108d931e566c573f0694f2197e73eb9) Thanks [@smurflo2](https://github.com/smurflo2)! - Update ConsentFlow so it can read My Skill Profile data (Verifiable Data)

- [#1305](https://github.com/learningeconomy/LearnCard/pull/1305) [`a8d215a8eccaf3781b02d1c1b5df67ef1c315340`](https://github.com/learningeconomy/LearnCard/commit/a8d215a8eccaf3781b02d1c1b5df67ef1c315340) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1895] - Issuer Detail Popover

- [#1307](https://github.com/learningeconomy/LearnCard/pull/1307) [`d28f87ebf8c2272b19ee83c5e1f8ba8aa3b329ae`](https://github.com/learningeconomy/LearnCard/commit/d28f87ebf8c2272b19ee83c5e1f8ba8aa3b329ae) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1896] - Add "Become a Verified Issuer" CTA

- [#1310](https://github.com/learningeconomy/LearnCard/pull/1310) [`d4d0a9e8a188a64c3d9e1ebbf63cbb698888813d`](https://github.com/learningeconomy/LearnCard/commit/d4d0a9e8a188a64c3d9e1ebbf63cbb698888813d) Thanks [@smurflo2](https://github.com/smurflo2)! - New LearnCard AI contract that includes goals, skills, professional title, and work experience. Also seperate network consent contract from LearnCard AI contract

- [#1313](https://github.com/learningeconomy/LearnCard/pull/1313) [`fddb03ad07d3409544717a496d3877fd4b73ee8f`](https://github.com/learningeconomy/LearnCard/commit/fddb03ad07d3409544717a496d3877fd4b73ee8f) Thanks [@Custard7](https://github.com/Custard7)! - fix: prevent mixed login state on app resume — a transient wallet/private-key reconstruction failure no longer caches a spurious "no profile" result, which previously surfaced "Complete Profile", the age gate, and the JoinNetworkModal for users who had already onboarded

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.14

## 0.2.0

### Minor Changes

- [#1264](https://github.com/learningeconomy/LearnCard/pull/1264) [`fb74ceeea96438ddff92a78bbaf08806fa3147a4`](https://github.com/learningeconomy/LearnCard/commit/fb74ceeea96438ddff92a78bbaf08806fa3147a4) Thanks [@Custard7](https://github.com/Custard7)! - Add prettifyVerificationItems helper to humanize raw SD-JWT-VC verification check codes (parse, disclosure_hash_integrity, issuer_resolved, issuer_signature, vct, expiration) and W3C VC check codes (proof, credentialStatus, credentialSchema) into user-friendly labels in the Credential Verifications display. Idempotent — already-prettified items pass through unchanged. Applied in useVerifyCredential and BoostPreview.useVerification.

### Patch Changes

- [#1276](https://github.com/learningeconomy/LearnCard/pull/1276) [`e4e315614f49ff96190c7ef60e9796a486d3e661`](https://github.com/learningeconomy/LearnCard/commit/e4e315614f49ff96190c7ef60e9796a486d3e661) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1869] - Implement CLR badge card

- [#1289](https://github.com/learningeconomy/LearnCard/pull/1289) [`77ddf3dda990b958e913a479f260bde0ea72447c`](https://github.com/learningeconomy/LearnCard/commit/77ddf3dda990b958e913a479f260bde0ea72447c) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: CLR preview native fixes

- [#1267](https://github.com/learningeconomy/LearnCard/pull/1267) [`8fdf6fa9ffdd13426ffea6762ee1a8f5f6196e0f`](https://github.com/learningeconomy/LearnCard/commit/8fdf6fa9ffdd13426ffea6762ee1a8f5f6196e0f) Thanks [@smurflo2](https://github.com/smurflo2)! - Check Age Gate first during sign up

- [#1264](https://github.com/learningeconomy/LearnCard/pull/1264) [`fb74ceeea96438ddff92a78bbaf08806fa3147a4`](https://github.com/learningeconomy/LearnCard/commit/fb74ceeea96438ddff92a78bbaf08806fa3147a4) Thanks [@Custard7](https://github.com/Custard7)! - Add OID4VCI 1.0 Final `invalid_credential_request` body error code to the OID4VC resilience orchestrator's structured signer-failure dispatch table. Issuers like EUDI that return this generic OAuth2-style error code on proof JWT verification failures (e.g., when the holder DID can't be resolved from public infrastructure) now trigger the did:web → did:key signer fallback retry, instead of surfacing the error to the user immediately.

- [#1271](https://github.com/learningeconomy/LearnCard/pull/1271) [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1862] FE: Revoke/suspend/unsuspend issued credentials followup part 1

- [#1292](https://github.com/learningeconomy/LearnCard/pull/1292) [`c93e603d42c7aeb7e433bb4ba6a3374af18dde74`](https://github.com/learningeconomy/LearnCard/commit/c93e603d42c7aeb7e433bb4ba6a3374af18dde74) Thanks [@Custard7](https://github.com/Custard7)! - Hide unknown issuer

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929)]:
    - @learncard/helpers@1.3.4
    - @learncard/types@5.17.2
    - @learncard/render-method-plugin@3.0.2
    - @learncard/lca-api-plugin@1.2.13
    - @learncard/learn-card-plugin@1.2.22
    - @learncard/ler-rs-plugin@0.1.13
    - @learncard/sss-key-manager@0.1.12

## 0.1.37

### Patch Changes

- [#1280](https://github.com/learningeconomy/LearnCard/pull/1280) [`2f11639b463aedd57a783f9b57df50d67762b16d`](https://github.com/learningeconomy/LearnCard/commit/2f11639b463aedd57a783f9b57df50d67762b16d) Thanks [@Custard7](https://github.com/Custard7)! - Fix use logged in reactivity

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/helpers@1.3.3
    - @learncard/lca-api-plugin@1.2.12
    - @learncard/ler-rs-plugin@0.1.12
    - @learncard/types@5.17.1
    - @learncard/render-method-plugin@3.0.1
    - @learncard/sss-key-manager@0.1.11

## 0.1.36

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3)]:
    - @learncard/helpers@1.3.2
    - @learncard/types@5.17.0
    - @learncard/render-method-plugin@3.0.0
    - @learncard/lca-api-plugin@1.2.11
    - @learncard/ler-rs-plugin@0.1.11
    - @learncard/sss-key-manager@0.1.10

## 0.1.35

### Patch Changes

- [#1261](https://github.com/learningeconomy/LearnCard/pull/1261) [`57d7724515a064256037827dffc3e79b72b9186f`](https://github.com/learningeconomy/LearnCard/commit/57d7724515a064256037827dffc3e79b72b9186f) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: LC-1844 - Central Logging System (LCA/ScoutPass)

- [#1243](https://github.com/learningeconomy/LearnCard/pull/1243) [`dd5872914236a7f0a089a76292c792bb949dd4ca`](https://github.com/learningeconomy/LearnCard/commit/dd5872914236a7f0a089a76292c792bb949dd4ca) Thanks [@goblincore](https://github.com/goblincore)! - chore: [LC-1843] Replace horizontal role scroller

## 0.1.34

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

- [#1242](https://github.com/learningeconomy/LearnCard/pull/1242) [`cf6c5db6aa03842674427441301cf4a8633bbe88`](https://github.com/learningeconomy/LearnCard/commit/cf6c5db6aa03842674427441301cf4a8633bbe88) Thanks [@smurflo2](https://github.com/smurflo2)! - Better, prettier handling for issuer/issuee names when they're missing or dids

- [#1238](https://github.com/learningeconomy/LearnCard/pull/1238) [`180973146cacf9e69b312841ccbb40fa32423c30`](https://github.com/learningeconomy/LearnCard/commit/180973146cacf9e69b312841ccbb40fa32423c30) Thanks [@Custard7](https://github.com/Custard7)! - feat: Add fallback resiliency strategies to OIDC exchanges

- [#1238](https://github.com/learningeconomy/LearnCard/pull/1238) [`180973146cacf9e69b312841ccbb40fa32423c30`](https://github.com/learningeconomy/LearnCard/commit/180973146cacf9e69b312841ccbb40fa32423c30) Thanks [@Custard7](https://github.com/Custard7)! - feat: Add fallback resiliency strategies to OIDC exchanges

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0
    - @learncard/render-method-plugin@2.0.0
    - @learncard/helpers@1.3.1
    - @learncard/lca-api-plugin@1.2.10
    - @learncard/ler-rs-plugin@0.1.10
    - @learncard/sss-key-manager@0.1.9

## 0.1.33

### Patch Changes

- [#1217](https://github.com/learningeconomy/LearnCard/pull/1217) [`5d402748c33bbe4f23aa38f45953d03274f38b65`](https://github.com/learningeconomy/LearnCard/commit/5d402748c33bbe4f23aa38f45953d03274f38b65) Thanks [@smurflo2](https://github.com/smurflo2)! - Automatically refresh AI Insights credential when adding or deleting credential

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/types@5.15.0
    - @learncard/helpers@1.3.0
    - @learncard/lca-api-plugin@1.2.9
    - @learncard/ler-rs-plugin@0.1.9
    - @learncard/sss-key-manager@0.1.8

## 0.1.32

### Patch Changes

- [#1207](https://github.com/learningeconomy/LearnCard/pull/1207) [`3312e78f640f536660c91c643fc57cf02196b4dc`](https://github.com/learningeconomy/LearnCard/commit/3312e78f640f536660c91c643fc57cf02196b4dc) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1788] Bug fest

- [#1210](https://github.com/learningeconomy/LearnCard/pull/1210) [`f71f2fc5c89ce0fed8dc8e5558e4ed7a3ae22a55`](https://github.com/learningeconomy/LearnCard/commit/f71f2fc5c89ce0fed8dc8e5558e4ed7a3ae22a55) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1813] - publishing resume fails with "Protected term redefinition"

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.2.8

## 0.1.31

### Patch Changes

- [#1150](https://github.com/learningeconomy/LearnCard/pull/1150) [`66979075bf3a39fe76435f31bdc582f7f25009c0`](https://github.com/learningeconomy/LearnCard/commit/66979075bf3a39fe76435f31bdc582f7f25009c0) Thanks [@dependabot](https://github.com/apps/dependabot)! - chore(deps): bump the npm_and_yarn group across 3 directories with 6 updates

- [#1203](https://github.com/learningeconomy/LearnCard/pull/1203) [`a5382de5e8dec3d3c3128e00c93be3b162babe45`](https://github.com/learningeconomy/LearnCard/commit/a5382de5e8dec3d3c3128e00c93be3b162babe45) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1803] - Add IOS(26) native support

- [#1204](https://github.com/learningeconomy/LearnCard/pull/1204) [`e786bdeb80717d79ab19462744ee76da4204e9c4`](https://github.com/learningeconomy/LearnCard/commit/e786bdeb80717d79ab19462744ee76da4204e9c4) Thanks [@goblincore](https://github.com/goblincore)! - LC-1790: Eliminate first-load route flash on wallet sub-routes

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0
    - @learncard/helpers@1.2.17
    - @learncard/lca-api-plugin@1.2.7
    - @learncard/ler-rs-plugin@0.1.8
    - @learncard/sss-key-manager@0.1.7

## 0.1.30

### Patch Changes

- [#1177](https://github.com/learningeconomy/LearnCard/pull/1177) [`95e6dd7f450fb97a8295465755c7cf3d6f208522`](https://github.com/learningeconomy/LearnCard/commit/95e6dd7f450fb97a8295465755c7cf3d6f208522) Thanks [@goblincore](https://github.com/goblincore)! - chore: LC-1785 - AI Topics & Sessions UI Refresh (Desktop)

- [#1192](https://github.com/learningeconomy/LearnCard/pull/1192) [`1a3834a8004118351fddbd25bb535de4ed9be569`](https://github.com/learningeconomy/LearnCard/commit/1a3834a8004118351fddbd25bb535de4ed9be569) Thanks [@Custard7](https://github.com/Custard7)! - feat: Capgo Fixes + CI Check + Version Modal

- [#1197](https://github.com/learningeconomy/LearnCard/pull/1197) [`11a2c3a0c0cffd0c594cc08b4c5f2bee1085ed4e`](https://github.com/learningeconomy/LearnCard/commit/11a2c3a0c0cffd0c594cc08b4c5f2bee1085ed4e) Thanks [@gerardopar](https://github.com/gerardopar)! - add context check >=1.0.3+

## 0.1.29

### Patch Changes

- [#1161](https://github.com/learningeconomy/LearnCard/pull/1161) [`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `sendAiSessionCredential` to Partner Connect SDK for recording AI tutoring sessions.

    This enables App Store embedded apps to send AI Session credentials that are automatically organized under AI Topics. The feature includes:

    - **Partner Connect SDK**: New `sendAiSessionCredential()` method with structured summary data support
    - **Backend Support**: App event handler for `send-ai-session-credential` with listing-owned boost creation
    - **AI Topic Hierarchy**: Sessions are automatically organized under a parent AI Topic per app
    - **Client-Side Storage**: Credentials are immediately stored in the user's LearnCloud wallet
    - **Example App**: Updated with working AI Session creation flow

    Apps can now record structured learning sessions with key takeaways, skills demonstrated, learning outcomes, and recommended next steps that appear in the user's AI Topics page.

- [#1174](https://github.com/learningeconomy/LearnCard/pull/1174) [`7417b530b76a9e6a2f5f6ce8c26dd45c723a58db`](https://github.com/learningeconomy/LearnCard/commit/7417b530b76a9e6a2f5f6ce8c26dd45c723a58db) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1778] - Add Youtube API support

- [#1182](https://github.com/learningeconomy/LearnCard/pull/1182) [`45a18ec836103649a95b0dc7886a91dcac276468`](https://github.com/learningeconomy/LearnCard/commit/45a18ec836103649a95b0dc7886a91dcac276468) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1762] Plus Button Updates

- [#1178](https://github.com/learningeconomy/LearnCard/pull/1178) [`12fb1bc0419c5aac63d43895d5b68380a8cc26d8`](https://github.com/learningeconomy/LearnCard/commit/12fb1bc0419c5aac63d43895d5b68380a8cc26d8) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1747] - Mobile AI Sessions UI Redesign

- [#1180](https://github.com/learningeconomy/LearnCard/pull/1180) [`7e85a856b7694ebb43ed79bc4a3b96b3fce43cc3`](https://github.com/learningeconomy/LearnCard/commit/7e85a856b7694ebb43ed79bc4a3b96b3fce43cc3) Thanks [@smurflo2](https://github.com/smurflo2)! - Add widgets and My Skill Profile to AI Insights

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`98edecaa4348a95b67753b084da91ee38a3813d2`](https://github.com/learningeconomy/LearnCard/commit/98edecaa4348a95b67753b084da91ee38a3813d2), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6
    - @learncard/sss-key-manager@0.1.6
    - @learncard/helpers@1.2.16
    - @learncard/lca-api-plugin@1.2.6
    - @learncard/ler-rs-plugin@0.1.7

## 0.1.28

### Patch Changes

- [#1164](https://github.com/learningeconomy/LearnCard/pull/1164) [`b3d1e4234c8d2bf6251f33d350850086e98d59b0`](https://github.com/learningeconomy/LearnCard/commit/b3d1e4234c8d2bf6251f33d350850086e98d59b0) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: LC-1678 - Pathways 2.0: Explore Roles

- [#1169](https://github.com/learningeconomy/LearnCard/pull/1169) [`46ab1ec6c928ba4b5a9d1e522ad1b42a9a9bc7ac`](https://github.com/learningeconomy/LearnCard/commit/46ab1ec6c928ba4b5a9d1e522ad1b42a9a9bc7ac) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1285] Skip published step for Boost

- [#1168](https://github.com/learningeconomy/LearnCard/pull/1168) [`ac87f698a64b5f40d23d115a8b55da3039c07cb0`](https://github.com/learningeconomy/LearnCard/commit/ac87f698a64b5f40d23d115a8b55da3039c07cb0) Thanks [@smurflo2](https://github.com/smurflo2)! - Grow Skills redesign and modal

- [#1151](https://github.com/learningeconomy/LearnCard/pull/1151) [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc) Thanks [@goblincore](https://github.com/goblincore)! - [Feat] [LC-1729][LC-1730][LC-1731] Guardian-Gated Credential Issuance

- [#1171](https://github.com/learningeconomy/LearnCard/pull/1171) [`7b517d7323fbc91e625cf93d79c579d3c5d3a08a`](https://github.com/learningeconomy/LearnCard/commit/7b517d7323fbc91e625cf93d79c579d3c5d3a08a) Thanks [@smurflo2](https://github.com/smurflo2)! - Allow over 18 children to access AI features with guardian approval

- [#1155](https://github.com/learningeconomy/LearnCard/pull/1155) [`bc4e363d499f4426ebb957ac34eb6ef13a0ac654`](https://github.com/learningeconomy/LearnCard/commit/bc4e363d499f4426ebb957ac34eb6ef13a0ac654) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1675] - What would you like to do card?

- [#1149](https://github.com/learningeconomy/LearnCard/pull/1149) [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `requestLearnerContext` support across Partner Connect, the LearnCard host, and the network stack so embedded App Store apps can request learner context for AI flows.

    This also allows `requestConsent()` to resolve the configured contract from the app listing's integration when a contract URI is not passed explicitly, and adds a request-learner-context demo app to exercise the full flow.

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5
    - @learncard/lca-api-plugin@1.2.5
    - @learncard/helpers@1.2.15
    - @learncard/ler-rs-plugin@0.1.6
    - @learncard/sss-key-manager@0.1.5

## 0.1.27

### Patch Changes

- [#1157](https://github.com/learningeconomy/LearnCard/pull/1157) [`3f61574ac55e6034042f991ec19701bc2cb84edf`](https://github.com/learningeconomy/LearnCard/commit/3f61574ac55e6034042f991ec19701bc2cb84edf) Thanks [@Custard7](https://github.com/Custard7)! - fix: "Already Connected" Error on Android Resume

## 0.1.26

### Patch Changes

- [#1154](https://github.com/learningeconomy/LearnCard/pull/1154) [`c66315c41224b0eb92f5a6a030dda732d7827b25`](https://github.com/learningeconomy/LearnCard/commit/c66315c41224b0eb92f5a6a030dda732d7827b25) Thanks [@smurflo2](https://github.com/smurflo2)! - Add Explore Pathways modal with Skill + Goal editing

- [#1148](https://github.com/learningeconomy/LearnCard/pull/1148) [`5e55b5b46b73a0b77585c71c3edba7f25c0edb9a`](https://github.com/learningeconomy/LearnCard/commit/5e55b5b46b73a0b77585c71c3edba7f25c0edb9a) Thanks [@Custard7](https://github.com/Custard7)! - fix: [LC-1738] Stale Auth Error on Android Resume

- [#1146](https://github.com/learningeconomy/LearnCard/pull/1146) [`741e391412998677162a858eb96cec931c21de1c`](https://github.com/learningeconomy/LearnCard/commit/741e391412998677162a858eb96cec931c21de1c) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1695] Mobile header and footer polishes

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4
    - @learncard/helpers@1.2.14
    - @learncard/lca-api-plugin@1.2.4
    - @learncard/ler-rs-plugin@0.1.5
    - @learncard/sss-key-manager@0.1.4

## 0.1.25

### Patch Changes

- [#1134](https://github.com/learningeconomy/LearnCard/pull/1134) [`4baedfa4755593e43d64d0e773367d830dd8a161`](https://github.com/learningeconomy/LearnCard/commit/4baedfa4755593e43d64d0e773367d830dd8a161) Thanks [@smurflo2](https://github.com/smurflo2)! - Self-Assigned Skills UI updates

- [#1143](https://github.com/learningeconomy/LearnCard/pull/1143) [`a290fd16ef3c2ec81281a0bc3b7ffebbccb9f6b5`](https://github.com/learningeconomy/LearnCard/commit/a290fd16ef3c2ec81281a0bc3b7ffebbccb9f6b5) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1652] Endorsement link doesn't deep link correctly into native apps

- [#1145](https://github.com/learningeconomy/LearnCard/pull/1145) [`85f43a3a299b3429599bb9c13c4f95c975bd8baf`](https://github.com/learningeconomy/LearnCard/commit/85f43a3a299b3429599bb9c13c4f95c975bd8baf) Thanks [@Custard7](https://github.com/Custard7)! - fix: Stale chunk error crashing the app (Sentry LEARN-CARD-APP-26)

- [#1135](https://github.com/learningeconomy/LearnCard/pull/1135) [`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1602] - Gate Sensitive Profile Fields (Country, DOB, NotificationsWebhook, Email)

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3
    - @learncard/lca-api-plugin@1.2.3
    - @learncard/helpers@1.2.13
    - @learncard/ler-rs-plugin@0.1.4
    - @learncard/sss-key-manager@0.1.3

## 0.1.24

### Patch Changes

- [#1099](https://github.com/learningeconomy/LearnCard/pull/1099) [`57b933ebcbbde962daf27b36bfa028e97a7bbdd6`](https://github.com/learningeconomy/LearnCard/commit/57b933ebcbbde962daf27b36bfa028e97a7bbdd6) Thanks [@goblincore](https://github.com/goblincore)! - feat: [LC-1656] User Validation/Review Layer for Resume/Transcript Upload in Build My Learn Card

- [#1120](https://github.com/learningeconomy/LearnCard/pull/1120) [`00976e097128d18c25c8016a75be9580cd3a7050`](https://github.com/learningeconomy/LearnCard/commit/00976e097128d18c25c8016a75be9580cd3a7050) Thanks [@smurflo2](https://github.com/smurflo2)! - OpenSALT import enhancements - proper classification of tier/competency, icons, pagination, and more!

- [#1126](https://github.com/learningeconomy/LearnCard/pull/1126) [`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1654] - Fix Shared / Requested Insights

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2
    - @learncard/helpers@1.2.12
    - @learncard/lca-api-plugin@1.2.2
    - @learncard/ler-rs-plugin@0.1.3
    - @learncard/sss-key-manager@0.1.2

## 0.1.23

### Patch Changes

- [#1097](https://github.com/learningeconomy/LearnCard/pull/1097) [`26de4ce53c2e8b6c2bb3e461789e976178250179`](https://github.com/learningeconomy/LearnCard/commit/26de4ce53c2e8b6c2bb3e461789e976178250179) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: LC-1674 - Enhance CLR Credential

- [#1089](https://github.com/learningeconomy/LearnCard/pull/1089) [`2e9ca79c1e8fb375ca0cc5f3cba0afcdd40d8915`](https://github.com/learningeconomy/LearnCard/commit/2e9ca79c1e8fb375ca0cc5f3cba0afcdd40d8915) Thanks [@smurflo2](https://github.com/smurflo2)! - Add My Skills Profile (version 1) to AI Pathways

- [#1100](https://github.com/learningeconomy/LearnCard/pull/1100) [`81e621d020be1fd58fdb690888b22162129c4888`](https://github.com/learningeconomy/LearnCard/commit/81e621d020be1fd58fdb690888b22162129c4888) Thanks [@smurflo2](https://github.com/smurflo2)! - Various Family Fixes. Correctly show child name + image when switching. Use parent's image in PIN modal.

- [#1085](https://github.com/learningeconomy/LearnCard/pull/1085) [`e8c886eac8907e127805e760c9622118c80c7bf5`](https://github.com/learningeconomy/LearnCard/commit/e8c886eac8907e127805e760c9622118c80c7bf5) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1639] Download CSV of Analytics from App Dashboard

- [#1096](https://github.com/learningeconomy/LearnCard/pull/1096) [`b601eabb482807f07b85f55fd1893ed6c60cef65`](https://github.com/learningeconomy/LearnCard/commit/b601eabb482807f07b85f55fd1893ed6c60cef65) Thanks [@goblincore](https://github.com/goblincore)! - fix: [LC-1683] App Listing login redirect not working

- [#1111](https://github.com/learningeconomy/LearnCard/pull/1111) [`c109634abe085eed5b71a1003a10529d3b2875e4`](https://github.com/learningeconomy/LearnCard/commit/c109634abe085eed5b71a1003a10529d3b2875e4) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1682] Misc bug fixes

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1
    - @learncard/helpers@1.2.11
    - @learncard/lca-api-plugin@1.2.1
    - @learncard/ler-rs-plugin@0.1.2
    - @learncard/sss-key-manager@0.1.1

## 0.1.22

### Patch Changes

- [#1065](https://github.com/learningeconomy/LearnCard/pull/1065) [`3935a7c28ded7270133496f30562bad54a14f200`](https://github.com/learningeconomy/LearnCard/commit/3935a7c28ded7270133496f30562bad54a14f200) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1638] In-App "Creds You've Earned" Dashboard

- [#1064](https://github.com/learningeconomy/LearnCard/pull/1064) [`48c46c2d2484cd0fe79bcca9d4bd0fb35297546a`](https://github.com/learningeconomy/LearnCard/commit/48c46c2d2484cd0fe79bcca9d4bd0fb35297546a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1636][LC-1382] “Embed Claim Button” Guide + Embed design iteration

- [#1075](https://github.com/learningeconomy/LearnCard/pull/1075) [`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322) Thanks [@smurflo2](https://github.com/smurflo2)! - Add guardianGatedRoute so backend has access to isChildProfile and hasGuardianApproval

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/helpers@1.2.10
    - @learncard/sss-key-manager@0.1.0
    - @learncard/types@5.13.0
    - @learncard/lca-api-plugin@1.2.0
    - @learncard/ler-rs-plugin@0.1.1

## 0.1.21

### Patch Changes

- [#1051](https://github.com/learningeconomy/LearnCard/pull/1051) [`e15dafbc571e8c63fa4fddcfbb03e87d495b01ff`](https://github.com/learningeconomy/LearnCard/commit/e15dafbc571e8c63fa4fddcfbb03e87d495b01ff) Thanks [@Custard7](https://github.com/Custard7)! - fix: Category Map Error

## 0.1.20

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.9
    - @learncard/lca-api-plugin@1.1.17

## 0.1.19

### Patch Changes

- [#1036](https://github.com/learningeconomy/LearnCard/pull/1036) [`14980c4c2b8ff739afa1a2c915884df1c8517770`](https://github.com/learningeconomy/LearnCard/commit/14980c4c2b8ff739afa1a2c915884df1c8517770) Thanks [@Custard7](https://github.com/Custard7)! - fix: Null URL Helper

- [#1031](https://github.com/learningeconomy/LearnCard/pull/1031) [`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-982][LC-1625] - extend default boost permissions, add "canView"

- Updated dependencies []:
    - @learncard/helpers@1.2.8
    - @learncard/lca-api-plugin@1.1.16

## 0.1.18

### Patch Changes

- [#1006](https://github.com/learningeconomy/LearnCard/pull/1006) [`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228) Thanks [@smurflo2](https://github.com/smurflo2)! - Add Self-Assigned Skills including optional proficiency level field on Boost -> Skill relationship

- [#1025](https://github.com/learningeconomy/LearnCard/pull/1025) [`35179e0ed8d7694e42efe2ea4bc6f60a96f8bf0e`](https://github.com/learningeconomy/LearnCard/commit/35179e0ed8d7694e42efe2ea4bc6f60a96f8bf0e) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1608][LC-1609] - Resume Builder + Resume Generation

- Updated dependencies []:
    - @learncard/helpers@1.2.7
    - @learncard/lca-api-plugin@1.1.15

## 0.1.17

### Patch Changes

- [#973](https://github.com/learningeconomy/LearnCard/pull/973) [`5b76830d328bd38b4f184458414ef478c9cc118a`](https://github.com/learningeconomy/LearnCard/commit/5b76830d328bd38b4f184458414ef478c9cc118a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1510] [LC-1508] Replace temporary revoke for scouts with a more comprehensive solution

- [#1009](https://github.com/learningeconomy/LearnCard/pull/1009) [`db1f854739a3238b93e594c59f8ed4b58635185f`](https://github.com/learningeconomy/LearnCard/commit/db1f854739a3238b93e594c59f8ed4b58635185f) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: LC-1422 - validate file uploads (resumes, transcripts, certificates, etc) + fix toast styles

- [#971](https://github.com/learningeconomy/LearnCard/pull/971) [`a5e21c66edcff63a75603e741b6907800bf8c984`](https://github.com/learningeconomy/LearnCard/commit/a5e21c66edcff63a75603e741b6907800bf8c984) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-1501 - AI Insight Sessions

- [#992](https://github.com/learningeconomy/LearnCard/pull/992) [`42849fe9be2e6654708546c2cc360589e5745fd5`](https://github.com/learningeconomy/LearnCard/commit/42849fe9be2e6654708546c2cc360589e5745fd5) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: LC-1503 - Add streamMode Support for Structured Plan Streaming

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.14

## 0.1.16

### Patch Changes

- [#989](https://github.com/learningeconomy/LearnCard/pull/989) [`4d4f0d30a69f6228ff66a5ebfe891331670ffc6b`](https://github.com/learningeconomy/LearnCard/commit/4d4f0d30a69f6228ff66a5ebfe891331670ffc6b) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1423] Move xAPI statements into "Manage Data Sharing" based on contract

- [#1001](https://github.com/learningeconomy/LearnCard/pull/1001) [`3e2e71af075cef55039ae39baa902f76f7b5fa34`](https://github.com/learningeconomy/LearnCard/commit/3e2e71af075cef55039ae39baa902f76f7b5fa34) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: LC-1586 - Migrate AI Tutor Apps to use Official App Store

- [#988](https://github.com/learningeconomy/LearnCard/pull/988) [`3ea5b9d4b65e1344d0639e84f6fa27d1cef12a3f`](https://github.com/learningeconomy/LearnCard/commit/3ea5b9d4b65e1344d0639e84f6fa27d1cef12a3f) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: LC-1373 - Update CMS Thumbnail (Add Media Type preview)

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.13

## 0.1.15

### Patch Changes

- [#987](https://github.com/learningeconomy/LearnCard/pull/987) [`f9e1902456c88b5db3fcd7b934956b139796fa0c`](https://github.com/learningeconomy/LearnCard/commit/f9e1902456c88b5db3fcd7b934956b139796fa0c) Thanks [@smurflo2](https://github.com/smurflo2)! - [LC-1578] Optimize skill framework uploads (aka fix timeout error)

- Updated dependencies []:
    - @learncard/helpers@1.2.6
    - @learncard/lca-api-plugin@1.1.12

## 0.1.14

### Patch Changes

- [#968](https://github.com/learningeconomy/LearnCard/pull/968) [`01572c1731b01c60926e1e1ff4db95ddf08e6e9e`](https://github.com/learningeconomy/LearnCard/commit/01572c1731b01c60926e1e1ff4db95ddf08e6e9e) Thanks [@Custard7](https://github.com/Custard7)! - chore: Silence and Fix Warnings/Errors

- Updated dependencies []:
    - @learncard/helpers@1.2.5
    - @learncard/lca-api-plugin@1.1.11

## 0.1.13

### Patch Changes

- [#965](https://github.com/learningeconomy/LearnCard/pull/965) [`4e87c9cee7fdab315f95f367b66752883cb4575d`](https://github.com/learningeconomy/LearnCard/commit/4e87c9cee7fdab315f95f367b66752883cb4575d) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1478] Archive All button does not archive for my account

- [#969](https://github.com/learningeconomy/LearnCard/pull/969) [`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Resolve app DIDs in credential UI and show app issuer details.

    Credentials issued by App Store listings now map app did:web values to
    app names/icons (with a link back to the app), and display the "App Issuer"
    verification state where appropriate.

- Updated dependencies [[`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6)]:
    - @learncard/lca-api-plugin@1.1.10

## 0.1.12

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.9

## 0.1.11

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.8

## 0.1.10

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.7

## 0.1.9

### Patch Changes

- [#952](https://github.com/learningeconomy/LearnCard/pull/952) [`e41a15b2b2850fc3c562b254b3aef707d34e5437`](https://github.com/learningeconomy/LearnCard/commit/e41a15b2b2850fc3c562b254b3aef707d34e5437) Thanks [@Custard7](https://github.com/Custard7)! - fix: Encrypt for Recipient with SA

## 0.1.8

### Patch Changes

- [#933](https://github.com/learningeconomy/LearnCard/pull/933) [`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1511] Override unknown issuer verifier state text and use roles in Scouts app

- [#934](https://github.com/learningeconomy/LearnCard/pull/934) [`6319f43e11a231396f08b41a0bafb4198b4622a0`](https://github.com/learningeconomy/LearnCard/commit/6319f43e11a231396f08b41a0bafb4198b4622a0) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1524] fix: Suppress toast displaying "Registration: no valid private key error" on login screen

- [#933](https://github.com/learningeconomy/LearnCard/pull/933) [`1247b3b2b372626b06d6193b5c9227504c23a3be`](https://github.com/learningeconomy/LearnCard/commit/1247b3b2b372626b06d6193b5c9227504c23a3be) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1511] Override unknown issuer verifier state text and use roles in Scouts app

- [#938](https://github.com/learningeconomy/LearnCard/pull/938) [`20c48c727aade41921e226e3f26922d3798c7b5e`](https://github.com/learningeconomy/LearnCard/commit/20c48c727aade41921e226e3f26922d3798c7b5e) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1498] - 🚀 Migrate Capacitor & Plugins from v7 → v8 + 🔥 Firebase v12

- [#938](https://github.com/learningeconomy/LearnCard/pull/938) [`20c48c727aade41921e226e3f26922d3798c7b5e`](https://github.com/learningeconomy/LearnCard/commit/20c48c727aade41921e226e3f26922d3798c7b5e) Thanks [@gerardopar](https://github.com/gerardopar)! - chore: [LC-1498] - 🚀 Migrate Capacitor & Plugins from v7 → v8 + 🔥 Firebase v12

## 0.1.7

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.4
    - @learncard/lca-api-plugin@1.1.6

## 0.1.6

### Patch Changes

- [#920](https://github.com/learningeconomy/LearnCard/pull/920) [`49abe4ecae0e9eaa446668dbb23abc6ff64793e5`](https://github.com/learningeconomy/LearnCard/commit/49abe4ecae0e9eaa446668dbb23abc6ff64793e5) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1505] Change skills to competencies for ScoutPass

- Updated dependencies []:
    - @learncard/helpers@1.2.3
    - @learncard/lca-api-plugin@1.1.5

## 0.1.5

### Patch Changes

- [#912](https://github.com/learningeconomy/LearnCard/pull/912) [`e61da3230f946b3d7238588baad502b16cee3ea1`](https://github.com/learningeconomy/LearnCard/commit/e61da3230f946b3d7238588baad502b16cee3ea1) Thanks [@Custard7](https://github.com/Custard7)! - feat: In-App CLI

## 0.1.4

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.2
    - @learncard/lca-api-plugin@1.1.4

## 0.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.3

## 0.1.2

### Patch Changes

- Updated dependencies []:
    - @learncard/helpers@1.2.1
    - @learncard/lca-api-plugin@1.1.2

## 0.1.1

### Patch Changes

- [#892](https://github.com/learningeconomy/LearnCard/pull/892) [`72dd77fd6b2cf455f36a9b05a629adb32c144b4b`](https://github.com/learningeconomy/LearnCard/commit/72dd77fd6b2cf455f36a9b05a629adb32c144b4b) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-1479] Can't switch themes as an organization account

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.1.1

## 0.1.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - feat: App Store CRUD & Partner Portal

- [#880](https://github.com/learningeconomy/LearnCard/pull/880) [`1e25b1cb990fb1e2af9d887da77c265e2a875fd5`](https://github.com/learningeconomy/LearnCard/commit/1e25b1cb990fb1e2af9d887da77c265e2a875fd5) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: Logout Behavior

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/lca-api-plugin@1.1.0
    - @learncard/helpers@1.2.0

## 0.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/lca-api-plugin@1.0.1
