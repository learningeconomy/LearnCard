# learn-card-core

## 5.2.2

### Patch Changes

- Updated dependencies [[`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5)]:
    - @learncard/helpers@2.2.0
    - @learncard/network-brain-client@3.2.2
    - @learncard/core@11.0.7

## 5.2.1

### Patch Changes

- [#2323](https://github.com/learningeconomy/LearnCard/pull/2323) [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2376] Doc and code fixes found during the HHUSA Salesforce review

- [#2286](https://github.com/learningeconomy/LearnCard/pull/2286) [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

    List the learning record endorsement methods in `learncard call --list`.

    Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.

- Updated dependencies [[`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/helpers@2.1.5
    - @learncard/core@11.0.6
    - @learncard/network-brain-client@3.2.1

## 5.2.0

### Minor Changes

- [#2209](https://github.com/learningeconomy/LearnCard/pull/2209) [`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f) Thanks [@goblincore](https://github.com/goblincore)! - Add guided referral setup with a learner preview, safe staging self-test retries, and production review backed by a time-limited staging receipt. The portal and CLI share direct referral validation and contract planning. The LearnCard Network SDK and HTTP API can check delivery of a specific integration event. Webhook configuration can guard changes against the reviewed URL, secret version, and paused state.

- [#2254](https://github.com/learningeconomy/LearnCard/pull/2254) [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c) Thanks [@goblincore](https://github.com/goblincore)! - Let an organization owner configure approval for new Friday Recognition nominations. Automatic approval applies only to the selected published badge revisions and enrolled recipients, within the weekly limit. Recipients claim through the existing signed badge flow. Automatic approvals leave a durable audit and notify the organization owner.

### Patch Changes

- Updated dependencies [[`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/network-brain-client@3.2.0
    - @learncard/core@11.0.5
    - @learncard/helpers@2.1.4

## 5.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@3.1.3
    - @learncard/core@11.0.4
    - @learncard/helpers@2.1.3

## 5.1.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@11.0.3
    - @learncard/helpers@2.1.2
    - @learncard/network-brain-client@3.1.2

## 5.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@3.1.1
    - @learncard/core@11.0.2
    - @learncard/helpers@2.1.1

## 5.1.0

### Minor Changes

- [#2205](https://github.com/learningeconomy/LearnCard/pull/2205) [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0) Thanks [@goblincore](https://github.com/goblincore)! - Add template-scoped Recognition draft grants and a typed draft operation. Authorized agents can store a short-lived badge nomination for a published template owned by the issuing profile.

- [#2205](https://github.com/learningeconomy/LearnCard/pull/2205) [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0) Thanks [@goblincore](https://github.com/goblincore)! - List published badge templates for Recognition draft grants. The list applies the same ownership and permission checks as draft creation.

### Patch Changes

- Updated dependencies [[`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c)]:
    - @learncard/network-brain-client@3.1.0
    - @learncard/helpers@2.1.0
    - @learncard/core@11.0.1

## 5.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

### Minor Changes

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let people choose whether an app adds credentials directly or only suggests them (LC-2423). A contract write category may set `canWrite: false` (missing means true); terms keep the per-category boolean and add `write.credentials.canWrite[category]`. A write lands directly only when the person allowed the category, their `canWrite` is not false, and the contract's is not false; otherwise it lands as a suggestion: a pending credential with a `suggest` transaction and a `CREDENTIAL_SUGGESTED` notification. This covers writes, auto-boosts and refreshes. Senders can force a suggestion with `writeCredentialToContract(..., { mode: 'suggest' })`. Holders accept with `acceptCredential` or dismiss with the new `dismissContractSuggestion(credentialUri)` (a `dismiss` transaction). `getConsentFlowCredentials` returns only direct writes unless `actions` asks for suggestions, so the app's sync never accepts a suggestion. `contractWriteMode` in `@learncard/helpers` gives the effective mode, and a `canWrite` change is classified (true to false is relaxed, false to true is expanded_optional, with existing holders kept at suggest). The consent screen shows Off / Suggest only / Add directly per write category and starts new consents at Suggest only; the contract builder adds write categories with `canWrite: false` and an "Add directly" setting.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth consent is now DID-authenticated. `/oauth/authorize` hands off to the LearnCard app's `/hcp/connect?oauth_request=<ticket>` (an HS256 ticket naming the client, its derived DID and the scopes). Allow calls the new `hcp.v1.oauth.approve({ ticket })` (DID auth), which issues a fresh 1-hour grant from the signed-in subject to the OAuth client's keyless DID `did:web:<AS host>:hcp:oauth-clients:<client_id>` (superseding an earlier one to the same client with the same scopes, so a re-login gets a full hour) and returns the AS's `/oauth/consent/complete?assertion=` URL. Don't allow calls the new `hcp.v1.oauth.deny({ ticket })`. The AS binds the code only from that signed assertion. Once the client and its registered redirect_uri are validated, consent errors (including Don't allow) redirect there with `error` and `state` (RFC 6749 §4.1.2.1) instead of a JSON 400, so `claude mcp login` fails fast. The typed subject/grant form is dev-only (`devTypedConsent`, refused in production). Adds `useHcpOAuthApprove`, `useHcpOAuthDeny` and an OAuth mode for the consent screen, and `HCP_MCP_DEV_STORE=neo4j` and `HCP_OAUTH_ISSUER_URL` for the local MCP dev server.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `getHcpClient()` (LC-2424): the signed-in profile's authenticated HCP v1 client (`hcp.v1.*`), typed from the brain's AppRouter, for apps that manage a person's context, grants and activity.

- [#2119](https://github.com/learningeconomy/LearnCard/pull/2119) [`bd042b460e5109f0b3fc49baedb48314194c61a5`](https://github.com/learningeconomy/LearnCard/commit/bd042b460e5109f0b3fc49baedb48314194c61a5) Thanks [@smurflo2](https://github.com/smurflo2)! - Verify signed records inside learner record collections independently, with separate signature, validity, lifecycle and learner-match results. Show issuer-specific verification in wallet and shared views, including wrapped transcripts, without losing endorsements or original credential data. Add signed multi-issuer test fixtures and preserve conservative verification for ordinary shares.

    Verify wrapped transcript signatures and status separately from Boost authenticity. Require matching Boost IDs and a trusted wrapper issuer before showing an all-clear for the share; let readers retry inconclusive proof, status, and registry checks. The network plugin exposes `checkBoostAuthenticity` so callers can check association and registry trust without rerunning credential proofs.

- [#2121](https://github.com/learningeconomy/LearnCard/pull/2121) [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2373] Attach referral-scoped outcomes with recipient-side verification. Add and remove selected outcomes from referral cards and Privacy & Data without changing category-wide sharing or sharing with other referrals. Expose outcome selections in consent data and derive proof, status, expected-issuer labels, and recognized issuer names independently of uploaded claims.

    Bind positive recipient labels to the consenting learner and omit unproven registry names. Validate credential storage references, cap selections at 100, honor category filters, and record atomic audit deltas. Idempotent retries report unchanged state without duplicate events.

    Use localized outcome-specific notifications and recheck queued attachment references against current selections. Omit issuer names for foreign or missing learner subjects, document current-DID attribution limits, and allow learners to remove legacy outcome references without admitting new unsupported attachments.

    List the referral outcome attach and detach methods in the CLI's offline catalog. Both require `--write`.

### Patch Changes

- [#2181](https://github.com/learningeconomy/LearnCard/pull/2181) [`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8) Thanks [@goblincore](https://github.com/goblincore)! - Show a neutral Boost authenticity status in wallet, claim, and public share details when a standalone credential has no signed LearnCard Network association. Keep the credential's proof and other verification results visible separately. Share the verifier's existing missing association warning between the network plugin and the app. Allow callers of the React credential card to supply verification displays for the card back and ribbon footer.

- Updated dependencies [[`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d)]:
    - @learncard/helpers@2.0.0
    - @learncard/network-brain-client@3.0.0
    - @learncard/core@11.0.0

## 4.3.0

### Minor Changes

- [#2115](https://github.com/learningeconomy/LearnCard/pull/2115) [`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6) Thanks [@goblincore](https://github.com/goblincore)! - Add an optional `exclude` filter to managed boost pagination. Omit boosts with a matching name or category before selecting a page. Each exclusion accepts an exact string, a list, or a regular expression. Missing field values remain eligible, and exact exclusions preserve slash-delimited strings over tRPC. Existing queries retain their matching behavior.

- [#2092](https://github.com/learningeconomy/LearnCard/pull/2092) [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294) Thanks [@Custard7](https://github.com/Custard7)! - Allow contract credential writes to supply an optional external consent revision/hash expectation. Existing calls retain their payload and authenticated profile requirement.

- [#2126](https://github.com/learningeconomy/LearnCard/pull/2126) [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7) Thanks [@goblincore](https://github.com/goblincore)! - Allow authorized referrers to add a new reference to an existing live consent. Record the change in consent history and the integration feed. Email invitations require explicit learner acceptance before attaching the new reference.

- [#2091](https://github.com/learningeconomy/LearnCard/pull/2091) [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d) Thanks [@gerardopar](https://github.com/gerardopar)! - Build consent contract read categories for specific tenant profile fields with requestProfileFields. Ongoing field grants replace the current answer when it changes and reject out-of-order updates using server-reserved, clock-independent answer revisions.

- [#2037](https://github.com/learningeconomy/LearnCard/pull/2037) [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6) Thanks [@gerardopar](https://github.com/gerardopar)! - Add opt-in readable delivery for new or existing organization recipients before first consent, including encrypted agent-key custody, scoped reads of selected full credentials or legacy summaries, disablement, and learner disclosure. Organizations explicitly opt in after key custody and trusted storage origins are configured. Outcome summaries include bounded proof/status/date verification and contract-aware issuer trust labels, including an explicit unverified fallback.

- [#2108](https://github.com/learningeconomy/LearnCard/pull/2108) [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc) Thanks [@gerardopar](https://github.com/gerardopar)! - Configure referral contracts, recipients, outcome writers and integration handoffs with `org apply`. Check all existing programs for blocked changes before creating recipients, enabling readable delivery or writing referral contracts. Before first consent, owners can publish audience and contract terms changes together atomically.

### Patch Changes

- [#2125](https://github.com/learningeconomy/LearnCard/pull/2125) [`879f61c866a8e05976c95d95579fef075bd37162`](https://github.com/learningeconomy/LearnCard/commit/879f61c866a8e05976c95d95579fef075bd37162) Thanks [@goblincore](https://github.com/goblincore)! - Allow a new contract request after denial, cancellation, or the end of an accepted consent. Give each sender separate rolling 30-day allowances for direct requests and email attachments to the same profile and contract. Each allowance defaults to three. Exact pending retries reuse the current request ID. Direct sends preserve a different sender’s pending email invitation. Learners can review and act on each request by ID. If the learner accepts the email invitation, the overlapping direct request keeps its ID in the sender’s history. A pending direct request closes as cancelled. An existing denial or cancellation keeps its original status and event. If the learner accepts the direct request, the email invitation stays redacted and reads as pending to its sender until it expires, unless the sender cancels it.

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/network-brain-client@2.9.0
    - @learncard/helpers@1.8.4
    - @learncard/core@10.0.1

## 4.2.0

### Minor Changes

- [#2094](https://github.com/learningeconomy/LearnCard/pull/2094) [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81) Thanks [@goblincore](https://github.com/goblincore)! - **Breaking:** `sendContractRequest` now returns `{ requestId, status }` instead of `true`.

    Add `getContractRequest(contractUri, requestId)` to read one contract request by its request ID, and let `cancelContractRequest` take `{ requestId }` instead of a target profile ID. `getContractSentRequests` rows gain `target` and may omit `profile`.

    Prepare for requests addressed to an email: a request marked `addressedByEmail` shows only the email to other parties until it is accepted, in `getContractRequest`, `getContractSentRequests`, `getRequestStatusForProfile` and the decision notifications. Request status gains `expired`.

- [#2071](https://github.com/learningeconomy/LearnCard/pull/2071) [`54bc8e4085ac93118838fbb8070565ebb62171cc`](https://github.com/learningeconomy/LearnCard/commit/54bc8e4085ac93118838fbb8070565ebb62171cc) Thanks [@goblincore](https://github.com/goblincore)! - Expose Integration webhooks and the change feed to clients. The network plugin gains `setIntegrationWebhook` (returns the signing secret once, when it creates the first one), `getIntegrationWebhook` (URL, state, delivery health, secret version), `rotateIntegrationWebhookSecret`, `sendIntegrationTestEvent` (`{ delivered, httpStatus, latencyMs, error }`), `getIntegrationEvents` and `getContractConnections`. The CLI lists them for `learncard call` (the secret-returning `setIntegrationWebhook` and `rotateIntegrationWebhookSecret` calls need `--show-secret`) and adds an `integration-webhooks` capability. The developer portal gets a Webhooks tab for integrations that use contracts: webhook URL (the first save shows the signing secret once), feed-only toggle, secret rotation, delivery health (state, last success and failure with its reason, waiting and retrying events, secret version), and a test event with HTTP status and latency. The server webhooks guide no longer shows an HMAC signature check for profile notification webhooks, which are verified with their `Authorization` bearer token.

### Patch Changes

- [#2095](https://github.com/learningeconomy/LearnCard/pull/2095) [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317) Thanks [@goblincore](https://github.com/goblincore)! - `sendContractRequest` accepts `targetEmail` as an alternative to `targetProfileId`. An email-addressed request is stored as an invite, always answers `{ requestId, status: 'pending' }`, and becomes an ordinary request when a profile verifies that email. The sender sees only the email, never the profile or DID, until the request is accepted.

    Add the `contract-request-invite` email template, sent when the address has no account (at most 3 per contract and address per day). Invites expire after 30 days through the daily maintenance job; `getContractRequest`, `getContractSentRequests` and `cancelContractRequest` cover invites that are not attached to a profile yet.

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

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`cad95b60227e1b99ffaaad07406ccc0366b08555`](https://github.com/learningeconomy/LearnCard/commit/cad95b60227e1b99ffaaad07406ccc0366b08555), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586)]:
    - @learncard/network-brain-client@2.8.0
    - @learncard/core@10.0.0
    - @learncard/helpers@1.8.3

## 4.1.1

### Patch Changes

- [#2047](https://github.com/learningeconomy/LearnCard/pull/2047) [`3901b6263e8aafcc7aab5bdf179625a45e4a2ebc`](https://github.com/learningeconomy/LearnCard/commit/3901b6263e8aafcc7aab5bdf179625a45e4a2ebc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix(network-plugin): load the trusted Boost registry lazily, once, with a 5 s timeout so it never blocks LearnCard init

- Updated dependencies []:
    - @learncard/core@9.4.46
    - @learncard/helpers@1.8.2
    - @learncard/network-brain-client@2.7.2

## 4.1.0

### Minor Changes

- [#2004](https://github.com/learningeconomy/LearnCard/pull/2004) [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c) Thanks [@rhen92](https://github.com/rhen92)! - Track the outcome of account-level guardian approval emails (LC-2289). Adds `getGuardianApprovalStatus` (sending / accepted / failed / unknown, plus resend availability) and an additive `status: 'accepted'` field on the `sendGuardianApprovalEmail` response. `sendGuardianApprovalEmail` is now serialized and rate-limited: it returns `CONFLICT` while a send is in flight and `TOO_MANY_REQUESTS` during the resend cooldown or once the hourly attempt limit is reached, and it returns `BAD_REQUEST` for profiles that are not awaiting guardian approval. Each new approval email invalidates links from earlier sends, so `approveGuardianRequest` rejects superseded tokens with `BAD_REQUEST`. The app validates the guardian address format during onboarding and in the resend modal, says so on the onboarding completion screen when the email could not be sent, and shows the pending-approval banner in the dashboard recovery-banner slot (taking priority over it) with the real email status plus resend and email correction through the existing consent modal. The banner clears itself once the guardian approves.

### Patch Changes

- [#1983](https://github.com/learningeconomy/LearnCard/pull/1983) [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2288] Recover credential claims in place without false expiration errors or duplicate issuance, preserving confirmed save and refresh progress.

    Expose claim reconciliation in CLI method and capability discovery, and require `call --write` because reconciliation can finish acceptance and usage accounting.

- [#2004](https://github.com/learningeconomy/LearnCard/pull/2004) [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2289] Show accurate guardian approval email status and support resend during onboarding

- Updated dependencies []:
    - @learncard/core@9.4.45
    - @learncard/helpers@1.8.1
    - @learncard/network-brain-client@2.7.1

## 4.0.0

### Major Changes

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

### Minor Changes

- [#1904](https://github.com/learningeconomy/LearnCard/pull/1904) [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d) Thanks [@gerardopar](https://github.com/gerardopar)! - Add branded campaign broadcast emails, duplicate-safe reservations, signed public unsubscribe, and private announcement email/push preferences.

- [#1839](https://github.com/learningeconomy/LearnCard/pull/1839) [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a) Thanks [@gerardopar](https://github.com/gerardopar)! - Add campaign test-to-me and paced audience notification dispatch, ANNOUNCEMENT metadata, delivery acknowledgement bookkeeping, and retry-safe inbox deduplication.

    Deploy lca-api's enum and campaign deduplication support before enabling brain-service dispatch. Push retains the existing best-effort delivery behavior.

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

- [#1959](https://github.com/learningeconomy/LearnCard/pull/1959) [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529) Thanks [@Custard7](https://github.com/Custard7)! - Use server-bound public status coordinates for managed credential sends, preserving status descriptors across credential versions. Add the managed status repair contract.

    Support external HTTPS Bitstring Status Lists for managed issuance, publication and repair without reserving external indexes. Preserve template-provided status descriptors and report statusManagement separately from the signed refresh receipt. Managed lifecycle actions on external entries fail with a provider-specific precondition error rather than reporting a network-only revocation or suspension.

    Gate preparation-time status binding on client capability so existing clients can continue allocating status coordinates before signing. Preserve the selected mode across idempotent retries.

- [#1960](https://github.com/learningeconomy/LearnCard/pull/1960) [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2) Thanks [@Custard7](https://github.com/Custard7)! - Keep managed and signed-only send anchors limited to explicit public display metadata, disable request-input telemetry on credential routes, and remove signing-key debug output. Add bounded public update summaries and enumerated update reasons. Managed send request fingerprints now use a versioned server HMAC over public metadata only. The inline template's name is never copied to the anchor, but its category is copied when `display.category` is omitted, since consent-flow write authorization is keyed on a Boost's category and treats an absent one as unrestricted.

- [#1898](https://github.com/learningeconomy/LearnCard/pull/1898) [`aed781bbc87a08aeec2d30fa812485b9ab32cb99`](https://github.com/learningeconomy/LearnCard/commit/aed781bbc87a08aeec2d30fa812485b9ab32cb99) Thanks [@gerardopar](https://github.com/gerardopar)! - Validate campaign feed responses before returning messages to app renderers, skipping malformed entries without suppressing valid campaigns.

- Updated dependencies [[`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/network-brain-client@2.7.0
    - @learncard/helpers@1.8.0
    - @learncard/core@9.4.44

## 3.2.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.43
    - @learncard/helpers@1.7.3
    - @learncard/network-brain-client@2.6.3

## 3.2.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.42
    - @learncard/helpers@1.7.2
    - @learncard/network-brain-client@2.6.2

## 3.2.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.6.1

## 3.2.0

### Minor Changes

- [#1785](https://github.com/learningeconomy/LearnCard/pull/1785) [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104) Thanks [@gerardopar](https://github.com/gerardopar)! - Add campaign definitions, admin-managed metadata audiences, age-aware self-enrollment and shared engagement state. Expose typed campaign APIs and network plugin methods without enabling notification delivery or app rendering.

    Campaign audiences always exclude profiles with missing, empty, or malformed birthdays. Self-enrollment requires a known adult birthday.

    Require live or paused campaigns to be archived before deletion. Rejected campaign events leave profile properties unchanged, and audience metadata filters are limited to 20 keys.

- [#1777](https://github.com/learningeconomy/LearnCard/pull/1777) [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2245] Add issuer LinkedIn organization IDs, stable certification IDs, and opt-in localized social previews. Keep each preview bound to one encrypted presentation so a new share does not replace an earlier card; refresh metadata in place and recreate deleted references. Audit publisher and creation/update times, support owner/profile cleanup, preserve decryptable card URLs, and isolate private updates to their exact share record.

    Extract stable UUIDs from recognized LearnCard credential addresses to fit LinkedIn's certification ID field, retain other complete IDs only within the 80-character limit, and preserve family record identity independently of loaded pages. Use only eligible credential/achievement artwork for public previews, never recipient-photo fallbacks. Enable posting only after explicit preview publication succeeds and associate the disabled action with its consent explanation. Keep unresolved issuer placeholders out of LinkedIn organization names.

    Keep the share-preview request type in a type-only network-plugin import so consumers using `verbatimModuleSyntax` can typecheck.

### Patch Changes

- [#1633](https://github.com/learningeconomy/LearnCard/pull/1633) [`867e5ff3e8e755ce56206b9c062b8d30156f89c1`](https://github.com/learningeconomy/LearnCard/commit/867e5ff3e8e755ce56206b9c062b8d30156f89c1) Thanks [@goblincore](https://github.com/goblincore)! - Deduplicate concurrent lookups of the same profile within a network client, while keeping subsequent reads fresh and allowing failed lookups to retry.

- [#1785](https://github.com/learningeconomy/LearnCard/pull/1785) [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104) Thanks [@gerardopar](https://github.com/gerardopar)! - feat(campaigns): add audience management and shared engagement state [LC-2265]

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762), [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/network-brain-client@2.6.0
    - @learncard/helpers@1.7.1
    - @learncard/core@9.4.41

## 3.1.4

### Patch Changes

- [#1720](https://github.com/learningeconomy/LearnCard/pull/1720) [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c) Thanks [@goblincore](https://github.com/goblincore)! - Import spreadsheets from the Issue import modal and choose column mappings for independent grades, numeric credits, standard Evidence, awarded dates, and description text. Preserve source cells across type changes, zero credits across editor round trips, and the original awarded date independently of issuance time. Use shared field materialization in previews, queued issuance, and local profile signing without modifying signed credentials.

    The network plugin and brain-service now coerce declared OBv3/CLR credit fields to finite numbers and normalize awarded dates to UTC before signing. Blank credit and optional award-date fields are omitted; malformed nonblank fields are rejected (BAD_REQUEST in brain-service). Calendar days use midnight UTC, while timestamps require complete seconds and an explicit timezone. Offset spelling is normalized while preserving the instant; signed credentials are left unchanged.

    Bound XLSX archive expansion and member counts before spreadsheet parsing, isolate workbook parsing in a browser worker with a deadline, and stop CSV parsing at its row/column/cell budgets. Retry cold concurrent API/worker schema creation through Neo4j managed write transactions.

- Updated dependencies [[`d40cb07be34fbd7fcb078eadd84b0c0df97a937a`](https://github.com/learningeconomy/LearnCard/commit/d40cb07be34fbd7fcb078eadd84b0c0df97a937a), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/network-brain-client@2.5.63
    - @learncard/helpers@1.7.0
    - @learncard/core@9.4.40

## 3.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.62

## 3.1.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.39
    - @learncard/helpers@1.6.3
    - @learncard/network-brain-client@2.5.61

## 3.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.60

## 3.1.0

### Minor Changes

- [#1632](https://github.com/learningeconomy/LearnCard/pull/1632) [`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad) Thanks [@goblincore](https://github.com/goblincore)! - Add explicit consent contract data recipients and audience version acknowledgements. Enforce current consent status, expiry, category sharing, and recipient membership on consented data reads. Recipient additions freeze after first consent; removals immediately revoke API access and invalidate stale consent/update/sync acknowledgements.

    Update existing app consent paths to review the current data audience, encrypt for all recipients, and cache copies by the full audience. Background synchronization reloads recipients and acknowledges the current version.

- [#1634](https://github.com/learningeconomy/LearnCard/pull/1634) [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085) Thanks [@goblincore](https://github.com/goblincore)! - Add attributed generic contract requests, target-only denial, retained cancellation history, and optional referral identity on consent history and exports. Preserve legacy AI request payloads and owner-only consent behavior.

    Persist correlated notification intents with consent mutations and retry via a leased Lambda/Docker worker. Fan out to the owner and current data recipients; give a requester outside that audience only a minimal decision. Recheck audience membership and current consent permissions before delivery, including queued notifications, and expose stable event and delivery IDs for downstream deduplication.

    Keep app request hooks and legacy AI component props aligned with the shared request status type, including retained generic cancellations.

- [#1429](https://github.com/learningeconomy/LearnCard/pull/1429) [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856) Thanks [@Custard7](https://github.com/Custard7)! - Make Partner Connect apps zero-config. Apps can send credentials from inline templates (`sendCredential({ alias, template, templateData })`) and request scoped consent (`requestConsent({ read, write, reason })`) without creating boosts or contracts in LearnCard first; the network creates and versions them on first use. New `@learncard/partner-connect-core` package holds the shared template compiler, validator, and manifest helpers.

    Mock mode now captures an app manifest and offers a one-click publish link (`getCapturedManifest()`, `getPublishUrl()`), and `mock: 'auto'` also activates inside AI app-builder editor previews (Lovable, Bolt, v0, Replit) while never mocking on published app addresses. Adds template validation and preview, template issuance status and recipient queries, and a typed `PartnerConnectError`.

    LearnCard gains a publish-from-link page with live preview and a consent designer, a simple app dashboard with manifest version diffs and one-step "Apply & Ship", and network routes plus plugin methods to submit, compare, and apply manifest versions. The publish page asks for the real address when an app was captured on a local or app-builder preview address.

    App captures are additive: submitting a manifest merges it into the latest version (`mergeCapturedManifests`), so features a run didn't exercise are kept rather than reported as removed.

    Practice mode gets a redesigned look: frosted-glass notices with clear icons and plain-language copy (at most three on screen, one on phones), and a "Practice mode" panel that lists the LearnCard features your app uses in plain words with a one-tap Publish button. Both follow the system light/dark setting and respect reduced motion.

    Practice mode now remembers a separate identity for each app, so apps sharing a local address publish separately. Start over from the panel or with `resetPracticeMode()` to clear just that app's practice history. App icons are picked more accurately and can travel with the publish link as a small image, with a size limit to keep links manageable.

    Calling `requestConsent()` without saying what you need now shows an amber "Choose what to ask for" notice in practice mode, and the panel marks it "Not set up yet", instead of pretending it will work when published. The publish page opens the consent setup pre-filled from what your app uses, reloads the preview once it's enabled, and checks with you before submitting without it.

- [#1429](https://github.com/learningeconomy/LearnCard/pull/1429) [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856) Thanks [@Custard7](https://github.com/Custard7)! - Changes to a live App Store app now go through review. Listing edits and newly applied capabilities on a `LISTED` app are held as a pending update (`pending_update` on owner and admin listing responses) and only take effect once an admin approves them. New routes and plugin methods: `submitAppStoreListingUpdate`, `withdrawAppStoreListingUpdate`, `discardAppStoreListingUpdate`, and `adminReviewListingUpdate`; `adminGetAllListings` accepts `pendingUpdatesOnly`. `applyManifestVersion` returns `applied: false, pendingReview: true` for live apps.

    The publish page and listing editor now show apps that are in review or live with their saved details, let developers withdraw a submission to make changes, and submit updates to live apps. The admin dashboard has an Updates view for reviewing them.

- [#1651](https://github.com/learningeconomy/LearnCard/pull/1651) [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948) Thanks [@goblincore](https://github.com/goblincore)! - Publish Resume Builder PDFs through version-bound encrypted managed attachments. Add owner chunk staging/cleanup and guarded recipient retrieval, preserve atomic share lifecycle and passcode protection, and keep original selected credential contexts and proofs intact inside LER-RS records.

    LER-RS `verifications` now uses JSON-LD `@json` so embedded original credentials retain their contexts and proofs. This changes canonicalization for newly issued LER-RS credentials; it does not rewrite or re-sign embedded source credentials.

- [#1637](https://github.com/learningeconomy/LearnCard/pull/1637) [`ec321885908bab179acac7fec910bf61c42deb5f`](https://github.com/learningeconomy/LearnCard/commit/ec321885908bab179acac7fec910bf61c42deb5f) Thanks [@goblincore](https://github.com/goblincore)! - Add gated referral invitations with attributed cards, audience and permission review, confirmed decline, and pending invitation recovery after alert dismissal. Require both tenant configuration and the enableContractRequests rollout flag; preserve existing AI and owner-only consent flows. Localize the experience in English, Spanish, French, and Arabic.

    Show receiving organizations in consent and connected-app details and recheck current referral state before consent submission. Include a signed HTTP outcome acceptance lab and integration walkthrough.

    Keep the receiving organizations visible in detailed privacy settings and connected-app access editing, while preserving the existing owner-only layout.

    Bind referral acceptance to the reviewed request ID under the contract lock, reject expired contracts on consent/re-consent, and keep invitation conflicts in the review screen. Stop polling terminal invitations, localize permission summaries, retry failed dismissals, and support host-reachable webhook capture from Docker.

    Document the complete referral, auto-boost, outcome, claim, synchronization and webhook lifecycle. Add tested integrator snippets for recipient contracts, signing authority setup, scoped runtime tokens and polling recovery, including the client activity required for live sharing.

    Refine referral cards and review panels with compact typography, grouped audience and permission details, accessible actions, and lighter privacy settings. Keep invitation and consent behavior unchanged.

### Patch Changes

- [#1647](https://github.com/learningeconomy/LearnCard/pull/1647) [`544d50fddf3fd93a37e4f87fd741038168f94e17`](https://github.com/learningeconomy/LearnCard/commit/544d50fddf3fd93a37e4f87fd741038168f94e17) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2201] Encrypt known-recipient server-side credential issuance and decrypt finalized inbox deliveries in the SDK. Raw inbox finalization now returns JWEs instead of plaintext VCs; deploy the updated SDK with the backend.

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948)]:
    - @learncard/network-brain-client@2.5.59
    - @learncard/core@9.4.38
    - @learncard/helpers@1.6.2

## Unreleased

### Patch Changes

- LC-2201: Decrypt encrypted inbox finalization deliveries locally before exposing
  credentials to callers. The public `finalizeInboxCredentials()` result remains VCs;
  failed decryptions count as errors and remain recoverable through inbox recovery.
- LC-2201: Decryption and validation failures during inbox finalization and recovery
  now log the affected delivery ID and rejection reason without logging credential
  contents. Failure counts and successful sibling deliveries are unchanged.

## 3.0.1

### Patch Changes

- [#1607](https://github.com/learningeconomy/LearnCard/pull/1607) [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993) Thanks [@goblincore](https://github.com/goblincore)! - Make `acceptPresentation` idempotent so retries of a saved collection do not create duplicate relationships. New or replacement share-link passcodes require at least eight characters; existing shorter passcodes remain valid for recipients. Public share resolution can now return `try_later` when passcode verification is unavailable or throttled.

- Updated dependencies [[`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb)]:
    - @learncard/helpers@1.6.1
    - @learncard/core@9.4.37
    - @learncard/network-brain-client@2.5.58

## 3.0.0

### Major Changes

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Managed refreshable sends through the standard send paths (LC-2198). `send({ type: 'boost', refresh: true })` now issues refreshable credentials for profile/DID recipients: with local signing the SDK asks the server to run every managed-send guard, create or reuse the boost and allocate the managed refresh service in one step, injects the service (with its inline JSON-LD context) before signing, and hands the signed credential to the server's unified send so activity/contract behavior and the canonical receipt are preserved; without local signing the request is served by the signing-authority path. Email/phone recipients now use Universal Inbox deferred issuance: allocate a stable refresh service at issue, queue unsigned updates in encrypted inbox escrow, and bind/sign the latest content at verified claim. The deferred receipt is returned at `inbox.refresh`; direct `inbox/issue` returns it at `refresh`.

    `sendBoost` with literal `{ enableRefresh: true }` now returns `{ credentialUri, refresh }` instead of a plain URI string, where `refresh` is the metadata-only issuance receipt (refreshId, refreshService, credentialId, issuerDid, holderDid, credentialStatus) needed to publish future versions via `publishCredentialRefresh`. Legacy callers — boolean options, omitted options, or object options without `enableRefresh` — still receive the credential URI string; a dynamically typed `enableRefresh` degrades the result to `string | { credentialUri, refresh }`. Delivered managed credentials remain holder-encrypted even when `encrypt: false`. Pending Inbox content uses the existing service-readable encrypted escrow until claim, when it is wiped.

    `@learncard/types` adds the `ManagedCredentialRefreshReceipt` validator plus optional `refresh` on the unified send input/response validators; `@learncard/helpers` adds the shared managed context preparation helpers (`prepareManagedRefreshContext`, `injectManagedRefreshService`) now also used by SDK `issueCredential` signing.

    Refreshable `send` accepts an optional `idempotencyKey` so a whole call can be retried without duplicating the boost, refresh allocation or delivery.

    Completed-send comparisons canonicalize nested result keys so equivalent receipts remain idempotent regardless of property insertion order. Keyed sends reuse the recipient validation already performed in the request.

    Keyed pre-signed retries now recover the original result when delivery bound successfully but its intent result was not recorded, matching preparation and signing-authority retries. Pending receipt fallbacks use the holder's network profile DID consistently.

    Signing a credential with a managed refresh service now rejects conflicting inline JSON-LD term definitions (including `authorization`) instead of producing a credential whose refresh terms are not correctly signed. Credentials without a managed service are unaffected.

    Managed send and refresh publication recover from a stale local issuer DID document after signing-authority registration: if proof verification fails, the server refreshes the authenticated issuer's document and verifies once more without relaxing signature checks.

    Universal Inbox accepts `refresh: true` and an issuance `idempotencyKey`; both claim paths bind the latest revision atomically. Publication keys survive claim, and issuer `getInboxCredential` exposes the metadata-only receipt with its bound holder DID.

### Minor Changes

- [#1598](https://github.com/learningeconomy/LearnCard/pull/1598) [`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45) Thanks [@Custard7](https://github.com/Custard7)! - Act as a managed profile. A request may carry `X-LearnCard-Act-As: <profileId>`; the network swaps the acting profile when the authenticated profile manages the target, keeps the token's scope unchanged, and records `onBehalfOf` on the resulting activity. API tokens must opt in via a new `actAs` field on the auth grant (`'*'` or a list of profile IDs; absent = no delegation).

    - `@learncard/types`: `ACT_AS_HEADER`, `AuthGrant.actAs`.
    - `@learncard/network-plugin` / `@learncard/init`: `actAs` option on `initLearnCard` and the network plugin; `learnCard.invoke.actAs(profileId)` returns a scoped instance.
    - `@learncard/cli`: `serviceAccounts[].actAs` in the org spec is set on the grant at creation; like scope and expiry, it is compared on re-apply and any drift errors with a revoke hint (dry-run reports `drifted`). `actAs` lists are compared as sets, so reordering profile IDs is not drift. With a `learncard-hosted` signer, `org apply` also registers a hosted signing authority on each managed profile so tokens acting as it can sign. Shown by `doctor` and `whoami`; new `examples/delegated-service-account.network.yaml`.

- [#1591](https://github.com/learningeconomy/LearnCard/pull/1591) [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f) Thanks [@gerardopar](https://github.com/gerardopar)! - Add Universal Inbox batch issuance through `sendCredentialsViaInbox`, tRPC
  `inbox.issueBatch`, and `POST /inbox/issue-batch`, with public batch input and result
  validators/types, shared configuration defaults, ordered per-item outcomes, and
  24-hour issuer-scoped idempotency keys. Later duplicate keys in one batch conflict
  deterministically. Completed issuances include reconciliation IDs if replay storage
  cannot be confirmed; side-effect-free preflight failures release their keys.

    Enforce a 4 MiB JSON payload budget and atomic batch quota admission without
    charging rejected batches. Batch submission returns HTTP 202 with a durable
    receipt. Poll `GET /inbox/batches/{batchId}` or
    `getInboxCredentialBatch` for ordered progress and outcomes. Batch-level request IDs
    make submission retries safe. Jobs, quota admission, dispatch records, and encrypted
    results are stored in Neo4j; a dedicated SQS queue processes items independently of
    notifications. Submission retries report the current batch state. Transient preparation
    and signing failures retry before delivery. Terminal batches release their original
    payload and remain available for 30 days, including uncertain outcomes; unresolved
    client-keyed replay reservations stay blocked for reconciliation after job expiry.
    Orphaned internal reservations for unkeyed items are collected after job pruning.
    Container-backed tests exercise Neo4j, Redis, and an SQS emulator, including worker
    recovery, duplicate delivery, polling authorization, and submission replay.

    The existing single-issue route now accepts `configuration.guardianEmail`, exposing
    guardian approval to single-issue clients. Both routes reject guardian self-approval
    case-insensitively. Rate-limit errors use `TOO_MANY_REQUESTS` (HTTP 429); remove stale
    TypeScript casts to `BAD_REQUEST` from existing callers. Those casts did not change
    the runtime status code.

### Patch Changes

- Updated dependencies [[`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e)]:
    - @learncard/helpers@1.6.0
    - @learncard/core@9.4.36
    - @learncard/network-brain-client@2.5.57

## 2.14.1

### Patch Changes

- [#1566](https://github.com/learningeconomy/LearnCard/pull/1566) [`e46c302eaed8b98686d21e2f3b5d11b189567304`](https://github.com/learningeconomy/LearnCard/commit/e46c302eaed8b98686d21e2f3b5d11b189567304) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2155] - Eliminate CertifiedBoostCredential wrapper

    Direct credentials use their signed Boost network URI for the trusted-network check.
    Plaintext sends reject mismatched Boost IDs. Encrypted signing-authority issuance
    includes all subjects and, for delegated consent AutoBoosts, the contract owner.

    Compatibility limitation: pre-signed `signedCredential` payloads (both plaintext and
    client-encrypted) are stored unchanged, without a server-generated wrapper or status
    entries. This includes plaintext credentials from older SDKs or third-party issuers
    that omit `credentialStatus`. Without embedded status entries or server-retained status
    coordinates, network revocation changes the recipient relationship only and is not
    reflected by a holder's `verifyCredential` call. Such integrations must publish their
    own signed status-list updates or use server-managed signing-authority issuance with
    a VC v2 template. Storage now warns for both plaintext and encrypted credentials when
    status metadata is missing or empty, including VC v1 issuance results.

- [#1566](https://github.com/learningeconomy/LearnCard/pull/1566) [`e46c302eaed8b98686d21e2f3b5d11b189567304`](https://github.com/learningeconomy/LearnCard/commit/e46c302eaed8b98686d21e2f3b5d11b189567304) Thanks [@gerardopar](https://github.com/gerardopar)! - Encrypt signing-authority credentials using a single snapshot of each recipient's
  X25519 keys. Keep DAG-JWE compatibility while eliminating repeated DID resolution
  and post-encryption key-ID matching.

    Carry status entries explicitly in serializable internal issuance results so copied
    or cached credentials retain revocation metadata. Reject missing internal metadata,
    and return false when persisted status JSON is malformed or fails validation.

    Report an explicit Boost-authenticity warning when credential verification fails.

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.56
    - @learncard/core@9.4.35
    - @learncard/helpers@1.5.1

## 2.14.0

### Minor Changes

- [#1533](https://github.com/learningeconomy/LearnCard/pull/1533) [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce) Thanks [@goblincore](https://github.com/goblincore)! - Managed credential refresh (LC-2117, LC-2135, LC-2136)

    - Holder refresh through the W3C `refreshService` extension point: standard `1EdTechCredentialRefresh` signed JSON responses and a separate `LearnCardCredentialRefresh2026` encrypted, DID-authenticated managed protocol. Includes SSRF guards, proof/issuer/subject/ID/freshness validation, and typed failures. Compact VC-JWT support is deferred to LC-2195; full 1EdTech protocol conformance is not claimed. Previously issued managed QA credentials must be reissued with the new signed service type.
    - Managed issuer refresh service in brain-service: allocate-before-signing, issuer-signed and signing-authority publication, immutable holder-encrypted (JWE-only) version chain, holder-authenticated `/refresh/:refreshId` endpoint with ETag/304, history, and revocation gating.
    - In-place holder wallet replacement with encrypted previous-version history, foreground-only staleness scanning (24h default, configurable), and per-record concurrency safety.
    - Privacy-safe `CREDENTIAL_REFRESHED` notifications with materiality detection, issuer overrides, and one collapsed record per configurable delivery window.
    - App surfaces: refresh listener, Updated indicator, notification card, and previous-versions history UI; provisional-to-final CLR demo in the credential viewer.

### Patch Changes

- Updated dependencies [[`693be4fef7b2850ab0f79b5161f78557d9026012`](https://github.com/learningeconomy/LearnCard/commit/693be4fef7b2850ab0f79b5161f78557d9026012), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce)]:
    - @learncard/network-brain-client@2.5.55
    - @learncard/helpers@1.5.0
    - @learncard/core@9.4.34

## 2.13.17

### Patch Changes

- [#1534](https://github.com/learningeconomy/LearnCard/pull/1534) [`50f8d26c271d1a16240c5024402d0ea75c475a3d`](https://github.com/learningeconomy/LearnCard/commit/50f8d26c271d1a16240c5024402d0ea75c475a3d) Thanks [@goblincore](https://github.com/goblincore)! - fix: [LC-2137] Surface the original request error when auth refresh fails instead of hanging; allow `deleteProfile` with API tokens that lack `profiles:read`; retry did:web signing on `Key mismatch` after refreshing the DID document.

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

- Updated dependencies [[`50f8d26c271d1a16240c5024402d0ea75c475a3d`](https://github.com/learningeconomy/LearnCard/commit/50f8d26c271d1a16240c5024402d0ea75c475a3d), [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf)]:
    - @learncard/network-brain-client@2.5.54
    - @learncard/helpers@1.4.1
    - @learncard/core@9.4.33

## 2.13.16

### Patch Changes

- Updated dependencies [[`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd)]:
    - @learncard/helpers@1.4.0
    - @learncard/core@9.4.32
    - @learncard/network-brain-client@2.5.53

## 2.13.15

### Patch Changes

- [#1491](https://github.com/learningeconomy/LearnCard/pull/1491) [`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e) Thanks [@goblincore](https://github.com/goblincore)! - Prompt credential claimers and senders to create an explicit LearnCard connection, with durable and idempotent actionable notification delivery.

- Updated dependencies []:
    - @learncard/core@9.4.31
    - @learncard/helpers@1.3.13
    - @learncard/network-brain-client@2.5.52

## 2.13.14

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.51

## 2.13.13

### Patch Changes

- Updated dependencies [[`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/helpers@1.3.12
    - @learncard/network-brain-client@2.5.50
    - @learncard/core@9.4.30

## 2.13.12

### Patch Changes

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4)]:
    - @learncard/helpers@1.3.11
    - @learncard/network-brain-client@2.5.49
    - @learncard/core@9.4.29

## 2.13.11

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.48
    - @learncard/core@9.4.28
    - @learncard/helpers@1.3.10

## 2.13.10

### Patch Changes

- Updated dependencies [[`147d2a5fda49ba33f20077400ac3aae633bddb05`](https://github.com/learningeconomy/LearnCard/commit/147d2a5fda49ba33f20077400ac3aae633bddb05)]:
    - @learncard/network-brain-client@2.5.47

## 2.13.9

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.46

## 2.13.8

### Patch Changes

- [#1367](https://github.com/learningeconomy/LearnCard/pull/1367) [`f1e7b459a4650cf2fb9236369950efcaea935c3f`](https://github.com/learningeconomy/LearnCard/commit/f1e7b459a4650cf2fb9236369950efcaea935c3f) Thanks [@smurflo2](https://github.com/smurflo2)! - Revive Scouts, fix various bugs

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.45
    - @learncard/core@9.4.27
    - @learncard/helpers@1.3.9

## 2.13.7

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/helpers@1.3.8
    - @learncard/network-brain-client@2.5.44

## 2.13.6

### Patch Changes

- [#1303](https://github.com/learningeconomy/LearnCard/pull/1303) [`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Switch workspace development to Bun source-mode resolution while preserving package build outputs for npm publishing.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/core@9.4.25
    - @learncard/helpers@1.3.7
    - @learncard/network-brain-client@2.5.43

## 2.13.5

### Patch Changes

- Updated dependencies [[`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/helpers@1.3.6
    - @learncard/network-brain-client@2.5.42
    - @learncard/core@9.4.24

## 2.13.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.23
    - @learncard/helpers@1.3.5
    - @learncard/network-brain-client@2.5.41

## 2.13.3

### Patch Changes

- [#1302](https://github.com/learningeconomy/LearnCard/pull/1302) [`ed44808fad96e9cba5c019fffa3780aba35f4095`](https://github.com/learningeconomy/LearnCard/commit/ed44808fad96e9cba5c019fffa3780aba35f4095) Thanks [@smurflo2](https://github.com/smurflo2)! - Privacy & Data onboarding step

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.40

## 2.13.2

### Patch Changes

- [#1258](https://github.com/learningeconomy/LearnCard/pull/1258) [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083) Thanks [@Custard7](https://github.com/Custard7)! - Project format-tagged credential envelopes back to W3C-shaped results at the network storage read boundary.

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929)]:
    - @learncard/helpers@1.3.4
    - @learncard/core@9.4.22
    - @learncard/network-brain-client@2.5.39

## 2.13.1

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
    - @learncard/helpers@1.3.3
    - @learncard/core@9.4.21
    - @learncard/network-brain-client@2.5.38

## 2.13.0

### Minor Changes

- [#1269](https://github.com/learningeconomy/LearnCard/pull/1269) [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - feat: [LC-1798] Holder continuity export, restore, and metadata

    Adds a new `@learncard/holder-continuity` package for creating encrypted holder continuity bundles, reading them back, importing credentials into a fresh wallet, and restoring the original wallet directly from the exported private-key seed.

    Updates `@learncard/cli` to consume the new package and expose REPL helpers for export, import, and restore.

    Adds holder export metadata types, an authenticated brain-service route, and a network plugin method for exporting consent records and transaction history without exposing credential payloads or key material from the service.

    Adds bounded status-list fetching, optional verify-before-import support, bundle size guards, and capped holder metadata pagination.

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278)]:
    - @learncard/helpers@1.3.2
    - @learncard/core@9.4.20
    - @learncard/network-brain-client@2.5.37

## 2.12.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.36

## 2.12.1

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.19
    - @learncard/helpers@1.3.1
    - @learncard/network-brain-client@2.5.35

## 2.12.0

### Minor Changes

- [#1223](https://github.com/learningeconomy/LearnCard/pull/1223) [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add end-to-end W3C Bitstring Status List support for LearnCard Network credentials.

    Issued VC 2.0 credentials now receive issuer-scoped Bitstring Status List entries, with support for revocation and suspension purposes, automatic list rollover, stable public status list credential URLs, and re-signed status list credentials when statuses change.

    The network plugin exposes status-list allocation plus suspend and unsuspend operations, shared types and helpers are exported for status list entries and bit operations, and VC verification now relies on DIDKit's native array-form credential status support.

    Prettified credential verification output now renders user-facing status messages such as `Status: Active`, `Status: Not Revoked`, `Status: Revoked`, and `Status: Suspended` instead of showing only the raw `status` check name.

### Patch Changes

- [#1225](https://github.com/learningeconomy/LearnCard/pull/1225) [`773bbd425d2e87796d5d713450397723e3c21c71`](https://github.com/learningeconomy/LearnCard/commit/773bbd425d2e87796d5d713450397723e3c21c71) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1644] Optimize sendCredential performance: backend + frontend + telemetry

- [#1217](https://github.com/learningeconomy/LearnCard/pull/1217) [`5d402748c33bbe4f23aa38f45953d03274f38b65`](https://github.com/learningeconomy/LearnCard/commit/5d402748c33bbe4f23aa38f45953d03274f38b65) Thanks [@smurflo2](https://github.com/smurflo2)! - Automatically refresh AI Insights credential when adding or deleting credential

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7)]:
    - @learncard/helpers@1.3.0
    - @learncard/network-brain-client@2.5.34
    - @learncard/core@9.4.18

## 2.11.5

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.33

## 2.11.4

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.17
    - @learncard/helpers@1.2.17
    - @learncard/network-brain-client@2.5.32

## 2.11.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.31

## 2.11.2

### Patch Changes

- [#1184](https://github.com/learningeconomy/LearnCard/pull/1184) [`d34e3d32d844d99128071fe63d23585806349c35`](https://github.com/learningeconomy/LearnCard/commit/d34e3d32d844d99128071fe63d23585806349c35) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1746] - Per-Recipient Dynamic Evidence for Boost Credentials

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.30

## 2.11.1

### Patch Changes

- [#1161](https://github.com/learningeconomy/LearnCard/pull/1161) [`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `sendAiSessionCredential` to Partner Connect SDK for recording AI tutoring sessions.

    This enables App Store embedded apps to send AI Session credentials that are automatically organized under AI Topics. The feature includes:

    - **Partner Connect SDK**: New `sendAiSessionCredential()` method with structured summary data support
    - **Backend Support**: App event handler for `send-ai-session-credential` with listing-owned boost creation
    - **AI Topic Hierarchy**: Sessions are automatically organized under a parent AI Topic per app
    - **Client-Side Storage**: Credentials are immediately stored in the user's LearnCloud wallet
    - **Example App**: Updated with working AI Session creation flow

    Apps can now record structured learning sessions with key takeaways, skills demonstrated, learning outcomes, and recommended next steps that appear in the user's AI Topics page.

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.29
    - @learncard/core@9.4.16
    - @learncard/helpers@1.2.16

## 2.11.0

### Minor Changes

- [#1094](https://github.com/learningeconomy/LearnCard/pull/1094) [`c94799c5364d48188683ba18c8591b7eaf587384`](https://github.com/learningeconomy/LearnCard/commit/c94799c5364d48188683ba18c8591b7eaf587384) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Thin Federation: Cross-instance credential exchange

    ### New Features

    **External URI Resolution**

    - URI resolution now automatically detects external domains and fetches resources from remote brain-service instances
    - Storage resolve endpoint handles both local and external URI resolution transparently
    - Boost URIs from external domains are now correctly preserved when fetched

    **Federated Inbox API**

    - New `POST /api/inbox/receive` endpoint accepts credentials from trusted external brain-services
    - DID Auth JWT authentication for service-to-service communication
    - Creates federated inbox credential records with issuer tracking
    - Sends notifications to recipients when credentials are received

    **Trust Registry**

    - Environment-based service whitelist via `TRUSTED_BRAIN_SERVICES`
    - `isServiceTrusted()` checks if a service is trusted by extracting server DID from user DID
    - `getTrustedServices()` returns list of trusted brain-services

    **Seamless SDK Integration**

    - `sendCredential()` now automatically detects external DIDs and federates
    - No separate method needed - existing API works for both local and cross-instance sends
    - DID resolution finds inbox service endpoints from DID Documents

    **DID Document Updates**

    - Added `UniversalInboxService` endpoint to DID documents
    - Added `LearnCardBrainService` endpoint for service discovery
    - Services can now discover each other via DID resolution

    ### Bug Fixes
    - Fixed `getBoost()` to preserve original URI domain when returning boosts from external services
    - Fixed trust check to properly extract server DID from user DID for comparison
    - Fixed external URI resolution to use correct domain comparison

    ### Testing
    - Added comprehensive federation E2E tests in `tests/federation-e2e/`
    - Tests cover: trust registry, DID resolution, federated inbox, external URI resolution
    - Docker Compose setup for multi-instance testing

### Patch Changes

- [#1151](https://github.com/learningeconomy/LearnCard/pull/1151) [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc) Thanks [@goblincore](https://github.com/goblincore)! - [Feat] [LC-1729][LC-1730][LC-1731] Guardian-Gated Credential Issuance

- [#1149](https://github.com/learningeconomy/LearnCard/pull/1149) [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `requestLearnerContext` support across Partner Connect, the LearnCard host, and the network stack so embedded App Store apps can request learner context for AI flows.

    This also allows `requestConsent()` to resolve the configured contract from the app listing's integration when a contract URI is not passed explicitly, and adds a request-learner-context demo app to exercise the full flow.

- Updated dependencies [[`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564)]:
    - @learncard/core@9.4.15
    - @learncard/helpers@1.2.15
    - @learncard/network-brain-client@2.5.28

## 2.10.15

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.27

## 2.10.14

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.14
    - @learncard/helpers@1.2.14
    - @learncard/network-brain-client@2.5.26

## 2.10.13

### Patch Changes

- [#1122](https://github.com/learningeconomy/LearnCard/pull/1122) [`8b5325da517d957ef93598511ba7dca14b31a656`](https://github.com/learningeconomy/LearnCard/commit/8b5325da517d957ef93598511ba7dca14b31a656) Thanks [@goblincore](https://github.com/goblincore)! - feat: [LC-1663] Streamline Auto-verify email

- [#1135](https://github.com/learningeconomy/LearnCard/pull/1135) [`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1602] - Gate Sensitive Profile Fields (Country, DOB, NotificationsWebhook, Email)

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.25
    - @learncard/core@9.4.13
    - @learncard/helpers@1.2.13

## 2.10.12

### Patch Changes

- [#1126](https://github.com/learningeconomy/LearnCard/pull/1126) [`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1654] - Fix Shared / Requested Insights

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.24
    - @learncard/core@9.4.12
    - @learncard/helpers@1.2.12

## 2.10.11

### Patch Changes

- [#1089](https://github.com/learningeconomy/LearnCard/pull/1089) [`2e9ca79c1e8fb375ca0cc5f3cba0afcdd40d8915`](https://github.com/learningeconomy/LearnCard/commit/2e9ca79c1e8fb375ca0cc5f3cba0afcdd40d8915) Thanks [@smurflo2](https://github.com/smurflo2)! - Add My Skills Profile (version 1) to AI Pathways

- [#1102](https://github.com/learningeconomy/LearnCard/pull/1102) [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add "Unsubmit" feature for app store listings

    Developers can now withdraw their pending app submissions by clicking "Unsubmit" on listings in PENDING_REVIEW status. The listing returns to DRAFT status and the APP_LISTING_SUBMITTED notification is automatically deleted from admin inboxes (via a new APP_LISTING_WITHDRAWN notification type that triggers notification cleanup in LCA-API).

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.23
    - @learncard/core@9.4.11
    - @learncard/helpers@1.2.11

## 2.10.10

### Patch Changes

- [#1065](https://github.com/learningeconomy/LearnCard/pull/1065) [`3935a7c28ded7270133496f30562bad54a14f200`](https://github.com/learningeconomy/LearnCard/commit/3935a7c28ded7270133496f30562bad54a14f200) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1638] In-App "Creds You've Earned" Dashboard

- [#1075](https://github.com/learningeconomy/LearnCard/pull/1075) [`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322) Thanks [@smurflo2](https://github.com/smurflo2)! - Add guardianGatedRoute so backend has access to isChildProfile and hasGuardianApproval

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322)]:
    - @learncard/network-brain-client@2.5.22
    - @learncard/helpers@1.2.10
    - @learncard/core@9.4.10

## 2.10.9

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.21

## 2.10.8

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.20

## 2.10.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.19

## 2.10.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.18

## 2.10.5

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/network-brain-client@2.5.17
    - @learncard/core@9.4.9
    - @learncard/helpers@1.2.9

## 2.10.4

### Patch Changes

- [#1031](https://github.com/learningeconomy/LearnCard/pull/1031) [`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-982][LC-1625] - extend default boost permissions, add "canView"

- Updated dependencies []:
    - @learncard/core@9.4.8
    - @learncard/helpers@1.2.8
    - @learncard/network-brain-client@2.5.16

## 2.10.3

### Patch Changes

- [#1006](https://github.com/learningeconomy/LearnCard/pull/1006) [`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228) Thanks [@smurflo2](https://github.com/smurflo2)! - Add Self-Assigned Skills including optional proficiency level field on Boost -> Skill relationship

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.15
    - @learncard/core@9.4.7
    - @learncard/helpers@1.2.7

## 2.10.2

### Patch Changes

- [#973](https://github.com/learningeconomy/LearnCard/pull/973) [`5b76830d328bd38b4f184458414ef478c9cc118a`](https://github.com/learningeconomy/LearnCard/commit/5b76830d328bd38b4f184458414ef478c9cc118a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1510] [LC-1508] Replace temporary revoke for scouts with a more comprehensive solution

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.14

## 2.10.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.13

## 2.10.0

### Minor Changes

- [#991](https://github.com/learningeconomy/LearnCard/pull/991) [`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add semantic skill search backed by embeddings.

    The brain service now generates and stores vector embeddings for skills and exposes semantic search over skills using Neo4j vector queries. Embeddings are generated via Google Gemini embeddings (`gemini-embedding-001`) with configurable batching for efficient backfills, and backfill execution can be safely toggled via environment variables.

    This also adds the typed semantic search route and plugin method so SDK consumers can call semantic skill search directly through the network plugin.

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.12
    - @learncard/core@9.4.6
    - @learncard/helpers@1.2.6

## 2.9.9

### Patch Changes

- [#976](https://github.com/learningeconomy/LearnCard/pull/976) [`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1325] Notification Change for Expired Invite Link

- Updated dependencies []:
    - @learncard/core@9.4.5
    - @learncard/helpers@1.2.5
    - @learncard/network-brain-client@2.5.11

## 2.9.8

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.10

## 2.9.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.9

## 2.9.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.8

## 2.9.5

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.7

## 2.9.4

### Patch Changes

- [#931](https://github.com/learningeconomy/LearnCard/pull/931) [`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - ## App Store Credential Issuance

    Embedded apps in the LearnCard App Store can now issue credentials directly to users via the `sendAppEvent` postMessage API.

    ### Features
    - **New `send-credential` app event**: Embedded apps can call `sendAppEvent({ type: 'send-credential', boostId, templateData })` to issue credentials from pre-configured boost templates
    - **Credential Claim Modal**: When a credential is issued, users see a claim modal with a preview of the credential and can accept it into their wallet
    - **Notification Integration**: Credentials create notifications that can be claimed later if dismissed, and are marked as completed when claimed
    - **Auto Signing Authority Setup**: When adding a boost to an app listing, the backend automatically configures the signing authority using the developer's primary SA
    - **Credentials Step in App Submission**: Developers can now add credential templates (boosts) to their app listings during the submission wizard

    ### API

    ```typescript
    // From an embedded app
    const result = await learnCard.sendAppEvent({
        type: 'send-credential',
        boostId: 'course-completion', // Boost ID configured in app listing
        templateData: {/* optional dynamic data */},
    });
    // Returns: { credentialUri, boostUri }
    ```

    ### Documentation

    Added new guide: "Connect an Embedded App" in How-To Guides > Connect Systems

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.6
    - @learncard/core@9.4.4
    - @learncard/helpers@1.2.4

## 2.9.3

### Patch Changes

- [#882](https://github.com/learningeconomy/LearnCard/pull/882) [`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f) Thanks [@Custard7](https://github.com/Custard7)! - feat: Unified Send

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.5
    - @learncard/core@9.4.3
    - @learncard/helpers@1.2.3

## 2.9.2

### Patch Changes

- [#905](https://github.com/learningeconomy/LearnCard/pull/905) [`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d) Thanks [@Custard7](https://github.com/Custard7)! - feat: [LC-1103] Dynamic Boost Templates

- Updated dependencies []:
    - @learncard/core@9.4.2
    - @learncard/helpers@1.2.2
    - @learncard/network-brain-client@2.5.4

## 2.9.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.3

## 2.9.0

### Minor Changes

- [#895](https://github.com/learningeconomy/LearnCard/pull/895) [`bb6749d4cd123ca1fcee8d6f657861ae77a614a2`](https://github.com/learningeconomy/LearnCard/commit/bb6749d4cd123ca1fcee8d6f657861ae77a614a2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add generic `send` method for ergonomic credential sending

    **Features:**

    - New `send` method that auto-issues credentials from boost templates
    - Supports client-side credential issuance when available, falls back to signing authority
    - Contract-aware: automatically routes through consent flow when recipient has consented
    - Creates `RELATED_TO` relationship between newly created boosts and contracts

    **Usage:**

    ```typescript
    // Send using existing boost template
    await lc.invoke.send({
        type: 'boost',
        recipient: 'userProfileId',
        templateUri: 'urn:lc:boost:...',
    });

    // Send by creating a new boost
    await lc.invoke.send({
        type: 'boost',
        recipient: 'userProfileId',
        template: { credential: unsignedVC },
        contractUri: 'urn:lc:contract:...', // optional
    });
    ```

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.4.1
    - @learncard/helpers@1.2.1
    - @learncard/network-brain-client@2.5.2

## 2.8.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.5.1

## 2.8.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

### Patch Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - feat: App Store CRUD & Partner Portal

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/network-brain-client@2.5.0
    - @learncard/helpers@1.2.0
    - @learncard/core@9.4.0

## 2.7.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.19

## 2.7.6

### Patch Changes

- [#867](https://github.com/learningeconomy/LearnCard/pull/867) [`d04dc8022457ed50c65c2eb878929d0e5653c91a`](https://github.com/learningeconomy/LearnCard/commit/d04dc8022457ed50c65c2eb878929d0e5653c91a) Thanks [@gerardopar](https://github.com/gerardopar)! - Lc 1406 insights

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.18

## 2.7.5

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.17

## 2.7.4

### Patch Changes

- [#855](https://github.com/learningeconomy/LearnCard/pull/855) [`6d2769d0a864cac2d664657a5d78f743641e67ec`](https://github.com/learningeconomy/LearnCard/commit/6d2769d0a864cac2d664657a5d78f743641e67ec) Thanks [@gerardopar](https://github.com/gerardopar)! - Add metadata support on acceptCredential

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.16

## 2.7.3

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.44
    - @learncard/helpers@1.1.32
    - @learncard/network-brain-client@2.4.15

## 2.7.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.14

## 2.7.1

### Patch Changes

- [#851](https://github.com/learningeconomy/LearnCard/pull/851) [`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2) Thanks [@gerardopar](https://github.com/gerardopar)! - Add arbitrary metadata support when sending credentials that gets plumbed through to the notification payload

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.13
    - @learncard/core@9.3.43
    - @learncard/helpers@1.1.31

## 2.7.0

### Minor Changes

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

### Patch Changes

- Updated dependencies [[`f56a417dc005623e793945e19808d6d9a9193357`](https://github.com/learningeconomy/LearnCard/commit/f56a417dc005623e793945e19808d6d9a9193357)]:
    - @learncard/helpers@1.1.30
    - @learncard/network-brain-client@2.4.12
    - @learncard/core@9.3.42

## 2.6.12

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.11

## 2.6.11

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.10

## 2.6.10

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.9

## 2.6.9

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.8

## 2.6.8

### Patch Changes

- [#833](https://github.com/learningeconomy/LearnCard/pull/833) [`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959) Thanks [@Custard7](https://github.com/Custard7)! - chore: Bump Versions for Embed SDK PR

- Updated dependencies []:
    - @learncard/core@9.3.41
    - @learncard/helpers@1.1.29
    - @learncard/network-brain-client@2.4.7

## 2.6.6

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.40
    - @learncard/helpers@1.1.28
    - @learncard/network-brain-client@2.4.6

## 2.6.5

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.5

## 2.6.4

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.4

## 2.6.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.3

## 2.6.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.39
    - @learncard/helpers@1.1.27
    - @learncard/network-brain-client@2.4.2

## 2.6.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.4.1

## 2.6.0

### Minor Changes

- [#807](https://github.com/learningeconomy/LearnCard/pull/807) [`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add initFromApiKey support

### Patch Changes

- Updated dependencies [[`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298)]:
    - @learncard/network-brain-client@2.4.0

## 2.5.23

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.38
    - @learncard/helpers@1.1.26
    - @learncard/network-brain-client@2.3.28

## 2.5.22

### Patch Changes

- [#780](https://github.com/learningeconomy/LearnCard/pull/780) [`cd6f8aba37dd67721e10e60c90f65ceb278d4a1e`](https://github.com/learningeconomy/LearnCard/commit/cd6f8aba37dd67721e10e60c90f65ceb278d4a1e) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Expose and validate Profile Connection Invite features end-to-end

    - Brain Service (profiles routes):

        - generateInvite: supports multi-use (`maxUses`), including unlimited (`maxUses = 0`), and expiration in seconds (`expiration = 0` = no expiration). Returns `{ profileId, challenge, expiresIn }`.
        - listInvites: lists valid invites with `{ challenge, expiresIn, usesRemaining, maxUses }` and omits exhausted invites.
        - invalidateInvite: idempotently invalidates a specific invite by `challenge`.

    - Network Plugin (`@learncard/network-plugin`):

        - Expose `generateInvite(challenge?, expiration?, maxUses?)`.
        - Expose `listInvites()` and `invalidateInvite(challenge)`.

    - Tests (E2E):

        - Added `tests/e2e/tests/invites.spec.ts` covering single-use, multi-use, unlimited, and invalidation flows from a client perspective.

    - Docs:

        - OpenAPI descriptions updated in `services/learn-card-network/brain-service/src/routes/profiles.ts`.
        - Detailed notes in `services/learn-card-network/brain-service/CLAUDE.md`.

    - Notes:
        - No breaking changes; routes remain authenticated and backward compatible with older invite formats.

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.27

## 2.5.21

### Patch Changes

- [#796](https://github.com/learningeconomy/LearnCard/pull/796) [`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add AUTO_CONNECT claim hook

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.26
    - @learncard/core@9.3.37
    - @learncard/helpers@1.1.25

## 2.5.20

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.36
    - @learncard/helpers@1.1.24
    - @learncard/network-brain-client@2.3.25

## 2.5.19

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.24

## 2.5.18

### Patch Changes

- [#776](https://github.com/learningeconomy/LearnCard/pull/776) [`1d857d892a25990999e533863f0c50feb2727340`](https://github.com/learningeconomy/LearnCard/commit/1d857d892a25990999e533863f0c50feb2727340) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add countBoostRecipientsWithChildren resolver

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.23

## 2.5.17

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.22

## 2.5.16

### Patch Changes

- [#773](https://github.com/learningeconomy/LearnCard/pull/773) [`98a86fb6fda26f5bb83e72da655e7acf4acaf260`](https://github.com/learningeconomy/LearnCard/commit/98a86fb6fda26f5bb83e72da655e7acf4acaf260) Thanks [@Custard7](https://github.com/Custard7)! - feat: Update E2E Tests for Universal Inbox

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.21

## 2.5.15

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.20

## 2.5.14

### Patch Changes

- [#771](https://github.com/learningeconomy/LearnCard/pull/771) [`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getPaginatedBoostsWithChildren

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.19
    - @learncard/core@9.3.35
    - @learncard/helpers@1.1.23

## 2.5.13

### Patch Changes

- [#765](https://github.com/learningeconomy/LearnCard/pull/765) [`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow using bundler moduleResolution

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/core@9.3.34
    - @learncard/helpers@1.1.22
    - @learncard/network-brain-client@2.3.18

## 2.5.12

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.17

## 2.5.11

### Patch Changes

- [#762](https://github.com/learningeconomy/LearnCard/pull/762) [`d015e60c16977cd08674a140ca3dff4d9c351bf4`](https://github.com/learningeconomy/LearnCard/commit/d015e60c16977cd08674a140ca3dff4d9c351bf4) Thanks [@smurflo2](https://github.com/smurflo2)! - Add recipientToken to consentToContract

## 2.5.10

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.16

## 2.5.9

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.15
    - @learncard/core@9.3.33
    - @learncard/helpers@1.1.21

## 2.5.8

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.14

## 2.5.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.13

## 2.5.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.12

## 2.5.5

### Patch Changes

- [#664](https://github.com/learningeconomy/LearnCard/pull/664) [`3e4e7b70f5a357c098aa88c3a97d19ce879a8d6c`](https://github.com/learningeconomy/LearnCard/commit/3e4e7b70f5a357c098aa88c3a97d19ce879a8d6c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Refined connection logic for auto-connect boosts to ensure bi-directional connections are established. Updated `getConnections`, `getConnectedBoostRecipients`, and `countConnectedBoostRecipients` to use consistent connection resolution. Ported and expanded tests for connected boost recipients to E2E.

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.11

## 2.5.4

### Patch Changes

- [#724](https://github.com/learningeconomy/LearnCard/pull/724) [`610657555402897bc2b0321be81a17975d28c0f4`](https://github.com/learningeconomy/LearnCard/commit/610657555402897bc2b0321be81a17975d28c0f4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix sending boosts that are VC 2.0's

- Updated dependencies [[`610657555402897bc2b0321be81a17975d28c0f4`](https://github.com/learningeconomy/LearnCard/commit/610657555402897bc2b0321be81a17975d28c0f4)]:
    - @learncard/helpers@1.1.20
    - @learncard/core@9.3.32
    - @learncard/network-brain-client@2.3.10

## 2.5.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.9

## 2.5.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.8

## 2.5.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.7

## 2.5.0

### Minor Changes

- [#707](https://github.com/learningeconomy/LearnCard/pull/707) [`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180) Thanks [@Custard7](https://github.com/Custard7)! - LC-1805 Feat: Universal Inbox

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.31
    - @learncard/network-brain-client@2.3.6

## 2.4.39

### Patch Changes

- [#708](https://github.com/learningeconomy/LearnCard/pull/708) [`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Introduces a new optional boolean `allowAnyoneToCreateChildren` on Boost nodes.

    When set to `true` on a parent boost:

    - Any profile can create child boosts without possessing the `canCreateChildren` role permission.
    - The permission gate (`canProfileCreateChildBoost`) now short-circuits when this flag is detected.

    This change updates:

    - Boost schema & shared types (`@learncard/types`)
    - Brain-service model & access-layer logic (`@learncard/network-brain-service`)
    - Unit and E2E tests to cover the new behaviour.

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.5
    - @learncard/core@9.3.30

## 2.4.38

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.4

## 2.4.37

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.3

## 2.4.36

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.2

## 2.4.35

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.3.1

## 2.4.34

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524), [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/core@9.3.29
    - @learncard/network-brain-client@2.3.0

## 2.4.33

### Patch Changes

- Updated dependencies [[`aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3`](https://github.com/learningeconomy/LearnCard/commit/aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3)]:
    - @learncard/core@9.3.28
    - @learncard/network-brain-client@2.2.34

## 2.4.32

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.33

## 2.4.31

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.27
    - @learncard/network-brain-client@2.2.32

## 2.4.30

### Patch Changes

- [#662](https://github.com/learningeconomy/LearnCard/pull/662) [`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for adding/removing autoboosts

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.31
    - @learncard/core@9.3.26

## 2.4.29

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.25
    - @learncard/network-brain-client@2.2.30

## 2.4.28

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.29

## 2.4.27

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.28
    - @learncard/core@9.3.24

## 2.4.26

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.27

## 2.4.25

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.26

## 2.4.24

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.25

## 2.4.23

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.24

## 2.4.22

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.23

## 2.4.21

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/core@9.3.23
    - @learncard/network-brain-client@2.2.22

## 2.4.20

### Patch Changes

- [#639](https://github.com/learningeconomy/LearnCard/pull/639) [`435df22adcdf1ffb1e2840281b7eaaadd6f2d1ef`](https://github.com/learningeconomy/LearnCard/commit/435df22adcdf1ffb1e2840281b7eaaadd6f2d1ef) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ability to sync credentials to a contract

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.21

## 2.4.19

### Patch Changes

- [#641](https://github.com/learningeconomy/LearnCard/pull/641) [`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add AuthGrant support

- Updated dependencies []:
    - @learncard/core@9.3.22
    - @learncard/network-brain-client@2.2.20

## 2.4.18

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.19
    - @learncard/core@9.3.21

## 2.4.17

### Patch Changes

- [#635](https://github.com/learningeconomy/LearnCard/pull/635) [`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove dependency on ceramic

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/core@9.3.20
    - @learncard/network-brain-client@2.2.18

## 2.4.16

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.17

## 2.4.15

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.16

## 2.4.14

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.15

## 2.4.13

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.14

## 2.4.12

### Patch Changes

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add credential writing capability to consent flow contracts, enabling third parties to issue credentials to profiles that have consented to a contract with appropriate write permissions

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow viewing written credentials for a contract

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Auto-Boosts, which are boosts that are automatically issued once someone consents to a contract

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.13
    - @learncard/core@9.3.19

## 2.4.11

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.12

## 2.4.10

### Patch Changes

- [#619](https://github.com/learningeconomy/LearnCard/pull/619) [`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ADD_ADMIN Claim Hook type that automatically grants admin privileges when claiming a boost. This enables:

    - Automatic admin role assignment for target boosts when claiming a source boost
    - Requires admin permissions on both source and target boosts to create hook
    - Cascading deletion when either boost is removed
    - Validation of admin permissions hierarchy during hook creation

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.11
    - @learncard/core@9.3.18

## 2.4.9

### Patch Changes

- [#617](https://github.com/learningeconomy/LearnCard/pull/617) [`774e4752bd7a1ceeea31ba2a882fefba2ae5493f`](https://github.com/learningeconomy/LearnCard/commit/774e4752bd7a1ceeea31ba2a882fefba2ae5493f) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-786 - Suppress Notification on AcceptCredential

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.10

## 2.4.8

### Patch Changes

- [#616](https://github.com/learningeconomy/LearnCard/pull/616) [`a84aaf7362410b23101cea193f181535e6313f1b`](https://github.com/learningeconomy/LearnCard/commit/a84aaf7362410b23101cea193f181535e6313f1b) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-815 - Skip Notification

- Updated dependencies [[`d01d1369124d537f37ead6f8e3101cc47fff5208`](https://github.com/learningeconomy/LearnCard/commit/d01d1369124d537f37ead6f8e3101cc47fff5208)]:
    - @learncard/core@9.3.17
    - @learncard/network-brain-client@2.2.9

## 2.4.7

### Patch Changes

- [#608](https://github.com/learningeconomy/LearnCard/pull/608) [`e04e2d80b0aa64a8a6424a9224d503626674b283`](https://github.com/learningeconomy/LearnCard/commit/e04e2d80b0aa64a8a6424a9224d503626674b283) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for uncles and cousins and nephews in getFamilialBoosts/countFamilialBoosts via includeExtendedFamily flag

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.8

## 2.4.6

### Patch Changes

- [#604](https://github.com/learningeconomy/LearnCard/pull/604) [`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add lightweight claim hooks

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.7
    - @learncard/core@9.3.16

## 2.4.5

### Patch Changes

- [#596](https://github.com/learningeconomy/LearnCard/pull/596) [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow adding custom metadata to your did

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/core@9.3.15
    - @learncard/network-brain-client@2.2.6

## 2.4.4

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.5
    - @learncard/core@9.3.14

## 2.4.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.4
    - @learncard/core@9.3.13

## 2.4.2

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.12
    - @learncard/network-brain-client@2.2.3

## 2.4.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.2

## 2.4.0

### Minor Changes

- [#582](https://github.com/learningeconomy/LearnCard/pull/582) [`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for Profile Managers for more sophisticated identity management

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.2.1
    - @learncard/core@9.3.11

## 2.3.0

### Minor Changes

- [#577](https://github.com/learningeconomy/LearnCard/pull/577) [`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Don't await network calls during init

### Patch Changes

- Updated dependencies [[`afd8472f65b27383f426e630e021a65d237e9044`](https://github.com/learningeconomy/LearnCard/commit/afd8472f65b27383f426e630e021a65d237e9044)]:
    - @learncard/network-brain-client@2.2.0

## 2.2.3

### Patch Changes

- [#580](https://github.com/learningeconomy/LearnCard/pull/580) [`9b4e281b9a07c461fd3b9c556225282817ca3861`](https://github.com/learningeconomy/LearnCard/commit/9b4e281b9a07c461fd3b9c556225282817ca3861) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update type/implementation of `updateBoost` to not require a credential when updating

## 2.2.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.1.2
    - @learncard/core@9.3.10

## 2.2.1

### Patch Changes

- [`33237e836c52df41b491e570c437943a30189216`](https://github.com/learningeconomy/LearnCard/commit/33237e836c52df41b491e570c437943a30189216) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix backwards compat for real

- Updated dependencies [[`33237e836c52df41b491e570c437943a30189216`](https://github.com/learningeconomy/LearnCard/commit/33237e836c52df41b491e570c437943a30189216)]:
    - @learncard/network-brain-client@2.1.1

## 2.2.0

### Minor Changes

- [#573](https://github.com/learningeconomy/LearnCard/pull/573) [`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix backwards compat

### Patch Changes

- Updated dependencies [[`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0)]:
    - @learncard/network-brain-client@2.1.0
    - @learncard/core@9.3.9

## 2.1.8

### Patch Changes

- [#569](https://github.com/learningeconomy/LearnCard/pull/569) [`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - - Don't give default claim role if profile already has a role
    - Allow profiles who can resolve parents to resolve children
    - Return default claim permissions from `getBoost`
    - Fix `generateClaimLink` permissions check
    - Actually allow `$regex` to work via `superjson` with tRPC, regex strings with HTTP API
    - Allow querying boost recipients
- Updated dependencies [[`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a)]:
    - @learncard/network-brain-client@2.0.11
    - @learncard/core@9.3.8

## 2.1.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.10

## 2.1.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.9

## 2.1.5

### Patch Changes

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getFamilialBoosts and countFamilialBoosts

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow $regex in boost queries

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getSiblingBoosts and countSiblingBoosts

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add meta field to Boosts that can be updated even after the Boost has been published

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.8
    - @learncard/core@9.3.7

## 2.1.4

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.7
    - @learncard/core@9.3.6

## 2.1.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.6

## 2.1.2

### Patch Changes

- [#555](https://github.com/learningeconomy/LearnCard/pull/555) [`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add $in to boost queries

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.5
    - @learncard/core@9.3.5

## 2.1.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.4

## 2.1.0

### Minor Changes

- [#546](https://github.com/learningeconomy/LearnCard/pull/546) [`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add the concept of parent/child boosts, as well as a permissions overhaul for boosts

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.3
    - @learncard/core@9.3.4

## 2.0.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [[`426ba7423b77f963985bd17e7c31843da1e16217`](https://github.com/learningeconomy/LearnCard/commit/426ba7423b77f963985bd17e7c31843da1e16217)]:
    - @learncard/core@9.3.3
    - @learncard/network-brain-client@2.0.1

## 2.0.0

### Major Changes

- [#525](https://github.com/learningeconomy/LearnCard/pull/525) [`46390f8ee3b3c1ca81bef687c8054bed8d9912d2`](https://github.com/learningeconomy/LearnCard/commit/46390f8ee3b3c1ca81bef687c8054bed8d9912d2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Do not throw an error when calling `getProfile` without a profile

### Patch Changes

- Updated dependencies [[`46390f8ee3b3c1ca81bef687c8054bed8d9912d2`](https://github.com/learningeconomy/LearnCard/commit/46390f8ee3b3c1ca81bef687c8054bed8d9912d2)]:
    - @learncard/network-brain-client@2.0.0

## 1.8.10

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.10

## 1.8.9

### Patch Changes

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/core@9.3.2
    - @learncard/network-brain-client@1.3.9

## 1.8.8

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.8

## 1.8.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.7

## 1.8.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.6

## 1.8.5

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.3.1
    - @learncard/network-brain-client@1.3.5

## 1.8.4

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.4

## 1.8.3

### Patch Changes

- [#503](https://github.com/learningeconomy/LearnCard/pull/503) [`c148309`](https://github.com/learningeconomy/LearnCard/commit/c148309c0dbb8d512c40a1b1f16c0e843f3e1aff) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow querying when getting/counting boosts

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.3

## 1.8.2

### Patch Changes

- [#499](https://github.com/learningeconomy/LearnCard/pull/499) [`b6dd8b6`](https://github.com/learningeconomy/LearnCard/commit/b6dd8b65e295e0fe5122658cd351e1561d541523) Thanks [@cboydstun](https://github.com/cboydstun)! - count boosts route

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.2

## 1.8.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.3.1

## 1.8.0

### Minor Changes

- [#345](https://github.com/learningeconomy/LearnCard/pull/345) [`21bd232d`](https://github.com/learningeconomy/LearnCard/commit/21bd232df25387408d585bbbeb493056c95a7496) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Paginate connections, getConnections, connectionRequests, getBoosts, and getBoostRecipients

### Patch Changes

- Updated dependencies [[`86f5b38`](https://github.com/learningeconomy/LearnCard/commit/86f5b388d7a5a0640655f4c148ff568af8cfbddd)]:
    - @learncard/network-brain-client@1.3.0

## 1.7.11

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.31

## 1.7.10

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.30

## 1.7.9

### Patch Changes

- [#467](https://github.com/learningeconomy/LearnCard/pull/467) [`af00e42`](https://github.com/learningeconomy/LearnCard/commit/af00e4228419d4778f54af66843bb829922992ac) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ability to count recipients of a boost

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.29

## 1.7.8

### Patch Changes

- [#463](https://github.com/learningeconomy/LearnCard/pull/463) [`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow overriding a boost VC before sending it

- Updated dependencies [[`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657), [`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657)]:
    - @learncard/network-brain-client@1.2.28
    - @learncard/core@9.3.0

## 1.7.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.27

## 1.7.6

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.26

## 1.7.5

### Patch Changes

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow getting all data for consented contracts

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add more fields to LCN Profiles

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow querying when getting a specific contract's data

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow managing service profiles

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.25
    - @learncard/core@9.2.1

## 1.7.4

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/core@9.2.0
    - @learncard/network-brain-client@1.2.24

## 1.7.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.23

## 1.7.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.22

## 1.7.1

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.21

## 1.7.0

### Minor Changes

- [#411](https://github.com/learningeconomy/LearnCard/pull/411) [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ConsentFlow routes for basic CRUD operations of contracts and terms

### Patch Changes

- [#412](https://github.com/learningeconomy/LearnCard/pull/412) [`1cb031d7`](https://github.com/learningeconomy/LearnCard/commit/1cb031d7483e80f947c93e3479fe85af8ec09dbb) Thanks [@cboydstun](https://github.com/cboydstun)! - quest [LC-155] Updated Boost Cards

    updated wallet card squares

- [#411](https://github.com/learningeconomy/LearnCard/pull/411) [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add bio to LCN Profiles

- Updated dependencies []:
    - @learncard/core@9.1.4
    - @learncard/network-brain-client@1.2.20

## 1.6.0

### Minor Changes

- [#409](https://github.com/learningeconomy/LearnCard/pull/409) [`aa2fac6`](https://github.com/learningeconomy/LearnCard/commit/aa2fac6cf86d662aadd4185fc36da999360620cf) Thanks [@cboydstun](https://github.com/cboydstun)! - "expiration" added to profile invite

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.19

## 1.5.9

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.18

## 1.5.8

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.17

## 1.5.7

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.16
    - @learncard/core@9.1.3

## 1.5.6

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/network-brain-client@1.2.15
    - @learncard/core@9.1.2

## 1.5.5

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.14

## 1.5.4

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.13

## 1.5.3

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.12

## 1.5.2

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.11

## 1.5.1

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.1.1
    - @learncard/network-brain-client@1.2.10

## 1.5.0

### Minor Changes

- [#340](https://github.com/learningeconomy/LearnCard/pull/340) [`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for credentialSchema checks

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.9

## 1.4.33

### Patch Changes

- Updated dependencies [[`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196)]:
    - @learncard/core@9.1.0
    - @learncard/network-brain-client@1.2.8

## 1.4.32

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.7

## 1.4.31

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.6

## 1.4.30

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.5

## 1.4.29

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.4

## 1.4.28

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.3

## 1.4.27

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.2

## 1.4.26

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.2.1

## 1.4.25

### Patch Changes

- Updated dependencies [[`4a1b411`](https://github.com/learningeconomy/LearnCard/commit/4a1b41143737d65126e2142d8c67edd7a7f23818)]:
    - @learncard/network-brain-client@1.2.0

## 1.4.24

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.25

## 1.4.23

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.24

## 1.4.22

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.23

## 1.4.21

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.22

## 1.4.20

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.21

## 1.4.19

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.0.3
    - @learncard/network-brain-client@1.1.20

## 1.4.18

### Patch Changes

- Updated dependencies []:
    - @learncard/core@9.0.2
    - @learncard/network-brain-client@1.1.19

## 1.4.17

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.18

## 1.4.16

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.17

## 1.4.15

### Patch Changes

- [#304](https://github.com/learningeconomy/LearnCard/pull/304) [`543a622`](https://github.com/learningeconomy/LearnCard/commit/543a6227911d205c2d9254f3a16e21b4f748bdc7) Thanks [@goblincore](https://github.com/goblincore)! - [WE-2684][WE-2745] Add optional includeServiceProfiles(default = false) to searchProfiles, default orderby displayName

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.16

## 1.4.14

### Patch Changes

- [#301](https://github.com/learningeconomy/LearnCard/pull/301) [`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Return unaccepted boost recipients in getBoostRecipients

- Updated dependencies []:
    - @learncard/core@9.0.1
    - @learncard/network-brain-client@1.1.15

## 1.4.13

### Patch Changes

- Updated dependencies []:
    - @learncard/network-brain-client@1.1.14

## 1.4.12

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

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/core@9.0.0
    - @learncard/network-brain-client@1.1.13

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
