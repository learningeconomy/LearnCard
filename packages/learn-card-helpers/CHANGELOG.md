# @learncard/helpers

## 2.2.0

### Minor Changes

- [#2177](https://github.com/learningeconomy/LearnCard/pull/2177) [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP v1: a person can add a credential they hold to My info (LC-2419). The brain verifies the credential and that it was issued to them, picks the category from the credential's own type, and adds one person-declared entry with no credential in its evidence. Adding the same credential twice returns the first entry. A revoked credential withdraws its entry before any agent reads it, a suspended one shows a banner with Remove, and deleting the credential from the wallet withdraws its entry. If that withdrawal fails, it stays in a saved queue and is retried on app start, when back online, and on a timer; if retries keep failing, My info says the info is still shared and how to remove it. The withdrawal is saved as an intent before the wallet's remote delete is sent, so if the app stops after the delete commits, the next start checks the wallet and withdraws only credentials that are gone. If that intent can't be saved, the delete is refused. A check in another tab that still sees the credential no longer drops the intent. The delete itself drops it only when the server rejected the delete (a 4xx answer) or no request was sent; a timeout, connection error, 5xx or anything unclear keeps it until the credential is gone, so a delete the server finishes later still withdraws. A confirmed delete recreates its withdrawal if the queue entry was removed. Whether a credential is gone is read page by page with the cache skipped on every page, since `LearnCloud.get` can still return a cached page; a failed or incomplete read counts as unknown and keeps the intent. Each intent and queued withdrawal is its own saved record, so two tabs can't overwrite each other's, and a delete flushes under the profile that started it, so switching profiles mid-delete leaves the other profile's queue alone. The brain keeps the wallet URI and every network URI it found for a credential on the link, so deleting either copy withdraws the entry and revoking any copy does too. Re-adds of one dismissed credential are serialized in Neo4j. The held-credential lookup for a credential without an id pages past 2,000 matches and refuses the add if it still can't finish. My info's credential lookups survive a reload of the saved query cache. My info suggests credentials from the wallet behind a banner and adds nothing until the person picks Add. Suggestions are built on the device with the credential mapping now shared in `@learncard/helpers` (`mapHcpCredential`, `hcpCredentialSourceKey`); the brain's new `credentials.lookup` takes only source keys, replacing `credentials.preview`, which took whole credentials. Only the picked credential is sent, on Add, resolved from the wallet then; the cached suggestions hold display text and the wallet URI only. The check and add mutations carry only the wallet URI, since the app persists paused mutations with their variables; the credential on screen is held in memory for them, keyed by profile and wallet URI, and each action is bound to the profile that started it: if the profile changed (a paused Add resumed after a switch), nothing is sent, and the held copy is released when the flow ends, the dialog is declined, the screen goes away, or the profile switches. The health confirmation keeps the profile that opened it, so confirming after a switch sends nothing. Adding held credentials to My info is behind a new LaunchDarkly boolean flag, `enableHcpHeldCredentials` (off when missing; it also needs `enableHcp`; always on in `vite` dev builds). Off hides "Add to My info", the suggestions banner and list, and the "From your credential" label, and stops every brain call they make. Withdrawing entries that already exist is not behind it: a credential delete always saves a withdrawal intent and sends it, flag on or off, marker or not (the brain matches the account's links, so it does nothing when there is no entry, and an entry added on another device is withdrawn too), and queued ones keep retrying. If that intent can't be saved to disk, whatever the flag or this device's history, the delete is refused before the wallet or the brain changes anything. The suggestions banner now reads "N of your credentials could go in My info" instead of "... Count: N". Writes now reject `role: content` evidence and drop any client `verification` (Draft 3 §4.2.2), and discovery declares the credential category. When a credential's issuer is known only by a raw DID (no display name), the entry statement leaves out "from …", so it reads `Earned "<Title>" (<Type>)` instead of `… from did:…`.

### Patch Changes

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a)]:
    - @learncard/types@7.7.0

## 2.1.5

### Patch Changes

- [#2286](https://github.com/learningeconomy/LearnCard/pull/2286) [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

    List the learning record endorsement methods in `learncard call --list`.

    Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0

## 2.1.4

### Patch Changes

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0

## 2.1.3

### Patch Changes

- Updated dependencies [[`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7)]:
    - @learncard/types@7.4.0

## 2.1.2

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0

## 2.1.1

### Patch Changes

- Updated dependencies [[`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/types@7.2.0

## 2.1.0

### Minor Changes

- [#2218](https://github.com/learningeconomy/LearnCard/pull/2218) [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf) Thanks [@goblincore](https://github.com/goblincore)! - Add shared badge template validation and a typed Recognition preview with field-specific errors.

### Patch Changes

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf)]:
    - @learncard/types@7.1.0

## 2.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Minor Changes

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let people choose whether an app adds credentials directly or only suggests them (LC-2423). A contract write category may set `canWrite: false` (missing means true); terms keep the per-category boolean and add `write.credentials.canWrite[category]`. A write lands directly only when the person allowed the category, their `canWrite` is not false, and the contract's is not false; otherwise it lands as a suggestion: a pending credential with a `suggest` transaction and a `CREDENTIAL_SUGGESTED` notification. This covers writes, auto-boosts and refreshes. Senders can force a suggestion with `writeCredentialToContract(..., { mode: 'suggest' })`. Holders accept with `acceptCredential` or dismiss with the new `dismissContractSuggestion(credentialUri)` (a `dismiss` transaction). `getConsentFlowCredentials` returns only direct writes unless `actions` asks for suggestions, so the app's sync never accepts a suggestion. `contractWriteMode` in `@learncard/helpers` gives the effective mode, and a `canWrite` change is classified (true to false is relaxed, false to true is expanded_optional, with existing holders kept at suggest). The consent screen shows Off / Suggest only / Add directly per write category and starts new consents at Suggest only; the contract builder adds write categories with `canWrite: false` and an "Add directly" setting.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Issue HCP grants from ConsentFlow contracts (LC-2421). A contract may carry an optional HCP section (`contract.hcp`: the agent DIDs allowed to act under it, categories, read actions, purposes and a duration). `hcp.v1.grants.offer` resolves what allowing would grant, with the contract's name and owner profile; `hcp.v1.grants.create` with `source: { type: 'consentflow', contractUri, contractVersion }` issues a grant that stores the resolved access and pins the contract version. A narrowing contract version applies to existing grants at once; a widening one waits until the person allows the contract again, which replaces the earlier grant. HCP grants create no ConsentFlow terms, and HCP changes never move terms holders. `classifyHcpChange` in `@learncard/helpers` classifies HCP section changes. The app's `/hcp/connect?contract=<uri>` link shows the contract owner's name instead of the unverified warning; the existing parameter link still works.

### Patch Changes

- [#2124](https://github.com/learningeconomy/LearnCard/pull/2124) [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade `use-immer` to `^0.11.0` so `@learncard/helpers` (and consumers such as `@learncard/react`) declare React 19-compatible peer dependencies instead of pulling `use-immer@0.9.0` (peer `react <= 18`).

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7)]:
    - @learncard/types@7.0.0

## 1.8.4

### Patch Changes

- [#2115](https://github.com/learningeconomy/LearnCard/pull/2115) [`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6) Thanks [@goblincore](https://github.com/goblincore)! - Add an optional `exclude` filter to managed boost pagination. Omit boosts with a matching name or category before selecting a page. Each exclusion accepts an exact string, a list, or a regular expression. Missing field values remain eligible, and exact exclusions preserve slash-delimited strings over tRPC. Existing queries retain their matching behavior.

- [#2136](https://github.com/learningeconomy/LearnCard/pull/2136) [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade `@sd-jwt/core` and `@sd-jwt/sd-jwt-vc` to 0.20 for [GHSA-f9j6-8p6x-r9j6](https://github.com/advisories/GHSA-f9j6-8p6x-r9j6). Version 0.19 silently dropped a disclosure whose digest didn't match the issuer-signed `_sd` array and returned the remaining claims.

    - `@sd-jwt/decode` has no 0.20 release because it was merged into `@sd-jwt/core`. `@learncard/helpers` and `@learncard/sd-jwt-vc-plugin` now import `decodeSdJwt`, `getClaims` and the SD-JWT types from `@sd-jwt/core`.
    - `parseSdJwtVc` and `verifySdJwtVc` now reject a tampered or unreferenced disclosure with `disclosure_hash_mismatch` before checking the signature.
    - The credential display projection in `@learncard/helpers` drops every selectively disclosed claim when any disclosure is tampered, and keeps only the claims in the issuer payload. It previously kept the disclosures that still matched.
    - Status-list verification still checks the issuer signature and credential status, including at OpenID4VCI receipt. The legacy `skipStatusCheck` option still suppresses the status warning without bypassing a declared status list.
    - The bundled CLI now ships `@sd-jwt/core@0.20.1` and `@sd-jwt/sd-jwt-vc@0.20.1`.

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc)]:
    - @learncard/types@6.3.0

## 1.8.3

### Patch Changes

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586)]:
    - @learncard/types@6.2.0

## 1.8.2

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1

## 1.8.1

### Patch Changes

- Updated dependencies [[`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/types@6.1.0

## 1.8.0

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

- [#1962](https://github.com/learningeconomy/LearnCard/pull/1962) [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48) Thanks [@Custard7](https://github.com/Custard7)! - Add holder-authorized pre-accept managed delivery receipts and shared binding validation.
  Allow refresh callers to pin the original public status and refresh service, and reject
  changed managed versions without a strictly newer signed validFrom. Verify managed
  deliveries before claim previews, acceptance and local indexing, and retain their
  validated binding with the local index record.

    Add a strict ciphertext-only holder handoff contract, an explicit-recipient DAG JWE
    primitive that does not add the caller, and a shared exact recipient-key-set check.

    Enable server-side holder-mode (student-only encrypted) managed sends and publishes.
    `boost.prepareRefreshableSend({ encryption: 'holder' })` returns the exact
    key-agreement recipient set (holder + current managers) to encrypt to and pins the
    refresh aggregate to holder mode. New issuer routes
    `credentialRefresh.sendHolderEncryptedRefreshable`,
    `credentialRefresh.publishHolderEncryptedRefreshable` and
    `credentialRefresh.getEncryptionRecipients` accept and deliver an already-encrypted
    handoff without ever decrypting it; a manager-set change since prepare fails with
    `CONFLICT`/`RECIPIENTS_CHANGED` instead of silently narrowing who can decrypt. A
    holder-mode aggregate rejects inbox recipients, signed-credential-only sends, mixed
    network/holder sends on the same aggregate, and signing-authority publication.

    SDK support: `send({ refresh: true, encryption: 'holder' })` builds and signs the
    credential locally exactly as the network-mode path does, then encrypts it to the
    prepared recipient set with `createDagJweExact`, checks the resulting JWE's recipient
    set and the signed credential's binding before ever calling the network, and sends
    only the ciphertext handoff via `credentialRefresh.sendHolderEncryptedRefreshable`. A
    `RECIPIENTS_CHANGED` conflict is retried once after re-fetching
    `credentialRefresh.getEncryptionRecipients`. The new `publishHolderEncryptedRefreshable`
    method does the same for later versions with an explicit `notify` flag. Both reject
    client-side for inbox recipients, a caller-supplied `signedCredential`, and wallets
    without local signing or the Encryption plugin; an old server response missing
    `recipientKeyIds` is rejected rather than silently sent in network mode.

    Recover authenticated absent-status bindings lazily for legacy deliveries, using the
    stored JSON string `null` to distinguish verified absence from a missing binding.
    Allow explicit null status repair only when it matches the original status digest.
    Legacy receipts without a stored refresh descriptor explicitly bind only the unique
    allocated managed entry; exact receipts continue to bind the entire signed shape.
    Holder publishing preserves a supplied original refresh descriptor in legacy mode,
    and fails with repair/reissue guidance when that descriptor is unavailable.
    Holder sends also preserve template-supplied external status entries instead of
    forcing new server status allocation.

### Patch Changes

- [#1945](https://github.com/learningeconomy/LearnCard/pull/1945) [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0) Thanks [@smurflo2](https://github.com/smurflo2)! - Enforce current profile age rules in analytics preferences and keep optional telemetry off until account and tenant permission resolve. Retire SDK sessions on opt-out without replaying queued data, while preserving necessary security error reporting.

    Keep ordinary preferences available during profile-authority outages without erasing saved analytics consent. Share session-bound preference reads, preserve legacy ISO birth-date formats and avoid initializing web Firebase merely to disable collection.

    Report unavailable analytics opt-in instead of silently accepting it, keep age-enforced reads available when a repair cannot be saved, and ensure preference writes target the newly selected account.

    Use checked-in Lambda stage configuration for the profile authority URL instead of forwarding stale deployment-environment values as secrets.

    Normalize the shared Brain URL for login-email locale lookups and preserve onboarding AI and bug-report choices when analytics authority is unavailable. Keep the Firebase logger import independent of the wallet barrel.

- [#1959](https://github.com/learningeconomy/LearnCard/pull/1959) [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529) Thanks [@Custard7](https://github.com/Custard7)! - Use server-bound public status coordinates for managed credential sends, preserving status descriptors across credential versions. Add the managed status repair contract.

    Support external HTTPS Bitstring Status Lists for managed issuance, publication and repair without reserving external indexes. Preserve template-provided status descriptors and report statusManagement separately from the signed refresh receipt. Managed lifecycle actions on external entries fail with a provider-specific precondition error rather than reporting a network-only revocation or suspension.

    Gate preparation-time status binding on client capability so existing clients can continue allocating status coordinates before signing. Preserve the selected mode across idempotent retries.

- [#1960](https://github.com/learningeconomy/LearnCard/pull/1960) [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2) Thanks [@Custard7](https://github.com/Custard7)! - Keep managed and signed-only send anchors limited to explicit public display metadata, disable request-input telemetry on credential routes, and remove signing-key debug output. Add bounded public update summaries and enumerated update reasons. Managed send request fingerprints now use a versioned server HMAC over public metadata only. The inline template's name is never copied to the anchor, but its category is copied when `display.category` is omitted, since consent-flow write authorization is keyed on a Boost's category and treats an absent one as unrestricted.

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/types@6.0.0

## 1.7.3

### Patch Changes

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/types@5.24.2

## 1.7.2

### Patch Changes

- Updated dependencies [[`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/types@5.24.1

## 1.7.1

### Patch Changes

- [#1827](https://github.com/learningeconomy/LearnCard/pull/1827) [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7) Thanks [@leif-squeak](https://github.com/apps/leif-squeak)! - Upgrade the pinned `zod` dependency to 4.6.6 to pick up the upstream security fix.

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762)]:
    - @learncard/types@5.24.0

## 1.7.0

### Minor Changes

- [#1720](https://github.com/learningeconomy/LearnCard/pull/1720) [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c) Thanks [@goblincore](https://github.com/goblincore)! - Import spreadsheets from the Issue import modal and choose column mappings for independent grades, numeric credits, standard Evidence, awarded dates, and description text. Preserve source cells across type changes, zero credits across editor round trips, and the original awarded date independently of issuance time. Use shared field materialization in previews, queued issuance, and local profile signing without modifying signed credentials.

    The network plugin and brain-service now coerce declared OBv3/CLR credit fields to finite numbers and normalize awarded dates to UTC before signing. Blank credit and optional award-date fields are omitted; malformed nonblank fields are rejected (BAD_REQUEST in brain-service). Calendar days use midnight UTC, while timestamps require complete seconds and an explicit timezone. Offset spelling is normalized while preserving the instant; signed credentials are left unchanged.

    Bound XLSX archive expansion and member counts before spreadsheet parsing, isolate workbook parsing in a browser worker with a deadline, and stop CSV parsing at its row/column/cell budgets. Retry cold concurrent API/worker schema creation through Neo4j managed write transactions.

### Patch Changes

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2

## 1.6.3

### Patch Changes

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1

## 1.6.2

### Patch Changes

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012)]:
    - @learncard/types@5.23.0

## 1.6.1

### Patch Changes

- [#1605](https://github.com/learningeconomy/LearnCard/pull/1605) [`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb) Thanks [@goblincore](https://github.com/goblincore)! - Share the strict C1 request serializer between credential-link signing and verification.

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f)]:
    - @learncard/types@5.22.0

## 1.6.0

### Minor Changes

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Managed refreshable sends through the standard send paths (LC-2198). `send({ type: 'boost', refresh: true })` now issues refreshable credentials for profile/DID recipients: with local signing the SDK asks the server to run every managed-send guard, create or reuse the boost and allocate the managed refresh service in one step, injects the service (with its inline JSON-LD context) before signing, and hands the signed credential to the server's unified send so activity/contract behavior and the canonical receipt are preserved; without local signing the request is served by the signing-authority path. Email/phone recipients now use Universal Inbox deferred issuance: allocate a stable refresh service at issue, queue unsigned updates in encrypted inbox escrow, and bind/sign the latest content at verified claim. The deferred receipt is returned at `inbox.refresh`; direct `inbox/issue` returns it at `refresh`.

    `sendBoost` with literal `{ enableRefresh: true }` now returns `{ credentialUri, refresh }` instead of a plain URI string, where `refresh` is the metadata-only issuance receipt (refreshId, refreshService, credentialId, issuerDid, holderDid, credentialStatus) needed to publish future versions via `publishCredentialRefresh`. Legacy callers — boolean options, omitted options, or object options without `enableRefresh` — still receive the credential URI string; a dynamically typed `enableRefresh` degrades the result to `string | { credentialUri, refresh }`. Delivered managed credentials remain holder-encrypted even when `encrypt: false`. Pending Inbox content uses the existing service-readable encrypted escrow until claim, when it is wiped.

    `@learncard/types` adds the `ManagedCredentialRefreshReceipt` validator plus optional `refresh` on the unified send input/response validators; `@learncard/helpers` adds the shared managed context preparation helpers (`prepareManagedRefreshContext`, `injectManagedRefreshService`) now also used by SDK `issueCredential` signing.

    Refreshable `send` accepts an optional `idempotencyKey` so a whole call can be retried without duplicating the boost, refresh allocation or delivery.

    Completed-send comparisons canonicalize nested result keys so equivalent receipts remain idempotent regardless of property insertion order. Keyed sends reuse the recipient validation already performed in the request.

    Keyed pre-signed retries now recover the original result when delivery bound successfully but its intent result was not recorded, matching preparation and signing-authority retries. Pending receipt fallbacks use the holder's network profile DID consistently.

    Signing a credential with a managed refresh service now rejects conflicting inline JSON-LD term definitions (including `authorization`) instead of producing a credential whose refresh terms are not correctly signed. Credentials without a managed service are unaffected.

    Managed send and refresh publication recover from a stale local issuer DID document after signing-authority registration: if proof verification fails, the server refreshes the authenticated issuer's document and verifies once more without relaxing signature checks.

    Universal Inbox accepts `refresh: true` and an issuance `idempotencyKey`; both claim paths bind the latest revision atomically. Publication keys survive claim, and issuer `getInboxCredential` exposes the metadata-only receipt with its bound holder DID.

### Patch Changes

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0

## 1.5.1

### Patch Changes

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb)]:
    - @learncard/types@5.20.0

## 1.5.0

### Minor Changes

- [#1533](https://github.com/learningeconomy/LearnCard/pull/1533) [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce) Thanks [@goblincore](https://github.com/goblincore)! - Managed credential refresh (LC-2117, LC-2135, LC-2136)

    - Holder refresh through the W3C `refreshService` extension point: standard `1EdTechCredentialRefresh` signed JSON responses and a separate `LearnCardCredentialRefresh2026` encrypted, DID-authenticated managed protocol. Includes SSRF guards, proof/issuer/subject/ID/freshness validation, and typed failures. Compact VC-JWT support is deferred to LC-2195; full 1EdTech protocol conformance is not claimed. Previously issued managed QA credentials must be reissued with the new signed service type.
    - Managed issuer refresh service in brain-service: allocate-before-signing, issuer-signed and signing-authority publication, immutable holder-encrypted (JWE-only) version chain, holder-authenticated `/refresh/:refreshId` endpoint with ETag/304, history, and revocation gating.
    - In-place holder wallet replacement with encrypted previous-version history, foreground-only staleness scanning (24h default, configurable), and per-record concurrency safety.
    - Privacy-safe `CREDENTIAL_REFRESHED` notifications with materiality detection, issuer overrides, and one collapsed record per configurable delivery window.
    - App surfaces: refresh listener, Updated indicator, notification card, and previous-versions history UI; provisional-to-final CLR demo in the credential viewer.

### Patch Changes

- Updated dependencies [[`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/types@5.19.0

## 1.4.1

### Patch Changes

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

## 1.4.0

### Minor Changes

- [#1505](https://github.com/learningeconomy/LearnCard/pull/1505) [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add typed environment parsing helpers and emit stable TypeScript declarations for shared packages.

### Patch Changes

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a)]:
    - @learncard/types@5.18.3

## 1.3.13

### Patch Changes

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2

## 1.3.12

### Patch Changes

- [#1473](https://github.com/learningeconomy/LearnCard/pull/1473) [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417) Thanks [@Custard7](https://github.com/Custard7)! - fix: bump @trpc/server, fastify, @fastify/static (7 high Dependabot alerts)

## 1.3.11

### Patch Changes

- [#1444](https://github.com/learningeconomy/LearnCard/pull/1444) [`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-1958] Fix W3C EdDSA Data Integrity interoperability and ship rebuilt native and WASM DIDKit artifacts.

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4)]:
    - @learncard/types@5.18.1

## 1.3.10

### Patch Changes

- Updated dependencies [[`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158)]:
    - @learncard/types@5.18.0

## 1.3.9

### Patch Changes

- Updated dependencies [[`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba)]:
    - @learncard/types@5.17.6

## 1.3.8

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

## 1.3.7

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/types@5.17.5

## 1.3.6

### Patch Changes

- [#1325](https://github.com/learningeconomy/LearnCard/pull/1325) [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e) Thanks [@smurflo2](https://github.com/smurflo2)! - Zod v4

- Updated dependencies [[`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/types@5.17.4

## 1.3.5

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3

## 1.3.4

### Patch Changes

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1796] Add format-tagged credential types and storage projector.

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - Add credential-format helpers and read-time SD-JWT-VC envelope projection to support the storage envelope flow.

- [#1285](https://github.com/learningeconomy/LearnCard/pull/1285) [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929) Thanks [@Custard7](https://github.com/Custard7)! - fix: CJS Bundler Issues

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083)]:
    - @learncard/types@5.17.2

## 1.3.3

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
    - @learncard/types@5.17.1

## 1.3.2

### Patch Changes

- [#1250](https://github.com/learningeconomy/LearnCard/pull/1250) [`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1796] Add format-tagged credential types and storage projector.

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3)]:
    - @learncard/types@5.17.0

## 1.3.1

### Patch Changes

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0

## 1.3.0

### Minor Changes

- [#1223](https://github.com/learningeconomy/LearnCard/pull/1223) [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add end-to-end W3C Bitstring Status List support for LearnCard Network credentials.

    Issued VC 2.0 credentials now receive issuer-scoped Bitstring Status List entries, with support for revocation and suspension purposes, automatic list rollover, stable public status list credential URLs, and re-signed status list credentials when statuses change.

    The network plugin exposes status-list allocation plus suspend and unsuspend operations, shared types and helpers are exported for status list entries and bit operations, and VC verification now relies on DIDKit's native array-form credential status support.

    Prettified credential verification output now renders user-facing status messages such as `Status: Active`, `Status: Not Revoked`, `Status: Revoked`, and `Status: Suspended` instead of showing only the raw `status` check name.

### Patch Changes

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/types@5.15.0

## 1.2.17

### Patch Changes

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0

## 1.2.16

### Patch Changes

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6

## 1.2.15

### Patch Changes

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5

## 1.2.14

### Patch Changes

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4

## 1.2.13

### Patch Changes

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3

## 1.2.12

### Patch Changes

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2

## 1.2.11

### Patch Changes

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1

## 1.2.10

### Patch Changes

- [#1075](https://github.com/learningeconomy/LearnCard/pull/1075) [`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322) Thanks [@smurflo2](https://github.com/smurflo2)! - Add guardianGatedRoute so backend has access to isChildProfile and hasGuardianApproval

- Updated dependencies [[`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/types@5.13.0

## 1.2.9

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/types@5.12.3

## 1.2.8

### Patch Changes

- Updated dependencies [[`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6), [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5)]:
    - @learncard/types@5.12.2

## 1.2.7

### Patch Changes

- Updated dependencies [[`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228)]:
    - @learncard/types@5.12.1

## 1.2.6

### Patch Changes

- Updated dependencies [[`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da)]:
    - @learncard/types@5.12.0

## 1.2.5

### Patch Changes

- Updated dependencies [[`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9)]:
    - @learncard/types@5.11.4

## 1.2.4

### Patch Changes

- Updated dependencies [[`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025)]:
    - @learncard/types@5.11.3

## 1.2.3

### Patch Changes

- Updated dependencies [[`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f)]:
    - @learncard/types@5.11.2

## 1.2.2

### Patch Changes

- Updated dependencies [[`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d)]:
    - @learncard/types@5.11.1

## 1.2.1

### Patch Changes

- Updated dependencies [[`3727c732ad54b4a8ccb89c6354291799e953c8ab`](https://github.com/learningeconomy/LearnCard/commit/3727c732ad54b4a8ccb89c6354291799e953c8ab), [`bb6749d4cd123ca1fcee8d6f657861ae77a614a2`](https://github.com/learningeconomy/LearnCard/commit/bb6749d4cd123ca1fcee8d6f657861ae77a614a2)]:
    - @learncard/types@5.11.0

## 1.2.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9), [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/types@5.10.0

## 1.1.32

### Patch Changes

- Updated dependencies [[`cb518c2f15b8257eb07fa2c606f52dd3304bc9ea`](https://github.com/learningeconomy/LearnCard/commit/cb518c2f15b8257eb07fa2c606f52dd3304bc9ea)]:
    - @learncard/types@5.9.2

## 1.1.31

### Patch Changes

- Updated dependencies [[`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2)]:
    - @learncard/types@5.9.1

## 1.1.30

### Patch Changes

- [#848](https://github.com/learningeconomy/LearnCard/pull/848) [`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add comprehensive Skills & Skill Frameworks system to LearnCard Network

    This introduces a complete skill taxonomy system spanning the LearnCard Network plugin, brain service, and shared types. Organizations can now create custom skill frameworks, organize skills hierarchically, attach frameworks to Boosts, and align specific skills to credentials.

    ## Core Features

    ### Skill Framework Management
    - **Create Managed Frameworks**: Users can create skill frameworks with metadata (name, description, status)
    - **Framework Ownership**: Frameworks are linked to profiles via `MANAGES` relationship for access control
    - **Framework Queries**: List, search, and filter frameworks by various criteria
    - **External Provider Sync**: Optional integration with external skills services

    ### Hierarchical Skill Organization
    - **Create Skills**: Add individual skills with statement, description, and code to frameworks
    - **Parent-Child Relationships**: Build skill hierarchies using `IS_CHILD_OF` relationships
    - **Framework Containment**: Skills linked to frameworks via `CONTAINS` relationships
    - **Bulk Operations**: Support for creating multiple skills and frameworks efficiently

    ### Boost Integration
    - **Attach Frameworks**: Link skill frameworks to Boosts using `USES_FRAMEWORK` relationships
    - **Skill Alignment**: Align specific skills to Boosts via `ALIGNED_TO` relationships
    - **Ancestor Traversal**: Query skills from frameworks attached to a boost or its ancestors
    - **Permission Checks**: Validates boost admin rights before allowing framework/skill operations

    ## API Methods Added

    ### Plugin Methods
    - `createManagedSkillFramework()` - Create a new skill framework
    - `createManagedSkillFrameworks()` - Bulk create frameworks
    - `createSkill()` - Add a skill to a framework
    - `createSkills()` - Bulk create skills
    - `attachFrameworkToBoost()` - Link framework to boost
    - `detachFrameworkFromBoost()` - Remove framework from boost
    - `alignBoostSkills()` - Align specific skills to boost
    - `getSkillsAvailableForBoost()` - Query alignable skills
    - `searchSkillsAvailableForBoost()` - Search skills for boost
    - `getBoostFrameworks()` - List frameworks attached to boost

    ### Brain Service Routes
    - `skillFrameworks.createManaged` - Create framework with MANAGES relationship
    - `skillFrameworks.listMine` - Query user's managed frameworks
    - `skillFrameworks.update` - Update framework metadata
    - `skills.create` - Create skills with hierarchy support
    - `skills.update` - Update skill metadata
    - `skills.searchFrameworkSkills` - Search within framework
    - `boost.attachFrameworkToBoost` - Establish USES_FRAMEWORK relationship
    - `boost.alignBoostSkills` - Create ALIGNED_TO relationships
    - `boost.getSkillsAvailableForBoost` - Graph traversal for available skills

    ## Type System

    ### New Types & Validators
    - `SkillFrameworkValidator` / `SkillFrameworkType` - Framework structure
    - `SkillValidator` / `SkillType` - Individual skill structure
    - `SkillFrameworkStatus` - Framework lifecycle states
    - `CreateManagedSkillFrameworkInput` - Framework creation params
    - `SkillFrameworkQuery` - Framework search parameters

    ## Graph Database Schema

    ### New Relationships
    - `(Profile)-[:MANAGES]->(SkillFramework)` - Framework ownership
    - `(SkillFramework)-[:CONTAINS]->(Skill)` - Framework-skill membership
    - `(Skill)-[:IS_CHILD_OF]->(Skill)` - Hierarchical skill organization
    - `(Boost)-[:USES_FRAMEWORK]->(SkillFramework)` - Framework attachment
    - `(Boost)-[:ALIGNED_TO]->(Skill)` - Skill alignment for credentials

    ### Access Layer Methods
    - `createSkillFrameworkNode()` - Persist framework with MANAGES relationship
    - `createSkill()` - Create skill with CONTAINS and optional IS_CHILD_OF relationships
    - `setBoostUsesFramework()` - Establish framework attachment
    - `addAlignedSkillsToBoost()` - Batch create ALIGNED_TO relationships
    - `getFrameworkSkillsAvailableForBoost()` - Traverse graph for available skills

    This system enables rich skill-based credential metadata, allowing organizations to categorize and align credentials with industry-standard or custom skill taxonomies.

- Updated dependencies [[`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357)]:
    - @learncard/types@5.9.0

## 1.1.29

### Patch Changes

- Updated dependencies [[`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959)]:
    - @learncard/types@5.8.11

## 1.1.28

### Patch Changes

- Updated dependencies [[`9d8e71a4e4ca97c004d0d639fcc2869bc008b67e`](https://github.com/learningeconomy/LearnCard/commit/9d8e71a4e4ca97c004d0d639fcc2869bc008b67e)]:
    - @learncard/types@5.8.9

## 1.1.27

### Patch Changes

- Updated dependencies [[`8c3f9ad3846c57b0442b5a09c74ee63323e47c34`](https://github.com/learningeconomy/LearnCard/commit/8c3f9ad3846c57b0442b5a09c74ee63323e47c34)]:
    - @learncard/types@5.8.7

## 1.1.26

### Patch Changes

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3), [`beb9c54789a2f48b06e1f82082e1dd51eab6b51d`](https://github.com/learningeconomy/LearnCard/commit/beb9c54789a2f48b06e1f82082e1dd51eab6b51d)]:
    - @learncard/types@5.8.6

## 1.1.25

### Patch Changes

- Updated dependencies [[`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c)]:
    - @learncard/types@5.8.5

## 1.1.24

### Patch Changes

- Updated dependencies [[`3707252bea0526aed3c17f0501ec3275e162f6bb`](https://github.com/learningeconomy/LearnCard/commit/3707252bea0526aed3c17f0501ec3275e162f6bb)]:
    - @learncard/types@5.8.4

## 1.1.23

### Patch Changes

- Updated dependencies [[`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef)]:
    - @learncard/types@5.8.3

## 1.1.22

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/types@5.8.2

## 1.1.21

### Patch Changes

- Updated dependencies [[`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8)]:
    - @learncard/types@5.8.1

## 1.1.20

### Patch Changes

- [#724](https://github.com/learningeconomy/LearnCard/pull/724) [`610657555402897bc2b0321be81a17975d28c0f4`](https://github.com/learningeconomy/LearnCard/commit/610657555402897bc2b0321be81a17975d28c0f4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add isVC2 helper

## 1.1.19

### Patch Changes

- Updated dependencies [[`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180)]:
    - @learncard/types@5.8.0

## 1.1.18

### Patch Changes

- Updated dependencies [[`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c)]:
    - @learncard/types@5.7.1

## 1.1.17

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/types@5.7.0

## 1.1.16

### Patch Changes

- Updated dependencies [[`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a)]:
    - @learncard/types@5.6.14

## 1.1.15

### Patch Changes

- Updated dependencies [[`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4)]:
    - @learncard/types@5.6.13

## 1.1.14

### Patch Changes

- Updated dependencies [[`ef22869f9e9b99200e46cbd82dfc4c41558afcd1`](https://github.com/learningeconomy/LearnCard/commit/ef22869f9e9b99200e46cbd82dfc4c41558afcd1)]:
    - @learncard/types@5.6.12

## 1.1.13

### Patch Changes

- Updated dependencies [[`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef)]:
    - @learncard/types@5.6.11

## 1.1.12

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/types@5.6.10

## 1.1.11

### Patch Changes

- Updated dependencies [[`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9)]:
    - @learncard/types@5.6.9

## 1.1.10

### Patch Changes

- Updated dependencies [[`66b77d32cb7219ff50959762368bbbf549f8468b`](https://github.com/learningeconomy/LearnCard/commit/66b77d32cb7219ff50959762368bbbf549f8468b)]:
    - @learncard/types@5.6.8

## 1.1.9

### Patch Changes

- Updated dependencies [[`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897)]:
    - @learncard/types@5.6.7

## 1.1.8

### Patch Changes

- Updated dependencies [[`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360)]:
    - @learncard/types@5.6.6

## 1.1.7

### Patch Changes

- Updated dependencies [[`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d)]:
    - @learncard/types@5.6.5

## 1.1.6

### Patch Changes

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/types@5.6.4

## 1.1.5

### Patch Changes

- Updated dependencies [[`86bdf08214003e1db051f5a0e93c3a57e282db62`](https://github.com/learningeconomy/LearnCard/commit/86bdf08214003e1db051f5a0e93c3a57e282db62)]:
    - @learncard/types@5.6.3

## 1.1.4

### Patch Changes

- Updated dependencies [[`7d4e9dc7683bb8fa75fb6e239f59e620d3237846`](https://github.com/learningeconomy/LearnCard/commit/7d4e9dc7683bb8fa75fb6e239f59e620d3237846)]:
    - @learncard/types@5.6.2

## 1.1.3

### Patch Changes

- Updated dependencies [[`ebb2d3e69d14d97dc2691a45d0820bbf4a46be71`](https://github.com/learningeconomy/LearnCard/commit/ebb2d3e69d14d97dc2691a45d0820bbf4a46be71)]:
    - @learncard/types@5.6.1

## 1.1.2

### Patch Changes

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/types@5.6.0

## 1.1.1

### Patch Changes

- Updated dependencies [[`20d4585c3a2bc8c5eb4b0a628eb215be829000fa`](https://github.com/learningeconomy/LearnCard/commit/20d4585c3a2bc8c5eb4b0a628eb215be829000fa)]:
    - @learncard/types@5.5.9

## 1.1.0

### Minor Changes

- [#573](https://github.com/learningeconomy/LearnCard/pull/573) [`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix backwards compat

## 1.0.20

### Patch Changes

- Updated dependencies [[`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a)]:
    - @learncard/types@5.5.8

## 1.0.19

### Patch Changes

- Updated dependencies [[`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d), [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d)]:
    - @learncard/types@5.5.7

## 1.0.18

### Patch Changes

- Updated dependencies [[`0b0a2c630d66f422f02f385fba8328767621e8bf`](https://github.com/learningeconomy/LearnCard/commit/0b0a2c630d66f422f02f385fba8328767621e8bf)]:
    - @learncard/types@5.5.6

## 1.0.17

### Patch Changes

- Updated dependencies [[`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2)]:
    - @learncard/types@5.5.5

## 1.0.16

### Patch Changes

- Updated dependencies [[`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f)]:
    - @learncard/types@5.5.4

## 1.0.15

### Patch Changes

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/types@5.5.3

## 1.0.14

### Patch Changes

- Updated dependencies [[`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6)]:
    - @learncard/types@5.5.2

## 1.0.13

### Patch Changes

- Updated dependencies [[`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`587736f`](https://github.com/learningeconomy/LearnCard/commit/587736fd8e562d17b9dfbfcd058572c133367c02)]:
    - @learncard/types@5.5.1

## 1.0.12

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/types@5.5.0

## 1.0.11

### Patch Changes

- Updated dependencies [[`1cb031d7`](https://github.com/learningeconomy/LearnCard/commit/1cb031d7483e80f947c93e3479fe85af8ec09dbb), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766)]:
    - @learncard/types@5.4.1

## 1.0.10

### Patch Changes

- Updated dependencies [[`3438685`](https://github.com/learningeconomy/LearnCard/commit/3438685d8a0ba2ac7d7fb6d05fe817f1763e2f55)]:
    - @learncard/types@5.4.0

## 1.0.9

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/types@5.3.4

## 1.0.8

### Patch Changes

- Updated dependencies [[`56aef2d`](https://github.com/learningeconomy/LearnCard/commit/56aef2d7830a5c66fa3b569b3c25eb3ecb6cc465)]:
    - @learncard/types@5.3.3

## 1.0.7

### Patch Changes

- [#320](https://github.com/learningeconomy/LearnCard/pull/320) [`46aeb32`](https://github.com/learningeconomy/LearnCard/commit/46aeb32c38e5e0246bc04ad9b06fa7d5011701f6) Thanks [@gerardopar](https://github.com/gerardopar)! - [WE-2801] - add additional VC fields

## 1.0.6

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/types@5.3.2

## 1.0.5

### Patch Changes

- Updated dependencies [[`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800)]:
    - @learncard/types@5.3.1

## 1.0.4

### Patch Changes

- [#300](https://github.com/learningeconomy/LearnCard/pull/300) [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add isEncrypted

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/types@5.3.0

## 1.0.3

### Patch Changes

- No change, just forcible version bump

## 1.0.2

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

## 1.0.1

### Patch Changes

- [#162](https://github.com/learningeconomy/LearnCard/pull/162) [`8ba3a12`](https://github.com/learningeconomy/LearnCard/commit/8ba3a128602a1dee4ce1d3a73652cb6f96efc2d3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Eject from aqu

## 1.0.0

### Major Changes

- [#85](https://github.com/learningeconomy/LearnCard/pull/85) [`02c7de0`](https://github.com/learningeconomy/LearnCard/commit/02c7de09f88ae78882d59c9f8ac898a7d5bac342) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Create @learncard/helpers package
