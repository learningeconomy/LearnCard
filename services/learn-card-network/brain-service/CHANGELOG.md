# @learncard/network-brain-service

## 5.8.0

### Minor Changes

- [#2285](https://github.com/learningeconomy/LearnCard/pull/2285) [`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - The person now picks how long an app can use their info when it connects through Consent Flow (LC-2462): 1 hour (the default for an MCP sign-in), 4 hours, 24 hours, or until they stop sharing. The pick goes to `hcp.v1.grants.create` as `duration` and the grant lasts that long: once it passes, every call and refresh is refused, and "until you stop sharing" is a persistent grant with no expiry. A contract's `hcp.duration` is now the longest a person may pick; an MCP host's sign-in contract offers up to `ongoing` instead of a fixed 4 hours. Without `duration`, a contract grant still gets the contract's own duration. Continue (signing in again with saved terms) shows the picker too. `learn-card-base/hcp/grantDuration` and the app's `GrantDurationPicker` hold the options, labels, default and expiry math for reuse.

- [#2285](https://github.com/learningeconomy/LearnCard/pull/2285) [`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - MCP sign-in to HCP now goes through ConsentFlow (LC-2461). When a host such as Claude Code signs in, the brain finds or creates that client's own ConsentFlow contract (`hcp.v1.oauth.contract`), and the app shows the standard ConsentFlow confirmation with category toggles, purpose and duration in place of the duration picker. Accepting creates the person's terms and a grant from them; `hcp.v1.oauth.approveFromTerms` then completes the sign-in for that grant. The token's scope is everything the host asked for and the live grant decides each call, so narrowing or withdrawing the terms in Privacy & data takes effect on the next MCP call and refresh, and a category the host asked for but the person left off at sign-in works on the same token once it is switched on. A requested write stays a write (suggest-write) and is never turned into a read. `ConsentFlowContractHcp` accepts `write` in `actions` and an optional `categoryActions`. HCP now reads a blank ConsentFlow terms expiry as no expiry, as ConsentFlow does, so saving edited terms in Privacy & data no longer cuts an HCP app off. Privacy & data counts and lists the HCP categories an app can read. The contract owner is a private service profile whose ID prefix `hcp-oauth-` is now reserved. `learn-card-base` replaces `useHcpOAuthApprove` with `useHcpOAuthContract` and `useHcpOAuthApproveFromTerms`. The HCP E2E stack ports can be moved with `HCP_E2E_*_PORT`. The HCP MCP tools make suggest-only plain: `hcp://grant` lists each category's `access` as read, suggest or write; a write to a suggest-only category returns `status: "pending_suggestion"` with a note; reading its own pending suggestion by ref returns that status instead of scope-denied; a model-inferred write defaults `assertedBy` to the client.

- [#2177](https://github.com/learningeconomy/LearnCard/pull/2177) [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP v1: a person can add a credential they hold to My info (LC-2419). The brain verifies the credential and that it was issued to them, picks the category from the credential's own type, and adds one person-declared entry with no credential in its evidence. Adding the same credential twice returns the first entry. A revoked credential withdraws its entry before any agent reads it, a suspended one shows a banner with Remove, and deleting the credential from the wallet withdraws its entry. If that withdrawal fails, it stays in a saved queue and is retried on app start, when back online, and on a timer; if retries keep failing, My info says the info is still shared and how to remove it. The withdrawal is saved as an intent before the wallet's remote delete is sent, so if the app stops after the delete commits, the next start checks the wallet and withdraws only credentials that are gone. If that intent can't be saved, the delete is refused. A check in another tab that still sees the credential no longer drops the intent. The delete itself drops it only when the server rejected the delete (a 4xx answer) or no request was sent; a timeout, connection error, 5xx or anything unclear keeps it until the credential is gone, so a delete the server finishes later still withdraws. A confirmed delete recreates its withdrawal if the queue entry was removed. Whether a credential is gone is read page by page with the cache skipped on every page, since `LearnCloud.get` can still return a cached page; a failed or incomplete read counts as unknown and keeps the intent. Each intent and queued withdrawal is its own saved record, so two tabs can't overwrite each other's, and a delete flushes under the profile that started it, so switching profiles mid-delete leaves the other profile's queue alone. The brain keeps the wallet URI and every network URI it found for a credential on the link, so deleting either copy withdraws the entry and revoking any copy does too. Re-adds of one dismissed credential are serialized in Neo4j. The held-credential lookup for a credential without an id pages past 2,000 matches and refuses the add if it still can't finish. My info's credential lookups survive a reload of the saved query cache. My info suggests credentials from the wallet behind a banner and adds nothing until the person picks Add. Suggestions are built on the device with the credential mapping now shared in `@learncard/helpers` (`mapHcpCredential`, `hcpCredentialSourceKey`); the brain's new `credentials.lookup` takes only source keys, replacing `credentials.preview`, which took whole credentials. Only the picked credential is sent, on Add, resolved from the wallet then; the cached suggestions hold display text and the wallet URI only. The check and add mutations carry only the wallet URI, since the app persists paused mutations with their variables; the credential on screen is held in memory for them, keyed by profile and wallet URI, and each action is bound to the profile that started it: if the profile changed (a paused Add resumed after a switch), nothing is sent, and the held copy is released when the flow ends, the dialog is declined, the screen goes away, or the profile switches. The health confirmation keeps the profile that opened it, so confirming after a switch sends nothing. Adding held credentials to My info is behind a new LaunchDarkly boolean flag, `enableHcpHeldCredentials` (off when missing; it also needs `enableHcp`; always on in `vite` dev builds). Off hides "Add to My info", the suggestions banner and list, and the "From your credential" label, and stops every brain call they make. Withdrawing entries that already exist is not behind it: a credential delete always saves a withdrawal intent and sends it, flag on or off, marker or not (the brain matches the account's links, so it does nothing when there is no entry, and an entry added on another device is withdrawn too), and queued ones keep retrying. If that intent can't be saved to disk, whatever the flag or this device's history, the delete is refused before the wallet or the brain changes anything. The suggestions banner now reads "N of your credentials could go in My info" instead of "... Count: N". Writes now reject `role: content` evidence and drop any client `verification` (Draft 3 §4.2.2), and discovery declares the credential category. When a credential's issuer is known only by a raw DID (no display name), the entry statement leaves out "from …", so it reads `Earned "<Title>" (<Type>)` instead of `… from did:…`.

### Patch Changes

- [#2360](https://github.com/learningeconomy/LearnCard/pull/2360) [`78f51703f7ad0253d67089f50ee39ce4987093ca`](https://github.com/learningeconomy/LearnCard/commit/78f51703f7ad0253d67089f50ee39ce4987093ca) Thanks [@Custard7](https://github.com/Custard7)! - Run a non-blocking conformance check on credentials sent through `POST /credential/send/{profileId}`. After the send succeeds, a plaintext `ClrCredential`, `AchievementCredential` or `OpenBadgeCredential` gets a structural lint (no signature checks, no fetches) that logs one `CREDENTIAL_CONFORMANCE` line with the sender profile ID, the credential type and the codes found with counts: `valid_from_in_future`, `valid_until_past`, `subject_id_missing`, `subject_id_not_recipient`, `proof_missing`, `issuer_missing`, `context_unrecognized`, `nested_proof_missing`, `type_missing_clr_or_ob`. Encrypted sends are counted as `encrypted_skipped`. A scan that skips nested records at a traversal limit reports `incomplete` and retains any issues already found. The lint never throws, never changes the send or its response, and never logs the recipient, the credential URI or credential content.

- [#2351](https://github.com/learningeconomy/LearnCard/pull/2351) [`f9d9961c0d52e2ec61aa64e1cf107919ecd032aa`](https://github.com/learningeconomy/LearnCard/commit/f9d9961c0d52e2ec61aa64e1cf107919ecd032aa) Thanks [@goblincore](https://github.com/goblincore)! - Add request correlation and privacy-preserving diagnostics for failed credential sends.

- [#2329](https://github.com/learningeconomy/LearnCard/pull/2329) [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227) Thanks [@goblincore](https://github.com/goblincore)! - Let the enrolled staging sender connect a LearnCard wallet once and confirm personal badge sends to LearnCard usernames or email addresses from the preview card in ChatGPT.

- [#2329](https://github.com/learningeconomy/LearnCard/pull/2329) [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227) Thanks [@goblincore](https://github.com/goblincore)! - Let users preview a personal badge addressed by email in Recognition MCP and confirm the email delivery in LearnCard.

- [#2335](https://github.com/learningeconomy/LearnCard/pull/2335) [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950) Thanks [@goblincore](https://github.com/goblincore)! - Let personal Recognition connections preview, save, and reuse badge templates with separate consent and a confirmation for each save or send.

- [#2328](https://github.com/learningeconomy/LearnCard/pull/2328) [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a) Thanks [@goblincore](https://github.com/goblincore)! - Preview personal badges in a Recognition MCP client and confirm delivery with the sender’s LearnCard wallet.

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a)]:
    - @learncard/types@7.7.0
    - @learncard/helpers@2.2.0
    - @learncard/mcp@1.2.0
    - @learncard/credential-library@3.0.7
    - @learncard/core@11.0.7
    - @learncard/did-web-plugin@2.0.7
    - @learncard/didkey-plugin@3.0.3
    - @learncard/didkit-plugin@2.0.7
    - @learncard/didkit-plugin-node@1.0.7
    - @learncard/encryption-plugin@2.0.7
    - @learncard/learn-card-plugin@2.0.7
    - @learncard/vc-plugin@2.0.7
    - @learncard/vc-templates-plugin@2.0.7
    - @learncard/crypto-plugin@3.0.7
    - @learncard/dynamic-loader-plugin@2.0.7
    - @learncard/expiration-plugin@2.0.7

## 5.7.0

### Minor Changes

- [#2316](https://github.com/learningeconomy/LearnCard/pull/2316) [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e) Thanks [@goblincore](https://github.com/goblincore)! - Let an organization owner opt in to automatic badge approval for an enrolled chat pilot. A matching nomination becomes claimable during the conversation, and the recipient accepts it in LearnCard.

### Patch Changes

- [#2320](https://github.com/learningeconomy/LearnCard/pull/2320) [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8) Thanks [@goblincore](https://github.com/goblincore)! - Let an enrolled learner authorize session badge offers through the existing staging Recognition connector. LearnCard limits the connection to the provider's approved badge and lets the learner decide whether to claim it.

- [#2321](https://github.com/learningeconomy/LearnCard/pull/2321) [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62) Thanks [@goblincore](https://github.com/goblincore)! - Allow a staging provider to authorize creation and offers of session badges for one enrolled learner within a weekly limit. LearnCard creates a recipient-bound claim for the offered badge.

- [#2322](https://github.com/learningeconomy/LearnCard/pull/2322) [`df3ddef81e6ef1f0fb9796170da01aac2fec4afe`](https://github.com/learningeconomy/LearnCard/commit/df3ddef81e6ef1f0fb9796170da01aac2fec4afe) Thanks [@goblincore](https://github.com/goblincore)! - Add a learner consent option for new badge offers through the staging Recognition connector. The enrolled learning skill can design and offer a badge based on the learner's work in chat.

- [#2324](https://github.com/learningeconomy/LearnCard/pull/2324) [`8474dfb0b5e07f5efd454c13fa998d9f8f446c8b`](https://github.com/learningeconomy/LearnCard/commit/8474dfb0b5e07f5efd454c13fa998d9f8f446c8b) Thanks [@goblincore](https://github.com/goblincore)! - Let staging learners opt in to conversation badge offers from an enrolled chat client. Learners can finish account setup and return to consent, then claim badges in their own LearnCard wallet.

- [#2323](https://github.com/learningeconomy/LearnCard/pull/2323) [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2376] Doc and code fixes found during the HHUSA Salesforce review

- [#2286](https://github.com/learningeconomy/LearnCard/pull/2286) [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

    List the learning record endorsement methods in `learncard call --list`.

    Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/mcp@1.1.1
    - @learncard/helpers@2.1.5
    - @learncard/credential-library@3.0.6
    - @learncard/core@11.0.6
    - @learncard/did-web-plugin@2.0.6
    - @learncard/didkey-plugin@3.0.2
    - @learncard/didkit-plugin@2.0.6
    - @learncard/didkit-plugin-node@1.0.6
    - @learncard/encryption-plugin@2.0.6
    - @learncard/learn-card-plugin@2.0.6
    - @learncard/vc-plugin@2.0.6
    - @learncard/vc-templates-plugin@2.0.6
    - @learncard/crypto-plugin@3.0.6
    - @learncard/dynamic-loader-plugin@2.0.6
    - @learncard/expiration-plugin@2.0.6

## 5.6.0

### Minor Changes

- [#2209](https://github.com/learningeconomy/LearnCard/pull/2209) [`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f) Thanks [@goblincore](https://github.com/goblincore)! - Add guided referral setup with a learner preview, safe staging self-test retries, and production review backed by a time-limited staging receipt. The portal and CLI share direct referral validation and contract planning. The LearnCard Network SDK and HTTP API can check delivery of a specific integration event. Webhook configuration can guard changes against the reviewed URL, secret version, and paused state.

- [#2254](https://github.com/learningeconomy/LearnCard/pull/2254) [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c) Thanks [@goblincore](https://github.com/goblincore)! - Let an organization owner configure approval for new Friday Recognition nominations. Automatic approval applies only to the selected published badge revisions and enrolled recipients, within the weekly limit. Recipients claim through the existing signed badge flow. Automatic approvals leave a durable audit and notify the organization owner.

### Patch Changes

- [#2301](https://github.com/learningeconomy/LearnCard/pull/2301) [`27fe9410af2e6753ff011c895e2d1e0e290aa20d`](https://github.com/learningeconomy/LearnCard/commit/27fe9410af2e6753ff011c895e2d1e0e290aa20d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - fix(hcp): MCP clients can find the purpose and categories their grant reads

    - A grant from OAuth sign-in reads for `https://learncard.com/hcp/purposes/app-access`, and MCP clients had no way to learn that, so every guessed purpose was refused. The `hcp_queryContext` and `hcp_getEntry` schemas now name it, and say categories are ids like `general_preferences`, not OAuth scopes.
    - New `hcp://grant` MCP resource: HCP "read own grant" (Draft 3 §5.2.6), the Core grant narrowed to the token's scopes, with its purpose codes and category ids.
    - Every `scope-denied` tool result now points at `hcp://grant`. The text is the same for every refusal, so it still never says which bound was crossed or whether an entry exists (§5.5).
    - `/.well-known/hcp-configuration` and the initialize extension pointed at `/mcp/mcp` and `/mcp/.well-known/...` on tenants whose resource is the `/mcp` URL; they now name routes that exist.

- [#2283](https://github.com/learningeconomy/LearnCard/pull/2283) [`2ce2a3b97c2619ce07c08a99442645dadfa6283d`](https://github.com/learningeconomy/LearnCard/commit/2ce2a3b97c2619ce07c08a99442645dadfa6283d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix HTTP 415 from the HCP MCP endpoint (`/mcp`) on the `hcpAuth` Lambda. serverless-http's mock request fills `headers` but not `rawHeaders`, and the MCP SDK's transport (through `@hono/node-server`) reads `Content-Type` from `rawHeaders`, so it saw no Content-Type behind API Gateway. `hcpAuthHandler` now passes a `request` option that fills `rawHeaders` from `headers`. A regression test runs the OAuth flow and MCP `initialize` plus `tools/list` through the serverless-http handler with API Gateway HTTP API v2 events.

- [#2247](https://github.com/learningeconomy/LearnCard/pull/2247) [`c5750e8ed78c317124f8eb77de790ab1f0efc09c`](https://github.com/learningeconomy/LearnCard/commit/c5750e8ed78c317124f8eb77de790ab1f0efc09c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth now signs with the KMS key its alias resolved to, not the alias, so a token's `kid` always matches the key that signed it. Rotation is staged: when an instance sees the alias move, it publishes the new key in the JWKS first and only signs with it 10 minutes later, once every instance publishes it and cached JWKS responses have expired. Each key only signs tokens that expire within 30 minutes of the last lookup that saw it behind the alias (refresh interval + switch delay + the longest token lifetime the signer is built for), and a key that leaves the alias stays published and accepted for that same window. If lookups keep failing, an instance stops signing once a new token could outlive that window. Unknown-`kid` lookups now respect the retry backoff, and the authorization server refuses an access-token lifetime its signer was not built for.

- [#2302](https://github.com/learningeconomy/LearnCard/pull/2302) [`78189fd104e297c3e4d77ed681fd6b24444ba7ba`](https://github.com/learningeconomy/LearnCard/commit/78189fd104e297c3e4d77ed681fd6b24444ba7ba) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Create the HCP v1 Neo4j constraints and indexes at brain startup with the other schema, instead of lazily on the store's first query.

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/credential-library@3.0.5
    - @learncard/core@11.0.5
    - @learncard/helpers@2.1.4
    - @learncard/did-web-plugin@2.0.5
    - @learncard/didkey-plugin@3.0.1
    - @learncard/didkit-plugin@2.0.5
    - @learncard/didkit-plugin-node@1.0.5
    - @learncard/encryption-plugin@2.0.5
    - @learncard/learn-card-plugin@2.0.5
    - @learncard/vc-plugin@2.0.5
    - @learncard/vc-templates-plugin@2.0.5
    - @learncard/crypto-plugin@3.0.5
    - @learncard/dynamic-loader-plugin@2.0.5
    - @learncard/expiration-plugin@2.0.5

## 5.5.3

### Patch Changes

- [#2270](https://github.com/learningeconomy/LearnCard/pull/2270) [`be1f50674f451712d49d4586286095115474e1b9`](https://github.com/learningeconomy/LearnCard/commit/be1f50674f451712d49d4586286095115474e1b9) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth now signs with ES384 on a P-384 KMS key (was ES256 on P-256): the JWKS publishes `crv: P-384`, verifiers accept only ES384, and the KMS signer requires an `ECC_NIST_P384` key with `ECDSA_SHA_384`. The CloudFormation key gets a new logical ID (`HcpOAuthSigningKeyP384`) because KeySpec cannot change in place; the alias name is unchanged. The official LearnCard staging deploy now serves the HCP OAuth AS on `auth.staging.network.learncard.com` (a second custom domain on the same HTTP API, consent on `https://staging.learncard.ai`). It is opt-in through `HCP_OAUTH_DEPLOYMENT=learncard-staging`, which only that deploy sets; other dev, Docker and self-hosted deploys map no auth host and keep their own HCP config, and `bun run hcp:oauth-smoke <base URL>` checks a deployed tenant host.

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/didkey-plugin@3.0.0
    - @learncard/didkit-plugin@2.0.4
    - @learncard/didkit-plugin-node@1.0.4
    - @learncard/types@7.4.0
    - @learncard/credential-library@3.0.4
    - @learncard/core@11.0.4
    - @learncard/helpers@2.1.3
    - @learncard/did-web-plugin@2.0.4
    - @learncard/encryption-plugin@2.0.4
    - @learncard/learn-card-plugin@2.0.4
    - @learncard/vc-plugin@2.0.4
    - @learncard/vc-templates-plugin@2.0.4
    - @learncard/crypto-plugin@3.0.4
    - @learncard/dynamic-loader-plugin@2.0.4
    - @learncard/expiration-plugin@2.0.4

## 5.5.2

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/credential-library@3.0.3
    - @learncard/core@11.0.3
    - @learncard/helpers@2.1.2
    - @learncard/did-web-plugin@2.0.3
    - @learncard/didkey-plugin@2.0.3
    - @learncard/didkit-plugin@2.0.3
    - @learncard/didkit-plugin-node@1.0.3
    - @learncard/encryption-plugin@2.0.3
    - @learncard/learn-card-plugin@2.0.3
    - @learncard/vc-plugin@2.0.3
    - @learncard/vc-templates-plugin@2.0.3
    - @learncard/crypto-plugin@3.0.3
    - @learncard/dynamic-loader-plugin@2.0.3
    - @learncard/expiration-plugin@2.0.3

## 5.5.1

### Patch Changes

- [#2083](https://github.com/learningeconomy/LearnCard/pull/2083) [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713) Thanks [@Custard7](https://github.com/Custard7)! - Wait for Neo4j schema initialization and index population before the Docker startup migration, with a bounded retry for transient schema compilation contention.

- Updated dependencies [[`e5c660c32b04275f25975a2a350176fd395d93fb`](https://github.com/learningeconomy/LearnCard/commit/e5c660c32b04275f25975a2a350176fd395d93fb), [`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/email-templates@2.1.0
    - @learncard/types@7.2.0
    - @learncard/credential-library@3.0.2
    - @learncard/core@11.0.2
    - @learncard/helpers@2.1.1
    - @learncard/did-web-plugin@2.0.2
    - @learncard/didkey-plugin@2.0.2
    - @learncard/didkit-plugin@2.0.2
    - @learncard/didkit-plugin-node@1.0.2
    - @learncard/encryption-plugin@2.0.2
    - @learncard/learn-card-plugin@2.0.2
    - @learncard/vc-plugin@2.0.2
    - @learncard/vc-templates-plugin@2.0.2
    - @learncard/crypto-plugin@3.0.2
    - @learncard/dynamic-loader-plugin@2.0.2
    - @learncard/expiration-plugin@2.0.2

## 5.5.0

### Minor Changes

- [#2093](https://github.com/learningeconomy/LearnCard/pull/2093) [`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8) Thanks [@Custard7](https://github.com/Custard7)! - Support issuer-scoped idempotency keys on ordinary single inbox issuance by reusing the existing durable batch admission, leases and encrypted replay records. Unkeyed and managed-refresh requests retain their existing paths. A batch `requestId` may still be any string, including one starting with `inbox.issue:`: keyed single calls are told apart from batches by an operation stored on their job, not by the request id. Replay records of keyed items (batch or single) now bind the item to the tenant and domain it was issued in: reusing an item key with the same body from another tenant or domain is refused as `IDEMPOTENCY_MISMATCH` instead of replaying the original receipt. A record stored before this version is read in its job's context while that job is unfinished; otherwise a batch item still compares its body alone with it, as before, until it expires (24 hours for receipts), and a keyed single call does not get it replayed: the same body is answered as unconfirmed (retry the same key), a different body as a mismatch. Keyed ordinary requests require the existing inbox queue configuration. Each keyed request keeps one durable decision (a new `InboxBatchRequest` node with a uniqueness constraint on `id`, created on start like the existing inbox batch constraints; no existing data is rewritten): of the items admitted for a request before a delivery, a refusal or a replayed success, at most one may issue, and the decision is removed only after every job of the request is gone. Deployment precondition, in two parts: (1) every HTTP and queue process runs this version, and (2) every keyed single-call item admitted before that is settled. A queue worker of an earlier version does not check the decision, and a job admitted by an earlier build carries no ordinal. Nothing in the service reports either part. Part 1 can only be read from the deployment itself. For part 2 only, this query counts the unsettled items of jobs that carry no ordinal (0 = none left): `MATCH (b:InboxBatch)-[:HAS_ITEM]->(i:InboxBatchItem) WHERE b.requestId STARTS WITH 'inbox.issue:' AND b.requestSeq IS NULL AND i.state IN ['QUEUED', 'PROCESSING'] RETURN count(i)`. It also counts a batch whose own `requestId` starts with that prefix, so it can over-count, never under-count. It says nothing about part 1, and it does not see a job that already carries an ordinal, whichever build admitted it.

- [#2176](https://github.com/learningeconomy/LearnCard/pull/2176) [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP access is chosen in ConsentFlow terms. `terms.hcp.categories` is the person's pick from the contract's HCP section, and HCP grants made from a ConsentFlow contract follow it. The confirmation screen for a `?contract=` link has category toggles, and consenting issues the grant from those terms. Terms with no `hcp` keep the contract's access.

- [#2193](https://github.com/learningeconomy/LearnCard/pull/2193) [`9b171e7fa5c5ee933c9b6b9f0465ae0bfbdc1f6f`](https://github.com/learningeconomy/LearnCard/commit/9b171e7fa5c5ee933c9b6b9f0465ae0bfbdc1f6f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let MCP hosts sign in to HCP in production (LC-2464). The brain gets an `hcpAuth` Lambda that serves an OAuth authorization server and the MCP endpoint on each `auth.<tenant>` host listed in `HCP_OAUTH_TENANTS` (none by default). Access tokens are ES256 `at+jwt` signed by a KMS key, with a JWKS published from its public key. Clients can identify themselves with a Client ID Metadata Document URL, or register dynamically while `HCP_OAUTH_DCR_ENABLED` is on. Pending sign-ins and codes live in Redis. Rotating refresh tokens are stored hashed in Neo4j: a new refresh token is handed out only once its rotation has committed, a retried refresh within 30 seconds gets the same answer while the grant is still live, other reuse revokes that token family, and refresh never outlives the grant. A retried refresh within that window only gets the cached pair when it asks for the same scope; otherwise it is `invalid_scope`. CIMD fetches refuse `client_id` URLs whose host is a special-use IP literal before connecting. A tenant record must be an `auth.<tenant>` host with its MCP endpoint at `/mcp` and an https consent origin. The app adds a `/connect-app` consent page where the person picks 1, 4 (the default) or 24 hours, or opts in separately to ongoing access.

- [#2205](https://github.com/learningeconomy/LearnCard/pull/2205) [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0) Thanks [@goblincore](https://github.com/goblincore)! - Add template-scoped Recognition draft grants and a typed draft operation. Authorized agents can store a short-lived badge nomination for a published template owned by the issuing profile.

- [#2205](https://github.com/learningeconomy/LearnCard/pull/2205) [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0) Thanks [@goblincore](https://github.com/goblincore)! - List published badge templates for Recognition draft grants. The list applies the same ownership and permission checks as draft creation.

### Patch Changes

- [#2090](https://github.com/learningeconomy/LearnCard/pull/2090) [`255ace160f246e5553b3e98ba6ce75a01a12a6e2`](https://github.com/learningeconomy/LearnCard/commit/255ace160f246e5553b3e98ba6ce75a01a12a6e2) Thanks [@Custard7](https://github.com/Custard7)! - An organisation profile can create a delegate grant that lets a service holding its own did:key issue through `inbox.issue` and the signing-authority contract write as that profile, revocable by the owner. Existing grant routes and authentication are unchanged.

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`85310a5b883bfb9fb251e9ea137a28af91b09814`](https://github.com/learningeconomy/LearnCard/commit/85310a5b883bfb9fb251e9ea137a28af91b09814), [`ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2`](https://github.com/learningeconomy/LearnCard/commit/ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/types@7.1.0
    - @learncard/mcp@1.1.0
    - @learncard/helpers@2.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/credential-library@3.0.1
    - @learncard/core@11.0.1
    - @learncard/did-web-plugin@2.0.1
    - @learncard/didkey-plugin@2.0.1
    - @learncard/didkit-plugin-node@1.0.1
    - @learncard/encryption-plugin@2.0.1
    - @learncard/learn-card-plugin@2.0.1
    - @learncard/vc-plugin@2.0.1
    - @learncard/vc-templates-plugin@2.0.1
    - @learncard/crypto-plugin@3.0.1
    - @learncard/dynamic-loader-plugin@2.0.1
    - @learncard/expiration-plugin@2.0.1

## 5.4.0

### Minor Changes

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Let people choose whether an app adds credentials directly or only suggests them (LC-2423). A contract write category may set `canWrite: false` (missing means true); terms keep the per-category boolean and add `write.credentials.canWrite[category]`. A write lands directly only when the person allowed the category, their `canWrite` is not false, and the contract's is not false; otherwise it lands as a suggestion: a pending credential with a `suggest` transaction and a `CREDENTIAL_SUGGESTED` notification. This covers writes, auto-boosts and refreshes. Senders can force a suggestion with `writeCredentialToContract(..., { mode: 'suggest' })`. Holders accept with `acceptCredential` or dismiss with the new `dismissContractSuggestion(credentialUri)` (a `dismiss` transaction). `getConsentFlowCredentials` returns only direct writes unless `actions` asks for suggestions, so the app's sync never accepts a suggestion. `contractWriteMode` in `@learncard/helpers` gives the effective mode, and a `canWrite` change is classified (true to false is relaxed, false to true is expanded_optional, with existing holders kept at suggest). The consent screen shows Off / Suggest only / Add directly per write category and starts new consents at Suggest only; the contract builder adds write categories with `canWrite: false` and an "Add directly" setting.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add HCP Draft 3 §10.3 MCP tools (Unit 2) under `src/hcp/mcp/`: six tools on Streamable HTTP `/mcp`, authorized by Unit 1 grant-bound bearers (no `grantId` in tool args). Reuses `@learncard/mcp` createMcpServer; `hcp_reportSharing` returns not-implemented.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add HCP Draft 3 MCP Unit 3 conformance suite: §10.2 `example.hcp/hcp` on initialize, LC-adapted `/.well-known/hcp-configuration`, and `conformance.test.ts` / `CONFORMANCE.md`. Official `conformsTo` / `bindings` Part URIs remain unclaimed (§18.1).

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth consent is now DID-authenticated. `/oauth/authorize` hands off to the LearnCard app's `/hcp/connect?oauth_request=<ticket>` (an HS256 ticket naming the client, its derived DID and the scopes). Allow calls the new `hcp.v1.oauth.approve({ ticket })` (DID auth), which issues a fresh 1-hour grant from the signed-in subject to the OAuth client's keyless DID `did:web:<AS host>:hcp:oauth-clients:<client_id>` (superseding an earlier one to the same client with the same scopes, so a re-login gets a full hour) and returns the AS's `/oauth/consent/complete?assertion=` URL. Don't allow calls the new `hcp.v1.oauth.deny({ ticket })`. The AS binds the code only from that signed assertion. Once the client and its registered redirect_uri are validated, consent errors (including Don't allow) redirect there with `error` and `state` (RFC 6749 §4.1.2.1) instead of a JSON 400, so `claude mcp login` fails fast. The typed subject/grant form is dev-only (`devTypedConsent`, refused in production). Adds `useHcpOAuthApprove`, `useHcpOAuthDeny` and an OAuth mode for the consent screen, and `HCP_MCP_DEV_STORE=neo4j` and `HCP_OAUTH_ISSUER_URL` for the local MCP dev server.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add HCP OAuth Unit 1: Authorization Server + Protected Resource Metadata (RFC 9728) + RS probe so an access token represents an HcpV1Grant (Draft 3 §13.5). Standalone Express AS under `src/hcp/oauth/`; MCP tools come in Unit 2.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - `hcp.v1.entries.accept` now takes the `version` the person reviewed and, in both stores, only activates the entry if it is still `suggested` at that version. A suggestion revised mid-review fails with `version-conflict` instead of activating different content, and the suggestion-accepted audit event names the version actually accepted. My info passes the displayed version.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add the HCP v1 access log (LC-2422). Every `hcp.v1.entries.query` and `entries.get` now records a Draft 3 `context.read` event with what it disclosed (entry ids, versions, `useUntil`), its purpose and retrieval id, before returning; if the event cannot be recorded, the read fails. A client refused a read under its own grant records the LearnCard event `https://learncard.com/hcp/v1/events/read-denied` (`data.reason: 'outside-grant'`); another app presenting that grant is logged too (`data.reason: 'not-grant-client'`) and gets the same `scope-denied`. `audit.list` returns both to the person, and the app's Activity tab shows them as plain sentences, such as "Demo Tutor saw your Goals and Learning".

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add HCP v1 to the brain service (LC-2419): a versioned `hcp.v1` tRPC router, also under `/hcp/v1/*` in OpenAPI, that implements HCP 2.0 Draft 3 context operations (create, query, get, revise, withdraw), subject-issued grants for agent DIDs, an audit log and export. Categories may be registered or custom (URIs), and errors carry the HCP Core error as `data.hcp` (`{ type, detail }`). Each entry or grant change commits with its audit event in one transaction, and deleting a profile deletes all of its HCP data. v1 keeps its own schemas, service, store and `HcpV1*` Neo4j labels, so a later version can sit beside it and v1 can be removed alone. For a Management Client there is also `hcp.v1.entries.list` (LearnCard addition): the person's own entries plus the Context Subject id to name when creating one, with no audit event.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Issue HCP grants from ConsentFlow contracts (LC-2421). A contract may carry an optional HCP section (`contract.hcp`: the agent DIDs allowed to act under it, categories, read actions, purposes and a duration). `hcp.v1.grants.offer` resolves what allowing would grant, with the contract's name and owner profile; `hcp.v1.grants.create` with `source: { type: 'consentflow', contractUri, contractVersion }` issues a grant that stores the resolved access and pins the contract version. A narrowing contract version applies to existing grants at once; a widening one waits until the person allows the contract again, which replaces the earlier grant. HCP grants create no ConsentFlow terms, and HCP changes never move terms holders. `classifyHcpChange` in `@learncard/helpers` classifies HCP section changes. The app's `/hcp/connect?contract=<uri>` link shows the contract owner's name instead of the unverified warning; the existing parameter link still works.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP writes from apps land as suggestions by default (LC-2423). A grant gets `canWrite` (direct grants only, with a `write` action; contract grants never); without it a client's create stores the entry as `suggested`, which no client can read until the person accepts it with the new `hcp.v1.entries.accept`, and the client's disclosure says `suggested: true`. Dismissing is a withdraw. The app's My info shows suggestions with Accept and Dismiss, and Activity says when an app suggested something and when it was accepted.

- [#2121](https://github.com/learningeconomy/LearnCard/pull/2121) [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2373] Attach referral-scoped outcomes with recipient-side verification. Add and remove selected outcomes from referral cards and Privacy & Data without changing category-wide sharing or sharing with other referrals. Expose outcome selections in consent data and derive proof, status, expected-issuer labels, and recognized issuer names independently of uploaded claims.

    Bind positive recipient labels to the consenting learner and omit unproven registry names. Validate credential storage references, cap selections at 100, honor category filters, and record atomic audit deltas. Idempotent retries report unchanged state without duplicate events.

    Use localized outcome-specific notifications and recheck queued attachment references against current selections. Omit issuer names for foreign or missing learner subjects, document current-DID attribution limits, and allow learners to remove legacy outcome references without admitting new unsupported attachments.

    List the referral outcome attach and detach methods in the CLI's offline catalog. Both require `--write`.

### Patch Changes

- [#2173](https://github.com/learningeconomy/LearnCard/pull/2173) [`ae47a530937d58e65bbb3f8d2bac16d2eabdcc3d`](https://github.com/learningeconomy/LearnCard/commit/ae47a530937d58e65bbb3f8d2bac16d2eabdcc3d) Thanks [@gerardopar](https://github.com/gerardopar)! - Configure the trusted LearnCloud origin for LearnCard staging and production so readable delivery can retrieve consented encrypted credentials without permitting cross-environment storage origins.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP contract grants can be tied to the person's ConsentFlow terms with `source.termsUri`. The grant and its OAuth bearer tokens work only while those terms are live and unexpired (withdrawn or expired terms give 401 `revoked_grant`), read fresh on each use. The OAuth resource server now applies the contract's current section to contract grants too. An `access` selection on a contract grant is intersected with the contract's HCP section instead of being ignored.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth/MCP CodeQL hardening (LC-2419): rate-limit `POST /mcp`, `GET /oauth/authorize`, and `GET /.well-known/oauth-authorization-server`; parse Bearer tokens without a backtracking regex; tighten a unit assertion that tripped incomplete URL sanitization.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth keeps dynamically registered clients in the HCP store (Neo4j `HcpV1OAuthClient`), so an AS restart no longer turns a registered client into `invalid_client`. Pending authorizations and codes stay in memory. Every `invalid_client` response now carries an `error_description` telling the client to register again.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth spec and client compatibility: an empty or missing `scope` now defaults to the minimal read set (`hcp:general_preferences:read`) instead of every supported scope; loopback redirect URIs (127.0.0.1, [::1], localhost) match on any port (RFC 8252 §7.3) with scheme, host, path and query still exact; authorization responses and error redirects carry `iss` (RFC 9207) and AS metadata advertises `authorization_response_iss_parameter_supported`; every 401/403 Bearer challenge names `scope`; AS metadata drops the non-standard `require_resource`.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP OAuth re-login supersedes the earlier same-client, same-scope grant only after a successful code-to-token exchange. An abandoned code or failed exchange leaves the working grant usable; supersede is a conditional, idempotent revocation of strictly older grants, so overlapping exchanges converge on the newest grant without an in-process lock.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Make dismissing an unclaimed contract suggestion terminal. Claim and dismiss take the same credential lock and check in the same statement as their write, so claiming a dismissed delivery is rejected ("Credential was dismissed"), a concurrent claim and dismiss cannot both succeed, and a retried acceptance of an already-accepted credential still succeeds.

- [#2089](https://github.com/learningeconomy/LearnCard/pull/2089) [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - HCP v1: a suggest-only client's revise or withdraw now checks that the entry is still a suggestion inside the store's atomic write, in both stores. A stale request that lands after the subject accepted the suggestion no longer deletes the accepted entry or turns it back into a suggestion. Withdrawing an already-withdrawn suggestion still succeeds, and direct writers are unchanged.

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`bd042b460e5109f0b3fc49baedb48314194c61a5`](https://github.com/learningeconomy/LearnCard/commit/bd042b460e5109f0b3fc49baedb48314194c61a5), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d), [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d)]:
    - @learncard/types@7.0.0
    - @learncard/helpers@2.0.0
    - @learncard/credential-library@3.0.0
    - @learncard/core@11.0.0
    - @learncard/crypto-plugin@3.0.0
    - @learncard/did-web-plugin@2.0.0
    - @learncard/didkey-plugin@2.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/didkit-plugin-node@1.0.0
    - @learncard/dynamic-loader-plugin@2.0.0
    - @learncard/email-templates@2.0.0
    - @learncard/encryption-plugin@2.0.0
    - @learncard/expiration-plugin@2.0.0
    - @learncard/learn-card-plugin@2.0.0
    - @learncard/mcp@1.0.0
    - @learncard/partner-connect-core@1.0.0
    - @learncard/vc-plugin@2.0.0
    - @learncard/vc-templates-plugin@2.0.0

## 5.3.0

### Minor Changes

- [#2115](https://github.com/learningeconomy/LearnCard/pull/2115) [`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6) Thanks [@goblincore](https://github.com/goblincore)! - Add an optional `exclude` filter to managed boost pagination. Omit boosts with a matching name or category before selecting a page. Each exclusion accepts an exact string, a list, or a regular expression. Missing field values remain eligible, and exact exclusions preserve slash-delimited strings over tRPC. Existing queries retain their matching behavior.

- [#2126](https://github.com/learningeconomy/LearnCard/pull/2126) [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7) Thanks [@goblincore](https://github.com/goblincore)! - Allow authorized referrers to add a new reference to an existing live consent. Record the change in consent history and the integration feed. Email invitations require explicit learner acceptance before attaching the new reference.

- [#2092](https://github.com/learningeconomy/LearnCard/pull/2092) [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294) Thanks [@Custard7](https://github.com/Custard7)! - Add optional external consent bindings and opt-in revision/hash expectations to contract credential writes. Compare expectations inside the existing locked consent delivery gate and retain cleanup on rejected delivery. Calls without expectations retain existing authorization behavior.

- [#2037](https://github.com/learningeconomy/LearnCard/pull/2037) [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6) Thanks [@gerardopar](https://github.com/gerardopar)! - Add opt-in readable delivery for new or existing organization recipients before first consent, including encrypted agent-key custody, scoped reads of selected full credentials or legacy summaries, disablement, and learner disclosure. Organizations explicitly opt in after key custody and trusted storage origins are configured. Outcome summaries include bounded proof/status/date verification and contract-aware issuer trust labels, including an explicit unverified fallback.

- [#2108](https://github.com/learningeconomy/LearnCard/pull/2108) [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc) Thanks [@gerardopar](https://github.com/gerardopar)! - Configure referral contracts, recipients, outcome writers and integration handoffs with `org apply`. Check all existing programs for blocked changes before creating recipients, enabling readable delivery or writing referral contracts. Before first consent, owners can publish audience and contract terms changes together atomically.

- [#2125](https://github.com/learningeconomy/LearnCard/pull/2125) [`879f61c866a8e05976c95d95579fef075bd37162`](https://github.com/learningeconomy/LearnCard/commit/879f61c866a8e05976c95d95579fef075bd37162) Thanks [@goblincore](https://github.com/goblincore)! - Allow a new contract request after denial, cancellation, or the end of an accepted consent. Give each sender separate rolling 30-day allowances for direct requests and email attachments to the same profile and contract. Each allowance defaults to three. Exact pending retries reuse the current request ID. Direct sends preserve a different sender’s pending email invitation. Learners can review and act on each request by ID. If the learner accepts the email invitation, the overlapping direct request keeps its ID in the sender’s history. A pending direct request closes as cancelled. An existing denial or cancellation keeps its original status and event. If the learner accepts the direct request, the email invitation stays redacted and reads as pending to its sender until it expires, unless the sender cancels it.

### Patch Changes

- [#2091](https://github.com/learningeconomy/LearnCard/pull/2091) [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d) Thanks [@gerardopar](https://github.com/gerardopar)! - Build consent contract read categories for specific tenant profile fields with requestProfileFields. Ongoing field grants replace the current answer when it changes and reject out-of-order updates using server-reserved, clock-independent answer revisions.

- [#2086](https://github.com/learningeconomy/LearnCard/pull/2086) [`70ae9d27efd1ce69de02adeb00633c7a76f59fa5`](https://github.com/learningeconomy/LearnCard/commit/70ae9d27efd1ce69de02adeb00633c7a76f59fa5) Thanks [@Custard7](https://github.com/Custard7)! - Restrict user DID profile aliases to the configured authority, allowing the localhost fallback only in offline mode without a configured domain and with a defined port. Preserve encoded and decoded local authorities without trusting foreign hosts.

- [#2135](https://github.com/learningeconomy/LearnCard/pull/2135) [`a08f1f4b915777984cab960e16b4b217c979c8b5`](https://github.com/learningeconomy/LearnCard/commit/a08f1f4b915777984cab960e16b4b217c979c8b5) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2212] Auto-tag all Serverless Framework Lambdas with `sprinto=prod|notprod` for compliance scoping

- [#2171](https://github.com/learningeconomy/LearnCard/pull/2171) [`e1f54f50ebd50b89d5a95cb906819a7ef56ed5c7`](https://github.com/learningeconomy/LearnCard/commit/e1f54f50ebd50b89d5a95cb906819a7ef56ed5c7) Thanks [@Custard7](https://github.com/Custard7)! - fix: [LC-2212] Drop `sprinto` stackTags; keep function-level tags only

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/helpers@1.8.4
    - @learncard/credential-library@2.1.11
    - @learncard/core@10.0.1
    - @learncard/did-web-plugin@1.1.48
    - @learncard/didkey-plugin@1.2.1
    - @learncard/didkit-plugin@1.11.1
    - @learncard/didkit-plugin-node@0.3.14
    - @learncard/encryption-plugin@1.2.4
    - @learncard/learn-card-plugin@1.2.48
    - @learncard/vc-plugin@1.7.4
    - @learncard/vc-templates-plugin@1.1.48
    - @learncard/crypto-plugin@2.0.1
    - @learncard/dynamic-loader-plugin@1.1.48
    - @learncard/expiration-plugin@1.2.48

## 5.2.0

### Minor Changes

- [#2095](https://github.com/learningeconomy/LearnCard/pull/2095) [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317) Thanks [@goblincore](https://github.com/goblincore)! - `sendContractRequest` accepts `targetEmail` as an alternative to `targetProfileId`. An email-addressed request is stored as an invite, always answers `{ requestId, status: 'pending' }`, and becomes an ordinary request when a profile verifies that email. The sender sees only the email, never the profile or DID, until the request is accepted.

    Add the `contract-request-invite` email template, sent when the address has no account (at most 3 per contract and address per day). Invites expire after 30 days through the daily maintenance job; `getContractRequest`, `getContractSentRequests` and `cancelContractRequest` cover invites that are not attached to a profile yet.

- [#2094](https://github.com/learningeconomy/LearnCard/pull/2094) [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81) Thanks [@goblincore](https://github.com/goblincore)! - **Breaking:** `sendContractRequest` now returns `{ requestId, status }` instead of `true`.

    Add `getContractRequest(contractUri, requestId)` to read one contract request by its request ID, and let `cancelContractRequest` take `{ requestId }` instead of a target profile ID. `getContractSentRequests` rows gain `target` and may omit `profile`.

    Prepare for requests addressed to an email: a request marked `addressedByEmail` shows only the email to other parties until it is accepted, in `getContractRequest`, `getContractSentRequests`, `getRequestStatusForProfile` and the decision notifications. Request status gains `expired`.

- [#2095](https://github.com/learningeconomy/LearnCard/pull/2095) [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317) Thanks [@goblincore](https://github.com/goblincore)! - Add the `request_expired` integration event for contract requests sent to an email that expire, and send `request_sent` and `request_cancelled` integration events for those requests before they reach a profile. Integration events for a request sent to an email carry no `subject` until the request is accepted, and look the same whether or not the email has an account.

- [#2069](https://github.com/learningeconomy/LearnCard/pull/2069) [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27) Thanks [@goblincore](https://github.com/goblincore)! - Add the Integration change feed. Consent and request events are fanned out to one thin, ordered `IntegrationEvent` record per subscribed Integration (owner, writers, data recipients and the requester), with a per-Integration sequence number. The new `getIntegrationEvents` route (`GET /integration/{id}/events`) pages the feed with an opaque cursor and returns `latestCursor`. Records are kept for 30 days; an older cursor is rejected with `CURSOR_EXPIRED` (HTTP 409). Fan-out runs inline and in the contract-events worker; retention runs in the daily maintenance job (Lambda and Docker).

- [#2070](https://github.com/learningeconomy/LearnCard/pull/2070) [`cad95b60227e1b99ffaaad07406ccc0366b08555`](https://github.com/learningeconomy/LearnCard/commit/cad95b60227e1b99ffaaad07406ccc0366b08555) Thanks [@goblincore](https://github.com/goblincore)! - Add the state-change events and the connections snapshot that a feed-only Integration needs. New integration-only events (no profile notifications): `contract_retired` and one `consent_withdrawn` with reason `contract_retired` per withdrawn terms when a contract is retired; `consent_paused` with reason `needs_reconsent` per terms paused by a contract update; `consent_suspended` when a re-consent deadline passes; and `consent_expired` when a consent's own `expiresAt` passes or the `expiresAt` of the contract version the consenter accepted passes, the same rule `getConsentedDataForDid` applies (found by a new index-backed scan in the consentFlowDeadline job, Lambda and Docker; the terms status is not changed). Each expiry instant emits once (event id `<termsId>:expired:<expiresAt>`), so a consent that is renewed and expires again emits `consent_expired` again. A contract's pending events are now fanned out oldest first so its feed keeps the order things happened. The new `getContractConnections` route (`GET /consent-flow-contracts/connections`, scope `contracts-data:read`, owner or data recipient) pages the current connections of a contract — identifiers, status and referral reference only, with the same expiry rule — so a client can snapshot, follow the feed from `latestCursor`, and re-snapshot on `CURSOR_EXPIRED`.

- [#2069](https://github.com/learningeconomy/LearnCard/pull/2069) [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27) Thanks [@goblincore](https://github.com/goblincore)! - Add contract-event webhook configuration to Integrations. The new `setIntegrationWebhook` route (`POST /integration/{id}/webhook`) sets, replaces or removes (`null`) the webhook URL, which must be an `http` or `https` URL, and returns the signing secret once, when the first URL is set. `updateIntegration` accepts `contractEventsEnabled`; setting it to `false` stops both new feed records and delivery of records that are already queued. Integrations expose `webhookUrl`, `hasWebhookSecret` and `contractEventsEnabledAt`. The new `rotateIntegrationWebhookSecret` route replaces the signing secret, returns the new one once and keeps the previous secret valid for 24 hours. Secrets are stored encrypted and are never returned by a read route. Adds the `IntegrationEvent` validators used by the upcoming change feed.

- [#2081](https://github.com/learningeconomy/LearnCard/pull/2081) [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f) Thanks [@goblincore](https://github.com/goblincore)! - Tell integrations when a consent category's `shareUntil` date passes. The consentFlowDeadline job now emits an integration-only `consent_updated` event with `reason: "share_until_passed"` (event id `<termsId>:share_until:<category>:<shareUntil>`, one per category and date, no profile notification). The record carries the category name in a new optional `category` field. The consent stays live; only that category's shared data stops being returned by the data reads. Terms now carry a derived `nextShareUntil` (earliest future `shareUntil` among shared categories, indexed), set by every terms write and filled for existing consents by a one-off, resumable backfill in the same job, so the job never scans all consents.

- [#2069](https://github.com/learningeconomy/LearnCard/pull/2069) [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27) Thanks [@goblincore](https://github.com/goblincore)! - Deliver Integration change-feed records to the Integration's webhook URL. Each POST body is the feed record and carries `X-LearnCard-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + body)>` (a second `v1` for the previous secret during rotation), plus `X-LearnCard-Event-Id` and `X-LearnCard-Delivery`. Delivery runs in the contract-events worker with leases and the outbox retry policy (12 attempts within 24 hours; 4xx other than 408, 425, 429 is final) and never removes a record from the feed. The new `sendIntegrationTestEvent` route sends a signed `integration.test` event and reports the result.

- [#2075](https://github.com/learningeconomy/LearnCard/pull/2075) [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22) Thanks [@goblincore](https://github.com/goblincore)! - Let a client that holds only an API token set up and check an Integration's webhook. New route `getIntegrationWebhook` (`GET /integration/{id}/webhook`, scope `integrations:read`, owner only) returns `IntegrationWebhookStatus`: the URL, its `state` (`active`, `failing` or `disabled`), `lastSuccessAt`, `lastFailureAt` and `lastFailureReason` (a fixed code such as `http_401`, `timeout`, `network_error`, or `invalid_webhook` for a redirect or an unsafe address — never a URL or a response body), `pendingDeliveries` and `retryingDeliveries`, `hasSecret`, `secretVersion` (0 without a secret, 1 for the first, plus 1 per rotation) and `previousSecretExpiresAt`; never a secret. Webhook delivery and test pings record the outcome of every attempt for this read, and replacing the webhook URL starts with empty health. `sendIntegrationTestEvent` now returns `{ delivered, httpStatus, latencyMs, error }` (`status` was renamed to `httpStatus`) and is limited to 10 test events per Integration per minute (`TOO_MANY_REQUESTS` beyond that).

### Patch Changes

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

- [#2045](https://github.com/learningeconomy/LearnCard/pull/2045) [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586) Thanks [@goblincore](https://github.com/goblincore)! - Stop installing the backend services and React Native tooling with the SDK.

    - `@learncard/network-brain-client` and `@learncard/learn-cloud-client` no longer depend on `@learncard/network-brain-service` / `@learncard/learn-cloud-service`. Workspace development continues to resolve their source without a build. Release manifest preparation removes that source-only development condition, so published entry points use built JavaScript and bundled declarations under both default and development conditions. The brain client bundles its helper runtime dependencies in ESM and CommonJS. The declarations contain the router types they need, so consumers type-check without the server packages. `@learncard/learn-cloud-client` also exports `Filter`, which `@learncard/learn-cloud-plugin` now imports from there.
    - `@learncard/core`, `@learncard/crypto-plugin` and `@learncard/lca-api-plugin` no longer depend on `isomorphic-webcrypto`, which pulled in Expo and React Native through its optional dependencies. They use the platform's `globalThis.crypto` (Node.js 20+, every current browser). **Breaking for environments without WebCrypto** (React Native, Node.js 18 and older): they must now load a WebCrypto polyfill before initializing LearnCard; `learnCard.invoke.crypto()` throws a clear error if it is missing.
    - `@learncard/types` declares the `zod-openapi` type augmentation imported by its published development sources, so client types also resolve with the development condition enabled.
    - The service packages publish only `dist`, `README.md` and `CHANGELOG.md`.

    The WebCrypto requirement is a major release for `core`, `crypto-plugin`, and the public entry points that initialize LearnCard: `init`, `lca-api-plugin`, `react`, `holder-continuity`, and `create-http-bridge`. Changesets otherwise propagates internal dependency updates as patches; explicit majors prevent existing compatible ranges from silently losing the polyfill. The CLI already requires Node.js 20+. Plugins that call WebCrypto directly, including `sd-jwt-vc`, `openid4vc`, `linked-claims`, and `learn-cloud`, also require the platform API or a consumer-provided polyfill before use; loading core no longer supplies it. Only callers of `learnCard.invoke.crypto()` receive the explicit missing-WebCrypto error; direct callers can fail with a native error. Packages that only reference core/plugin types do not acquire a new runtime requirement.

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/types@6.2.0
    - @learncard/email-templates@1.4.0
    - @learncard/didkey-plugin@1.2.0
    - @learncard/didkit-plugin@1.11.0
    - @learncard/core@10.0.0
    - @learncard/crypto-plugin@2.0.0
    - @learncard/credential-library@2.1.10
    - @learncard/helpers@1.8.3
    - @learncard/did-web-plugin@1.1.47
    - @learncard/didkit-plugin-node@0.3.13
    - @learncard/encryption-plugin@1.2.3
    - @learncard/learn-card-plugin@1.2.47
    - @learncard/vc-plugin@1.7.3
    - @learncard/vc-templates-plugin@1.1.47
    - @learncard/dynamic-loader-plugin@1.1.47
    - @learncard/expiration-plugin@1.2.47

## 5.1.1

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1
    - @learncard/credential-library@2.1.9
    - @learncard/core@9.4.46
    - @learncard/helpers@1.8.2
    - @learncard/did-web-plugin@1.1.46
    - @learncard/didkey-plugin@1.1.46
    - @learncard/didkit-plugin@1.10.12
    - @learncard/didkit-plugin-node@0.3.12
    - @learncard/encryption-plugin@1.2.2
    - @learncard/learn-card-plugin@1.2.46
    - @learncard/vc-plugin@1.7.2
    - @learncard/vc-templates-plugin@1.1.46
    - @learncard/crypto-plugin@1.1.46
    - @learncard/dynamic-loader-plugin@1.1.46
    - @learncard/expiration-plugin@1.2.46

## 5.1.0

### Minor Changes

- [#2004](https://github.com/learningeconomy/LearnCard/pull/2004) [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c) Thanks [@rhen92](https://github.com/rhen92)! - Track the outcome of account-level guardian approval emails (LC-2289). Adds `getGuardianApprovalStatus` (sending / accepted / failed / unknown, plus resend availability) and an additive `status: 'accepted'` field on the `sendGuardianApprovalEmail` response. `sendGuardianApprovalEmail` is now serialized and rate-limited: it returns `CONFLICT` while a send is in flight and `TOO_MANY_REQUESTS` during the resend cooldown or once the hourly attempt limit is reached, and it returns `BAD_REQUEST` for profiles that are not awaiting guardian approval. Each new approval email invalidates links from earlier sends, so `approveGuardianRequest` rejects superseded tokens with `BAD_REQUEST`. The app validates the guardian address format during onboarding and in the resend modal, says so on the onboarding completion screen when the email could not be sent, and shows the pending-approval banner in the dashboard recovery-banner slot (taking priority over it) with the real email status plus resend and email correction through the existing consent modal. The banner clears itself once the guardian approves.

### Patch Changes

- [#1983](https://github.com/learningeconomy/LearnCard/pull/1983) [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2288] Recover credential claims in place without false expiration errors or duplicate issuance, preserving confirmed save and refresh progress.

    Expose claim reconciliation in CLI method and capability discovery, and require `call --write` because reconciliation can finish acceptance and usage accounting.

- [#2004](https://github.com/learningeconomy/LearnCard/pull/2004) [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c) Thanks [@rhen92](https://github.com/rhen92)! - fix: [LC-2289] Show accurate guardian approval email status and support resend during onboarding

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/types@6.1.0
    - @learncard/credential-library@2.1.8
    - @learncard/didkit-plugin-node@0.3.11
    - @learncard/core@9.4.45
    - @learncard/helpers@1.8.1
    - @learncard/did-web-plugin@1.1.45
    - @learncard/didkey-plugin@1.1.45
    - @learncard/encryption-plugin@1.2.1
    - @learncard/learn-card-plugin@1.2.45
    - @learncard/vc-plugin@1.7.1
    - @learncard/vc-templates-plugin@1.1.45
    - @learncard/crypto-plugin@1.1.45
    - @learncard/dynamic-loader-plugin@1.1.45
    - @learncard/expiration-plugin@1.2.45

## 5.0.0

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

- [#1872](https://github.com/learningeconomy/LearnCard/pull/1872) [`3505f004376543ff4c723921868e17c400142884`](https://github.com/learningeconomy/LearnCard/commit/3505f004376543ff4c723921868e17c400142884) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Install python3, make, and g++ during `bun install` in the shared monorepo Docker image so linux/arm64 builds can compile native addons (utf-8-validate) via node-gyp.

- [#1959](https://github.com/learningeconomy/LearnCard/pull/1959) [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529) Thanks [@Custard7](https://github.com/Custard7)! - Use server-bound public status coordinates for managed credential sends, preserving status descriptors across credential versions. Add the managed status repair contract.

    Support external HTTPS Bitstring Status Lists for managed issuance, publication and repair without reserving external indexes. Preserve template-provided status descriptors and report statusManagement separately from the signed refresh receipt. Managed lifecycle actions on external entries fail with a provider-specific precondition error rather than reporting a network-only revocation or suspension.

    Gate preparation-time status binding on client capability so existing clients can continue allocating status coordinates before signing. Preserve the selected mode across idempotent retries.

- [#1960](https://github.com/learningeconomy/LearnCard/pull/1960) [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2) Thanks [@Custard7](https://github.com/Custard7)! - Keep managed and signed-only send anchors limited to explicit public display metadata, disable request-input telemetry on credential routes, and remove signing-key debug output. Add bounded public update summaries and enumerated update reasons. Managed send request fingerprints now use a versioned server HMAC over public metadata only. The inline template's name is never copied to the anchor, but its category is copied when `display.category` is omitted, since consent-flow write authorization is keyed on a Boost's category and treats an absent one as unrestricted.

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`fea9c25ec76f230944a1713500a280c80e2a9cc0`](https://github.com/learningeconomy/LearnCard/commit/fea9c25ec76f230944a1713500a280c80e2a9cc0), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48), [`4caf6a99c7a204d7f211737190d85eeebe736eb0`](https://github.com/learningeconomy/LearnCard/commit/4caf6a99c7a204d7f211737190d85eeebe736eb0)]:
    - @learncard/types@6.0.0
    - @learncard/email-templates@1.3.0
    - @learncard/helpers@1.8.0
    - @learncard/vc-plugin@1.7.0
    - @learncard/encryption-plugin@1.2.0
    - @learncard/credential-library@2.1.7
    - @learncard/core@9.4.44
    - @learncard/did-web-plugin@1.1.44
    - @learncard/didkey-plugin@1.1.44
    - @learncard/didkit-plugin@1.10.10
    - @learncard/didkit-plugin-node@0.3.10
    - @learncard/learn-card-plugin@1.2.44
    - @learncard/vc-templates-plugin@1.1.44
    - @learncard/crypto-plugin@1.1.44
    - @learncard/dynamic-loader-plugin@1.1.44
    - @learncard/expiration-plugin@1.2.44

## 4.1.3

### Patch Changes

- Updated dependencies [[`27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6`](https://github.com/learningeconomy/LearnCard/commit/27be1a449118c3c9b69f1fd961cf0b7fe3cbcdb6)]:
    - @learncard/types@5.24.2
    - @learncard/credential-library@2.1.6
    - @learncard/core@9.4.43
    - @learncard/helpers@1.7.3
    - @learncard/did-web-plugin@1.1.43
    - @learncard/didkey-plugin@1.1.43
    - @learncard/didkit-plugin@1.10.9
    - @learncard/didkit-plugin-node@0.3.9
    - @learncard/encryption-plugin@1.1.43
    - @learncard/learn-card-plugin@1.2.43
    - @learncard/vc-plugin@1.6.9
    - @learncard/vc-templates-plugin@1.1.43
    - @learncard/crypto-plugin@1.1.43
    - @learncard/dynamic-loader-plugin@1.1.43
    - @learncard/expiration-plugin@1.2.43

## 4.1.2

### Patch Changes

- Updated dependencies [[`c20460f6fef685272227f506f536b6811f90b8a0`](https://github.com/learningeconomy/LearnCard/commit/c20460f6fef685272227f506f536b6811f90b8a0)]:
    - @learncard/types@5.24.1
    - @learncard/email-templates@1.2.2
    - @learncard/credential-library@2.1.5
    - @learncard/core@9.4.42
    - @learncard/helpers@1.7.2
    - @learncard/did-web-plugin@1.1.42
    - @learncard/didkey-plugin@1.1.42
    - @learncard/didkit-plugin@1.10.8
    - @learncard/didkit-plugin-node@0.3.8
    - @learncard/encryption-plugin@1.1.42
    - @learncard/learn-card-plugin@1.2.42
    - @learncard/vc-plugin@1.6.8
    - @learncard/vc-templates-plugin@1.1.42
    - @learncard/crypto-plugin@1.1.42
    - @learncard/dynamic-loader-plugin@1.1.42
    - @learncard/expiration-plugin@1.2.42

## 4.1.1

### Patch Changes

- [#1887](https://github.com/learningeconomy/LearnCard/pull/1887) [`decc065dcc7ecf3a5aacd06850ed23356f528153`](https://github.com/learningeconomy/LearnCard/commit/decc065dcc7ecf3a5aacd06850ed23356f528153) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stop reporting expected `CONFLICT` tRPC errors (like re-consenting to a contract you've already consented to) to Sentry, the same way `BAD_REQUEST`, `NOT_FOUND` and `FORBIDDEN` are already filtered.

- [#1883](https://github.com/learningeconomy/LearnCard/pull/1883) [`9bca968ad4da81ce98674d0e1a3959956d7521ca`](https://github.com/learningeconomy/LearnCard/commit/9bca968ad4da81ce98674d0e1a3959956d7521ca) Thanks [@goblincore](https://github.com/goblincore)! - Sequence app credential activity and delivery graph writes to reduce Neo4j deadlocks, and avoid duplicate listing attribution when the listing is already the issuer.

- Updated dependencies [[`4ec92c41442b56341c1205e6ddd6ae784aecc990`](https://github.com/learningeconomy/LearnCard/commit/4ec92c41442b56341c1205e6ddd6ae784aecc990)]:
    - @learncard/didkit-plugin@1.10.7
    - @learncard/credential-library@2.1.4
    - @learncard/didkit-plugin-node@0.3.7

## 4.1.0

### Minor Changes

- [#1785](https://github.com/learningeconomy/LearnCard/pull/1785) [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104) Thanks [@gerardopar](https://github.com/gerardopar)! - Add campaign definitions, admin-managed metadata audiences, age-aware self-enrollment and shared engagement state. Expose typed campaign APIs and network plugin methods without enabling notification delivery or app rendering.

    Campaign audiences always exclude profiles with missing, empty, or malformed birthdays. Self-enrollment requires a known adult birthday.

    Require live or paused campaigns to be archived before deletion. Rejected campaign events leave profile properties unchanged, and audience metadata filters are limited to 20 keys.

- [#1730](https://github.com/learningeconomy/LearnCard/pull/1730) [`e0f4188b93fba5747f21cd50e0bd4a62fdf88d37`](https://github.com/learningeconomy/LearnCard/commit/e0f4188b93fba5747f21cd50e0bd4a62fdf88d37) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Amazon Nova 2 Multimodal Embeddings on Bedrock (`amazon.nova-2-multimodal-embeddings-v1:0`, us-east-1, 1024-d) for skill matching, side by side with the legacy Google `gemini-embedding-001` (768-d) index. With `SKILL_EMBEDDING_BEDROCK_ENABLED`, new and updated skills get Nova vectors (`GENERIC_INDEX`) in a versioned Neo4j property and vector index, and a locked, resumable backfill (`skill-embeddings:backfill`) re-embeds existing skills; legacy Google writes continue unchanged. Semantic search keeps reading the legacy index with Google query embeddings until `SKILL_EMBEDDING_BEDROCK_READ_ENABLED=true` switches it to the Nova index with `TEXT_RETRIEVAL` query embeddings; setting it back to `false` is the rollback. Query-embedding cache keys are scoped by model (and, for Nova, dimension and scheme), so the two read paths never share cached vectors (LC-2206).

- [#1777](https://github.com/learningeconomy/LearnCard/pull/1777) [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2245] Add issuer LinkedIn organization IDs, stable certification IDs, and opt-in localized social previews. Keep each preview bound to one encrypted presentation so a new share does not replace an earlier card; refresh metadata in place and recreate deleted references. Audit publisher and creation/update times, support owner/profile cleanup, preserve decryptable card URLs, and isolate private updates to their exact share record.

    Extract stable UUIDs from recognized LearnCard credential addresses to fit LinkedIn's certification ID field, retain other complete IDs only within the 80-character limit, and preserve family record identity independently of loaded pages. Use only eligible credential/achievement artwork for public previews, never recipient-photo fallbacks. Enable posting only after explicit preview publication succeeds and associate the disabled action with its consent explanation. Keep unresolved issuer placeholders out of LinkedIn organization names.

    Keep the share-preview request type in a type-only network-plugin import so consumers using `verbatimModuleSyntax` can typecheck.

### Patch Changes

- [#1785](https://github.com/learningeconomy/LearnCard/pull/1785) [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104) Thanks [@gerardopar](https://github.com/gerardopar)! - feat(campaigns): add audience management and shared engagement state [LC-2265]

- [#1827](https://github.com/learningeconomy/LearnCard/pull/1827) [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7) Thanks [@leif-squeak](https://github.com/apps/leif-squeak)! - Upgrade the pinned `zod` dependency to 4.6.6 to pick up the upstream security fix.

- Updated dependencies [[`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`4fae096473fd0824be1dd6aefb4a783062377104`](https://github.com/learningeconomy/LearnCard/commit/4fae096473fd0824be1dd6aefb4a783062377104), [`d93c1b15856f341b4bd36415bf39052de9b6b198`](https://github.com/learningeconomy/LearnCard/commit/d93c1b15856f341b4bd36415bf39052de9b6b198), [`d1708a1ce43f052862fedda2cf0d922a71ad1762`](https://github.com/learningeconomy/LearnCard/commit/d1708a1ce43f052862fedda2cf0d922a71ad1762), [`11f18bde5808075df401e17d2b3cc40a0cdbdac7`](https://github.com/learningeconomy/LearnCard/commit/11f18bde5808075df401e17d2b3cc40a0cdbdac7)]:
    - @learncard/types@5.24.0
    - @learncard/didkit-plugin@1.10.6
    - @learncard/credential-library@2.1.4
    - @learncard/helpers@1.7.1
    - @learncard/core@9.4.41
    - @learncard/did-web-plugin@1.1.41
    - @learncard/didkey-plugin@1.1.41
    - @learncard/didkit-plugin-node@0.3.6
    - @learncard/encryption-plugin@1.1.41
    - @learncard/learn-card-plugin@1.2.41
    - @learncard/vc-plugin@1.6.7
    - @learncard/vc-templates-plugin@1.1.41
    - @learncard/crypto-plugin@1.1.41
    - @learncard/dynamic-loader-plugin@1.1.41
    - @learncard/expiration-plugin@1.2.41

## 4.0.4

### Patch Changes

- [#1718](https://github.com/learningeconomy/LearnCard/pull/1718) [`d40cb07be34fbd7fcb078eadd84b0c0df97a937a`](https://github.com/learningeconomy/LearnCard/commit/d40cb07be34fbd7fcb078eadd84b0c0df97a937a) Thanks [@goblincore](https://github.com/goblincore)! - Import and edit spreadsheet recipients on the Issue page, issue through durable inbox batches, and recover interrupted runs from IndexedDB without resending successful or unconfirmed rows. Support standard Open Badges Evidence without requiring LearnCard extension contexts.

    All sends to specific people now require local IndexedDB recovery and Web Locks, including picker-only profile sends. Signing out clears local recovery records for privacy; accepted server work can continue. Restore issue lifecycle analytics, add dismissible saved-run reminders and receipt-only delivery checks, and reject edits to submitted rows with a clear message. Import XLSX content without counting formatting-only trailing ranges against row limits.

    Evidence attachments retain standard names and URLs but omit unsupported EvidenceFile, fileName, and fileType extensions in every issuance mode, including single sends. Changing credential type keeps recipient values for review instead of clearing imported data.

- [#1735](https://github.com/learningeconomy/LearnCard/pull/1735) [`c742ccf1bc1d28bd347b1a5cf2a2c6d69ba1d910`](https://github.com/learningeconomy/LearnCard/commit/c742ccf1bc1d28bd347b1a5cf2a2c6d69ba1d910) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Stamp the issuance date when issuing credentials from Boost templates (claim links, VC-API workflows, ConsentFlow autoboosts), so a stale or malformed template `issuanceDate`/`validFrom` no longer fails signing or back-dates new credentials. VC 2.0 credentials built from templates (including direct sends and inbox issuance) now get a fresh `validFrom` and drop any leftover `issuanceDate`, which DIDKit can't sign under the VC 2.0 context.

- [#1720](https://github.com/learningeconomy/LearnCard/pull/1720) [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c) Thanks [@goblincore](https://github.com/goblincore)! - Import spreadsheets from the Issue import modal and choose column mappings for independent grades, numeric credits, standard Evidence, awarded dates, and description text. Preserve source cells across type changes, zero credits across editor round trips, and the original awarded date independently of issuance time. Use shared field materialization in previews, queued issuance, and local profile signing without modifying signed credentials.

    The network plugin and brain-service now coerce declared OBv3/CLR credit fields to finite numbers and normalize awarded dates to UTC before signing. Blank credit and optional award-date fields are omitted; malformed nonblank fields are rejected (BAD_REQUEST in brain-service). Calendar days use midnight UTC, while timestamps require complete seconds and an explicit timezone. Offset spelling is normalized while preserving the instant; signed credentials are left unchanged.

    Bound XLSX archive expansion and member counts before spreadsheet parsing, isolate workbook parsing in a browser worker with a deadline, and stop CSV parsing at its row/column/cell budgets. Retry cold concurrent API/worker schema creation through Neo4j managed write transactions.

- Updated dependencies [[`bf329d9fb188f32fa715bfc7200397030ec9b385`](https://github.com/learningeconomy/LearnCard/commit/bf329d9fb188f32fa715bfc7200397030ec9b385), [`3231ed0b37d9af8c8e49c17f89b62778aec34f5c`](https://github.com/learningeconomy/LearnCard/commit/3231ed0b37d9af8c8e49c17f89b62778aec34f5c)]:
    - @learncard/types@5.23.2
    - @learncard/helpers@1.7.0
    - @learncard/credential-library@2.1.3
    - @learncard/core@9.4.40
    - @learncard/did-web-plugin@1.1.40
    - @learncard/didkey-plugin@1.1.40
    - @learncard/didkit-plugin@1.10.5
    - @learncard/didkit-plugin-node@0.3.5
    - @learncard/encryption-plugin@1.1.40
    - @learncard/learn-card-plugin@1.2.40
    - @learncard/vc-plugin@1.6.6
    - @learncard/vc-templates-plugin@1.1.40
    - @learncard/crypto-plugin@1.1.40
    - @learncard/dynamic-loader-plugin@1.1.40
    - @learncard/expiration-plugin@1.2.40

## 4.0.3

### Patch Changes

- [#1752](https://github.com/learningeconomy/LearnCard/pull/1752) [`cb54286a0d2bce596a3981f5e8c5f413d46493e4`](https://github.com/learningeconomy/LearnCard/commit/cb54286a0d2bce596a3981f5e8c5f413d46493e4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Look up boost recipient Profiles only for the page being returned, not for every send. Recipient counts no longer join a Profile per send either.

- [#1749](https://github.com/learningeconomy/LearnCard/pull/1749) [`f7f37e3195f35a63f86fcbe44d2e314679f0924d`](https://github.com/learningeconomy/LearnCard/commit/f7f37e3195f35a63f86fcbe44d2e314679f0924d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add a relationship index on `CREDENTIAL_SENT.activityId`. Credential activity feeds and stats join each activity to its credential by this property; without the index every activity row scanned all `CREDENTIAL_SENT` relationships.

- [#1751](https://github.com/learningeconomy/LearnCard/pull/1751) [`43bcd912c30b108bb4cee41691eedb87300cf8eb`](https://github.com/learningeconomy/LearnCard/commit/43bcd912c30b108bb4cee41691eedb87300cf8eb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Speed up `getFamilialBoosts` and `countFamilialBoosts`. The family is now expanded outward from the starting boost instead of label-scanning every `Boost` node and checking the parent/child patterns against each one, so cost scales with the size of the family rather than the size of the network. When the filter has an indexed field (`id`, `category` or `autoConnectRecipients`) that matches 16 boosts or fewer, those boosts are checked directly instead, so selective filters on wide or deep families stay fast too. Results are unchanged.

- [#1750](https://github.com/learningeconomy/LearnCard/pull/1750) [`2c3a865d79f9b98e6eda0ffe8a9146f7f1f14f2f`](https://github.com/learningeconomy/LearnCard/commit/2c3a865d79f9b98e6eda0ffe8a9146f7f1f14f2f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Back `searchProfiles` with TEXT indexes instead of scanning every `Profile`. The search is now a `UNION` of two index-backed `CONTAINS` lookups: `profileId` (already stored lowercased) and a new normalized `displayNameLower` copy of `displayName` (new `profile_displayname_lower_text_idx`). The normalization is Cypher `toLower` with final sigma (ς) folded to σ, applied the same way on writes, the backfill and the search input, so a substring of a name always matches. Matching stays case-insensitive. New and updated profiles get `displayNameLower` on write; existing profiles need a one-time `bun run backfill:profile-search -- --yes` per environment, run once no instance of the previous build is still writing profiles, before they're findable by display name again. Search input is now matched literally (it used to be interpolated into a regex), and non-ASCII letters are now case-folded too.

- [#1753](https://github.com/learningeconomy/LearnCard/pull/1753) [`a36ca5dbfc61276e5da533ee40c3d20d86026742`](https://github.com/learningeconomy/LearnCard/commit/a36ca5dbfc61276e5da533ee40c3d20d86026742) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Run the credential refresh constraints before the index setup on cold start instead of alongside it, and retry transient schema errors the same way the index setup does.

## 4.0.2

### Patch Changes

- Updated dependencies [[`9018e3173393f2ec9645286edd99bb80aa3b2c6c`](https://github.com/learningeconomy/LearnCard/commit/9018e3173393f2ec9645286edd99bb80aa3b2c6c)]:
    - @learncard/types@5.23.1
    - @learncard/credential-library@2.1.2
    - @learncard/core@9.4.39
    - @learncard/helpers@1.6.3
    - @learncard/did-web-plugin@1.1.39
    - @learncard/didkey-plugin@1.1.39
    - @learncard/didkit-plugin@1.10.4
    - @learncard/didkit-plugin-node@0.3.4
    - @learncard/encryption-plugin@1.1.39
    - @learncard/learn-card-plugin@1.2.39
    - @learncard/vc-plugin@1.6.5
    - @learncard/vc-templates-plugin@1.1.39
    - @learncard/crypto-plugin@1.1.39
    - @learncard/dynamic-loader-plugin@1.1.39
    - @learncard/expiration-plugin@1.2.39

## 4.0.1

### Patch Changes

- [#1693](https://github.com/learningeconomy/LearnCard/pull/1693) [`cb23aae65e6c481768f57094619ff7059af04518`](https://github.com/learningeconomy/LearnCard/commit/cb23aae65e6c481768f57094619ff7059af04518) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2209] Upgrade Registry Client & Improve useKnownDIDRegistry Caching

- [#1711](https://github.com/learningeconomy/LearnCard/pull/1711) [`63ded61d2b1b81ce1c8ad7b9415510da5e4c24ae`](https://github.com/learningeconomy/LearnCard/commit/63ded61d2b1b81ce1c8ad7b9415510da5e4c24ae) Thanks [@goblincore](https://github.com/goblincore)! - Exclude bundled service configuration from published service dependencies so public packages do not require the private service-config workspace package during installation. Keep runtime workspace dependencies for source-based service deployments.

- Updated dependencies [[`a01708aa51aad9626dba85495f9089fa09d81638`](https://github.com/learningeconomy/LearnCard/commit/a01708aa51aad9626dba85495f9089fa09d81638)]:
    - @learncard/credential-library@2.1.1

## 4.0.0

### Major Changes

- [#1647](https://github.com/learningeconomy/LearnCard/pull/1647) [`544d50fddf3fd93a37e4f87fd741038168f94e17`](https://github.com/learningeconomy/LearnCard/commit/544d50fddf3fd93a37e4f87fd741038168f94e17) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2201] Encrypt known-recipient server-side credential issuance and decrypt finalized inbox deliveries in the SDK. Raw inbox finalization now returns JWEs instead of plaintext VCs; deploy the updated SDK with the backend.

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

### Patch Changes

- [#1670](https://github.com/learningeconomy/LearnCard/pull/1670) [`7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2`](https://github.com/learningeconomy/LearnCard/commit/7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2) Thanks [@Custard7](https://github.com/Custard7)! - Adopt the shared @learncard/service-config layered configuration model: checked-in non-secret per-stage config files (config/config.<stage>.json), lazy Lambda bootstrap that applies stage config and loads the optional runtime secrets bundle before importing the application, a CONFIG_STAGE-keyed Docker/local entrypoint, and a serverless function-environment fallback helper scoped by an IAM runtime-secrets read grant. Real environment variables always win and the GitHub-environment fallbacks remain in effect until each stage has a complete bundle.

- [#979](https://github.com/learningeconomy/LearnCard/pull/979) [`a55332b1652567bc7f3d60064a446365c134cf24`](https://github.com/learningeconomy/LearnCard/commit/a55332b1652567bc7f3d60064a446365c134cf24) Thanks [@github-actions](https://github.com/apps/github-actions)! - Export complete mutually exclusive credential-refresh publication schemas for generated clients. Regenerate the Python SDK from pinned, offline local inputs with omission-preserving models and UTC Z-only activity date filters; verify prepared requests against the unchanged server contracts.

- [#1644](https://github.com/learningeconomy/LearnCard/pull/1644) [`37a3db8ff98a35c8e9e140569a693c9e0ed00165`](https://github.com/learningeconomy/LearnCard/commit/37a3db8ff98a35c8e9e140569a693c9e0ed00165) Thanks [@smurflo2](https://github.com/smurflo2)! - fix: [LC-2225] Separate managed organizations from child consent and sharing restrictions. Preserve guardian approval history and explicitly typed children's protections, including legacy records with a service flag. Keep organization creation supported while rejecting service flags on Family and explicitly typed child creation paths.

    Keep guardian-gated consent writes aligned with read and share policy for legacy service-flagged children, and prevent those children from changing their own profile type to evade protection.

- [#1429](https://github.com/learningeconomy/LearnCard/pull/1429) [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856) Thanks [@Custard7](https://github.com/Custard7)! - Add a trusted-service `ensureManagedSigningAuthority` route (`POST /signing-authority/managed`) that returns or creates a named signing authority for an owner DID through the standard encrypted-seed path. Brain service now provisions app signing authorities through this route instead of writing plaintext seeds to the LCA API database.

- [#1637](https://github.com/learningeconomy/LearnCard/pull/1637) [`ec321885908bab179acac7fec910bf61c42deb5f`](https://github.com/learningeconomy/LearnCard/commit/ec321885908bab179acac7fec910bf61c42deb5f) Thanks [@goblincore](https://github.com/goblincore)! - Add gated referral invitations with attributed cards, audience and permission review, confirmed decline, and pending invitation recovery after alert dismissal. Require both tenant configuration and the enableContractRequests rollout flag; preserve existing AI and owner-only consent flows. Localize the experience in English, Spanish, French, and Arabic.

    Show receiving organizations in consent and connected-app details and recheck current referral state before consent submission. Include a signed HTTP outcome acceptance lab and integration walkthrough.

    Keep the receiving organizations visible in detailed privacy settings and connected-app access editing, while preserving the existing owner-only layout.

    Bind referral acceptance to the reviewed request ID under the contract lock, reject expired contracts on consent/re-consent, and keep invitation conflicts in the review screen. Stop polling terminal invitations, localize permission summaries, retry failed dismissals, and support host-reachable webhook capture from Docker.

    Document the complete referral, auto-boost, outcome, claim, synchronization and webhook lifecycle. Add tested integrator snippets for recipient contracts, signing authority setup, scoped runtime tokens and polling recovery, including the client activity required for live sharing.

    Refine referral cards and review panels with compact typography, grouped audience and permission details, accessible actions, and lighter privacy settings. Keep invitation and consent behavior unchanged.

- [#1670](https://github.com/learningeconomy/LearnCard/pull/1670) [`7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2`](https://github.com/learningeconomy/LearnCard/commit/7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2) Thanks [@Custard7](https://github.com/Custard7)! - Select backend stage files by tenant as well as stage. `CONFIG_TENANT=scouts` loads `config.scouts.<stage>.json` (generated from the live ScoutPass Lambdas), so ScoutPass deployments no longer inherit LearnCard domains, trust settings or seed-encryption flags; a named tenant without a stage file fails closed. `ESCROW_ENCLAVE_MODE` is now forwarded in runtime-secrets bundle mode too.

- [#1644](https://github.com/learningeconomy/LearnCard/pull/1644) [`37a3db8ff98a35c8e9e140569a693c9e0ed00165`](https://github.com/learningeconomy/LearnCard/commit/37a3db8ff98a35c8e9e140569a693c9e0ed00165) Thanks [@smurflo2](https://github.com/smurflo2)! - Enable share-link view tracking for persisted service profiles without requiring a date of birth, including managed organizations. Apply the exemption during creation and transactional view-receipt checks, and show eligible service-profile view statistics in Privacy & Data. Keep child and personal-account age protections, link expiry behavior, and other privacy gates unchanged.

    Preserve the 30-day default expiry for managed service profiles with adult birthdates. Refresh older resolved service tracking restrictions on an explicit owner edit only after a locked service-classification check, preserving stored expiry and the eligibility limits of replayed or recovered reservations.

- Updated dependencies [[`6209da80c52ac056a7644dab14669192740c9dad`](https://github.com/learningeconomy/LearnCard/commit/6209da80c52ac056a7644dab14669192740c9dad), [`5890451789b18afee45dc5ecbab3fa30aa90f085`](https://github.com/learningeconomy/LearnCard/commit/5890451789b18afee45dc5ecbab3fa30aa90f085), [`23c30e68ca4fc5feb70ab3a5660aae71e486d63e`](https://github.com/learningeconomy/LearnCard/commit/23c30e68ca4fc5feb70ab3a5660aae71e486d63e), [`aaeca3dad4a899a4ce7e96009ba211b4c27af7a2`](https://github.com/learningeconomy/LearnCard/commit/aaeca3dad4a899a4ce7e96009ba211b4c27af7a2), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`d7ca528898d988c65f0dc7084cfdcd41767648c5`](https://github.com/learningeconomy/LearnCard/commit/d7ca528898d988c65f0dc7084cfdcd41767648c5), [`8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba`](https://github.com/learningeconomy/LearnCard/commit/8f3bc66ab3d3e5e1edb3fbf5f362025875a914ba), [`1387cd0a08fa6b0a706c86a5a0376b6c7d706856`](https://github.com/learningeconomy/LearnCard/commit/1387cd0a08fa6b0a706c86a5a0376b6c7d706856), [`267cf40291b3a63caf178857be0e57feaf5e0948`](https://github.com/learningeconomy/LearnCard/commit/267cf40291b3a63caf178857be0e57feaf5e0948), [`7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2`](https://github.com/learningeconomy/LearnCard/commit/7656a57d30c6d80b8a25a8bb14bcd3b08b3648c2), [`c78c982f9f4911f1ca2973380f19d80db775e012`](https://github.com/learningeconomy/LearnCard/commit/c78c982f9f4911f1ca2973380f19d80db775e012), [`590adf48867d6c6fd504e66a11c9827d5102122d`](https://github.com/learningeconomy/LearnCard/commit/590adf48867d6c6fd504e66a11c9827d5102122d)]:
    - @learncard/types@5.23.0
    - @learncard/credential-library@2.1.0
    - @learncard/partner-connect-core@0.2.0
    - @learncard/email-templates@1.2.1
    - @learncard/service-config@0.1.1
    - @learncard/didkit-plugin@1.10.3
    - @learncard/core@9.4.38
    - @learncard/helpers@1.6.2
    - @learncard/did-web-plugin@1.1.38
    - @learncard/didkey-plugin@1.1.38
    - @learncard/didkit-plugin-node@0.3.3
    - @learncard/encryption-plugin@1.1.38
    - @learncard/learn-card-plugin@1.2.38
    - @learncard/vc-plugin@1.6.4
    - @learncard/vc-templates-plugin@1.1.38
    - @learncard/crypto-plugin@1.1.38
    - @learncard/dynamic-loader-plugin@1.1.38
    - @learncard/expiration-plugin@1.2.38

## Unreleased

### Patch Changes

- LC-2201: Encrypt signing-authority credentials for direct local sends, verified-email
  inbox delivery, and accepted inbox finalization. Preserve public status coordinates
  for revocation without decrypting payloads. Ordinary finalized inbox credentials are
  indexed for their recipient and returned as encrypted deliveries for client-side decryption.
  Interoperable claim exchanges and federated sends intentionally remain plaintext.
- LC-2201: Finalize ordinary inbox claims and their network indexes, permission hooks,
  default claimed role, and claim audit in one transaction. Failed graph writes keep
  pending escrow intact so retry can complete the delivery without partial permissions
  or orphaned indexes; concurrent claims produce one accepted delivery.
- LC-2201: Bound ordinary inbox finalization's Neo4j transaction to 30 seconds.
  Signing stays outside the transaction; failed writes and lost claim races may leave
  unused status-list indices rather than hold graph locks across external signing.
- LC-2201: Bind unsigned inbox subject IDs to the verified recipient before signing,
  replacing template-supplied IDs. Pre-signed credentials retain their signed subjects.

## 3.19.1

### Patch Changes

- [#1607](https://github.com/learningeconomy/LearnCard/pull/1607) [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993) Thanks [@goblincore](https://github.com/goblincore)! - Make `acceptPresentation` idempotent so retries of a saved collection do not create duplicate relationships. New or replacement share-link passcodes require at least eight characters; existing shorter passcodes remain valid for recipients. Public share resolution can now return `try_later` when passcode verification is unavailable or throttled.

- [#1624](https://github.com/learningeconomy/LearnCard/pull/1624) [`7e5c2b9ce9fabbd5635cf17a2c6eea5c3ce692fa`](https://github.com/learningeconomy/LearnCard/commit/7e5c2b9ce9fabbd5635cf17a2c6eea5c3ce692fa) Thanks [@Custard7](https://github.com/Custard7)! - fix: Stop treating service profiles as child accounts and fix managed-child claim email template

- [#1529](https://github.com/learningeconomy/LearnCard/pull/1529) [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f) Thanks [@Custard7](https://github.com/Custard7)! - SSS prod hardening: confirmed recovery enrollment, lost-login identity rebind, and an isolated email relay.

    - Recovery methods now carry `confirmedAt` and must be proven before they count (email confirmation code, phrase challenge words, backup re-decrypt, passkey round trip). New SSS accounts are `active` immediately; web3auth migrations stay `provisional` until a method is confirmed.
    - New recovery-session flow lets a user whose sign-in identity is gone recover via a verified personal email and bind a new sign-in.
    - Email recovery shares are encrypted on the client to an isolated relay's public key; `lca-api` never sees plaintext. Provider tokens move from query strings to the `X-Auth-Token` header.
    - Sensitive key routes require a single-use DID challenge; key records are keyed by immutable provider ID.
    - `recovery-key` email template now requires `confirmationCode`.
    - Auth-share initialization requires the provider uniqueness index before inserting, preventing competing first writes from creating duplicate accounts. Existing records with missing or BSON-null auth material retain atomic update protection.
    - Automatic stale-key cleanup preserves unresolved pending shares for delayed commits; explicit device forgetting still removes them. Custom SSS storage adapters now implement `deleteDeviceShare(id?)` to remove only the selected share and its version.

- [#1614](https://github.com/learningeconomy/LearnCard/pull/1614) [`ae10525fbd0ef284aabe1b03d12db147a1922f2c`](https://github.com/learningeconomy/LearnCard/commit/ae10525fbd0ef284aabe1b03d12db147a1922f2c) Thanks [@smurflo2](https://github.com/smurflo2)! - feat: [LC-2191] Replace Demo School with standards-pure sample personas, including plain OBv3 ConsentFlow issuance without proprietary `boostId` fields.

- Updated dependencies [[`4b83aa9ee802f0d7a54adc5f053a7376fa103cdd`](https://github.com/learningeconomy/LearnCard/commit/4b83aa9ee802f0d7a54adc5f053a7376fa103cdd), [`2ebda517e9468476f22d3ae3b4ebddf67e8aca78`](https://github.com/learningeconomy/LearnCard/commit/2ebda517e9468476f22d3ae3b4ebddf67e8aca78), [`0e9dd47f4451d776ad1787d0a35dbd54141b9fe3`](https://github.com/learningeconomy/LearnCard/commit/0e9dd47f4451d776ad1787d0a35dbd54141b9fe3), [`b184f5552abf37a11468d435e5cea07fc35e1993`](https://github.com/learningeconomy/LearnCard/commit/b184f5552abf37a11468d435e5cea07fc35e1993), [`0e262737aafb8248e88e05039c83a3f30be6750f`](https://github.com/learningeconomy/LearnCard/commit/0e262737aafb8248e88e05039c83a3f30be6750f), [`ae10525fbd0ef284aabe1b03d12db147a1922f2c`](https://github.com/learningeconomy/LearnCard/commit/ae10525fbd0ef284aabe1b03d12db147a1922f2c), [`d436c39e00994e6d8c77e7b94985a51fe1f42adb`](https://github.com/learningeconomy/LearnCard/commit/d436c39e00994e6d8c77e7b94985a51fe1f42adb)]:
    - @learncard/types@5.22.0
    - @learncard/credential-library@2.0.5
    - @learncard/email-templates@1.2.0
    - @learncard/helpers@1.6.1
    - @learncard/core@9.4.37
    - @learncard/did-web-plugin@1.1.37
    - @learncard/didkey-plugin@1.1.37
    - @learncard/didkit-plugin@1.10.2
    - @learncard/didkit-plugin-node@0.3.2
    - @learncard/encryption-plugin@1.1.37
    - @learncard/learn-card-plugin@1.2.37
    - @learncard/vc-plugin@1.6.3
    - @learncard/vc-templates-plugin@1.1.37
    - @learncard/crypto-plugin@1.1.37
    - @learncard/dynamic-loader-plugin@1.1.37
    - @learncard/expiration-plugin@1.2.37

## 3.19.0

### Minor Changes

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Send managed credential update emails to a bound holder's verified email (or a verified manager for managed accounts). Include the issuer display name and a bounded credential title, with a translated link to app notifications; exclude grades, subject data, and update summaries. Keep email failures independent of publication and in-app notifications, and persist a single delivery attempt per publication notification window so retries cannot send duplicate email.

    Email delivery is best effort: a failed or ambiguous provider attempt is recorded and not retried within that window. A later material update in a new window can send another email. There is no background email retry worker.

    Existing verified Universal Inbox recipients also receive an initial email pointing to their app notifications when delivery is not suppressed. Local claim and update links use the frontend address.

    Preserve recipient profile identities when local webhook delivery normalizes notification DIDs, so the subsequent update-email lookup can still find verified contacts.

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

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Managed refreshable sends through the standard send paths (LC-2198). `send({ type: 'boost', refresh: true })` now issues refreshable credentials for profile/DID recipients: with local signing the SDK asks the server to run every managed-send guard, create or reuse the boost and allocate the managed refresh service in one step, injects the service (with its inline JSON-LD context) before signing, and hands the signed credential to the server's unified send so activity/contract behavior and the canonical receipt are preserved; without local signing the request is served by the signing-authority path. Email/phone recipients now use Universal Inbox deferred issuance: allocate a stable refresh service at issue, queue unsigned updates in encrypted inbox escrow, and bind/sign the latest content at verified claim. The deferred receipt is returned at `inbox.refresh`; direct `inbox/issue` returns it at `refresh`.

    `sendBoost` with literal `{ enableRefresh: true }` now returns `{ credentialUri, refresh }` instead of a plain URI string, where `refresh` is the metadata-only issuance receipt (refreshId, refreshService, credentialId, issuerDid, holderDid, credentialStatus) needed to publish future versions via `publishCredentialRefresh`. Legacy callers — boolean options, omitted options, or object options without `enableRefresh` — still receive the credential URI string; a dynamically typed `enableRefresh` degrades the result to `string | { credentialUri, refresh }`. Delivered managed credentials remain holder-encrypted even when `encrypt: false`. Pending Inbox content uses the existing service-readable encrypted escrow until claim, when it is wiped.

    `@learncard/types` adds the `ManagedCredentialRefreshReceipt` validator plus optional `refresh` on the unified send input/response validators; `@learncard/helpers` adds the shared managed context preparation helpers (`prepareManagedRefreshContext`, `injectManagedRefreshService`) now also used by SDK `issueCredential` signing.

    Refreshable `send` accepts an optional `idempotencyKey` so a whole call can be retried without duplicating the boost, refresh allocation or delivery.

    Completed-send comparisons canonicalize nested result keys so equivalent receipts remain idempotent regardless of property insertion order. Keyed sends reuse the recipient validation already performed in the request.

    Keyed pre-signed retries now recover the original result when delivery bound successfully but its intent result was not recorded, matching preparation and signing-authority retries. Pending receipt fallbacks use the holder's network profile DID consistently.

    Signing a credential with a managed refresh service now rejects conflicting inline JSON-LD term definitions (including `authorization`) instead of producing a credential whose refresh terms are not correctly signed. Credentials without a managed service are unaffected.

    Managed send and refresh publication recover from a stale local issuer DID document after signing-authority registration: if proof verification fails, the server refreshes the authenticated issuer's document and verifies once more without relaxing signature checks.

    Universal Inbox accepts `refresh: true` and an issuance `idempotencyKey`; both claim paths bind the latest revision atomically. Publication keys survive claim, and issuer `getInboxCredential` exposes the metadata-only receipt with its bound holder DID.

- [#1585](https://github.com/learningeconomy/LearnCard/pull/1585) [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e) Thanks [@goblincore](https://github.com/goblincore)! - Honor delegated boost issuance permissions for managed refresh delivery. Expire saved post-login destinations after 30 minutes, discard legacy untimed destinations, and clear superseded claim redirects during sign-in.

- [#1591](https://github.com/learningeconomy/LearnCard/pull/1591) [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f) Thanks [@gerardopar](https://github.com/gerardopar)! - Support managed refresh through batch and item configuration, with item overrides including explicit false. Forward refresh options and template anchors to issuance, preserve caller permissions for background processing, and return refresh receipts in item results and replays.

- Updated dependencies [[`2991bd32b03e26736239dd8e586e2f720d9bcd45`](https://github.com/learningeconomy/LearnCard/commit/2991bd32b03e26736239dd8e586e2f720d9bcd45), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e`](https://github.com/learningeconomy/LearnCard/commit/0c1bf9a8a33e6392d5fd279479d9ab4fb0449b5e), [`3174c09b97fde6f7b5251390245038cf6b7ea9ba`](https://github.com/learningeconomy/LearnCard/commit/3174c09b97fde6f7b5251390245038cf6b7ea9ba), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f), [`928e587378b3674766cf58a8bbe1cbd4d66d3a9f`](https://github.com/learningeconomy/LearnCard/commit/928e587378b3674766cf58a8bbe1cbd4d66d3a9f)]:
    - @learncard/types@5.21.0
    - @learncard/helpers@1.6.0
    - @learncard/vc-plugin@1.6.2
    - @learncard/email-templates@1.1.0
    - @learncard/core@9.4.36
    - @learncard/did-web-plugin@1.1.36
    - @learncard/didkey-plugin@1.1.36
    - @learncard/didkit-plugin@1.10.1
    - @learncard/didkit-plugin-node@0.3.1
    - @learncard/encryption-plugin@1.1.36
    - @learncard/learn-card-plugin@1.2.36
    - @learncard/vc-templates-plugin@1.1.36
    - @learncard/crypto-plugin@1.1.36
    - @learncard/dynamic-loader-plugin@1.1.36
    - @learncard/expiration-plugin@1.2.36

## 3.18.0

### Minor Changes

- [#1541](https://github.com/learningeconomy/LearnCard/pull/1541) [`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Support final-spec P-256 `ecdsa-rdfc-2019` verification in the rebuilt DIDKit engines and public proof options. Require authentication-purpose DIDAuth proofs in both VCALM exchange verification branches. Preserve existing EdDSA behavior and outgoing Ed25519 wallet suite negotiation; this does not add key-aware P-256 wallet production.

    External VCALM responders must sign DIDAuth presentations with `proofPurpose: 'authentication'`, echo the requested `challenge` and `domain`, and use a verification method authorized for authentication by the holder's DID document. Presentations signed with `assertionMethod` (including the previous `issuePresentation` default) are now rejected by claim-link and inbox-claim exchanges. First-party LearnCard and ScoutPass responders already use authentication proofs.

    Allow `created` to be omitted only on final `ecdsa-rdfc-2019` DataIntegrityProofs in shared VC/VP schemas, while preserving the timestamp requirement for other proof suites.

    Inbox claims retain a holder-encrypted recovery copy and therefore also require a supported X25519 key-agreement method. A `did:web` holder can use P-256 for authentication and a separate X25519 key for delivery. Signing-only P-256 `did:key` holders remain supported by generic claim links, but cannot claim inbox deliveries. Failed delivery encryption now returns an error without consuming the pending credential or exchange challenge.

### Patch Changes

- [#1566](https://github.com/learningeconomy/LearnCard/pull/1566) [`e46c302eaed8b98686d21e2f3b5d11b189567304`](https://github.com/learningeconomy/LearnCard/commit/e46c302eaed8b98686d21e2f3b5d11b189567304) Thanks [@gerardopar](https://github.com/gerardopar)! - Restore sending pre-signed and ordinary credentials without a `boostId` claim.
  Preserve the signed payload unchanged and reject explicit conflicting Boost claims;
  credentials without signed association metadata do not gain Boost authenticity.

- [#1536](https://github.com/learningeconomy/LearnCard/pull/1536) [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Return live, unexpired consent metadata for server-side AI authorization, preserving original adult grants and exposing current manager-backed guardian approval for child profiles. Record verified guardian approval with consent terms and audit transactions; require reapproval for legacy child grants or changed contracts. Bind client approval caching and request headers to the specific child, and prevent failed signing from authorizing a guarded action.

    Require current app-owned consent when resolving learner context, including credential sharing exclusions and withdrawn or expired grants. The formatter client sends only selected storage URIs and personal-field names to the configured AI service, refreshes consented data for each request, and exposes the server's consent revision and cache metadata. Remove browser prompt caching and legacy DID-based AI authentication; invalidate sessions and WebSocket tickets across wallet or service changes, including in-flight negotiations.

    Refresh guardian approval at final consent submission if it expired while editing. Issue standards-valid signed credentials in the learner-context benchmark so the formatter exercises real proof verification rather than accepting unverifiable fixtures.

    Breaking partner-connect change (minor release while on 0.x): `LearnerContextCacheStatus` no longer includes `browser-hit` or `browser-miss`, and `LearnerContextTimingBreakdown` no longer exposes `cacheLookupMs` or `prewarmAgeMs`. Remove those browser-cache branches and timing reads. Use `backend-hit` / `backend-miss` for prompt responses and `structured` for structured-only responses; use `totalMs` / `sdkRoundTripMs` for end-to-end timing. Server cache hits still require current consent authorization; do not use cache status as permission to reuse a previous response.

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

- Updated dependencies [[`20b3844ddb7e649c9964308214ec4c395e9fc8db`](https://github.com/learningeconomy/LearnCard/commit/20b3844ddb7e649c9964308214ec4c395e9fc8db), [`b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb`](https://github.com/learningeconomy/LearnCard/commit/b4f94f5a5ffbd52bad6cd26dc3dd627df8d5e6fb), [`19bb79b1355dd9de7f71554fdb608f38b78ed6bb`](https://github.com/learningeconomy/LearnCard/commit/19bb79b1355dd9de7f71554fdb608f38b78ed6bb)]:
    - @learncard/didkit-plugin@1.10.0
    - @learncard/didkit-plugin-node@0.3.0
    - @learncard/types@5.20.0
    - @learncard/core@9.4.35
    - @learncard/helpers@1.5.1
    - @learncard/did-web-plugin@1.1.35
    - @learncard/didkey-plugin@1.1.35
    - @learncard/encryption-plugin@1.1.35
    - @learncard/learn-card-plugin@1.2.35
    - @learncard/vc-plugin@1.6.1
    - @learncard/vc-templates-plugin@1.1.35
    - @learncard/crypto-plugin@1.1.35
    - @learncard/dynamic-loader-plugin@1.1.35
    - @learncard/expiration-plugin@1.2.35

## 3.17.0

### Minor Changes

- [#1533](https://github.com/learningeconomy/LearnCard/pull/1533) [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce) Thanks [@goblincore](https://github.com/goblincore)! - Managed credential refresh (LC-2117, LC-2135, LC-2136)

    - Holder refresh through the W3C `refreshService` extension point: standard `1EdTechCredentialRefresh` signed JSON responses and a separate `LearnCardCredentialRefresh2026` encrypted, DID-authenticated managed protocol. Includes SSRF guards, proof/issuer/subject/ID/freshness validation, and typed failures. Compact VC-JWT support is deferred to LC-2195; full 1EdTech protocol conformance is not claimed. Previously issued managed QA credentials must be reissued with the new signed service type.
    - Managed issuer refresh service in brain-service: allocate-before-signing, issuer-signed and signing-authority publication, immutable holder-encrypted (JWE-only) version chain, holder-authenticated `/refresh/:refreshId` endpoint with ETag/304, history, and revocation gating.
    - In-place holder wallet replacement with encrypted previous-version history, foreground-only staleness scanning (24h default, configurable), and per-record concurrency safety.
    - Privacy-safe `CREDENTIAL_REFRESHED` notifications with materiality detection, issuer overrides, and one collapsed record per configurable delivery window.
    - App surfaces: refresh listener, Updated indicator, notification card, and previous-versions history UI; provisional-to-final CLR demo in the credential viewer.

- [#1528](https://github.com/learningeconomy/LearnCard/pull/1528) [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5) Thanks [@Custard7](https://github.com/Custard7)! - `send()` accepts `options.expiresInDays` (1–720, default 30) for email and phone recipients, matching `/inbox/issue`. It sets how long the credential stays claimable in the Universal Inbox; it does not change the credential's validity period.

### Patch Changes

- [#1573](https://github.com/learningeconomy/LearnCard/pull/1573) [`766100377181a2767b1913b4146c5dd004a926ea`](https://github.com/learningeconomy/LearnCard/commit/766100377181a2767b1913b4146c5dd004a926ea) Thanks [@goblincore](https://github.com/goblincore)! - fix: expose credential refresh challenge through API Gateway

- [#1555](https://github.com/learningeconomy/LearnCard/pull/1555) [`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2154] - Harden universal inbox

- Updated dependencies [[`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5), [`6315fa3346cf75df2c6cbabe78962a9faa408781`](https://github.com/learningeconomy/LearnCard/commit/6315fa3346cf75df2c6cbabe78962a9faa408781), [`80d2ebf54bb5a643808f8f7d908cf68758903dce`](https://github.com/learningeconomy/LearnCard/commit/80d2ebf54bb5a643808f8f7d908cf68758903dce), [`75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5`](https://github.com/learningeconomy/LearnCard/commit/75d1816d5bbbd17772ef4c1c6b4932deacb9ccb5)]:
    - @learncard/expiration-plugin@1.2.34
    - @learncard/types@5.19.0
    - @learncard/helpers@1.5.0
    - @learncard/vc-plugin@1.6.0
    - @learncard/core@9.4.34
    - @learncard/did-web-plugin@1.1.34
    - @learncard/didkey-plugin@1.1.34
    - @learncard/didkit-plugin@1.9.14
    - @learncard/didkit-plugin-node@0.2.32
    - @learncard/encryption-plugin@1.1.34
    - @learncard/learn-card-plugin@1.2.34
    - @learncard/vc-templates-plugin@1.1.34
    - @learncard/crypto-plugin@1.1.34
    - @learncard/dynamic-loader-plugin@1.1.34

## 3.16.17

### Patch Changes

- [#1549](https://github.com/learningeconomy/LearnCard/pull/1549) [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2175] & [LC-2176] Fixing CodeQL alerts

    **Breaking change in @learncard/openid4vc-plugin**: `defaultMakeId` now throws if
    `crypto.getRandomValues` is unavailable (no `Math.random()` fallback). This affects
    legacy environments without Web Crypto API — modern browsers and Node.js are unaffected.

- Updated dependencies [[`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9), [`9cc246bd0571b5b29c60b9dcff287c1b69e012cf`](https://github.com/learningeconomy/LearnCard/commit/9cc246bd0571b5b29c60b9dcff287c1b69e012cf), [`55284a9b1613d46491a03d2d527b192eb2db64c9`](https://github.com/learningeconomy/LearnCard/commit/55284a9b1613d46491a03d2d527b192eb2db64c9)]:
    - @learncard/didkit-plugin@1.9.13
    - @learncard/didkit-plugin-node@0.2.31
    - @learncard/helpers@1.4.1
    - @learncard/core@9.4.33
    - @learncard/crypto-plugin@1.1.33
    - @learncard/did-web-plugin@1.1.33
    - @learncard/didkey-plugin@1.1.33
    - @learncard/dynamic-loader-plugin@1.1.33
    - @learncard/encryption-plugin@1.1.33
    - @learncard/expiration-plugin@1.2.33
    - @learncard/learn-card-plugin@1.2.33
    - @learncard/vc-plugin@1.5.13
    - @learncard/vc-templates-plugin@1.1.33

## 3.16.16

### Patch Changes

- [#1508](https://github.com/learningeconomy/LearnCard/pull/1508) [`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-2091] - Redesign Contact Card

- [#1551](https://github.com/learningeconomy/LearnCard/pull/1551) [`760f66b1f68b02401baf69d969e168aea72e27ce`](https://github.com/learningeconomy/LearnCard/commit/760f66b1f68b02401baf69d969e168aea72e27ce) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [Hotfix] Allow "false" for NOTIFICATIONS_SERVICE_WEBHOOK_URL

- [#1505](https://github.com/learningeconomy/LearnCard/pull/1505) [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Standardize the Node and Bun toolchain and validate app and service environment configuration before startup.

- Updated dependencies [[`127eec62c5756b6f737028fa2e6a5e2277dc647a`](https://github.com/learningeconomy/LearnCard/commit/127eec62c5756b6f737028fa2e6a5e2277dc647a), [`c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd`](https://github.com/learningeconomy/LearnCard/commit/c7bbf6e9e5ec001d8ec2708d76295c15bc04e0cd), [`cb7aef7dfc028824e5093230c7e46d0376481e36`](https://github.com/learningeconomy/LearnCard/commit/cb7aef7dfc028824e5093230c7e46d0376481e36)]:
    - @learncard/types@5.18.3
    - @learncard/helpers@1.4.0
    - @learncard/email-templates@1.0.6
    - @learncard/didkit-plugin@1.9.12
    - @learncard/didkit-plugin-node@0.2.30
    - @learncard/core@9.4.32
    - @learncard/did-web-plugin@1.1.32
    - @learncard/didkey-plugin@1.1.32
    - @learncard/encryption-plugin@1.1.32
    - @learncard/learn-card-plugin@1.2.32
    - @learncard/vc-plugin@1.5.12
    - @learncard/vc-templates-plugin@1.1.32
    - @learncard/crypto-plugin@1.1.32
    - @learncard/dynamic-loader-plugin@1.1.32
    - @learncard/expiration-plugin@1.2.32

## 3.16.15

### Patch Changes

- [#1491](https://github.com/learningeconomy/LearnCard/pull/1491) [`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e) Thanks [@goblincore](https://github.com/goblincore)! - Prompt credential claimers and senders to create an explicit LearnCard connection, with durable and idempotent actionable notification delivery.

- [#1496](https://github.com/learningeconomy/LearnCard/pull/1496) [`93ad0e53137d9bd86d7154d68a259d6424e60d79`](https://github.com/learningeconomy/LearnCard/commit/93ad0e53137d9bd86d7154d68a259d6424e60d79) Thanks [@Custard7](https://github.com/Custard7)! - fix: move serverless-offline + @sentry/esbuild-plugin to devDependencies

- Updated dependencies [[`69102b041690d8d161379ce9343c50a3dec0c50e`](https://github.com/learningeconomy/LearnCard/commit/69102b041690d8d161379ce9343c50a3dec0c50e)]:
    - @learncard/types@5.18.2
    - @learncard/core@9.4.31
    - @learncard/helpers@1.3.13
    - @learncard/did-web-plugin@1.1.31
    - @learncard/didkey-plugin@1.1.31
    - @learncard/didkit-plugin@1.9.11
    - @learncard/didkit-plugin-node@0.2.29
    - @learncard/encryption-plugin@1.1.31
    - @learncard/learn-card-plugin@1.2.31
    - @learncard/vc-plugin@1.5.11
    - @learncard/vc-templates-plugin@1.1.31
    - @learncard/crypto-plugin@1.1.31
    - @learncard/dynamic-loader-plugin@1.1.31
    - @learncard/expiration-plugin@1.2.31

## 3.16.14

### Patch Changes

- [#1477](https://github.com/learningeconomy/LearnCard/pull/1477) [`148b5ea6a26e03c1e7522048881871016fc45f27`](https://github.com/learningeconomy/LearnCard/commit/148b5ea6a26e03c1e7522048881871016fc45f27) Thanks [@smurflo2](https://github.com/smurflo2)! - Warn before adding a duplicate credential, let learners skip or save another copy, make repeated credential acceptance return success instead of a 400 error, and prevent completed claim links from reopening on Back.

- [#1481](https://github.com/learningeconomy/LearnCard/pull/1481) [`e8f3934e12cc6fd8550db6539e637bf4aea75c87`](https://github.com/learningeconomy/LearnCard/commit/e8f3934e12cc6fd8550db6539e637bf4aea75c87) Thanks [@smurflo2](https://github.com/smurflo2)! - Remove stale LaunchDarkly gates and keep the shipped LearnCard and ScoutPass experiences as the permanent paths.

## 3.16.13

### Patch Changes

- [#1473](https://github.com/learningeconomy/LearnCard/pull/1473) [`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417) Thanks [@Custard7](https://github.com/Custard7)! - fix: bump @trpc/server, fastify, @fastify/static (7 high Dependabot alerts)

- Updated dependencies [[`80bce3e745d8e3dcca0e1c07337d97ec13c4b417`](https://github.com/learningeconomy/LearnCard/commit/80bce3e745d8e3dcca0e1c07337d97ec13c4b417)]:
    - @learncard/helpers@1.3.12
    - @learncard/core@9.4.30
    - @learncard/crypto-plugin@1.1.30
    - @learncard/did-web-plugin@1.1.30
    - @learncard/didkey-plugin@1.1.30
    - @learncard/didkit-plugin@1.9.10
    - @learncard/didkit-plugin-node@0.2.28
    - @learncard/dynamic-loader-plugin@1.1.30
    - @learncard/encryption-plugin@1.1.30
    - @learncard/expiration-plugin@1.2.30
    - @learncard/learn-card-plugin@1.2.30
    - @learncard/vc-plugin@1.5.10
    - @learncard/vc-templates-plugin@1.1.30

## 3.16.12

### Patch Changes

- [#1460](https://github.com/learningeconomy/LearnCard/pull/1460) [`36cc19241aa3bbe6c82a1664f967992d09176d4a`](https://github.com/learningeconomy/LearnCard/commit/36cc19241aa3bbe6c82a1664f967992d09176d4a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-2073] fix(e2e): fix failing E2E tests, reduce LearnCard App Docker build memory, fix OOM error for e2e test runner

- [#1444](https://github.com/learningeconomy/LearnCard/pull/1444) [`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-1958] Fix W3C EdDSA Data Integrity interoperability and ship rebuilt native and WASM DIDKit artifacts.

- [#1448](https://github.com/learningeconomy/LearnCard/pull/1448) [`540434989e3b0e15b9d3ca76388ca4de6730a56b`](https://github.com/learningeconomy/LearnCard/commit/540434989e3b0e15b9d3ca76388ca4de6730a56b) Thanks [@Custard7](https://github.com/Custard7)! - fix: OpenAPI base URL

- Updated dependencies [[`5489866631ce3b19709a3685c56ff68e2d817af4`](https://github.com/learningeconomy/LearnCard/commit/5489866631ce3b19709a3685c56ff68e2d817af4), [`6796b321354ca870e4dfa3606719f9882221bc1b`](https://github.com/learningeconomy/LearnCard/commit/6796b321354ca870e4dfa3606719f9882221bc1b)]:
    - @learncard/didkit-plugin@1.9.9
    - @learncard/didkit-plugin-node@0.2.27
    - @learncard/helpers@1.3.11
    - @learncard/learn-card-plugin@1.2.29
    - @learncard/types@5.18.1
    - @learncard/core@9.4.29
    - @learncard/did-web-plugin@1.1.29
    - @learncard/didkey-plugin@1.1.29
    - @learncard/encryption-plugin@1.1.29
    - @learncard/vc-plugin@1.5.9
    - @learncard/vc-templates-plugin@1.1.29
    - @learncard/crypto-plugin@1.1.29
    - @learncard/dynamic-loader-plugin@1.1.29
    - @learncard/expiration-plugin@1.2.29

## 3.16.11

### Patch Changes

- [#1312](https://github.com/learningeconomy/LearnCard/pull/1312) [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1902] Localize transactional emails + SMS (en/es/fr/ar)

- [#1309](https://github.com/learningeconomy/LearnCard/pull/1309) [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1900] Translate notifications (per-user locale + localized server-side copy)

- [#1312](https://github.com/learningeconomy/LearnCard/pull/1312) [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1902] Localize transactional emails + SMS (en/es/fr/ar)

- Updated dependencies [[`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f), [`660778e73161c9c185e1f6592a5ac90dd9309a0a`](https://github.com/learningeconomy/LearnCard/commit/660778e73161c9c185e1f6592a5ac90dd9309a0a), [`acf13250d6ffd39798b44f0c5b9331b3769ebd24`](https://github.com/learningeconomy/LearnCard/commit/acf13250d6ffd39798b44f0c5b9331b3769ebd24), [`f504c57823d2a978f9cec569a00c9478ea8b3158`](https://github.com/learningeconomy/LearnCard/commit/f504c57823d2a978f9cec569a00c9478ea8b3158), [`0f93889aeebd38203ec57c44ed888d25f8d75f4f`](https://github.com/learningeconomy/LearnCard/commit/0f93889aeebd38203ec57c44ed888d25f8d75f4f)]:
    - @learncard/email-templates@1.0.5
    - @learncard/types@5.18.0
    - @learncard/core@9.4.28
    - @learncard/helpers@1.3.10
    - @learncard/did-web-plugin@1.1.28
    - @learncard/didkey-plugin@1.1.28
    - @learncard/didkit-plugin@1.9.8
    - @learncard/didkit-plugin-node@0.2.26
    - @learncard/encryption-plugin@1.1.28
    - @learncard/learn-card-plugin@1.2.28
    - @learncard/vc-plugin@1.5.8
    - @learncard/vc-templates-plugin@1.1.28
    - @learncard/crypto-plugin@1.1.28
    - @learncard/dynamic-loader-plugin@1.1.28
    - @learncard/expiration-plugin@1.2.28

## 3.16.10

### Patch Changes

- [#1408](https://github.com/learningeconomy/LearnCard/pull/1408) [`c92534e3ceadbdbe4a79311f7d60dfd7cc54e015`](https://github.com/learningeconomy/LearnCard/commit/c92534e3ceadbdbe4a79311f7d60dfd7cc54e015) Thanks [@Custard7](https://github.com/Custard7)! - fix: did:web SAs

## 3.16.9

### Patch Changes

- [#1374](https://github.com/learningeconomy/LearnCard/pull/1374) [`61e0a198c1166ec468f812caac8d7a3ddbd42edd`](https://github.com/learningeconomy/LearnCard/commit/61e0a198c1166ec468f812caac8d7a3ddbd42edd) Thanks [@Custard7](https://github.com/Custard7)! - fix: Activity Feed

## 3.16.8

### Patch Changes

- [#1367](https://github.com/learningeconomy/LearnCard/pull/1367) [`f1e7b459a4650cf2fb9236369950efcaea935c3f`](https://github.com/learningeconomy/LearnCard/commit/f1e7b459a4650cf2fb9236369950efcaea935c3f) Thanks [@smurflo2](https://github.com/smurflo2)! - Revive Scouts, fix various bugs

- [#1358](https://github.com/learningeconomy/LearnCard/pull/1358) [`f76ff1a3d0439c71c1011bfc5b670002eb6fbea3`](https://github.com/learningeconomy/LearnCard/commit/f76ff1a3d0439c71c1011bfc5b670002eb6fbea3) Thanks [@Custard7](https://github.com/Custard7)! - feat: Quick Build Journeys

- Updated dependencies [[`f1e7b459a4650cf2fb9236369950efcaea935c3f`](https://github.com/learningeconomy/LearnCard/commit/f1e7b459a4650cf2fb9236369950efcaea935c3f), [`c0b5edb671ba3704b44547f9d0ef99f6f0e090ba`](https://github.com/learningeconomy/LearnCard/commit/c0b5edb671ba3704b44547f9d0ef99f6f0e090ba), [`cf94fe131249454752fa9c57edd1f356858ab3ad`](https://github.com/learningeconomy/LearnCard/commit/cf94fe131249454752fa9c57edd1f356858ab3ad)]:
    - @learncard/email-templates@1.0.4
    - @learncard/types@5.17.6
    - @learncard/learn-card-plugin@1.2.27
    - @learncard/core@9.4.27
    - @learncard/helpers@1.3.9
    - @learncard/did-web-plugin@1.1.27
    - @learncard/didkey-plugin@1.1.27
    - @learncard/didkit-plugin@1.9.7
    - @learncard/didkit-plugin-node@0.2.25
    - @learncard/encryption-plugin@1.1.27
    - @learncard/vc-plugin@1.5.7
    - @learncard/vc-templates-plugin@1.1.27
    - @learncard/crypto-plugin@1.1.27
    - @learncard/dynamic-loader-plugin@1.1.27
    - @learncard/expiration-plugin@1.2.27

## 3.16.7

### Patch Changes

- [`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Republish package metadata with concrete internal dependency versions instead of workspace protocol ranges.

- Updated dependencies [[`9b1f8352946f78f382f85d95c5e983d86449ea68`](https://github.com/learningeconomy/LearnCard/commit/9b1f8352946f78f382f85d95c5e983d86449ea68)]:
    - @learncard/core@9.4.26
    - @learncard/helpers@1.3.8
    - @learncard/crypto-plugin@1.1.26
    - @learncard/did-web-plugin@1.1.26
    - @learncard/didkey-plugin@1.1.26
    - @learncard/didkit-plugin@1.9.6
    - @learncard/dynamic-loader-plugin@1.1.26
    - @learncard/expiration-plugin@1.2.26
    - @learncard/learn-card-plugin@1.2.26
    - @learncard/vc-templates-plugin@1.1.26
    - @learncard/vc-plugin@1.5.6
    - @learncard/encryption-plugin@1.1.26
    - @learncard/didkit-plugin-node@0.2.24

## 3.16.6

### Patch Changes

- [#1347](https://github.com/learningeconomy/LearnCard/pull/1347) [`e24c3e69e4550529d1957189ae8a4a7e0edc0b17`](https://github.com/learningeconomy/LearnCard/commit/e24c3e69e4550529d1957189ae8a4a7e0edc0b17) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add /health-check/deep: issues and verifies a test credential + presentation in-process, proving the full DIDKit crypto path (plugin load, signing, and the native plugin runtime delegation) works, and reports which DIDKit engine (native/wasm) loaded. Shallow health checks stayed green through two DIDKit outages on 2026-07-02; this endpoint makes those failure modes observable from a plain HTTP probe.

- [#1341](https://github.com/learningeconomy/LearnCard/pull/1341) [`69ef21bda3e003e83f4d842c52e037acf528af09`](https://github.com/learningeconomy/LearnCard/commit/69ef21bda3e003e83f4d842c52e037acf528af09) Thanks [@goblincore](https://github.com/goblincore)! - 🐛 Bundle DIDKit WASM into Lambda artifacts (fix staging 500s)

- [#1343](https://github.com/learningeconomy/LearnCard/pull/1343) [`8a5cd1fa2b4996ea6e3e0fafab3cec64a704b99b`](https://github.com/learningeconomy/LearnCard/commit/8a5cd1fa2b4996ea6e3e0fafab3cec64a704b99b) Thanks [@goblincore](https://github.com/goblincore)! - ✨ Ship native DIDKit to Lambda via a Layer, include its runtime DIDKit dependency, and surface DID auth VPs in service health checks.

- Updated dependencies [[`59d79e9c2aed145284d6cc3de4c53ef0d3415299`](https://github.com/learningeconomy/LearnCard/commit/59d79e9c2aed145284d6cc3de4c53ef0d3415299), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930), [`8bcccce23f919e9bcd0d22d87e7d33242b557930`](https://github.com/learningeconomy/LearnCard/commit/8bcccce23f919e9bcd0d22d87e7d33242b557930)]:
    - @learncard/email-templates@1.0.3
    - @learncard/core@9.4.25
    - @learncard/helpers@1.3.7
    - @learncard/types@5.17.5
    - @learncard/crypto-plugin@1.1.25
    - @learncard/did-web-plugin@1.1.25
    - @learncard/didkey-plugin@1.1.25
    - @learncard/didkit-plugin@1.9.5
    - @learncard/dynamic-loader-plugin@1.1.25
    - @learncard/encryption-plugin@1.1.25
    - @learncard/expiration-plugin@1.2.25
    - @learncard/learn-card-plugin@1.2.25
    - @learncard/vc-templates-plugin@1.1.25
    - @learncard/vc-plugin@1.5.5
    - @learncard/didkit-plugin-node@0.2.23

## 3.16.5

### Patch Changes

- [#1331](https://github.com/learningeconomy/LearnCard/pull/1331) [`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354) Thanks [@goblincore](https://github.com/goblincore)! - Fix OpenAPI document generation under Zod 4.4 so the brain and cloud services boot.

    Zod 4.3 tightened two behaviors that broke `generateOpenApiDocument` (which runs
    eagerly at service startup, so a failure crashed every Lambda at cold start):

    - `.omit()` is no longer allowed on object schemas containing refinements, which
      `trpc-to-openapi` calls internally on every route's input. Bumping the
      `trpc-to-openapi` override to `3.3.0` resolves this for all refined route inputs.
    - `z.custom()` (and `z.instanceof()`) can no longer be represented in OpenAPI,
      and the `.meta({ override })` escape hatch is not honored for these types. Two
      schemas are affected:
        - The custom-storage `count`/`update`/`delete` query schemas now use
          `z.record(z.string(), z.any())`, matching the already-working `read` route.
        - `RegExpValidator` in `@learncard/types` (used by the brain-service skill /
          skill-framework search routes via `$regex`) no longer relies on
          `z.instanceof(RegExp)`. It now `z.preprocess`es a `RegExp` instance into its
          `/source/flags` string, so the OpenAPI schema is a plain string while still
          accepting both `RegExp` and string inputs at runtime.

    Also hardens the custom-storage query routes (`read`/`count`/`update`/`delete`)
    by rejecting MongoDB server-side-JavaScript operators (`$where`, `$function`,
    `$accumulator`) in caller-supplied queries, closing a denial-of-service vector.
    (did-scoping was already enforced in the access layer; this is orthogonal.)

- Updated dependencies [[`7a60dec7c32d19b2a3120b949eadc5770926f354`](https://github.com/learningeconomy/LearnCard/commit/7a60dec7c32d19b2a3120b949eadc5770926f354), [`6bebc466925987b23008b0de2229db554035a87e`](https://github.com/learningeconomy/LearnCard/commit/6bebc466925987b23008b0de2229db554035a87e)]:
    - @learncard/types@5.17.4
    - @learncard/helpers@1.3.6
    - @learncard/core@9.4.24
    - @learncard/did-web-plugin@1.1.24
    - @learncard/didkey-plugin@1.1.24
    - @learncard/didkit-plugin@1.9.4
    - @learncard/didkit-plugin-node@0.2.22
    - @learncard/encryption-plugin@1.1.24
    - @learncard/learn-card-plugin@1.2.24
    - @learncard/vc-plugin@1.5.4
    - @learncard/vc-templates-plugin@1.1.24
    - @learncard/crypto-plugin@1.1.24
    - @learncard/dynamic-loader-plugin@1.1.24
    - @learncard/expiration-plugin@1.2.24

## 3.16.4

### Patch Changes

- Updated dependencies [[`05fc8f650d9e3348232ddc5517a5c39e94b4f52f`](https://github.com/learningeconomy/LearnCard/commit/05fc8f650d9e3348232ddc5517a5c39e94b4f52f)]:
    - @learncard/types@5.17.3
    - @learncard/core@9.4.23
    - @learncard/helpers@1.3.5
    - @learncard/did-web-plugin@1.1.23
    - @learncard/didkey-plugin@1.1.23
    - @learncard/didkit-plugin@1.9.3
    - @learncard/didkit-plugin-node@0.2.21
    - @learncard/encryption-plugin@1.1.23
    - @learncard/learn-card-plugin@1.2.23
    - @learncard/vc-plugin@1.5.3
    - @learncard/vc-templates-plugin@1.1.23
    - @learncard/crypto-plugin@1.1.23
    - @learncard/dynamic-loader-plugin@1.1.23
    - @learncard/expiration-plugin@1.2.23

## 3.16.3

### Patch Changes

- [#1293](https://github.com/learningeconomy/LearnCard/pull/1293) [`f77abec6b108d931e566c573f0694f2197e73eb9`](https://github.com/learningeconomy/LearnCard/commit/f77abec6b108d931e566c573f0694f2197e73eb9) Thanks [@smurflo2](https://github.com/smurflo2)! - Update ConsentFlow so it can read My Skill Profile data (Verifiable Data)

## 3.16.2

### Patch Changes

- [#1283](https://github.com/learningeconomy/LearnCard/pull/1283) [`4bf986418f6477a7659faa348307ae7af199182a`](https://github.com/learningeconomy/LearnCard/commit/4bf986418f6477a7659faa348307ae7af199182a) Thanks [@smurflo2](https://github.com/smurflo2)! - Add commands for seeding skill-frameworks (locally + staging)

- [#1271](https://github.com/learningeconomy/LearnCard/pull/1271) [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1862] FE: Revoke/suspend/unsuspend issued credentials followup part 1

- Updated dependencies [[`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`c749d55bec0fed881c3e488ffd90744e2eee021e`](https://github.com/learningeconomy/LearnCard/commit/c749d55bec0fed881c3e488ffd90744e2eee021e), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`3a0b110bd9503969c1f33c47505a43d2d199d083`](https://github.com/learningeconomy/LearnCard/commit/3a0b110bd9503969c1f33c47505a43d2d199d083), [`357ba3615d69cf28412ac779ddc4858139b46929`](https://github.com/learningeconomy/LearnCard/commit/357ba3615d69cf28412ac779ddc4858139b46929)]:
    - @learncard/helpers@1.3.4
    - @learncard/types@5.17.2
    - @learncard/core@9.4.22
    - @learncard/crypto-plugin@1.1.22
    - @learncard/did-web-plugin@1.1.22
    - @learncard/didkey-plugin@1.1.22
    - @learncard/didkit-plugin@1.9.2
    - @learncard/didkit-plugin-node@0.2.20
    - @learncard/encryption-plugin@1.1.22
    - @learncard/learn-card-plugin@1.2.22
    - @learncard/vc-plugin@1.5.2
    - @learncard/vc-templates-plugin@1.1.22
    - @learncard/dynamic-loader-plugin@1.1.22
    - @learncard/expiration-plugin@1.2.22

## 3.16.1

### Patch Changes

- Updated dependencies [[`1706490abb9a8c1b099882c84d144ccabf92ffe2`](https://github.com/learningeconomy/LearnCard/commit/1706490abb9a8c1b099882c84d144ccabf92ffe2)]:
    - @learncard/crypto-plugin@1.1.21
    - @learncard/did-web-plugin@1.1.21
    - @learncard/didkey-plugin@1.1.21
    - @learncard/didkit-plugin@1.9.1
    - @learncard/dynamic-loader-plugin@1.1.21
    - @learncard/encryption-plugin@1.1.21
    - @learncard/expiration-plugin@1.2.21
    - @learncard/helpers@1.3.3
    - @learncard/learn-card-plugin@1.2.21
    - @learncard/types@5.17.1
    - @learncard/vc-templates-plugin@1.1.21
    - @learncard/vc-plugin@1.5.1
    - @learncard/didkit-plugin-node@0.2.19
    - @learncard/core@9.4.21

## 3.16.0

### Minor Changes

- [#1269](https://github.com/learningeconomy/LearnCard/pull/1269) [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - feat: [LC-1798] Holder continuity export, restore, and metadata

    Adds a new `@learncard/holder-continuity` package for creating encrypted holder continuity bundles, reading them back, importing credentials into a fresh wallet, and restoring the original wallet directly from the exported private-key seed.

    Updates `@learncard/cli` to consume the new package and expose REPL helpers for export, import, and restore.

    Adds holder export metadata types, an authenticated brain-service route, and a network plugin method for exporting consent records and transaction history without exposing credential payloads or key material from the service.

    Adds bounded status-list fetching, optional verify-before-import support, bundle size guards, and capped holder metadata pagination.

### Patch Changes

- Updated dependencies [[`7e90089f517908562becf72eb3831e9208232278`](https://github.com/learningeconomy/LearnCard/commit/7e90089f517908562becf72eb3831e9208232278), [`406f5f64ff49aaecbf8cb499a7f6b294c7105cc3`](https://github.com/learningeconomy/LearnCard/commit/406f5f64ff49aaecbf8cb499a7f6b294c7105cc3), [`7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b`](https://github.com/learningeconomy/LearnCard/commit/7c5fea147f7c9876dd8d7cbe2ece082eb0e5a42b)]:
    - @learncard/helpers@1.3.2
    - @learncard/types@5.17.0
    - @learncard/didkit-plugin@1.9.0
    - @learncard/vc-plugin@1.5.0
    - @learncard/core@9.4.20
    - @learncard/did-web-plugin@1.1.20
    - @learncard/didkey-plugin@1.1.20
    - @learncard/didkit-plugin-node@0.2.18
    - @learncard/encryption-plugin@1.1.20
    - @learncard/learn-card-plugin@1.2.20
    - @learncard/vc-templates-plugin@1.1.20
    - @learncard/crypto-plugin@1.1.20
    - @learncard/dynamic-loader-plugin@1.1.20
    - @learncard/expiration-plugin@1.2.20

## 3.15.2

### Patch Changes

- [#1260](https://github.com/learningeconomy/LearnCard/pull/1260) [`8014ca6408ac30f9c356f3978cbbf9c3174b8e1d`](https://github.com/learningeconomy/LearnCard/commit/8014ca6408ac30f9c356f3978cbbf9c3174b8e1d) Thanks [@smurflo2](https://github.com/smurflo2)! - Add support for multiple global skills frameworks (specifically Pathsmith for now)

## 3.15.1

### Patch Changes

- [#1248](https://github.com/learningeconomy/LearnCard/pull/1248) [`fca17b1105b01812db1bce659970a3d9bdb4b56e`](https://github.com/learningeconomy/LearnCard/commit/fca17b1105b01812db1bce659970a3d9bdb4b56e) Thanks [@goblincore](https://github.com/goblincore)! - fix: [LC-1864] sendBoost on aligned-skills boost throws 'Credential does not match boost template'

- Updated dependencies [[`3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b`](https://github.com/learningeconomy/LearnCard/commit/3a05603c72d76020b43ec6bbd5e31b2b31c0fd2b), [`37439411ac68618fc27898ac4c0f48dbef4e424b`](https://github.com/learningeconomy/LearnCard/commit/37439411ac68618fc27898ac4c0f48dbef4e424b)]:
    - @learncard/types@5.16.0
    - @learncard/core@9.4.19
    - @learncard/helpers@1.3.1
    - @learncard/did-web-plugin@1.1.19
    - @learncard/didkey-plugin@1.1.19
    - @learncard/didkit-plugin@1.8.10
    - @learncard/didkit-plugin-node@0.2.17
    - @learncard/encryption-plugin@1.1.19
    - @learncard/learn-card-plugin@1.2.19
    - @learncard/vc-plugin@1.4.15
    - @learncard/vc-templates-plugin@1.1.19
    - @learncard/crypto-plugin@1.1.19
    - @learncard/dynamic-loader-plugin@1.1.19
    - @learncard/expiration-plugin@1.2.19

## 3.15.0

### Minor Changes

- [#1223](https://github.com/learningeconomy/LearnCard/pull/1223) [`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add end-to-end W3C Bitstring Status List support for LearnCard Network credentials.

    Issued VC 2.0 credentials now receive issuer-scoped Bitstring Status List entries, with support for revocation and suspension purposes, automatic list rollover, stable public status list credential URLs, and re-signed status list credentials when statuses change.

    The network plugin exposes status-list allocation plus suspend and unsuspend operations, shared types and helpers are exported for status list entries and bit operations, and VC verification now relies on DIDKit's native array-form credential status support.

    Prettified credential verification output now renders user-facing status messages such as `Status: Active`, `Status: Not Revoked`, `Status: Revoked`, and `Status: Suspended` instead of showing only the raw `status` check name.

### Patch Changes

- [#1225](https://github.com/learningeconomy/LearnCard/pull/1225) [`773bbd425d2e87796d5d713450397723e3c21c71`](https://github.com/learningeconomy/LearnCard/commit/773bbd425d2e87796d5d713450397723e3c21c71) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1644] Optimize sendCredential performance: backend + frontend + telemetry

- [#1217](https://github.com/learningeconomy/LearnCard/pull/1217) [`5d402748c33bbe4f23aa38f45953d03274f38b65`](https://github.com/learningeconomy/LearnCard/commit/5d402748c33bbe4f23aa38f45953d03274f38b65) Thanks [@smurflo2](https://github.com/smurflo2)! - Automatically refresh AI Insights credential when adding or deleting credential

- Updated dependencies [[`b61cfb80e80f382b22d673e7e826fc60528161e7`](https://github.com/learningeconomy/LearnCard/commit/b61cfb80e80f382b22d673e7e826fc60528161e7), [`53b315f16688fbe74f9f01f771cb3fe6263f33b6`](https://github.com/learningeconomy/LearnCard/commit/53b315f16688fbe74f9f01f771cb3fe6263f33b6)]:
    - @learncard/types@5.15.0
    - @learncard/helpers@1.3.0
    - @learncard/vc-plugin@1.4.14
    - @learncard/learn-card-plugin@1.2.18
    - @learncard/email-templates@1.0.2
    - @learncard/core@9.4.18
    - @learncard/did-web-plugin@1.1.18
    - @learncard/didkey-plugin@1.1.18
    - @learncard/didkit-plugin@1.8.9
    - @learncard/didkit-plugin-node@0.2.16
    - @learncard/encryption-plugin@1.1.18
    - @learncard/vc-templates-plugin@1.1.18
    - @learncard/crypto-plugin@1.1.18
    - @learncard/dynamic-loader-plugin@1.1.18
    - @learncard/expiration-plugin@1.2.18

## 3.14.5

### Patch Changes

- Updated dependencies [[`81482ce6a60c9c8c8218ee51016671488a2bfeae`](https://github.com/learningeconomy/LearnCard/commit/81482ce6a60c9c8c8218ee51016671488a2bfeae)]:
    - @learncard/didkit-plugin@1.8.8
    - @learncard/didkit-plugin-node@0.2.14

## 3.14.4

### Patch Changes

- [#1202](https://github.com/learningeconomy/LearnCard/pull/1202) [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02) Thanks [@Custard7](https://github.com/Custard7)! - fix: @learncard/partner-connect doc fixes

- [#1202](https://github.com/learningeconomy/LearnCard/pull/1202) [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02) Thanks [@Custard7](https://github.com/Custard7)! - Partner Connect SDK + brain service: schema validation hardening, ergonomics, typed errors.

    **SDK (`@learncard/partner-connect`)**

    - Added `PartnerConnectError` class (extends `Error`, implements `LearnCardError`). All SDK rejections now use it, unlocking `if (err instanceof PartnerConnectError)` and exhaustive `switch` on `err.code`. The legacy `{ code, message }` shape is preserved so existing call sites keep working.
    - `SummaryCredentialNextStep.keywords` is now optional. Apps that have no taxonomy data can omit the field entirely instead of passing a struct of `null` fields.

    **Types (`@learncard/types`)**

    - `SummaryCredentialDataValidator.nextSteps[].keywords` is now optional, matching the SDK type and removing pointless boilerplate from 90% of `sendAiSessionCredential` call sites.

    **Brain service (`@learncard/network-brain-service`)**

    - The `/app-store/event` route now deep-validates the `event` payload against `AppEventValidator` (the existing discriminated union from `@learncard/types`). Previously, the route accepted `z.record(z.string(), z.unknown())` and trusted handlers to parse fields manually, which meant malformed events (e.g. wrong `summaryData` shape on `send-ai-session-credential`) silently produced broken credentials. Malformed events now fail fast with a clear zod error at the route boundary.

- Updated dependencies [[`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02), [`0327b6c9870b0c2ca359f54629df019547eb118a`](https://github.com/learningeconomy/LearnCard/commit/0327b6c9870b0c2ca359f54629df019547eb118a), [`1e35f73c3a81f1517703d673823616cfcbb5798d`](https://github.com/learningeconomy/LearnCard/commit/1e35f73c3a81f1517703d673823616cfcbb5798d), [`da8b402d78db16c52dfc651275df31a22d634b02`](https://github.com/learningeconomy/LearnCard/commit/da8b402d78db16c52dfc651275df31a22d634b02)]:
    - @learncard/types@5.14.0
    - @learncard/didkit-plugin-node@0.2.13
    - @learncard/didkit-plugin@1.8.7
    - @learncard/core@9.4.17
    - @learncard/helpers@1.2.17
    - @learncard/did-web-plugin@1.1.17
    - @learncard/didkey-plugin@1.1.17
    - @learncard/encryption-plugin@1.1.17
    - @learncard/learn-card-plugin@1.2.17
    - @learncard/vc-plugin@1.4.13
    - @learncard/vc-templates-plugin@1.1.17
    - @learncard/crypto-plugin@1.1.17
    - @learncard/dynamic-loader-plugin@1.1.17
    - @learncard/expiration-plugin@1.2.17

## 3.14.3

### Patch Changes

- [#1197](https://github.com/learningeconomy/LearnCard/pull/1197) [`11a2c3a0c0cffd0c594cc08b4c5f2bee1085ed4e`](https://github.com/learningeconomy/LearnCard/commit/11a2c3a0c0cffd0c594cc08b4c5f2bee1085ed4e) Thanks [@gerardopar](https://github.com/gerardopar)! - add context check >=1.0.3+

## 3.14.2

### Patch Changes

- [#1184](https://github.com/learningeconomy/LearnCard/pull/1184) [`d34e3d32d844d99128071fe63d23585806349c35`](https://github.com/learningeconomy/LearnCard/commit/d34e3d32d844d99128071fe63d23585806349c35) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1746] - Per-Recipient Dynamic Evidence for Boost Credentials

## 3.14.1

### Patch Changes

- [#1161](https://github.com/learningeconomy/LearnCard/pull/1161) [`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `sendAiSessionCredential` to Partner Connect SDK for recording AI tutoring sessions.

    This enables App Store embedded apps to send AI Session credentials that are automatically organized under AI Topics. The feature includes:

    - **Partner Connect SDK**: New `sendAiSessionCredential()` method with structured summary data support
    - **Backend Support**: App event handler for `send-ai-session-credential` with listing-owned boost creation
    - **AI Topic Hierarchy**: Sessions are automatically organized under a parent AI Topic per app
    - **Client-Side Storage**: Credentials are immediately stored in the user's LearnCloud wallet
    - **Example App**: Updated with working AI Session creation flow

    Apps can now record structured learning sessions with key takeaways, skills demonstrated, learning outcomes, and recommended next steps that appear in the user's AI Topics page.

- [`98edecaa4348a95b67753b084da91ee38a3813d2`](https://github.com/learningeconomy/LearnCard/commit/98edecaa4348a95b67753b084da91ee38a3813d2) Thanks [@Custard7](https://github.com/Custard7)! - feat: [LC-1749] React-Email + Tenant Branding

    Introduces git-managed, tenant-branded email and SMS templates via the new `@learncard/email-templates` package, and wires tenant-aware email delivery through `lca-api` and `brain-service`.

    ### What's new
    - **`@learncard/email-templates` (new package)** — React Email templates for every transactional email the platform sends (login OTP, recovery email code, recovery key, inbox claim, endorsement request, guardian approval, account approved, guardian credential approval, etc.). Includes an SMS renderer, a tenant registry with per-tenant branding overrides, and a local preview server (`bun --filter @learncard/email-templates run dev`).
    - **`lca-api` + `brain-service`** — PostmarkAdapter now renders templates locally with tenant branding and delivers the result as raw HTML via Postmark's `sendEmail` API. Tenant is resolved from the request in `createContext` via `resolveTenantFromRequest()` and attached as `ctx.tenant` for every route.
    - **`@learncard/sss-key-manager`** — `createSSSStrategy({ tenantId })` now forwards an `X-Tenant-Id` header on every call to `lca-api` so recovery / OTP emails are branded for the tenant the user is signed into.
    - **`learn-card-app`** — Resolves the active tenant at SSS factory time and passes it into `createSSSStrategy`, so VetPass (and any future tenant) gets branded recovery emails out of the box.

    ### Behavior changes
    - **Recovery / OTP emails are always branded.** Previously, emails fell back to unstyled plain-text when the corresponding `POSTMARK_*_TEMPLATE_ALIAS` env var was unset. The server now renders the React Email template with tenant branding on every send; unset env vars are fine.
    - **New observable request header.** The SSS client sends `X-Tenant-Id: <tenant>` on all requests to `lca-api`. Proxies, WAFs, and log pipelines may surface this.

    ### Deployment notes (self-hosters)
    - The `POSTMARK_RECOVERY_EMAIL_CODE_TEMPLATE_ALIAS` and `POSTMARK_RECOVERY_KEY_TEMPLATE_ALIAS` env vars are no longer required — they're pure overrides now. You can remove them from your deployment config.
    - `POSTMARK_LOGIN_CODE_TEMPLATE_ALIAS` and `POSTMARK_ENDORSEMENT_REQUEST_TEMPLATE_ALIAS` are likewise optional overrides; the adapter renders locally by default.
    - An optional `DEFAULT_TENANT_ID` env var is now honored as the fallback when neither `X-Tenant-Id` nor `Origin` resolves to a known tenant.
    - Existing Postmark template customizations are not used unless the corresponding env var is set. To move your branding into version control, add an entry to `TENANT_EMAIL_BRANDING` in `packages/email-templates/src/tenant-registry.ts`.

    See [Configure Tenant-Branded Emails](../docs/how-to-guides/configure-tenant-branded-emails.md) and [Tenant-Branded Emails (architecture)](../docs/core-concepts/tenant-branded-emails.md) for details.

- [#1181](https://github.com/learningeconomy/LearnCard/pull/1181) [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1758] Add Plugins filter and Plugins category when building an app

- Updated dependencies [[`70ced8498dae6384f0f82a619fa1a02b878c972f`](https://github.com/learningeconomy/LearnCard/commit/70ced8498dae6384f0f82a619fa1a02b878c972f), [`98edecaa4348a95b67753b084da91ee38a3813d2`](https://github.com/learningeconomy/LearnCard/commit/98edecaa4348a95b67753b084da91ee38a3813d2), [`8e408e48f89db234bcb7d357787a0faf3a605488`](https://github.com/learningeconomy/LearnCard/commit/8e408e48f89db234bcb7d357787a0faf3a605488)]:
    - @learncard/types@5.13.6
    - @learncard/email-templates@1.0.1
    - @learncard/core@9.4.16
    - @learncard/helpers@1.2.16
    - @learncard/did-web-plugin@1.1.16
    - @learncard/didkey-plugin@1.1.16
    - @learncard/didkit-plugin@1.8.6
    - @learncard/didkit-plugin-node@0.2.12
    - @learncard/encryption-plugin@1.1.16
    - @learncard/learn-card-plugin@1.2.16
    - @learncard/vc-plugin@1.4.12
    - @learncard/vc-templates-plugin@1.1.16
    - @learncard/crypto-plugin@1.1.16
    - @learncard/dynamic-loader-plugin@1.1.16
    - @learncard/expiration-plugin@1.2.16

## 3.14.0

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

- [#1116](https://github.com/learningeconomy/LearnCard/pull/1116) [`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d) Thanks [@Custard7](https://github.com/Custard7)! - [LC-1742] feat: App-Scoped Counters + In-App Notifications

- [#1151](https://github.com/learningeconomy/LearnCard/pull/1151) [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc) Thanks [@goblincore](https://github.com/goblincore)! - [Feat] [LC-1729][LC-1730][LC-1731] Guardian-Gated Credential Issuance

- [#1149](https://github.com/learningeconomy/LearnCard/pull/1149) [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `requestLearnerContext` support across Partner Connect, the LearnCard host, and the network stack so embedded App Store apps can request learner context for AI flows.

    This also allows `requestConsent()` to resolve the configured contract from the app listing's integration when a contract URI is not passed explicitly, and adds a request-learner-context demo app to exercise the full flow.

- Updated dependencies [[`80943eba1b9451406f9e465e405fb7d785f5a43d`](https://github.com/learningeconomy/LearnCard/commit/80943eba1b9451406f9e465e405fb7d785f5a43d), [`c38452f9678c17aa13c2f3f6d16056cc8f9c7564`](https://github.com/learningeconomy/LearnCard/commit/c38452f9678c17aa13c2f3f6d16056cc8f9c7564), [`4250d4814b6f38fc9ed9982a94bcfb830ea36edc`](https://github.com/learningeconomy/LearnCard/commit/4250d4814b6f38fc9ed9982a94bcfb830ea36edc), [`68f8cfec63fa16f654a451efa120faa95dd5f362`](https://github.com/learningeconomy/LearnCard/commit/68f8cfec63fa16f654a451efa120faa95dd5f362)]:
    - @learncard/types@5.13.5
    - @learncard/core@9.4.15
    - @learncard/helpers@1.2.15
    - @learncard/did-web-plugin@1.1.15
    - @learncard/didkey-plugin@1.1.15
    - @learncard/didkit-plugin@1.8.5
    - @learncard/didkit-plugin-node@0.2.11
    - @learncard/encryption-plugin@1.1.15
    - @learncard/learn-card-plugin@1.2.15
    - @learncard/vc-plugin@1.4.11
    - @learncard/vc-templates-plugin@1.1.15
    - @learncard/crypto-plugin@1.1.15
    - @learncard/dynamic-loader-plugin@1.1.15
    - @learncard/expiration-plugin@1.2.15

## 3.13.5

### Patch Changes

- [#1139](https://github.com/learningeconomy/LearnCard/pull/1139) [`4599f016afc31f6e34b713c85af56d0355a71e67`](https://github.com/learningeconomy/LearnCard/commit/4599f016afc31f6e34b713c85af56d0355a71e67) Thanks [@goblincore](https://github.com/goblincore)! - feat: [LC-1726] First-class CLR 2.0 support in CredentialBuilder

## 3.13.4

### Patch Changes

- [#1147](https://github.com/learningeconomy/LearnCard/pull/1147) [`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a) Thanks [@Custard7](https://github.com/Custard7)! - feat:[LC-1737] - Simplify sending pre-signed credentials with

- Updated dependencies [[`c68bed993c5304a667dc75d422a118858848737a`](https://github.com/learningeconomy/LearnCard/commit/c68bed993c5304a667dc75d422a118858848737a)]:
    - @learncard/types@5.13.4
    - @learncard/core@9.4.14
    - @learncard/helpers@1.2.14
    - @learncard/did-web-plugin@1.1.14
    - @learncard/didkey-plugin@1.1.14
    - @learncard/didkit-plugin@1.8.4
    - @learncard/didkit-plugin-node@0.2.10
    - @learncard/encryption-plugin@1.1.14
    - @learncard/learn-card-plugin@1.2.14
    - @learncard/vc-plugin@1.4.10
    - @learncard/vc-templates-plugin@1.1.14
    - @learncard/crypto-plugin@1.1.14
    - @learncard/dynamic-loader-plugin@1.1.14
    - @learncard/expiration-plugin@1.2.14

## 3.13.3

### Patch Changes

- [#1122](https://github.com/learningeconomy/LearnCard/pull/1122) [`8b5325da517d957ef93598511ba7dca14b31a656`](https://github.com/learningeconomy/LearnCard/commit/8b5325da517d957ef93598511ba7dca14b31a656) Thanks [@goblincore](https://github.com/goblincore)! - feat: [LC-1663] Streamline Auto-verify email

- [#1135](https://github.com/learningeconomy/LearnCard/pull/1135) [`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-1602] - Gate Sensitive Profile Fields (Country, DOB, NotificationsWebhook, Email)

- Updated dependencies [[`fb6627b7fa3c4a07c83d4186619a937e6a83f369`](https://github.com/learningeconomy/LearnCard/commit/fb6627b7fa3c4a07c83d4186619a937e6a83f369)]:
    - @learncard/types@5.13.3
    - @learncard/core@9.4.13
    - @learncard/helpers@1.2.13
    - @learncard/did-web-plugin@1.1.13
    - @learncard/didkey-plugin@1.1.13
    - @learncard/didkit-plugin@1.8.3
    - @learncard/didkit-plugin-node@0.2.9
    - @learncard/encryption-plugin@1.1.13
    - @learncard/learn-card-plugin@1.2.13
    - @learncard/vc-plugin@1.4.9
    - @learncard/vc-templates-plugin@1.1.13
    - @learncard/crypto-plugin@1.1.13
    - @learncard/dynamic-loader-plugin@1.1.13
    - @learncard/expiration-plugin@1.2.13

## 3.13.2

### Patch Changes

- [#1125](https://github.com/learningeconomy/LearnCard/pull/1125) [`359a64bc190505255cf49b9317a7853b8fc71226`](https://github.com/learningeconomy/LearnCard/commit/359a64bc190505255cf49b9317a7853b8fc71226) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for OpenSALT Staging

- [#1120](https://github.com/learningeconomy/LearnCard/pull/1120) [`00976e097128d18c25c8016a75be9580cd3a7050`](https://github.com/learningeconomy/LearnCard/commit/00976e097128d18c25c8016a75be9580cd3a7050) Thanks [@smurflo2](https://github.com/smurflo2)! - OpenSALT import enhancements - proper classification of tier/competency, icons, pagination, and more!

- [#1126](https://github.com/learningeconomy/LearnCard/pull/1126) [`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8) Thanks [@gerardopar](https://github.com/gerardopar)! - fix: [LC-1654] - Fix Shared / Requested Insights

- [#1121](https://github.com/learningeconomy/LearnCard/pull/1121) [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1658] Add Application Submission Information in Admin Dashboard

- [#1123](https://github.com/learningeconomy/LearnCard/pull/1123) [`a702862957303a3e25c21bdc7f0998b3ee3e64a3`](https://github.com/learningeconomy/LearnCard/commit/a702862957303a3e25c21bdc7f0998b3ee3e64a3) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1680] Filter Dashboard Anayltics for integration by app id

- Updated dependencies [[`bba1f735e107d9cc86880e9f869413bc7072bff8`](https://github.com/learningeconomy/LearnCard/commit/bba1f735e107d9cc86880e9f869413bc7072bff8), [`fce9d2fd32898cfc64c59b88ca644dea3b53d1a5`](https://github.com/learningeconomy/LearnCard/commit/fce9d2fd32898cfc64c59b88ca644dea3b53d1a5)]:
    - @learncard/types@5.13.2
    - @learncard/core@9.4.12
    - @learncard/helpers@1.2.12
    - @learncard/did-web-plugin@1.1.12
    - @learncard/didkey-plugin@1.1.12
    - @learncard/didkit-plugin@1.8.2
    - @learncard/didkit-plugin-node@0.2.8
    - @learncard/encryption-plugin@1.1.12
    - @learncard/learn-card-plugin@1.2.12
    - @learncard/vc-plugin@1.4.8
    - @learncard/vc-templates-plugin@1.1.12
    - @learncard/crypto-plugin@1.1.12
    - @learncard/dynamic-loader-plugin@1.1.12
    - @learncard/expiration-plugin@1.2.12

## 3.13.1

### Patch Changes

- [#1085](https://github.com/learningeconomy/LearnCard/pull/1085) [`e8c886eac8907e127805e760c9622118c80c7bf5`](https://github.com/learningeconomy/LearnCard/commit/e8c886eac8907e127805e760c9622118c80c7bf5) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1639] Download CSV of Analytics from App Dashboard

- [#1056](https://github.com/learningeconomy/LearnCard/pull/1056) [`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-1632] [LC-1633] Add checkUserHasCredential app event and PartnerConnect SDK helper (with duplicate-claim prevention)

- [#1102](https://github.com/learningeconomy/LearnCard/pull/1102) [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add "Unsubmit" feature for app store listings

    Developers can now withdraw their pending app submissions by clicking "Unsubmit" on listings in PENDING_REVIEW status. The listing returns to DRAFT status and the APP_LISTING_SUBMITTED notification is automatically deleted from admin inboxes (via a new APP_LISTING_WITHDRAWN notification type that triggers notification cleanup in LCA-API).

- [#1093](https://github.com/learningeconomy/LearnCard/pull/1093) [`6a1e0096ab35d0c98a51c6e06aea347f2a3e89c2`](https://github.com/learningeconomy/LearnCard/commit/6a1e0096ab35d0c98a51c6e06aea347f2a3e89c2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Small dev change to not use NAPI didkit in local docker containers

- Updated dependencies [[`c83e3de987c11a6d95deec31c1fdb2401a990db2`](https://github.com/learningeconomy/LearnCard/commit/c83e3de987c11a6d95deec31c1fdb2401a990db2), [`fe4a1a265132271860460b8121e28ec0eacf4cb0`](https://github.com/learningeconomy/LearnCard/commit/fe4a1a265132271860460b8121e28ec0eacf4cb0)]:
    - @learncard/types@5.13.1
    - @learncard/core@9.4.11
    - @learncard/helpers@1.2.11
    - @learncard/did-web-plugin@1.1.11
    - @learncard/didkey-plugin@1.1.11
    - @learncard/didkit-plugin@1.8.1
    - @learncard/didkit-plugin-node@0.2.7
    - @learncard/encryption-plugin@1.1.11
    - @learncard/learn-card-plugin@1.2.11
    - @learncard/vc-plugin@1.4.7
    - @learncard/vc-templates-plugin@1.1.11
    - @learncard/crypto-plugin@1.1.11
    - @learncard/dynamic-loader-plugin@1.1.11
    - @learncard/expiration-plugin@1.2.11

## 3.13.0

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

- [#1065](https://github.com/learningeconomy/LearnCard/pull/1065) [`3935a7c28ded7270133496f30562bad54a14f200`](https://github.com/learningeconomy/LearnCard/commit/3935a7c28ded7270133496f30562bad54a14f200) Thanks [@rhen92](https://github.com/rhen92)! - feat: [LC-1638] In-App "Creds You've Earned" Dashboard

- [#1083](https://github.com/learningeconomy/LearnCard/pull/1083) [`01a12c4353c28196a6e49ea6996656717faa246a`](https://github.com/learningeconomy/LearnCard/commit/01a12c4353c28196a6e49ea6996656717faa246a) Thanks [@Custard7](https://github.com/Custard7)! - fix: PR Preview URI resolution

- [#1075](https://github.com/learningeconomy/LearnCard/pull/1075) [`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322) Thanks [@smurflo2](https://github.com/smurflo2)! - Add guardianGatedRoute so backend has access to isChildProfile and hasGuardianApproval

- [#1054](https://github.com/learningeconomy/LearnCard/pull/1054) [`b8f9581422406f78d3738c4c3a6d9f335725b745`](https://github.com/learningeconomy/LearnCard/commit/b8f9581422406f78d3738c4c3a6d9f335725b745) Thanks [@goblincore](https://github.com/goblincore)! - chore: [LC-1603} Add playwright tests for app listings + fix broken credential tests + clean up agents project context

- Updated dependencies [[`50fa611b714ae47fa3d6d56e7751ba59b5b71322`](https://github.com/learningeconomy/LearnCard/commit/50fa611b714ae47fa3d6d56e7751ba59b5b71322), [`34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c`](https://github.com/learningeconomy/LearnCard/commit/34ced8d1c933ca7015dd1d3bd37b6b2ff847de3c)]:
    - @learncard/helpers@1.2.10
    - @learncard/types@5.13.0
    - @learncard/didkit-plugin@1.8.0
    - @learncard/core@9.4.10
    - @learncard/did-web-plugin@1.1.10
    - @learncard/didkey-plugin@1.1.10
    - @learncard/didkit-plugin-node@0.2.6
    - @learncard/encryption-plugin@1.1.10
    - @learncard/learn-card-plugin@1.2.10
    - @learncard/vc-plugin@1.4.6
    - @learncard/vc-templates-plugin@1.1.10
    - @learncard/crypto-plugin@1.1.10
    - @learncard/dynamic-loader-plugin@1.1.10
    - @learncard/expiration-plugin@1.2.10

## 3.12.5

### Patch Changes

- [#1072](https://github.com/learningeconomy/LearnCard/pull/1072) [`5cc18a955913e1384d2107e9ba08cd876f2419c0`](https://github.com/learningeconomy/LearnCard/commit/5cc18a955913e1384d2107e9ba08cd876f2419c0) Thanks [@Custard7](https://github.com/Custard7)! - fix: Add DynamicLoaderPlugin to brain service for remote JSON-LD context resolution

- [#1068](https://github.com/learningeconomy/LearnCard/pull/1068) [`0fd14a6d66f05dc10ba2443ab99b1ca3dd7a6fa0`](https://github.com/learningeconomy/LearnCard/commit/0fd14a6d66f05dc10ba2443ab99b1ca3dd7a6fa0) Thanks [@Custard7](https://github.com/Custard7)! - fix: Singleton caching bug in getLearnCard

## 3.12.4

### Patch Changes

- [#1061](https://github.com/learningeconomy/LearnCard/pull/1061) [`be053cfa6bbffa8ff34ba65673d1696abe77e5f1`](https://github.com/learningeconomy/LearnCard/commit/be053cfa6bbffa8ff34ba65673d1696abe77e5f1) Thanks [@goblincore](https://github.com/goblincore)! - fix: Derive domain from existing env variable for brain service skill-renderer

## 3.12.3

### Patch Changes

- [#1053](https://github.com/learningeconomy/LearnCard/pull/1053) [`329ef8ef5c35d5a45635d426057c248ae0a66325`](https://github.com/learningeconomy/LearnCard/commit/329ef8ef5c35d5a45635d426057c248ae0a66325) Thanks [@Custard7](https://github.com/Custard7)! - fix: p2p badge claims

## 3.12.2

### Patch Changes

- [#1046](https://github.com/learningeconomy/LearnCard/pull/1046) [`36cd4d51908084c0775958014c18f7f0886898b1`](https://github.com/learningeconomy/LearnCard/commit/36cd4d51908084c0775958014c18f7f0886898b1) Thanks [@smurflo2](https://github.com/smurflo2)! - Fix: remove auth check for searching skill frameworks

## 3.12.1

### Patch Changes

- Updated dependencies [[`bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee`](https://github.com/learningeconomy/LearnCard/commit/bf4f00306f64e701f3c9acee4c5f7438d3f3b6ee)]:
    - @learncard/types@5.12.3
    - @learncard/core@9.4.9
    - @learncard/helpers@1.2.9
    - @learncard/did-web-plugin@1.1.9
    - @learncard/didkey-plugin@1.1.9
    - @learncard/didkit-plugin@1.7.5
    - @learncard/didkit-plugin-node@0.2.5
    - @learncard/encryption-plugin@1.1.9
    - @learncard/learn-card-plugin@1.2.9
    - @learncard/vc-plugin@1.4.5
    - @learncard/vc-templates-plugin@1.1.9
    - @learncard/crypto-plugin@1.1.9
    - @learncard/expiration-plugin@1.2.9

## 3.12.0

### Minor Changes

- [#1017](https://github.com/learningeconomy/LearnCard/pull/1017) [`f82707268adc17496b70cbcda5acb3d9750d8849`](https://github.com/learningeconomy/LearnCard/commit/f82707268adc17496b70cbcda5acb3d9750d8849) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Support OpenSALT skills

### Patch Changes

- [#1031](https://github.com/learningeconomy/LearnCard/pull/1031) [`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6) Thanks [@gerardopar](https://github.com/gerardopar)! - feat: [LC-982][LC-1625] - extend default boost permissions, add "canView"

- [#1033](https://github.com/learningeconomy/LearnCard/pull/1033) [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1601] Add AppEvent source

- [#1037](https://github.com/learningeconomy/LearnCard/pull/1037) [`370d75b1f7095aade140bf63cc71f7168be3ba7b`](https://github.com/learningeconomy/LearnCard/commit/370d75b1f7095aade140bf63cc71f7168be3ba7b) Thanks [@gerardopar](https://github.com/gerardopar)! - Fix tests can view

- Updated dependencies [[`495f2939cb6e4271cab0a88abea5105fb7e4f9b6`](https://github.com/learningeconomy/LearnCard/commit/495f2939cb6e4271cab0a88abea5105fb7e4f9b6), [`08a1c8a07501c2f426d16239c4b0551e518a7ed5`](https://github.com/learningeconomy/LearnCard/commit/08a1c8a07501c2f426d16239c4b0551e518a7ed5)]:
    - @learncard/types@5.12.2
    - @learncard/core@9.4.8
    - @learncard/helpers@1.2.8
    - @learncard/did-web-plugin@1.1.8
    - @learncard/didkey-plugin@1.1.8
    - @learncard/didkit-plugin@1.7.4
    - @learncard/didkit-plugin-node@0.2.4
    - @learncard/encryption-plugin@1.1.8
    - @learncard/learn-card-plugin@1.2.8
    - @learncard/vc-plugin@1.4.4
    - @learncard/vc-templates-plugin@1.1.8
    - @learncard/crypto-plugin@1.1.8
    - @learncard/expiration-plugin@1.2.8

## 3.11.3

### Patch Changes

- [#1015](https://github.com/learningeconomy/LearnCard/pull/1015) [`f5a9c0bdd87a073f3e9ac575538cdbdcaa48e58e`](https://github.com/learningeconomy/LearnCard/commit/f5a9c0bdd87a073f3e9ac575538cdbdcaa48e58e) Thanks [@Computer8004](https://github.com/Computer8004)! - feat: allow profileId routes to accept DID or profileId

    Updates 19 routes across the brain service to accept either a profileId OR a DID (did:web or did:key) for the profileId parameter. Uses the existing `getProfileIdFromString` helper to resolve identifiers, enabling more flexible API usage.

- [#1006](https://github.com/learningeconomy/LearnCard/pull/1006) [`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228) Thanks [@smurflo2](https://github.com/smurflo2)! - Add Self-Assigned Skills including optional proficiency level field on Boost -> Skill relationship

- Updated dependencies [[`caf231b53707174ea49f0eb2b65885a36b3e7228`](https://github.com/learningeconomy/LearnCard/commit/caf231b53707174ea49f0eb2b65885a36b3e7228)]:
    - @learncard/types@5.12.1
    - @learncard/core@9.4.7
    - @learncard/helpers@1.2.7
    - @learncard/did-web-plugin@1.1.7
    - @learncard/didkey-plugin@1.1.7
    - @learncard/didkit-plugin@1.7.3
    - @learncard/didkit-plugin-node@0.2.3
    - @learncard/encryption-plugin@1.1.7
    - @learncard/learn-card-plugin@1.2.7
    - @learncard/vc-plugin@1.4.3
    - @learncard/vc-templates-plugin@1.1.7
    - @learncard/crypto-plugin@1.1.7
    - @learncard/expiration-plugin@1.2.7

## 3.11.2

### Patch Changes

- [#1013](https://github.com/learningeconomy/LearnCard/pull/1013) [`d73ec6ef3f41f5eb53dc4ce43e6ceff94eccb556`](https://github.com/learningeconomy/LearnCard/commit/d73ec6ef3f41f5eb53dc4ce43e6ceff94eccb556) Thanks [@Custard7](https://github.com/Custard7)! - fix: Fix duplicate WHERE clause in received credentials query

- [#973](https://github.com/learningeconomy/LearnCard/pull/973) [`5b76830d328bd38b4f184458414ef478c9cc118a`](https://github.com/learningeconomy/LearnCard/commit/5b76830d328bd38b4f184458414ef478c9cc118a) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1510] [LC-1508] Replace temporary revoke for scouts with a more comprehensive solution

- [#1002](https://github.com/learningeconomy/LearnCard/pull/1002) [`758d92b1f247c539905ae5a761fdce366fa8a52d`](https://github.com/learningeconomy/LearnCard/commit/758d92b1f247c539905ae5a761fdce366fa8a52d) Thanks [@Custard7](https://github.com/Custard7)! - fix: Replace Swagger UI with Scalar

## 3.11.1

### Patch Changes

- [#983](https://github.com/learningeconomy/LearnCard/pull/983) [`50e72d3dd3abc9a8d4309ce1b3c1637f1baf6dbe`](https://github.com/learningeconomy/LearnCard/commit/50e72d3dd3abc9a8d4309ce1b3c1637f1baf6dbe) Thanks [@Custard7](https://github.com/Custard7)! - feat: Sentry Filtering

## 3.11.0

### Minor Changes

- [#991](https://github.com/learningeconomy/LearnCard/pull/991) [`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add semantic skill search backed by embeddings.

    The brain service now generates and stores vector embeddings for skills and exposes semantic search over skills using Neo4j vector queries. Embeddings are generated via Google Gemini embeddings (`gemini-embedding-001`) with configurable batching for efficient backfills, and backfill execution can be safely toggled via environment variables.

    This also adds the typed semantic search route and plugin method so SDK consumers can call semantic skill search directly through the network plugin.

### Patch Changes

- [#987](https://github.com/learningeconomy/LearnCard/pull/987) [`f9e1902456c88b5db3fcd7b934956b139796fa0c`](https://github.com/learningeconomy/LearnCard/commit/f9e1902456c88b5db3fcd7b934956b139796fa0c) Thanks [@smurflo2](https://github.com/smurflo2)! - [LC-1578] Optimize skill framework uploads (aka fix timeout error)

- [#980](https://github.com/learningeconomy/LearnCard/pull/980) [`efdfced27681ae5e68818a8a595eb76da59bd842`](https://github.com/learningeconomy/LearnCard/commit/efdfced27681ae5e68818a8a595eb76da59bd842) Thanks [@Custard7](https://github.com/Custard7)! - feat: Upgrade Instrumentation Tracing for Performance Monitoring

- [#994](https://github.com/learningeconomy/LearnCard/pull/994) [`a08f9afb3789268424a5e027a0e77998052b2d7f`](https://github.com/learningeconomy/LearnCard/commit/a08f9afb3789268424a5e027a0e77998052b2d7f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Surface all Signing Authorities when resolving app dids

- Updated dependencies [[`32e5cfacf499e9a68700170298040f3d313b38da`](https://github.com/learningeconomy/LearnCard/commit/32e5cfacf499e9a68700170298040f3d313b38da)]:
    - @learncard/types@5.12.0
    - @learncard/core@9.4.6
    - @learncard/helpers@1.2.6
    - @learncard/did-web-plugin@1.1.6
    - @learncard/didkey-plugin@1.1.6
    - @learncard/didkit-plugin@1.7.2
    - @learncard/didkit-plugin-node@0.2.2
    - @learncard/encryption-plugin@1.1.6
    - @learncard/learn-card-plugin@1.2.6
    - @learncard/vc-plugin@1.4.2
    - @learncard/vc-templates-plugin@1.1.6
    - @learncard/crypto-plugin@1.1.6
    - @learncard/expiration-plugin@1.2.6

## 3.10.2

### Patch Changes

- [#976](https://github.com/learningeconomy/LearnCard/pull/976) [`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-1325] Notification Change for Expired Invite Link

- [`fc6d1a25e0b7dbf6f08ee7bd2845a4691344221c`](https://github.com/learningeconomy/LearnCard/commit/fc6d1a25e0b7dbf6f08ee7bd2845a4691344221c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add app did routes to serverless.yml

- Updated dependencies [[`d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9`](https://github.com/learningeconomy/LearnCard/commit/d2bbcd71ac1af95da8328c6c0d9d7a84f69675b9)]:
    - @learncard/types@5.11.4
    - @learncard/core@9.4.5
    - @learncard/helpers@1.2.5
    - @learncard/did-web-plugin@1.1.5
    - @learncard/didkey-plugin@1.1.5
    - @learncard/didkit-plugin@1.7.1
    - @learncard/didkit-plugin-node@0.2.1
    - @learncard/encryption-plugin@1.1.5
    - @learncard/learn-card-plugin@1.2.5
    - @learncard/vc-plugin@1.4.1
    - @learncard/vc-templates-plugin@1.1.5
    - @learncard/crypto-plugin@1.1.5
    - @learncard/expiration-plugin@1.2.5

## 3.10.1

### Patch Changes

- [#969](https://github.com/learningeconomy/LearnCard/pull/969) [`d2b259d3afabd9509d96d8879c6080fcd707f3d6`](https://github.com/learningeconomy/LearnCard/commit/d2b259d3afabd9509d96d8879c6080fcd707f3d6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Serve app did:web documents and app issuer relationships.

    The brain service now resolves did:web:<host>:app:<slug> documents and
    tracks listing-issued credentials so app issuers can be recognized in
    the UI and activity graph.

## 3.10.0

### Minor Changes

- [#936](https://github.com/learningeconomy/LearnCard/pull/936) [`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - ## New Native DIDKit Plugin (`@learncard/didkit-plugin-node`)

    Adds a high-performance native Node.js DIDKit plugin using Rust and N-API, providing **~18x faster cold starts** compared to the WASM version.

    ### Key Features
    - **Native Performance**: Eliminates WASM compilation overhead on cold starts (~1100ms → ~60ms)
    - **Cross-Platform Binaries**: Prebuilt for Linux (x64/arm64, glibc/musl), macOS (x64/arm64), and Windows (x64)
    - **Drop-in Replacement**: API-compatible with `@learncard/didkit-plugin`
    - **JWE Support**: Full JWE and DAG-JWE encryption/decryption
    - **Async Operations**: All crypto operations run on separate thread pool, non-blocking

    ### Usage

    ```typescript
    import { initLearnCard } from '@learncard/init';

    // Use native plugin instead of WASM
    const learnCard = await initLearnCard({
        seed: 'your-seed',
        didkit: 'node', // <-- new option
    });
    ```

    ### When to Use
    - ✅ Serverless functions (AWS Lambda, Vercel)
    - ✅ Node.js servers (Express, Fastify, NestJS)
    - ✅ CLI tools and scripts
    - ✅ High-throughput credential processing

    ### Service Updates

    All LearnCard Network services (brain-service, learn-cloud-service, simple-signing-service) now use the native plugin in Docker/Lambda environments for improved cold start performance.

### Patch Changes

- Updated dependencies [[`7e30fc7116411ba19a4889cfbf9fc71dd725c309`](https://github.com/learningeconomy/LearnCard/commit/7e30fc7116411ba19a4889cfbf9fc71dd725c309)]:
    - @learncard/didkit-plugin-node@0.2.0
    - @learncard/didkit-plugin@1.7.0
    - @learncard/vc-plugin@1.4.0

## 3.9.6

### Patch Changes

- [#952](https://github.com/learningeconomy/LearnCard/pull/952) [`e41a15b2b2850fc3c562b254b3aef707d34e5437`](https://github.com/learningeconomy/LearnCard/commit/e41a15b2b2850fc3c562b254b3aef707d34e5437) Thanks [@Custard7](https://github.com/Custard7)! - fix: Encrypt for Recipient with SA

## 3.9.5

### Patch Changes

- [#945](https://github.com/learningeconomy/LearnCard/pull/945) [`a0e5a30dab11f0dcc0a23a6ddeeda999c37e0b89`](https://github.com/learningeconomy/LearnCard/commit/a0e5a30dab11f0dcc0a23a6ddeeda999c37e0b89) Thanks [@Custard7](https://github.com/Custard7)! - fix: Demoted Apps Missing from admin list

## 3.9.4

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

- Updated dependencies [[`016b7edc231273aab962b89b4351a3e229fca025`](https://github.com/learningeconomy/LearnCard/commit/016b7edc231273aab962b89b4351a3e229fca025)]:
    - @learncard/types@5.11.3
    - @learncard/core@9.4.4
    - @learncard/helpers@1.2.4
    - @learncard/did-web-plugin@1.1.4
    - @learncard/didkey-plugin@1.1.4
    - @learncard/didkit-plugin@1.6.4
    - @learncard/encryption-plugin@1.1.4
    - @learncard/learn-card-plugin@1.2.4
    - @learncard/vc-plugin@1.3.4
    - @learncard/vc-templates-plugin@1.1.4
    - @learncard/crypto-plugin@1.1.4
    - @learncard/expiration-plugin@1.2.4

## 3.9.3

### Patch Changes

- [#924](https://github.com/learningeconomy/LearnCard/pull/924) [`0a2b464c82c52edad1e7eb18267b79073d05d36b`](https://github.com/learningeconomy/LearnCard/commit/0a2b464c82c52edad1e7eb18267b79073d05d36b) Thanks [@Custard7](https://github.com/Custard7)! - feat: Add CredentialActivity Log for Auto-Delivery

- [#882](https://github.com/learningeconomy/LearnCard/pull/882) [`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f) Thanks [@Custard7](https://github.com/Custard7)! - feat: Unified Send

- [#922](https://github.com/learningeconomy/LearnCard/pull/922) [`95f6d91929e38231c7e616e4a6720c5c157861e2`](https://github.com/learningeconomy/LearnCard/commit/95f6d91929e38231c7e616e4a6720c5c157861e2) Thanks [@Custard7](https://github.com/Custard7)! - fix: Prevent CredentialActivity Deadlocking

- [#923](https://github.com/learningeconomy/LearnCard/pull/923) [`5eb024296c3b3155f7ec6062189876c05fb8ca37`](https://github.com/learningeconomy/LearnCard/commit/5eb024296c3b3155f7ec6062189876c05fb8ca37) Thanks [@Custard7](https://github.com/Custard7)! - fix: Apply locking fix to Inbox Credential

- Updated dependencies [[`73865cc62ea292badb99fe41ca8b0f484a12728f`](https://github.com/learningeconomy/LearnCard/commit/73865cc62ea292badb99fe41ca8b0f484a12728f)]:
    - @learncard/types@5.11.2
    - @learncard/core@9.4.3
    - @learncard/helpers@1.2.3
    - @learncard/did-web-plugin@1.1.3
    - @learncard/didkey-plugin@1.1.3
    - @learncard/didkit-plugin@1.6.3
    - @learncard/encryption-plugin@1.1.3
    - @learncard/learn-card-plugin@1.2.3
    - @learncard/vc-plugin@1.3.3
    - @learncard/vc-templates-plugin@1.1.3
    - @learncard/crypto-plugin@1.1.3
    - @learncard/expiration-plugin@1.2.3

## 3.9.2

### Patch Changes

- [#905](https://github.com/learningeconomy/LearnCard/pull/905) [`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d) Thanks [@Custard7](https://github.com/Custard7)! - feat: [LC-1103] Dynamic Boost Templates

- Updated dependencies [[`f8e50b1e3ceafccde28bef859b2c8b220acb2b7d`](https://github.com/learningeconomy/LearnCard/commit/f8e50b1e3ceafccde28bef859b2c8b220acb2b7d)]:
    - @learncard/types@5.11.1
    - @learncard/core@9.4.2
    - @learncard/helpers@1.2.2
    - @learncard/did-web-plugin@1.1.2
    - @learncard/didkey-plugin@1.1.2
    - @learncard/didkit-plugin@1.6.2
    - @learncard/encryption-plugin@1.1.2
    - @learncard/learn-card-plugin@1.2.2
    - @learncard/vc-plugin@1.3.2
    - @learncard/vc-templates-plugin@1.1.2
    - @learncard/crypto-plugin@1.1.2
    - @learncard/expiration-plugin@1.2.2

## 3.9.1

### Patch Changes

- [#902](https://github.com/learningeconomy/LearnCard/pull/902) [`0e7c2696df045597e3ba9b3ca992aaa85f425fb4`](https://github.com/learningeconomy/LearnCard/commit/0e7c2696df045597e3ba9b3ca992aaa85f425fb4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Correctly invalidate did web cache when claming a boost

## 3.9.0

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

- [#898](https://github.com/learningeconomy/LearnCard/pull/898) [`3727c732ad54b4a8ccb89c6354291799e953c8ab`](https://github.com/learningeconomy/LearnCard/commit/3727c732ad54b4a8ccb89c6354291799e953c8ab) Thanks [@Custard7](https://github.com/Custard7)! - feat: Add Default Permissions to Boosts

- Updated dependencies [[`3727c732ad54b4a8ccb89c6354291799e953c8ab`](https://github.com/learningeconomy/LearnCard/commit/3727c732ad54b4a8ccb89c6354291799e953c8ab), [`bb6749d4cd123ca1fcee8d6f657861ae77a614a2`](https://github.com/learningeconomy/LearnCard/commit/bb6749d4cd123ca1fcee8d6f657861ae77a614a2)]:
    - @learncard/types@5.11.0
    - @learncard/core@9.4.1
    - @learncard/helpers@1.2.1
    - @learncard/did-web-plugin@1.1.1
    - @learncard/didkey-plugin@1.1.1
    - @learncard/didkit-plugin@1.6.1
    - @learncard/encryption-plugin@1.1.1
    - @learncard/learn-card-plugin@1.2.1
    - @learncard/vc-plugin@1.3.1
    - @learncard/vc-templates-plugin@1.1.1
    - @learncard/crypto-plugin@1.1.1
    - @learncard/expiration-plugin@1.2.1

## 3.8.1

### Patch Changes

- [#893](https://github.com/learningeconomy/LearnCard/pull/893) [`4b1d40356ffd974915396fbee05d656f6c16f9c0`](https://github.com/learningeconomy/LearnCard/commit/4b1d40356ffd974915396fbee05d656f6c16f9c0) Thanks [@Custard7](https://github.com/Custard7)! - fix: serverless-prune for lambdas

## 3.8.0

### Minor Changes

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - Upgrade build tooling (esbuild `0.27.1`) and migrate to Zod v4 + TypeScript `5.9.3` across the monorepo.

    This includes follow-up fixes for Zod v4 behavior and typing changes:

    - Update query validators to preserve runtime deep-partial semantics while keeping TypeScript inference compatible with `{}` defaults.
    - Prevent `.partial()` + `.default()` from materializing omitted fields in permission updates (`canManageChildrenProfiles`).
    - Allow `Infinity` for generational query inputs in brain-service routes.
    - Document running Vitest in non-watch mode (`bun run test -- run`).

- [#858](https://github.com/learningeconomy/LearnCard/pull/858) [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9) Thanks [@Custard7](https://github.com/Custard7)! - feat: App Store CRUD & Partner Portal

### Patch Changes

- [`bc81280ae6423a19c39f3596f3d88142b8fe0732`](https://github.com/learningeconomy/LearnCard/commit/bc81280ae6423a19c39f3596f3d88142b8fe0732) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix CI

- Updated dependencies [[`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9), [`279e0491c5f284f9343ef0c39f3c38cd76e608f9`](https://github.com/learningeconomy/LearnCard/commit/279e0491c5f284f9343ef0c39f3c38cd76e608f9)]:
    - @learncard/did-web-plugin@1.1.0
    - @learncard/vc-templates-plugin@1.1.0
    - @learncard/helpers@1.2.0
    - @learncard/encryption-plugin@1.1.0
    - @learncard/expiration-plugin@1.2.0
    - @learncard/learn-card-plugin@1.2.0
    - @learncard/types@5.10.0
    - @learncard/core@9.4.0
    - @learncard/crypto-plugin@1.1.0
    - @learncard/didkey-plugin@1.1.0
    - @learncard/didkit-plugin@1.6.0
    - @learncard/vc-plugin@1.3.0

## 3.7.7

### Patch Changes

- [#871](https://github.com/learningeconomy/LearnCard/pull/871) [`057d9dd390e5900a0da19c097101c7b504c96183`](https://github.com/learningeconomy/LearnCard/commit/057d9dd390e5900a0da19c097101c7b504c96183) Thanks [@smurflo2](https://github.com/smurflo2)! - Remove permission check for reading framework and skill data

## 3.7.6

### Patch Changes

- [#867](https://github.com/learningeconomy/LearnCard/pull/867) [`d04dc8022457ed50c65c2eb878929d0e5653c91a`](https://github.com/learningeconomy/LearnCard/commit/d04dc8022457ed50c65c2eb878929d0e5653c91a) Thanks [@gerardopar](https://github.com/gerardopar)! - Lc 1406 insights

## 3.7.5

### Patch Changes

- [`b3314bbc1c948e762eb67048439cfbe4391eac45`](https://github.com/learningeconomy/LearnCard/commit/b3314bbc1c948e762eb67048439cfbe4391eac45) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix weird t.once error

## 3.7.4

### Patch Changes

- [#855](https://github.com/learningeconomy/LearnCard/pull/855) [`6d2769d0a864cac2d664657a5d78f743641e67ec`](https://github.com/learningeconomy/LearnCard/commit/6d2769d0a864cac2d664657a5d78f743641e67ec) Thanks [@gerardopar](https://github.com/gerardopar)! - Add metadata support on acceptCredential

## 3.7.3

### Patch Changes

- Updated dependencies [[`cb518c2f15b8257eb07fa2c606f52dd3304bc9ea`](https://github.com/learningeconomy/LearnCard/commit/cb518c2f15b8257eb07fa2c606f52dd3304bc9ea)]:
    - @learncard/types@5.9.2
    - @learncard/vc-templates-plugin@1.0.71
    - @learncard/core@9.3.44
    - @learncard/helpers@1.1.32
    - @learncard/did-web-plugin@1.0.81
    - @learncard/didkey-plugin@1.0.55
    - @learncard/didkit-plugin@1.5.37
    - @learncard/encryption-plugin@1.0.29
    - @learncard/learn-card-plugin@1.1.66
    - @learncard/vc-plugin@1.2.7
    - @learncard/expiration-plugin@1.1.68
    - @learncard/crypto-plugin@1.0.55

## 3.7.2

### Patch Changes

- [#850](https://github.com/learningeconomy/LearnCard/pull/850) [`3c10bbf4677e783fb8080f5aea1370eb7459f088`](https://github.com/learningeconomy/LearnCard/commit/3c10bbf4677e783fb8080f5aea1370eb7459f088) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Improve auto-connect behavior and fix Cypher aggregation

    - Connect recipients across descendant boosts when a parent boost has `autoConnectRecipients` enabled.
    - Fix Cypher aggregation in write-time connection computation by splitting collection steps.
    - Store `CONNECTED_WITH` sources as `boost:<parentId>` so toggling `autoConnectRecipients` off removes only those edges.
    - Slightly more work at write-time to simplify and speed up read-time connections.

## 3.7.1

### Patch Changes

- [#851](https://github.com/learningeconomy/LearnCard/pull/851) [`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2) Thanks [@gerardopar](https://github.com/gerardopar)! - Add arbitrary metadata support when sending credentials that gets plumbed through to the notification payload

- Updated dependencies [[`a8ba030d48e75094fd64cd3da0725c3c0f468cf2`](https://github.com/learningeconomy/LearnCard/commit/a8ba030d48e75094fd64cd3da0725c3c0f468cf2)]:
    - @learncard/types@5.9.1
    - @learncard/core@9.3.43
    - @learncard/helpers@1.1.31
    - @learncard/did-web-plugin@1.0.80
    - @learncard/didkey-plugin@1.0.54
    - @learncard/didkit-plugin@1.5.36
    - @learncard/encryption-plugin@1.0.28
    - @learncard/learn-card-plugin@1.1.65
    - @learncard/vc-plugin@1.2.6
    - @learncard/vc-templates-plugin@1.0.70
    - @learncard/expiration-plugin@1.1.67
    - @learncard/crypto-plugin@1.0.54

## 3.7.0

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
    - @learncard/types@5.9.0
    - @learncard/helpers@1.1.30
    - @learncard/core@9.3.42
    - @learncard/did-web-plugin@1.0.79
    - @learncard/didkey-plugin@1.0.53
    - @learncard/didkit-plugin@1.5.35
    - @learncard/encryption-plugin@1.0.27
    - @learncard/learn-card-plugin@1.1.64
    - @learncard/vc-plugin@1.2.5
    - @learncard/vc-templates-plugin@1.0.69
    - @learncard/expiration-plugin@1.1.66
    - @learncard/crypto-plugin@1.0.53

## 3.6.13

### Patch Changes

- [#844](https://github.com/learningeconomy/LearnCard/pull/844) [`c00f3e3cceed125aa77bbca7d70c99cacfaae830`](https://github.com/learningeconomy/LearnCard/commit/c00f3e3cceed125aa77bbca7d70c99cacfaae830) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1001] Iterations: Add more granular approval token tracking and error behavior

- [#846](https://github.com/learningeconomy/LearnCard/pull/846) [`56bcdc004441a84c8045a007944a394f48cb4bbc`](https://github.com/learningeconomy/LearnCard/commit/56bcdc004441a84c8045a007944a394f48cb4bbc) Thanks [@goblincore](https://github.com/goblincore)! - Send user notification email upon account approval

- [#839](https://github.com/learningeconomy/LearnCard/pull/839) [`065b250ea165339a6f964ad1b97a352015b28262`](https://github.com/learningeconomy/LearnCard/commit/065b250ea165339a6f964ad1b97a352015b28262) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Automatically lower case Signing Authority names

- [#844](https://github.com/learningeconomy/LearnCard/pull/844) [`c00f3e3cceed125aa77bbca7d70c99cacfaae830`](https://github.com/learningeconomy/LearnCard/commit/c00f3e3cceed125aa77bbca7d70c99cacfaae830) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1001] Iterations: Add more granular approval token tracking and error behavior

- Updated dependencies [[`ff96c92a9066be7d292b7206d3b4285e8612486a`](https://github.com/learningeconomy/LearnCard/commit/ff96c92a9066be7d292b7206d3b4285e8612486a)]:
    - @learncard/learn-card-plugin@1.1.63

## 3.6.12

### Patch Changes

- [#841](https://github.com/learningeconomy/LearnCard/pull/841) [`c128a50ca1a6e544010e11009ed5a0b0404a9db5`](https://github.com/learningeconomy/LearnCard/commit/c128a50ca1a6e544010e11009ed5a0b0404a9db5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add more indices

## 3.6.11

### Patch Changes

- Updated dependencies [[`4443d7ac2a3b90da642be905767099e9e59000c8`](https://github.com/learningeconomy/LearnCard/commit/4443d7ac2a3b90da642be905767099e9e59000c8)]:
    - @learncard/vc-templates-plugin@1.0.68

## 3.6.10

### Patch Changes

- [#837](https://github.com/learningeconomy/LearnCard/pull/837) [`473099d69384e393e485e75a2dd0362236ba6b2d`](https://github.com/learningeconomy/LearnCard/commit/473099d69384e393e485e75a2dd0362236ba6b2d) Thanks [@Custard7](https://github.com/Custard7)! - Bump LCN

## 3.6.8

### Patch Changes

- [#833](https://github.com/learningeconomy/LearnCard/pull/833) [`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959) Thanks [@Custard7](https://github.com/Custard7)! - chore: Bump Versions for Embed SDK PR

- Updated dependencies [[`5fbc434308423d97db4fc8cf63898ed8f8980959`](https://github.com/learningeconomy/LearnCard/commit/5fbc434308423d97db4fc8cf63898ed8f8980959)]:
    - @learncard/types@5.8.11
    - @learncard/core@9.3.41
    - @learncard/helpers@1.1.29
    - @learncard/did-web-plugin@1.0.78
    - @learncard/didkey-plugin@1.0.52
    - @learncard/didkit-plugin@1.5.34
    - @learncard/encryption-plugin@1.0.26
    - @learncard/learn-card-plugin@1.1.62
    - @learncard/vc-plugin@1.2.4
    - @learncard/vc-templates-plugin@1.0.67
    - @learncard/expiration-plugin@1.1.65
    - @learncard/crypto-plugin@1.0.52

## 3.6.6

### Patch Changes

- Updated dependencies [[`9d8e71a4e4ca97c004d0d639fcc2869bc008b67e`](https://github.com/learningeconomy/LearnCard/commit/9d8e71a4e4ca97c004d0d639fcc2869bc008b67e)]:
    - @learncard/types@5.8.9
    - @learncard/core@9.3.40
    - @learncard/helpers@1.1.28
    - @learncard/did-web-plugin@1.0.77
    - @learncard/didkey-plugin@1.0.51
    - @learncard/didkit-plugin@1.5.33
    - @learncard/encryption-plugin@1.0.25
    - @learncard/learn-card-plugin@1.1.61
    - @learncard/vc-plugin@1.2.3
    - @learncard/vc-templates-plugin@1.0.66
    - @learncard/expiration-plugin@1.1.64
    - @learncard/crypto-plugin@1.0.51

## 3.6.5

### Patch Changes

- [#823](https://github.com/learningeconomy/LearnCard/pull/823) [`05dd394df6e56f066f222748d89c1aa82e47e826`](https://github.com/learningeconomy/LearnCard/commit/05dd394df6e56f066f222748d89c1aa82e47e826) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1001] Add LCN routes for handling account approval via consent email

## 3.6.4

### Patch Changes

- [#825](https://github.com/learningeconomy/LearnCard/pull/825) [`db6fdcde184dc543f5c1a1428e649f558d780621`](https://github.com/learningeconomy/LearnCard/commit/db6fdcde184dc543f5c1a1428e649f558d780621) Thanks [@goblincore](https://github.com/goblincore)! - fix: Add local dev fallback for notification queue

## 3.6.3

### Patch Changes

- Updated dependencies [[`fdc014b626700cc1ad85a6cdf809b9066d05f8a3`](https://github.com/learningeconomy/LearnCard/commit/fdc014b626700cc1ad85a6cdf809b9066d05f8a3)]:
    - @learncard/didkit-plugin@1.5.32
    - @learncard/learn-card-plugin@1.1.60
    - @learncard/vc-plugin@1.2.2
    - @learncard/expiration-plugin@1.1.63

## 3.6.2

### Patch Changes

- [#811](https://github.com/learningeconomy/LearnCard/pull/811) [`8c3f9ad3846c57b0442b5a09c74ee63323e47c34`](https://github.com/learningeconomy/LearnCard/commit/8c3f9ad3846c57b0442b5a09c74ee63323e47c34) Thanks [@goblincore](https://github.com/goblincore)! - chore: [LC-1001] Add 'approved' field to user profile

- Updated dependencies [[`8c3f9ad3846c57b0442b5a09c74ee63323e47c34`](https://github.com/learningeconomy/LearnCard/commit/8c3f9ad3846c57b0442b5a09c74ee63323e47c34)]:
    - @learncard/types@5.8.7
    - @learncard/core@9.3.39
    - @learncard/helpers@1.1.27
    - @learncard/did-web-plugin@1.0.76
    - @learncard/didkey-plugin@1.0.50
    - @learncard/didkit-plugin@1.5.31
    - @learncard/encryption-plugin@1.0.24
    - @learncard/learn-card-plugin@1.1.59
    - @learncard/vc-plugin@1.2.1
    - @learncard/vc-templates-plugin@1.0.65
    - @learncard/expiration-plugin@1.1.62
    - @learncard/crypto-plugin@1.0.50

## 3.6.1

### Patch Changes

- Updated dependencies [[`15480b7f8ab73d9d5af67e38fd39eb7d0fcb1380`](https://github.com/learningeconomy/LearnCard/commit/15480b7f8ab73d9d5af67e38fd39eb7d0fcb1380)]:
    - @learncard/vc-templates-plugin@1.0.64

## 3.6.0

### Minor Changes

- [#807](https://github.com/learningeconomy/LearnCard/pull/807) [`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add initFromApiKey support

### Patch Changes

- Updated dependencies [[`cfabf6686a0233ed89de6201a70c01598c5ab298`](https://github.com/learningeconomy/LearnCard/commit/cfabf6686a0233ed89de6201a70c01598c5ab298)]:
    - @learncard/vc-plugin@1.2.0
    - @learncard/expiration-plugin@1.1.61

## 3.5.22

### Patch Changes

- [#800](https://github.com/learningeconomy/LearnCard/pull/800) [`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3) Thanks [@Custard7](https://github.com/Custard7)! - chore: Add Interop Tests for DCC + Multikey to DID Doc

- [#805](https://github.com/learningeconomy/LearnCard/pull/805) [`3627c858a339630e4cf033b64cb04564ff78040c`](https://github.com/learningeconomy/LearnCard/commit/3627c858a339630e4cf033b64cb04564ff78040c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [Hotfix] KeyAgreement Backwards Compatibility

- [#803](https://github.com/learningeconomy/LearnCard/pull/803) [`beb9c54789a2f48b06e1f82082e1dd51eab6b51d`](https://github.com/learningeconomy/LearnCard/commit/beb9c54789a2f48b06e1f82082e1dd51eab6b51d) Thanks [@goblincore](https://github.com/goblincore)! - [LC-1001] Add country to user profile

- Updated dependencies [[`f61e75a7a1de5913e4a7a2b381aa9815e726cec3`](https://github.com/learningeconomy/LearnCard/commit/f61e75a7a1de5913e4a7a2b381aa9815e726cec3), [`beb9c54789a2f48b06e1f82082e1dd51eab6b51d`](https://github.com/learningeconomy/LearnCard/commit/beb9c54789a2f48b06e1f82082e1dd51eab6b51d)]:
    - @learncard/types@5.8.6
    - @learncard/didkit-plugin@1.5.30
    - @learncard/vc-plugin@1.1.60
    - @learncard/core@9.3.38
    - @learncard/helpers@1.1.26
    - @learncard/did-web-plugin@1.0.75
    - @learncard/didkey-plugin@1.0.49
    - @learncard/encryption-plugin@1.0.23
    - @learncard/learn-card-plugin@1.1.58
    - @learncard/vc-templates-plugin@1.0.63
    - @learncard/expiration-plugin@1.1.60
    - @learncard/crypto-plugin@1.0.49

## 3.5.21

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

## 3.5.20

### Patch Changes

- [#796](https://github.com/learningeconomy/LearnCard/pull/796) [`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add AUTO_CONNECT claim hook

- Updated dependencies [[`00c5403c2932185290ae4e226ca4bf446a1d636c`](https://github.com/learningeconomy/LearnCard/commit/00c5403c2932185290ae4e226ca4bf446a1d636c)]:
    - @learncard/types@5.8.5
    - @learncard/core@9.3.37
    - @learncard/helpers@1.1.25
    - @learncard/did-web-plugin@1.0.74
    - @learncard/didkey-plugin@1.0.48
    - @learncard/didkit-plugin@1.5.29
    - @learncard/encryption-plugin@1.0.22
    - @learncard/learn-card-plugin@1.1.57
    - @learncard/vc-plugin@1.1.59
    - @learncard/vc-templates-plugin@1.0.62
    - @learncard/expiration-plugin@1.1.59
    - @learncard/crypto-plugin@1.0.48

## 3.5.19

### Patch Changes

- [#794](https://github.com/learningeconomy/LearnCard/pull/794) [`3707252bea0526aed3c17f0501ec3275e162f6bb`](https://github.com/learningeconomy/LearnCard/commit/3707252bea0526aed3c17f0501ec3275e162f6bb) Thanks [@goblincore](https://github.com/goblincore)! - Add highlightedCredentials field on LCNProfile

- Updated dependencies [[`3707252bea0526aed3c17f0501ec3275e162f6bb`](https://github.com/learningeconomy/LearnCard/commit/3707252bea0526aed3c17f0501ec3275e162f6bb)]:
    - @learncard/types@5.8.4
    - @learncard/core@9.3.36
    - @learncard/helpers@1.1.24
    - @learncard/did-web-plugin@1.0.73
    - @learncard/didkey-plugin@1.0.47
    - @learncard/didkit-plugin@1.5.28
    - @learncard/encryption-plugin@1.0.21
    - @learncard/learn-card-plugin@1.1.56
    - @learncard/vc-plugin@1.1.58
    - @learncard/vc-templates-plugin@1.0.61
    - @learncard/expiration-plugin@1.1.58
    - @learncard/crypto-plugin@1.0.47

## 3.5.18

### Patch Changes

- [`110f04e2b4687848fee71b315843c746fdff9772`](https://github.com/learningeconomy/LearnCard/commit/110f04e2b4687848fee71b315843c746fdff9772) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix bug with autoConnectRecipients

## 3.5.17

### Patch Changes

- [#776](https://github.com/learningeconomy/LearnCard/pull/776) [`1d857d892a25990999e533863f0c50feb2727340`](https://github.com/learningeconomy/LearnCard/commit/1d857d892a25990999e533863f0c50feb2727340) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add countBoostRecipientsWithChildren resolver

## 3.5.16

### Patch Changes

- Updated dependencies [[`df90eee5e7176ce57a4cdb2124ff1578890a8345`](https://github.com/learningeconomy/LearnCard/commit/df90eee5e7176ce57a4cdb2124ff1578890a8345)]:
    - @learncard/didkit-plugin@1.5.27
    - @learncard/learn-card-plugin@1.1.55
    - @learncard/vc-plugin@1.1.57
    - @learncard/expiration-plugin@1.1.57

## 3.5.15

### Patch Changes

- [#773](https://github.com/learningeconomy/LearnCard/pull/773) [`98a86fb6fda26f5bb83e72da655e7acf4acaf260`](https://github.com/learningeconomy/LearnCard/commit/98a86fb6fda26f5bb83e72da655e7acf4acaf260) Thanks [@Custard7](https://github.com/Custard7)! - feat: Update E2E Tests for Universal Inbox

## 3.5.14

### Patch Changes

- Updated dependencies [[`55b342b57df9f66a7d1d539964f4c6985b7062bb`](https://github.com/learningeconomy/LearnCard/commit/55b342b57df9f66a7d1d539964f4c6985b7062bb)]:
    - @learncard/didkit-plugin@1.5.26
    - @learncard/learn-card-plugin@1.1.54
    - @learncard/vc-plugin@1.1.56
    - @learncard/expiration-plugin@1.1.56

## 3.5.13

### Patch Changes

- [#771](https://github.com/learningeconomy/LearnCard/pull/771) [`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getPaginatedBoostsWithChildren

- Updated dependencies [[`d0e2245d915c711d69e98f5a8f5c9fd7909f13ef`](https://github.com/learningeconomy/LearnCard/commit/d0e2245d915c711d69e98f5a8f5c9fd7909f13ef)]:
    - @learncard/types@5.8.3
    - @learncard/core@9.3.35
    - @learncard/helpers@1.1.23
    - @learncard/did-web-plugin@1.0.72
    - @learncard/didkey-plugin@1.0.46
    - @learncard/didkit-plugin@1.5.25
    - @learncard/encryption-plugin@1.0.20
    - @learncard/learn-card-plugin@1.1.53
    - @learncard/vc-plugin@1.1.55
    - @learncard/vc-templates-plugin@1.0.60
    - @learncard/expiration-plugin@1.1.55
    - @learncard/crypto-plugin@1.0.46

## 3.5.12

### Patch Changes

- [#770](https://github.com/learningeconomy/LearnCard/pull/770) [`b27587a70d3ddfd2d2f54d2008b7fa37fc3985a4`](https://github.com/learningeconomy/LearnCard/commit/b27587a70d3ddfd2d2f54d2008b7fa37fc3985a4) Thanks [@Custard7](https://github.com/Custard7)! - 🧹Chore: Update Git Actions to use Git Environments

- Updated dependencies [[`41a24971a8e9a916736c82e44b5b41f1da1f1a67`](https://github.com/learningeconomy/LearnCard/commit/41a24971a8e9a916736c82e44b5b41f1da1f1a67)]:
    - @learncard/core@9.3.34
    - @learncard/helpers@1.1.22
    - @learncard/types@5.8.2
    - @learncard/crypto-plugin@1.0.45
    - @learncard/did-web-plugin@1.0.71
    - @learncard/didkey-plugin@1.0.45
    - @learncard/didkit-plugin@1.5.24
    - @learncard/encryption-plugin@1.0.19
    - @learncard/expiration-plugin@1.1.54
    - @learncard/learn-card-plugin@1.1.52
    - @learncard/vc-plugin@1.1.54
    - @learncard/vc-templates-plugin@1.0.59

## 3.5.11

### Patch Changes

- [`4f7e691db5440ad5ffa5a200690974e500572bf0`](https://github.com/learningeconomy/LearnCard/commit/4f7e691db5440ad5ffa5a200690974e500572bf0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update SR Contract URI

- [`459629af8a49fc7292602352ef87e71593af526c`](https://github.com/learningeconomy/LearnCard/commit/459629af8a49fc7292602352ef87e71593af526c) Thanks [@smurflo2](https://github.com/smurflo2)! - Hardcode SR contract URI

## 3.5.10

### Patch Changes

- [#758](https://github.com/learningeconomy/LearnCard/pull/758) [`fed6117ee9e849839b6211897fd1e71f95d013fd`](https://github.com/learningeconomy/LearnCard/commit/fed6117ee9e849839b6211897fd1e71f95d013fd) Thanks [@smurflo2](https://github.com/smurflo2)! - Add special handling for SmartResume integration

## 3.5.9

### Patch Changes

- [#753](https://github.com/learningeconomy/LearnCard/pull/753) [`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add defaultEnabled flags to contracts as a UI hint

- [#753](https://github.com/learningeconomy/LearnCard/pull/753) [`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Do not issue autoboosts when the user has not given write permission for it!

- Updated dependencies [[`dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8`](https://github.com/learningeconomy/LearnCard/commit/dd5bfff7d94670f43e53d6e7c86a6fd3f80d92b8)]:
    - @learncard/types@5.8.1
    - @learncard/core@9.3.33
    - @learncard/helpers@1.1.21
    - @learncard/did-web-plugin@1.0.70
    - @learncard/didkey-plugin@1.0.44
    - @learncard/didkit-plugin@1.5.23
    - @learncard/encryption-plugin@1.0.18
    - @learncard/learn-card-plugin@1.1.51
    - @learncard/vc-plugin@1.1.53
    - @learncard/vc-templates-plugin@1.0.58
    - @learncard/expiration-plugin@1.1.53
    - @learncard/crypto-plugin@1.0.44

## 3.5.8

### Patch Changes

- Updated dependencies [[`7d77c34d7f4c9a6f6702d0213684747c3c196758`](https://github.com/learningeconomy/LearnCard/commit/7d77c34d7f4c9a6f6702d0213684747c3c196758)]:
    - @learncard/didkit-plugin@1.5.22
    - @learncard/learn-card-plugin@1.1.50
    - @learncard/vc-plugin@1.1.52
    - @learncard/expiration-plugin@1.1.52

## 3.5.7

### Patch Changes

- [#730](https://github.com/learningeconomy/LearnCard/pull/730) [`b979f88ea7e60f24863ec7e3120b6f04d61ceef8`](https://github.com/learningeconomy/LearnCard/commit/b979f88ea7e60f24863ec7e3120b6f04d61ceef8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix potential Neo4j Deadlock when creating a child boost

## 3.5.6

### Patch Changes

- [#727](https://github.com/learningeconomy/LearnCard/pull/727) [`3922c670b598a19ec33084ae4cadbdcf89177f64`](https://github.com/learningeconomy/LearnCard/commit/3922c670b598a19ec33084ae4cadbdcf89177f64) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Better VC 2 support

- Updated dependencies [[`3922c670b598a19ec33084ae4cadbdcf89177f64`](https://github.com/learningeconomy/LearnCard/commit/3922c670b598a19ec33084ae4cadbdcf89177f64)]:
    - @learncard/vc-templates-plugin@1.0.57
    - @learncard/vc-plugin@1.1.51
    - @learncard/expiration-plugin@1.1.51

## 3.5.5

### Patch Changes

- [#664](https://github.com/learningeconomy/LearnCard/pull/664) [`3e4e7b70f5a357c098aa88c3a97d19ce879a8d6c`](https://github.com/learningeconomy/LearnCard/commit/3e4e7b70f5a357c098aa88c3a97d19ce879a8d6c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Refined connection logic for auto-connect boosts to ensure bi-directional connections are established. Updated `getConnections`, `getConnectedBoostRecipients`, and `countConnectedBoostRecipients` to use consistent connection resolution. Ported and expanded tests for connected boost recipients to E2E.

## 3.5.4

### Patch Changes

- Updated dependencies [[`610657555402897bc2b0321be81a17975d28c0f4`](https://github.com/learningeconomy/LearnCard/commit/610657555402897bc2b0321be81a17975d28c0f4)]:
    - @learncard/helpers@1.1.20
    - @learncard/core@9.3.32
    - @learncard/didkey-plugin@1.0.43
    - @learncard/crypto-plugin@1.0.43
    - @learncard/did-web-plugin@1.0.69
    - @learncard/didkit-plugin@1.5.21
    - @learncard/encryption-plugin@1.0.17
    - @learncard/expiration-plugin@1.1.50
    - @learncard/learn-card-plugin@1.1.49
    - @learncard/vc-plugin@1.1.50
    - @learncard/vc-templates-plugin@1.0.56

## 3.5.3

### Patch Changes

- Updated dependencies [[`52f0829ffdcc9b0f896fe72f10195e37e00d63d3`](https://github.com/learningeconomy/LearnCard/commit/52f0829ffdcc9b0f896fe72f10195e37e00d63d3)]:
    - @learncard/vc-templates-plugin@1.0.55
    - @learncard/didkit-plugin@1.5.20
    - @learncard/learn-card-plugin@1.1.48
    - @learncard/vc-plugin@1.1.49
    - @learncard/expiration-plugin@1.1.49

## 3.5.2

### Patch Changes

- Updated dependencies [[`fe42f075d452eda41ed013a3eb9668bdc6a4ef60`](https://github.com/learningeconomy/LearnCard/commit/fe42f075d452eda41ed013a3eb9668bdc6a4ef60), [`fe42f075d452eda41ed013a3eb9668bdc6a4ef60`](https://github.com/learningeconomy/LearnCard/commit/fe42f075d452eda41ed013a3eb9668bdc6a4ef60)]:
    - @learncard/didkit-plugin@1.5.19
    - @learncard/vc-templates-plugin@1.0.54
    - @learncard/learn-card-plugin@1.1.47
    - @learncard/vc-plugin@1.1.48
    - @learncard/expiration-plugin@1.1.48

## 3.5.1

### Patch Changes

- Updated dependencies [[`953ab1fa7c8db697e2d7b9761a214835ddc4d4e0`](https://github.com/learningeconomy/LearnCard/commit/953ab1fa7c8db697e2d7b9761a214835ddc4d4e0)]:
    - @learncard/vc-templates-plugin@1.0.53

## 3.5.0

### Minor Changes

- [#707](https://github.com/learningeconomy/LearnCard/pull/707) [`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180) Thanks [@Custard7](https://github.com/Custard7)! - LC-1805 Feat: Universal Inbox

### Patch Changes

- Updated dependencies [[`e6f76c42d840389f791d2767de46b063bb392180`](https://github.com/learningeconomy/LearnCard/commit/e6f76c42d840389f791d2767de46b063bb392180)]:
    - @learncard/types@5.8.0
    - @learncard/core@9.3.31
    - @learncard/helpers@1.1.19
    - @learncard/did-web-plugin@1.0.68
    - @learncard/didkey-plugin@1.0.42
    - @learncard/didkit-plugin@1.5.18
    - @learncard/encryption-plugin@1.0.16
    - @learncard/learn-card-plugin@1.1.46
    - @learncard/vc-plugin@1.1.47
    - @learncard/vc-templates-plugin@1.0.52
    - @learncard/expiration-plugin@1.1.47
    - @learncard/crypto-plugin@1.0.42

## 3.4.5

### Patch Changes

- [#708](https://github.com/learningeconomy/LearnCard/pull/708) [`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Introduces a new optional boolean `allowAnyoneToCreateChildren` on Boost nodes.

    When set to `true` on a parent boost:

    - Any profile can create child boosts without possessing the `canCreateChildren` role permission.
    - The permission gate (`canProfileCreateChildBoost`) now short-circuits when this flag is detected.

    This change updates:

    - Boost schema & shared types (`@learncard/types`)
    - Brain-service model & access-layer logic (`@learncard/network-brain-service`)
    - Unit and E2E tests to cover the new behaviour.

- Updated dependencies [[`1b99797c404648412f6a6e8a1f77ebab71caa28c`](https://github.com/learningeconomy/LearnCard/commit/1b99797c404648412f6a6e8a1f77ebab71caa28c)]:
    - @learncard/types@5.7.1
    - @learncard/core@9.3.30
    - @learncard/helpers@1.1.18
    - @learncard/did-web-plugin@1.0.67
    - @learncard/didkey-plugin@1.0.41
    - @learncard/didkit-plugin@1.5.17
    - @learncard/encryption-plugin@1.0.15
    - @learncard/learn-card-plugin@1.1.45
    - @learncard/vc-plugin@1.1.46
    - @learncard/vc-templates-plugin@1.0.51
    - @learncard/expiration-plugin@1.1.46
    - @learncard/crypto-plugin@1.0.41

## 3.4.4

### Patch Changes

- [#699](https://github.com/learningeconomy/LearnCard/pull/699) [`2a59c9056fbee1fe5aa832d2d27e72b685445e1e`](https://github.com/learningeconomy/LearnCard/commit/2a59c9056fbee1fe5aa832d2d27e72b685445e1e) Thanks [@Custard7](https://github.com/Custard7)! - feat: implement Claim Boosts as a VC-API workflow

- [#705](https://github.com/learningeconomy/LearnCard/pull/705) [`45edf4c37263199bf2147a51567511d1d4dfe269`](https://github.com/learningeconomy/LearnCard/commit/45edf4c37263199bf2147a51567511d1d4dfe269) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Auth Headers in OpenAPI routes

## 3.4.3

### Patch Changes

- [#700](https://github.com/learningeconomy/LearnCard/pull/700) [`56fdc6d3f54327ff9fef1ee97a42e722f21fa1ca`](https://github.com/learningeconomy/LearnCard/commit/56fdc6d3f54327ff9fef1ee97a42e722f21fa1ca) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove undefined from inflated arrays

## 3.4.2

### Patch Changes

- [#693](https://github.com/learningeconomy/LearnCard/pull/693) [`3c26cdc1ea8b10b7f41895473128f36665063316`](https://github.com/learningeconomy/LearnCard/commit/3c26cdc1ea8b10b7f41895473128f36665063316) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-1044] Enforce Signing Authority Name Restrictions at Creation

## 3.4.1

### Patch Changes

- [#690](https://github.com/learningeconomy/LearnCard/pull/690) [`933d49f9dacc2f376042bb1ed3843c9858620d3c`](https://github.com/learningeconomy/LearnCard/commit/933d49f9dacc2f376042bb1ed3843c9858620d3c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Do not allow receiving a credential or presentation more than once

## 3.4.0

### Minor Changes

- [#682](https://github.com/learningeconomy/LearnCard/pull/682) [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Upgrade to tRPC v11 and allow overriding method

### Patch Changes

- Updated dependencies [[`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524), [`1ed5313935264890917c6ddf19249ada91d1e524`](https://github.com/learningeconomy/LearnCard/commit/1ed5313935264890917c6ddf19249ada91d1e524)]:
    - @learncard/core@9.3.29
    - @learncard/types@5.7.0
    - @learncard/crypto-plugin@1.0.40
    - @learncard/did-web-plugin@1.0.66
    - @learncard/didkey-plugin@1.0.40
    - @learncard/didkit-plugin@1.5.16
    - @learncard/encryption-plugin@1.0.14
    - @learncard/expiration-plugin@1.1.45
    - @learncard/learn-card-plugin@1.1.44
    - @learncard/vc-plugin@1.1.45
    - @learncard/vc-templates-plugin@1.0.50
    - @learncard/helpers@1.1.17

## 3.3.33

### Patch Changes

- Updated dependencies [[`aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3`](https://github.com/learningeconomy/LearnCard/commit/aaa05036a29e1071bf1b93e9bfdecdc89fb3d7c3)]:
    - @learncard/core@9.3.28
    - @learncard/crypto-plugin@1.0.39
    - @learncard/did-web-plugin@1.0.65
    - @learncard/didkey-plugin@1.0.39
    - @learncard/didkit-plugin@1.5.15
    - @learncard/encryption-plugin@1.0.13
    - @learncard/expiration-plugin@1.1.44
    - @learncard/learn-card-plugin@1.1.43
    - @learncard/vc-plugin@1.1.44
    - @learncard/vc-templates-plugin@1.0.49

## 3.3.32

### Patch Changes

- Updated dependencies [[`8957eda698be3222588d0b56834d7ef5622057fb`](https://github.com/learningeconomy/LearnCard/commit/8957eda698be3222588d0b56834d7ef5622057fb)]:
    - @learncard/didkit-plugin@1.5.14
    - @learncard/learn-card-plugin@1.1.42
    - @learncard/vc-plugin@1.1.43
    - @learncard/expiration-plugin@1.1.43

## 3.3.31

### Patch Changes

- [#670](https://github.com/learningeconomy/LearnCard/pull/670) [`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a) Thanks [@Custard7](https://github.com/Custard7)! - 🧹Housekeeping: OpenAPI Docs

- Updated dependencies [[`b04788beded98db2fb3827c94e0810943b7f698a`](https://github.com/learningeconomy/LearnCard/commit/b04788beded98db2fb3827c94e0810943b7f698a), [`c9633be1bb84eb620502543383eb17b34be1586e`](https://github.com/learningeconomy/LearnCard/commit/c9633be1bb84eb620502543383eb17b34be1586e)]:
    - @learncard/types@5.6.14
    - @learncard/didkit-plugin@1.5.13
    - @learncard/core@9.3.27
    - @learncard/helpers@1.1.16
    - @learncard/did-web-plugin@1.0.64
    - @learncard/didkey-plugin@1.0.38
    - @learncard/encryption-plugin@1.0.12
    - @learncard/learn-card-plugin@1.1.41
    - @learncard/vc-plugin@1.1.42
    - @learncard/vc-templates-plugin@1.0.48
    - @learncard/expiration-plugin@1.1.42
    - @learncard/crypto-plugin@1.0.38

## 3.3.30

### Patch Changes

- [#662](https://github.com/learningeconomy/LearnCard/pull/662) [`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for adding/removing autoboosts

- [#662](https://github.com/learningeconomy/LearnCard/pull/662) [`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - [LC-894] Multiple Contract Issuers

- Updated dependencies [[`319bd3a589e3529d162825d8f6b97268c44060f4`](https://github.com/learningeconomy/LearnCard/commit/319bd3a589e3529d162825d8f6b97268c44060f4)]:
    - @learncard/types@5.6.13
    - @learncard/core@9.3.26
    - @learncard/helpers@1.1.15
    - @learncard/did-web-plugin@1.0.63
    - @learncard/didkey-plugin@1.0.37
    - @learncard/didkit-plugin@1.5.12
    - @learncard/encryption-plugin@1.0.11
    - @learncard/learn-card-plugin@1.1.40
    - @learncard/vc-plugin@1.1.41
    - @learncard/vc-templates-plugin@1.0.47
    - @learncard/expiration-plugin@1.1.41
    - @learncard/crypto-plugin@1.0.37

## 3.3.29

### Patch Changes

- [#666](https://github.com/learningeconomy/LearnCard/pull/666) [`ef22869f9e9b99200e46cbd82dfc4c41558afcd1`](https://github.com/learningeconomy/LearnCard/commit/ef22869f9e9b99200e46cbd82dfc4c41558afcd1) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-907 - New Onboarding flow + Checklist UI

- Updated dependencies [[`ef22869f9e9b99200e46cbd82dfc4c41558afcd1`](https://github.com/learningeconomy/LearnCard/commit/ef22869f9e9b99200e46cbd82dfc4c41558afcd1)]:
    - @learncard/types@5.6.12
    - @learncard/core@9.3.25
    - @learncard/helpers@1.1.14
    - @learncard/did-web-plugin@1.0.62
    - @learncard/didkey-plugin@1.0.36
    - @learncard/didkit-plugin@1.5.11
    - @learncard/encryption-plugin@1.0.10
    - @learncard/learn-card-plugin@1.1.39
    - @learncard/vc-plugin@1.1.40
    - @learncard/vc-templates-plugin@1.0.46
    - @learncard/expiration-plugin@1.1.40
    - @learncard/crypto-plugin@1.0.36

## 3.3.28

### Patch Changes

- [#659](https://github.com/learningeconomy/LearnCard/pull/659) [`4937d038f6201b3c12800bef6eb6315344ddeafd`](https://github.com/learningeconomy/LearnCard/commit/4937d038f6201b3c12800bef6eb6315344ddeafd) Thanks [@Custard7](https://github.com/Custard7)! - 🚑🚨 [LC-899] Fix: URIs in HTTP routes

- [#660](https://github.com/learningeconomy/LearnCard/pull/660) [`9d0a9b5dccbd2eadb9430972bfac09e0911e816b`](https://github.com/learningeconomy/LearnCard/commit/9d0a9b5dccbd2eadb9430972bfac09e0911e816b) Thanks [@Custard7](https://github.com/Custard7)! - Iteration: Restrict Update Auth Grants to Name/Description Only

## 3.3.27

### Patch Changes

- [#656](https://github.com/learningeconomy/LearnCard/pull/656) [`d31b8d29085f8d766e7a6a40e086489685673a46`](https://github.com/learningeconomy/LearnCard/commit/d31b8d29085f8d766e7a6a40e086489685673a46) Thanks [@Custard7](https://github.com/Custard7)! - 🚑🚨 [LC-899] Fix: URIs in HTTP routes

- Updated dependencies [[`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef), [`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef), [`3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef`](https://github.com/learningeconomy/LearnCard/commit/3a7e23f473c6ebeb9aa4ebebfca7938acde7b5ef)]:
    - @learncard/expiration-plugin@1.1.39
    - @learncard/didkit-plugin@1.5.10
    - @learncard/types@5.6.11
    - @learncard/learn-card-plugin@1.1.38
    - @learncard/vc-plugin@1.1.39
    - @learncard/core@9.3.24
    - @learncard/helpers@1.1.13
    - @learncard/did-web-plugin@1.0.61
    - @learncard/didkey-plugin@1.0.35
    - @learncard/encryption-plugin@1.0.9
    - @learncard/vc-templates-plugin@1.0.45
    - @learncard/crypto-plugin@1.0.35

## 3.3.26

### Patch Changes

- [#654](https://github.com/learningeconomy/LearnCard/pull/654) [`274a65c52dad4d49df525d79c4f4a9059ae20077`](https://github.com/learningeconomy/LearnCard/commit/274a65c52dad4d49df525d79c4f4a9059ae20077) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Update Get Boost and Write to Contract via Signing Authority to use query params instead

## 3.3.25

### Patch Changes

- [#652](https://github.com/learningeconomy/LearnCard/pull/652) [`fb6ffee657f9e517290967e5a0268bbe49eeccb7`](https://github.com/learningeconomy/LearnCard/commit/fb6ffee657f9e517290967e5a0268bbe49eeccb7) Thanks [@Custard7](https://github.com/Custard7)! - 🚑🚨 Fix: Decoded HTTP Params for URIs

## 3.3.24

### Patch Changes

- [#648](https://github.com/learningeconomy/LearnCard/pull/648) [`de9d00e840150d4e701039afea88bfd5ac804fda`](https://github.com/learningeconomy/LearnCard/commit/de9d00e840150d4e701039afea88bfd5ac804fda) Thanks [@Custard7](https://github.com/Custard7)! - Task: Auth Grants Followup

## 3.3.23

### Patch Changes

- [#649](https://github.com/learningeconomy/LearnCard/pull/649) [`60b610c68d386108653b0559e6c7bdec9a074534`](https://github.com/learningeconomy/LearnCard/commit/60b610c68d386108653b0559e6c7bdec9a074534) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Introduce a new authenticated HTTP endpoint for issuing and sending credentials to consent flow contracts via a registered signing authority.

    ```http
    POST /api/consent-flow-contract/write/via-signing-authority/{contractUri}/{did}
    ```

    Key features:

    - Validates the DID and contract URI, ensures the target profile has consented to the contract, and verifies issuer permissions.
    - Leverages a registered signing authority to sign credentials (VC or JWE).
    - Delivers signed credentials over the network while respecting notification settings and contract terms.
    - Mirrors the existing `sendBoostViaSigningAuthority` route for consistency.
    - Adds comprehensive end-to-end tests covering the entire credential issuance and delivery flow.

## 3.3.22

### Patch Changes

- [#646](https://github.com/learningeconomy/LearnCard/pull/646) [`ef457b4f4fb47bddb18b9ebb16cb89ed48b229f1`](https://github.com/learningeconomy/LearnCard/commit/ef457b4f4fb47bddb18b9ebb16cb89ed48b229f1) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - # Add HTTP route for sending boosts via signing authority

    This update introduces a new LearnCard Network service-level route, `/boost/send/via-signing-authority`, that allows a profile to send a boost (credential) to another profile using a registered signing authority. This is particularly useful for workflows where the server does not have access to user key material and must delegate credential issuance to an external signing authority.

    Key features:

    - New POST route `/boost/send/via-signing-authority` for sending boosts via HTTP
    - Supports specifying the recipient profile, boost URI, and signing authority details
    - Issues credentials using the provided signing authority and delivers them to the recipient
    - Includes E2E test demonstrating direct HTTP usage and signing authority setup
    - Documentation updated to reflect the new pattern and best practices for AI assistants

    This change makes it easier for external services and clients to programmatically send boosts in a secure and user-friendly way, even when user keys are not available server-side.

## 3.3.21

### Patch Changes

- [`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove NX caching in CI to ensure latest builds

- Updated dependencies [[`cbc84cc27d1eaf8b6830f06d86d354cb78d8d548`](https://github.com/learningeconomy/LearnCard/commit/cbc84cc27d1eaf8b6830f06d86d354cb78d8d548)]:
    - @learncard/core@9.3.23
    - @learncard/helpers@1.1.12
    - @learncard/types@5.6.10
    - @learncard/crypto-plugin@1.0.34
    - @learncard/did-web-plugin@1.0.60
    - @learncard/didkey-plugin@1.0.34
    - @learncard/didkit-plugin@1.5.9
    - @learncard/encryption-plugin@1.0.8
    - @learncard/expiration-plugin@1.1.38
    - @learncard/learn-card-plugin@1.1.37
    - @learncard/vc-plugin@1.1.38
    - @learncard/vc-templates-plugin@1.0.44

## 3.3.20

### Patch Changes

- [#639](https://github.com/learningeconomy/LearnCard/pull/639) [`435df22adcdf1ffb1e2840281b7eaaadd6f2d1ef`](https://github.com/learningeconomy/LearnCard/commit/435df22adcdf1ffb1e2840281b7eaaadd6f2d1ef) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ability to sync credentials to a contract

## 3.3.19

### Patch Changes

- [#641](https://github.com/learningeconomy/LearnCard/pull/641) [`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add AuthGrant support

- Updated dependencies [[`833ef629a073fd4d202eaebceb0fb48615daa0c9`](https://github.com/learningeconomy/LearnCard/commit/833ef629a073fd4d202eaebceb0fb48615daa0c9)]:
    - @learncard/types@5.6.9
    - @learncard/core@9.3.22
    - @learncard/helpers@1.1.11
    - @learncard/did-web-plugin@1.0.59
    - @learncard/didkey-plugin@1.0.33
    - @learncard/didkit-plugin@1.5.8
    - @learncard/encryption-plugin@1.0.7
    - @learncard/learn-card-plugin@1.1.36
    - @learncard/vc-plugin@1.1.37
    - @learncard/vc-templates-plugin@1.0.43
    - @learncard/expiration-plugin@1.1.37
    - @learncard/crypto-plugin@1.0.33

## 3.3.18

### Patch Changes

- [#638](https://github.com/learningeconomy/LearnCard/pull/638) [`66b77d32cb7219ff50959762368bbbf549f8468b`](https://github.com/learningeconomy/LearnCard/commit/66b77d32cb7219ff50959762368bbbf549f8468b) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Include autoboosts as part of contract details

- Updated dependencies [[`66b77d32cb7219ff50959762368bbbf549f8468b`](https://github.com/learningeconomy/LearnCard/commit/66b77d32cb7219ff50959762368bbbf549f8468b)]:
    - @learncard/types@5.6.8
    - @learncard/core@9.3.21
    - @learncard/helpers@1.1.10
    - @learncard/did-web-plugin@1.0.58
    - @learncard/didkey-plugin@1.0.32
    - @learncard/didkit-plugin@1.5.7
    - @learncard/encryption-plugin@1.0.6
    - @learncard/learn-card-plugin@1.1.35
    - @learncard/vc-plugin@1.1.36
    - @learncard/vc-templates-plugin@1.0.42
    - @learncard/expiration-plugin@1.1.36
    - @learncard/crypto-plugin@1.0.32

## 3.3.17

### Patch Changes

- [#635](https://github.com/learningeconomy/LearnCard/pull/635) [`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove dependency on ceramic

- Updated dependencies [[`a945a7086a0848b04f9f2c8b1588e9e3826edeff`](https://github.com/learningeconomy/LearnCard/commit/a945a7086a0848b04f9f2c8b1588e9e3826edeff)]:
    - @learncard/core@9.3.20
    - @learncard/crypto-plugin@1.0.31
    - @learncard/did-web-plugin@1.0.57
    - @learncard/didkey-plugin@1.0.31
    - @learncard/didkit-plugin@1.5.6
    - @learncard/encryption-plugin@1.0.5
    - @learncard/expiration-plugin@1.1.35
    - @learncard/learn-card-plugin@1.1.34
    - @learncard/vc-plugin@1.1.35
    - @learncard/vc-templates-plugin@1.0.41

## 3.3.16

### Patch Changes

- [#633](https://github.com/learningeconomy/LearnCard/pull/633) [`9b9b2556b1749f50982a75c291be58a8cb9979f5`](https://github.com/learningeconomy/LearnCard/commit/9b9b2556b1749f50982a75c291be58a8cb9979f5) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-823 - Allow deleting live boosts + Prevent deleting boosts with children

## 3.3.15

### Patch Changes

- Updated dependencies [[`099f06d92d77a43fe953c0d63767355ff050ef56`](https://github.com/learningeconomy/LearnCard/commit/099f06d92d77a43fe953c0d63767355ff050ef56)]:
    - @learncard/didkit-plugin@1.5.5
    - @learncard/ceramic-plugin@1.0.30
    - @learncard/learn-card-plugin@1.1.33
    - @learncard/vc-plugin@1.1.34
    - @learncard/expiration-plugin@1.1.34

## 3.3.14

### Patch Changes

- [`b3418d22ef9773def153efb6f1cf7d548e1b3011`](https://github.com/learningeconomy/LearnCard/commit/b3418d22ef9773def153efb6f1cf7d548e1b3011) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix critical error on new Neo4j version

## 3.3.13

### Patch Changes

- [#626](https://github.com/learningeconomy/LearnCard/pull/626) [`163977b54c2520ca741efd7d2154133e5de00763`](https://github.com/learningeconomy/LearnCard/commit/163977b54c2520ca741efd7d2154133e5de00763) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix AutoBoost notification/auto-accept logic and refactor sendBoost

## 3.3.12

### Patch Changes

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add credential writing capability to consent flow contracts, enabling third parties to issue credentials to profiles that have consented to a contract with appropriate write permissions

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow viewing written credentials for a contract

- [#623](https://github.com/learningeconomy/LearnCard/pull/623) [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Auto-Boosts, which are boosts that are automatically issued once someone consents to a contract

- Updated dependencies [[`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897), [`160b2f67bd119de64d26d4b16ef7ae718e34a897`](https://github.com/learningeconomy/LearnCard/commit/160b2f67bd119de64d26d4b16ef7ae718e34a897)]:
    - @learncard/types@5.6.7
    - @learncard/did-web-plugin@1.0.56
    - @learncard/core@9.3.19
    - @learncard/helpers@1.1.9
    - @learncard/ceramic-plugin@1.0.30
    - @learncard/didkey-plugin@1.0.30
    - @learncard/didkit-plugin@1.5.4
    - @learncard/learn-card-plugin@1.1.32
    - @learncard/vc-plugin@1.1.33
    - @learncard/vc-templates-plugin@1.0.40
    - @learncard/expiration-plugin@1.1.33
    - @learncard/crypto-plugin@1.0.30

## 3.3.11

### Patch Changes

- [#621](https://github.com/learningeconomy/LearnCard/pull/621) [`0d21074775d74738bdca77df49585cd50a364fa5`](https://github.com/learningeconomy/LearnCard/commit/0d21074775d74738bdca77df49585cd50a364fa5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix Claim Hook processing when claiming a boost via a link

## 3.3.10

### Patch Changes

- [#619](https://github.com/learningeconomy/LearnCard/pull/619) [`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ADD_ADMIN Claim Hook type that automatically grants admin privileges when claiming a boost. This enables:

    - Automatic admin role assignment for target boosts when claiming a source boost
    - Requires admin permissions on both source and target boosts to create hook
    - Cascading deletion when either boost is removed
    - Validation of admin permissions hierarchy during hook creation

- Updated dependencies [[`65d3a6ca9161d227d57a2caaf0c63241e21dc360`](https://github.com/learningeconomy/LearnCard/commit/65d3a6ca9161d227d57a2caaf0c63241e21dc360)]:
    - @learncard/types@5.6.6
    - @learncard/core@9.3.18
    - @learncard/helpers@1.1.8
    - @learncard/ceramic-plugin@1.0.29
    - @learncard/did-web-plugin@1.0.55
    - @learncard/didkey-plugin@1.0.29
    - @learncard/didkit-plugin@1.5.3
    - @learncard/learn-card-plugin@1.1.31
    - @learncard/vc-plugin@1.1.32
    - @learncard/vc-templates-plugin@1.0.39
    - @learncard/expiration-plugin@1.1.32
    - @learncard/crypto-plugin@1.0.29

## 3.3.9

### Patch Changes

- [#617](https://github.com/learningeconomy/LearnCard/pull/617) [`774e4752bd7a1ceeea31ba2a882fefba2ae5493f`](https://github.com/learningeconomy/LearnCard/commit/774e4752bd7a1ceeea31ba2a882fefba2ae5493f) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-786 - Suppress Notification on AcceptCredential

## 3.3.8

### Patch Changes

- [#616](https://github.com/learningeconomy/LearnCard/pull/616) [`a84aaf7362410b23101cea193f181535e6313f1b`](https://github.com/learningeconomy/LearnCard/commit/a84aaf7362410b23101cea193f181535e6313f1b) Thanks [@gerardopar](https://github.com/gerardopar)! - LC-815 - Skip Notification

- Updated dependencies [[`d01d1369124d537f37ead6f8e3101cc47fff5208`](https://github.com/learningeconomy/LearnCard/commit/d01d1369124d537f37ead6f8e3101cc47fff5208)]:
    - @learncard/core@9.3.17
    - @learncard/ceramic-plugin@1.0.28
    - @learncard/crypto-plugin@1.0.28
    - @learncard/did-web-plugin@1.0.54
    - @learncard/didkey-plugin@1.0.28
    - @learncard/didkit-plugin@1.5.2
    - @learncard/expiration-plugin@1.1.31
    - @learncard/learn-card-plugin@1.1.30
    - @learncard/vc-plugin@1.1.31
    - @learncard/vc-templates-plugin@1.0.38

## 3.3.7

### Patch Changes

- [#608](https://github.com/learningeconomy/LearnCard/pull/608) [`e04e2d80b0aa64a8a6424a9224d503626674b283`](https://github.com/learningeconomy/LearnCard/commit/e04e2d80b0aa64a8a6424a9224d503626674b283) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for uncles and cousins and nephews in getFamilialBoosts/countFamilialBoosts via includeExtendedFamily flag

## 3.3.6

### Patch Changes

- [#604](https://github.com/learningeconomy/LearnCard/pull/604) [`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add lightweight claim hooks

- Updated dependencies [[`6f0c776840addd052a9df844fefdcb3186c7678d`](https://github.com/learningeconomy/LearnCard/commit/6f0c776840addd052a9df844fefdcb3186c7678d)]:
    - @learncard/types@5.6.5
    - @learncard/core@9.3.16
    - @learncard/helpers@1.1.7
    - @learncard/ceramic-plugin@1.0.27
    - @learncard/did-web-plugin@1.0.53
    - @learncard/didkey-plugin@1.0.27
    - @learncard/didkit-plugin@1.5.1
    - @learncard/learn-card-plugin@1.1.29
    - @learncard/vc-plugin@1.1.30
    - @learncard/vc-templates-plugin@1.0.37
    - @learncard/expiration-plugin@1.1.30
    - @learncard/crypto-plugin@1.0.27

## 3.3.5

### Patch Changes

- [#596](https://github.com/learningeconomy/LearnCard/pull/596) [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow adding custom metadata to your did

- Updated dependencies [[`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a), [`a4eead401a62a872be046e28b0d27b2d980ced3a`](https://github.com/learningeconomy/LearnCard/commit/a4eead401a62a872be046e28b0d27b2d980ced3a)]:
    - @learncard/core@9.3.15
    - @learncard/vc-plugin@1.1.29
    - @learncard/didkey-plugin@1.0.26
    - @learncard/didkit-plugin@1.5.0
    - @learncard/types@5.6.4
    - @learncard/ceramic-plugin@1.0.26
    - @learncard/crypto-plugin@1.0.26
    - @learncard/did-web-plugin@1.0.52
    - @learncard/expiration-plugin@1.1.29
    - @learncard/learn-card-plugin@1.1.28
    - @learncard/vc-templates-plugin@1.0.36
    - @learncard/helpers@1.1.6

## 3.3.4

### Patch Changes

- [#594](https://github.com/learningeconomy/LearnCard/pull/594) [`86bdf08214003e1db051f5a0e93c3a57e282db62`](https://github.com/learningeconomy/LearnCard/commit/86bdf08214003e1db051f5a0e93c3a57e282db62) Thanks [@smurflo2](https://github.com/smurflo2)! - Add redirectUrl field for ConsentFlow contracts

- Updated dependencies [[`86bdf08214003e1db051f5a0e93c3a57e282db62`](https://github.com/learningeconomy/LearnCard/commit/86bdf08214003e1db051f5a0e93c3a57e282db62)]:
    - @learncard/types@5.6.3
    - @learncard/core@9.3.14
    - @learncard/helpers@1.1.5
    - @learncard/ceramic-plugin@1.0.25
    - @learncard/did-web-plugin@1.0.51
    - @learncard/didkey-plugin@1.0.25
    - @learncard/didkit-plugin@1.4.23
    - @learncard/learn-card-plugin@1.1.27
    - @learncard/vc-plugin@1.1.28
    - @learncard/vc-templates-plugin@1.0.35
    - @learncard/expiration-plugin@1.1.28
    - @learncard/crypto-plugin@1.0.25

## 3.3.3

### Patch Changes

- [#592](https://github.com/learningeconomy/LearnCard/pull/592) [`7d4e9dc7683bb8fa75fb6e239f59e620d3237846`](https://github.com/learningeconomy/LearnCard/commit/7d4e9dc7683bb8fa75fb6e239f59e620d3237846) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add isPrivate to profiles to prevent them from surfacing in search

- Updated dependencies [[`7d4e9dc7683bb8fa75fb6e239f59e620d3237846`](https://github.com/learningeconomy/LearnCard/commit/7d4e9dc7683bb8fa75fb6e239f59e620d3237846)]:
    - @learncard/types@5.6.2
    - @learncard/core@9.3.13
    - @learncard/helpers@1.1.4
    - @learncard/ceramic-plugin@1.0.24
    - @learncard/did-web-plugin@1.0.50
    - @learncard/didkey-plugin@1.0.24
    - @learncard/didkit-plugin@1.4.22
    - @learncard/learn-card-plugin@1.1.26
    - @learncard/vc-plugin@1.1.27
    - @learncard/vc-templates-plugin@1.0.34
    - @learncard/expiration-plugin@1.1.27
    - @learncard/crypto-plugin@1.0.24

## 3.3.2

### Patch Changes

- [#587](https://github.com/learningeconomy/LearnCard/pull/587) [`ebb2d3e69d14d97dc2691a45d0820bbf4a46be71`](https://github.com/learningeconomy/LearnCard/commit/ebb2d3e69d14d97dc2691a45d0820bbf4a46be71) Thanks [@smurflo2](https://github.com/smurflo2)! - [LC-735] Add needsGuardianConsent flag for ConsentFlow contracts

- Updated dependencies [[`ebb2d3e69d14d97dc2691a45d0820bbf4a46be71`](https://github.com/learningeconomy/LearnCard/commit/ebb2d3e69d14d97dc2691a45d0820bbf4a46be71)]:
    - @learncard/types@5.6.1
    - @learncard/core@9.3.12
    - @learncard/helpers@1.1.3
    - @learncard/ceramic-plugin@1.0.23
    - @learncard/did-web-plugin@1.0.49
    - @learncard/didkey-plugin@1.0.23
    - @learncard/didkit-plugin@1.4.21
    - @learncard/learn-card-plugin@1.1.25
    - @learncard/vc-plugin@1.1.26
    - @learncard/vc-templates-plugin@1.0.33
    - @learncard/expiration-plugin@1.1.26
    - @learncard/crypto-plugin@1.0.23

## 3.3.1

### Patch Changes

- [#586](https://github.com/learningeconomy/LearnCard/pull/586) [`455f5e8b29de55ee56fbe25c7290775fa537a9c1`](https://github.com/learningeconomy/LearnCard/commit/455f5e8b29de55ee56fbe25c7290775fa537a9c1) Thanks [@smurflo2](https://github.com/smurflo2)! - Remove can profile view boost check from getBoost

## 3.3.0

### Minor Changes

- [#582](https://github.com/learningeconomy/LearnCard/pull/582) [`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for Profile Managers for more sophisticated identity management

### Patch Changes

- [#582](https://github.com/learningeconomy/LearnCard/pull/582) [`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add test endpoints for clearing the did web cache

- Updated dependencies [[`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e), [`611e911f6f1388e5d34bc893c53aef36d28ae65e`](https://github.com/learningeconomy/LearnCard/commit/611e911f6f1388e5d34bc893c53aef36d28ae65e)]:
    - @learncard/didkit-plugin@1.4.20
    - @learncard/types@5.6.0
    - @learncard/ceramic-plugin@1.0.22
    - @learncard/did-web-plugin@1.0.48
    - @learncard/learn-card-plugin@1.1.24
    - @learncard/vc-plugin@1.1.25
    - @learncard/core@9.3.11
    - @learncard/helpers@1.1.2
    - @learncard/didkey-plugin@1.0.22
    - @learncard/vc-templates-plugin@1.0.32
    - @learncard/expiration-plugin@1.1.25
    - @learncard/crypto-plugin@1.0.22

## 3.2.2

### Patch Changes

- [#578](https://github.com/learningeconomy/LearnCard/pull/578) [`20d4585c3a2bc8c5eb4b0a628eb215be829000fa`](https://github.com/learningeconomy/LearnCard/commit/20d4585c3a2bc8c5eb4b0a628eb215be829000fa) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add display field to profiles

- Updated dependencies [[`20d4585c3a2bc8c5eb4b0a628eb215be829000fa`](https://github.com/learningeconomy/LearnCard/commit/20d4585c3a2bc8c5eb4b0a628eb215be829000fa)]:
    - @learncard/types@5.5.9
    - @learncard/core@9.3.10
    - @learncard/helpers@1.1.1
    - @learncard/ceramic-plugin@1.0.21
    - @learncard/did-web-plugin@1.0.47
    - @learncard/didkey-plugin@1.0.21
    - @learncard/didkit-plugin@1.4.19
    - @learncard/learn-card-plugin@1.1.23
    - @learncard/vc-plugin@1.1.24
    - @learncard/vc-templates-plugin@1.0.31
    - @learncard/expiration-plugin@1.1.24
    - @learncard/crypto-plugin@1.0.21

## 3.2.1

### Patch Changes

- [`33237e836c52df41b491e570c437943a30189216`](https://github.com/learningeconomy/LearnCard/commit/33237e836c52df41b491e570c437943a30189216) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix backwards compat for real

## 3.2.0

### Minor Changes

- [#573](https://github.com/learningeconomy/LearnCard/pull/573) [`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix backwards compat

### Patch Changes

- Updated dependencies [[`5abe7679d8c0a71952112b686ca9fdf66d0d50c0`](https://github.com/learningeconomy/LearnCard/commit/5abe7679d8c0a71952112b686ca9fdf66d0d50c0)]:
    - @learncard/helpers@1.1.0
    - @learncard/core@9.3.9
    - @learncard/did-web-plugin@1.0.46
    - @learncard/didkey-plugin@1.0.20
    - @learncard/ceramic-plugin@1.0.20
    - @learncard/crypto-plugin@1.0.20
    - @learncard/didkit-plugin@1.4.18
    - @learncard/expiration-plugin@1.1.23
    - @learncard/learn-card-plugin@1.1.22
    - @learncard/vc-plugin@1.1.23
    - @learncard/vc-templates-plugin@1.0.30

## 3.1.8

### Patch Changes

- [#569](https://github.com/learningeconomy/LearnCard/pull/569) [`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - - Don't give default claim role if profile already has a role
    - Allow profiles who can resolve parents to resolve children
    - Return default claim permissions from `getBoost`
    - Fix `generateClaimLink` permissions check
    - Actually allow `$regex` to work via `superjson` with tRPC, regex strings with HTTP API
    - Allow querying boost recipients
- Updated dependencies [[`72e9661ffe0c9f9e3c312ecba2b6441d61941a4a`](https://github.com/learningeconomy/LearnCard/commit/72e9661ffe0c9f9e3c312ecba2b6441d61941a4a)]:
    - @learncard/types@5.5.8
    - @learncard/core@9.3.8
    - @learncard/helpers@1.0.20
    - @learncard/ceramic-plugin@1.0.19
    - @learncard/did-web-plugin@1.0.45
    - @learncard/didkey-plugin@1.0.19
    - @learncard/didkit-plugin@1.4.17
    - @learncard/learn-card-plugin@1.1.21
    - @learncard/vc-plugin@1.1.22
    - @learncard/vc-templates-plugin@1.0.29
    - @learncard/expiration-plugin@1.1.22
    - @learncard/crypto-plugin@1.0.19

## 3.1.7

### Patch Changes

- Updated dependencies [[`df13a7de5f31fabd842884a3e7c0706746c60da1`](https://github.com/learningeconomy/LearnCard/commit/df13a7de5f31fabd842884a3e7c0706746c60da1)]:
    - @learncard/vc-templates-plugin@1.0.28
    - @learncard/did-web-plugin@1.0.44

## 3.1.6

### Patch Changes

- Updated dependencies [[`9afd9e515d1cefeac03f76fb13556e6288abbc35`](https://github.com/learningeconomy/LearnCard/commit/9afd9e515d1cefeac03f76fb13556e6288abbc35)]:
    - @learncard/vc-templates-plugin@1.0.27
    - @learncard/did-web-plugin@1.0.43

## 3.1.5

### Patch Changes

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getFamilialBoosts and countFamilialBoosts

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow $regex in boost queries

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getSiblingBoosts and countSiblingBoosts

- [#564](https://github.com/learningeconomy/LearnCard/pull/564) [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add meta field to Boosts that can be updated even after the Boost has been published

- Updated dependencies [[`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d), [`6981bceed48ff00edcc94124f5ca0461f3b00a2d`](https://github.com/learningeconomy/LearnCard/commit/6981bceed48ff00edcc94124f5ca0461f3b00a2d)]:
    - @learncard/types@5.5.7
    - @learncard/core@9.3.7
    - @learncard/helpers@1.0.19
    - @learncard/ceramic-plugin@1.0.18
    - @learncard/did-web-plugin@1.0.42
    - @learncard/didkey-plugin@1.0.18
    - @learncard/didkit-plugin@1.4.16
    - @learncard/learn-card-plugin@1.1.20
    - @learncard/vc-plugin@1.1.21
    - @learncard/vc-templates-plugin@1.0.26
    - @learncard/expiration-plugin@1.1.21
    - @learncard/crypto-plugin@1.0.18

## 3.1.4

### Patch Changes

- [#559](https://github.com/learningeconomy/LearnCard/pull/559) [`0b0a2c630d66f422f02f385fba8328767621e8bf`](https://github.com/learningeconomy/LearnCard/commit/0b0a2c630d66f422f02f385fba8328767621e8bf) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add default permissions you can receive when claiming a boost

- Updated dependencies [[`0b0a2c630d66f422f02f385fba8328767621e8bf`](https://github.com/learningeconomy/LearnCard/commit/0b0a2c630d66f422f02f385fba8328767621e8bf)]:
    - @learncard/types@5.5.6
    - @learncard/core@9.3.6
    - @learncard/helpers@1.0.18
    - @learncard/ceramic-plugin@1.0.17
    - @learncard/did-web-plugin@1.0.41
    - @learncard/didkey-plugin@1.0.17
    - @learncard/didkit-plugin@1.4.15
    - @learncard/learn-card-plugin@1.1.19
    - @learncard/vc-plugin@1.1.20
    - @learncard/vc-templates-plugin@1.0.25
    - @learncard/expiration-plugin@1.1.20
    - @learncard/crypto-plugin@1.0.17

## 3.1.3

### Patch Changes

- Updated dependencies [[`3ff3a312189d4bbec35c30586c28c041eae472d1`](https://github.com/learningeconomy/LearnCard/commit/3ff3a312189d4bbec35c30586c28c041eae472d1)]:
    - @learncard/vc-templates-plugin@1.0.24
    - @learncard/did-web-plugin@1.0.40

## 3.1.2

### Patch Changes

- [#555](https://github.com/learningeconomy/LearnCard/pull/555) [`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add $in to boost queries

- Updated dependencies [[`c01a127b8633658d64f0610690c69965339aced2`](https://github.com/learningeconomy/LearnCard/commit/c01a127b8633658d64f0610690c69965339aced2)]:
    - @learncard/types@5.5.5
    - @learncard/core@9.3.5
    - @learncard/helpers@1.0.17
    - @learncard/ceramic-plugin@1.0.16
    - @learncard/did-web-plugin@1.0.39
    - @learncard/didkey-plugin@1.0.16
    - @learncard/didkit-plugin@1.4.14
    - @learncard/learn-card-plugin@1.1.18
    - @learncard/vc-plugin@1.1.19
    - @learncard/vc-templates-plugin@1.0.23
    - @learncard/expiration-plugin@1.1.19
    - @learncard/crypto-plugin@1.0.16

## 3.1.1

### Patch Changes

- Updated dependencies [[`391dcb830a89db594418fd8c40ee38ed6a3a4891`](https://github.com/learningeconomy/LearnCard/commit/391dcb830a89db594418fd8c40ee38ed6a3a4891)]:
    - @learncard/vc-templates-plugin@1.0.22
    - @learncard/did-web-plugin@1.0.38

## 3.1.0

### Minor Changes

- [#546](https://github.com/learningeconomy/LearnCard/pull/546) [`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add the concept of parent/child boosts, as well as a permissions overhaul for boosts

### Patch Changes

- Updated dependencies [[`859ed5791aecc5d8dec6496347d5ade8fbe0fc5f`](https://github.com/learningeconomy/LearnCard/commit/859ed5791aecc5d8dec6496347d5ade8fbe0fc5f)]:
    - @learncard/types@5.5.4
    - @learncard/core@9.3.4
    - @learncard/helpers@1.0.16
    - @learncard/ceramic-plugin@1.0.15
    - @learncard/did-web-plugin@1.0.37
    - @learncard/didkey-plugin@1.0.15
    - @learncard/didkit-plugin@1.4.13
    - @learncard/learn-card-plugin@1.1.17
    - @learncard/vc-plugin@1.1.18
    - @learncard/vc-templates-plugin@1.0.21
    - @learncard/expiration-plugin@1.1.18
    - @learncard/crypto-plugin@1.0.15

## 3.0.2

### Patch Changes

- Updated dependencies [[`26bb535d573d30dfe27555bc0b53b22499425ada`](https://github.com/learningeconomy/LearnCard/commit/26bb535d573d30dfe27555bc0b53b22499425ada)]:
    - @learncard/didkit-plugin@1.4.12
    - @learncard/ceramic-plugin@1.0.14
    - @learncard/did-web-plugin@1.0.36
    - @learncard/learn-card-plugin@1.1.16
    - @learncard/vc-plugin@1.1.17
    - @learncard/expiration-plugin@1.1.17

## 3.0.1

### Patch Changes

- Updated dependencies [[`426ba7423b77f963985bd17e7c31843da1e16217`](https://github.com/learningeconomy/LearnCard/commit/426ba7423b77f963985bd17e7c31843da1e16217)]:
    - @learncard/core@9.3.3
    - @learncard/ceramic-plugin@1.0.14
    - @learncard/crypto-plugin@1.0.14
    - @learncard/did-web-plugin@1.0.35
    - @learncard/didkey-plugin@1.0.14
    - @learncard/didkit-plugin@1.4.11
    - @learncard/expiration-plugin@1.1.16
    - @learncard/learn-card-plugin@1.1.15
    - @learncard/vc-plugin@1.1.16
    - @learncard/vc-templates-plugin@1.0.20

## 3.0.0

### Major Changes

- [#525](https://github.com/learningeconomy/LearnCard/pull/525) [`46390f8ee3b3c1ca81bef687c8054bed8d9912d2`](https://github.com/learningeconomy/LearnCard/commit/46390f8ee3b3c1ca81bef687c8054bed8d9912d2) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Do not throw an error when calling `getProfile` without a profile

## 2.3.5

### Patch Changes

- Updated dependencies [[`2eff967c27b0e92f7cf36181ef907b1144cbfb40`](https://github.com/learningeconomy/LearnCard/commit/2eff967c27b0e92f7cf36181ef907b1144cbfb40)]:
    - @learncard/learn-card-plugin@1.1.14
    - @learncard/did-web-plugin@1.0.34

## 2.3.4

### Patch Changes

- [#524](https://github.com/learningeconomy/LearnCard/pull/524) [`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix build issues

- Updated dependencies [[`035df02f21226ac1645b611e2f934c2d7e4cbd55`](https://github.com/learningeconomy/LearnCard/commit/035df02f21226ac1645b611e2f934c2d7e4cbd55)]:
    - @learncard/types@5.5.3
    - @learncard/core@9.3.2
    - @learncard/helpers@1.0.15
    - @learncard/ceramic-plugin@1.0.13
    - @learncard/did-web-plugin@1.0.33
    - @learncard/didkey-plugin@1.0.13
    - @learncard/didkit-plugin@1.4.10
    - @learncard/learn-card-plugin@1.1.13
    - @learncard/vc-plugin@1.1.15
    - @learncard/vc-templates-plugin@1.0.19
    - @learncard/crypto-plugin@1.0.13
    - @learncard/expiration-plugin@1.1.15

## 2.3.3

### Patch Changes

- [`fcf0a07`](https://github.com/learningeconomy/LearnCard/commit/fcf0a0780e1fd3486180331e54be6c15345e8baa) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Still More CI Fixes

## 2.3.2

### Patch Changes

- [`b6a35f4`](https://github.com/learningeconomy/LearnCard/commit/b6a35f4ab5652e5d6eaf3fa10d3cf9c6ad98ab51) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - More CI

## 2.3.1

### Patch Changes

- [`d2b5968`](https://github.com/learningeconomy/LearnCard/commit/d2b5968005eece3708b8b8537c081ea5b9575ed3) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Update CI

## 2.3.0

### Minor Changes

- [#509](https://github.com/learningeconomy/LearnCard/pull/509) [`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Docker support

### Patch Changes

- Updated dependencies [[`39f88b0`](https://github.com/learningeconomy/LearnCard/commit/39f88b0de824fe8b6b29997a2064c4965ac042f6)]:
    - @learncard/types@5.5.2
    - @learncard/core@9.3.1
    - @learncard/helpers@1.0.14
    - @learncard/ceramic-plugin@1.0.12
    - @learncard/did-web-plugin@1.0.32
    - @learncard/didkey-plugin@1.0.12
    - @learncard/didkit-plugin@1.4.9
    - @learncard/learn-card-plugin@1.1.12
    - @learncard/vc-plugin@1.1.14
    - @learncard/vc-templates-plugin@1.0.18
    - @learncard/expiration-plugin@1.1.14
    - @learncard/crypto-plugin@1.0.12

## 2.2.1

### Patch Changes

- [#510](https://github.com/learningeconomy/LearnCard/pull/510) [`ae89e68`](https://github.com/learningeconomy/LearnCard/commit/ae89e683b6ec827f81f1e16502d12526985f1f95) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove caching/fix pagination logic for connections

## 2.2.0

### Minor Changes

- [#503](https://github.com/learningeconomy/LearnCard/pull/503) [`c148309`](https://github.com/learningeconomy/LearnCard/commit/c148309c0dbb8d512c40a1b1f16c0e843f3e1aff) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow querying when getting/counting boosts

## 2.1.2

### Patch Changes

- [#499](https://github.com/learningeconomy/LearnCard/pull/499) [`b6dd8b6`](https://github.com/learningeconomy/LearnCard/commit/b6dd8b65e295e0fe5122658cd351e1561d541523) Thanks [@cboydstun](https://github.com/cboydstun)! - count boosts route

## 2.1.1

### Patch Changes

- [#493](https://github.com/learningeconomy/LearnCard/pull/493) [`82843a11`](https://github.com/learningeconomy/LearnCard/commit/82843a11eebbb3f9102b8d3f101d97f54c2ac9a8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Pagination hotfixes

## 2.1.0

### Minor Changes

- [#345](https://github.com/learningeconomy/LearnCard/pull/345) [`21bd232d`](https://github.com/learningeconomy/LearnCard/commit/21bd232df25387408d585bbbeb493056c95a7496) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Paginate connections, getConnections, connectionRequests, getBoosts, and getBoostRecipients

## 2.0.1

### Patch Changes

- [#474](https://github.com/learningeconomy/LearnCard/pull/474) [`5284d78`](https://github.com/learningeconomy/LearnCard/commit/5284d7845f91a8a15cfeec4506843e74dc343d44) Thanks [@cboydstun](https://github.com/cboydstun)! - Allow unlimited expiration for invite links

## 2.0.0

### Major Changes

- [#473](https://github.com/learningeconomy/LearnCard/pull/473) [`2f3aa34`](https://github.com/learningeconomy/LearnCard/commit/2f3aa34782441778f88300bf035cd66a6898ab06) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - The storage.resolve route is now an open route!

## 1.10.9

### Patch Changes

- [#467](https://github.com/learningeconomy/LearnCard/pull/467) [`af00e42`](https://github.com/learningeconomy/LearnCard/commit/af00e4228419d4778f54af66843bb829922992ac) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ability to count recipients of a boost

## 1.10.8

### Patch Changes

- Updated dependencies [[`e45c929`](https://github.com/learningeconomy/LearnCard/commit/e45c9292ffd1944f875beed0792a55b7942b1657)]:
    - @learncard/core@9.3.0
    - @learncard/ceramic-plugin@1.0.11
    - @learncard/crypto-plugin@1.0.11
    - @learncard/did-web-plugin@1.0.31
    - @learncard/didkey-plugin@1.0.11
    - @learncard/didkit-plugin@1.4.8
    - @learncard/expiration-plugin@1.1.13
    - @learncard/learn-card-plugin@1.1.11
    - @learncard/vc-plugin@1.1.13
    - @learncard/vc-templates-plugin@1.0.17

## 1.10.7

### Patch Changes

- Updated dependencies [[`9a8dbb3`](https://github.com/learningeconomy/LearnCard/commit/9a8dbb336bdda2ff3080cd1cb70f7c929d0db261)]:
    - @learncard/didkit-plugin@1.4.7
    - @learncard/ceramic-plugin@1.0.10
    - @learncard/did-web-plugin@1.0.30
    - @learncard/learn-card-plugin@1.1.10
    - @learncard/vc-plugin@1.1.12
    - @learncard/expiration-plugin@1.1.12

## 1.10.6

### Patch Changes

- Updated dependencies [[`30aeb31`](https://github.com/learningeconomy/LearnCard/commit/30aeb31b467661d2036baa97a01e31ceca1588f8), [`0ffe0984`](https://github.com/learningeconomy/LearnCard/commit/0ffe0984572e813d39dfc38345fde27a1afcd1c2)]:
    - @learncard/didkit-plugin@1.4.6
    - @learncard/vc-templates-plugin@1.0.16
    - @learncard/vc-plugin@1.1.11
    - @learncard/ceramic-plugin@1.0.10
    - @learncard/did-web-plugin@1.0.29
    - @learncard/learn-card-plugin@1.1.9
    - @learncard/expiration-plugin@1.1.11

## 1.10.5

### Patch Changes

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow getting all data for consented contracts

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add more fields to LCN Profiles

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow querying when getting a specific contract's data

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Send notifications when a new Transaction is made

- [#451](https://github.com/learningeconomy/LearnCard/pull/451) [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow managing service profiles

- [#453](https://github.com/learningeconomy/LearnCard/pull/453) [`587736f`](https://github.com/learningeconomy/LearnCard/commit/587736fd8e562d17b9dfbfcd058572c133367c02) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Granular sharing options for Contract Terms

- Updated dependencies [[`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae), [`587736f`](https://github.com/learningeconomy/LearnCard/commit/587736fd8e562d17b9dfbfcd058572c133367c02), [`e70c1671`](https://github.com/learningeconomy/LearnCard/commit/e70c1671213712527d0df447ff25ba7f101f94ae)]:
    - @learncard/types@5.5.1
    - @learncard/didkit-plugin@1.4.5
    - @learncard/vc-plugin@1.1.10
    - @learncard/core@9.2.1
    - @learncard/helpers@1.0.13
    - @learncard/ceramic-plugin@1.0.10
    - @learncard/did-web-plugin@1.0.28
    - @learncard/didkey-plugin@1.0.10
    - @learncard/learn-card-plugin@1.1.8
    - @learncard/vc-templates-plugin@1.0.15
    - @learncard/expiration-plugin@1.1.10
    - @learncard/crypto-plugin@1.0.10

## 1.10.4

### Patch Changes

- Updated dependencies [[`be01a1a`](https://github.com/learningeconomy/LearnCard/commit/be01a1a3d1b5dde523b1dcfb5be2a2452f26f7a7)]:
    - @learncard/types@5.5.0
    - @learncard/core@9.2.0
    - @learncard/helpers@1.0.12
    - @learncard/ceramic-plugin@1.0.9
    - @learncard/did-web-plugin@1.0.27
    - @learncard/didkey-plugin@1.0.9
    - @learncard/didkit-plugin@1.4.4
    - @learncard/learn-card-plugin@1.1.7
    - @learncard/vc-plugin@1.1.9
    - @learncard/vc-templates-plugin@1.0.14
    - @learncard/crypto-plugin@1.0.9
    - @learncard/expiration-plugin@1.1.9

## 1.10.3

### Patch Changes

- Updated dependencies [[`b8855d3b`](https://github.com/learningeconomy/LearnCard/commit/b8855d3b4b80c4fdc5d1830a8c2ee63df022a866)]:
    - @learncard/vc-templates-plugin@1.0.13
    - @learncard/vc-plugin@1.1.8
    - @learncard/did-web-plugin@1.0.26
    - @learncard/expiration-plugin@1.1.8

## 1.10.2

### Patch Changes

- [#418](https://github.com/learningeconomy/LearnCard/pull/418) [`20095aa`](https://github.com/learningeconomy/LearnCard/commit/20095aa8e867b6a5c62a82f6d123366acb4fdcb0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix withdraw events not appearing in transaction history

## 1.10.1

### Patch Changes

- Updated dependencies [[`4bb9472`](https://github.com/learningeconomy/LearnCard/commit/4bb94729339d638fac6883b6e40441f257429ded)]:
    - @learncard/vc-templates-plugin@1.0.12
    - @learncard/vc-plugin@1.1.7
    - @learncard/did-web-plugin@1.0.25
    - @learncard/expiration-plugin@1.1.7

## 1.10.0

### Minor Changes

- [#411](https://github.com/learningeconomy/LearnCard/pull/411) [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add ConsentFlow routes for basic CRUD operations of contracts and terms

### Patch Changes

- [#411](https://github.com/learningeconomy/LearnCard/pull/411) [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add bio to LCN Profiles

- Updated dependencies [[`1cb031d7`](https://github.com/learningeconomy/LearnCard/commit/1cb031d7483e80f947c93e3479fe85af8ec09dbb), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766), [`725e508c`](https://github.com/learningeconomy/LearnCard/commit/725e508c848b8c7752f44e5bf9915eebb421d766)]:
    - @learncard/types@5.4.1
    - @learncard/learn-card-plugin@1.1.6
    - @learncard/core@9.1.4
    - @learncard/helpers@1.0.11
    - @learncard/ceramic-plugin@1.0.8
    - @learncard/did-web-plugin@1.0.24
    - @learncard/didkey-plugin@1.0.8
    - @learncard/didkit-plugin@1.4.3
    - @learncard/vc-plugin@1.1.6
    - @learncard/vc-templates-plugin@1.0.11
    - @learncard/expiration-plugin@1.1.6
    - @learncard/crypto-plugin@1.0.8

## 1.9.0

### Minor Changes

- [#409](https://github.com/learningeconomy/LearnCard/pull/409) [`aa2fac6`](https://github.com/learningeconomy/LearnCard/commit/aa2fac6cf86d662aadd4185fc36da999360620cf) Thanks [@cboydstun](https://github.com/cboydstun)! - "expiration" added to profile invite

## 1.8.2

### Patch Changes

- [`02e5d4d`](https://github.com/learningeconomy/LearnCard/commit/02e5d4d1b9ae37e2e1d14f004348a73a18fb733f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Forcibly redeploy LCN

## 1.8.1

### Patch Changes

- [#399](https://github.com/learningeconomy/LearnCard/pull/399) [`8c6ef15`](https://github.com/learningeconomy/LearnCard/commit/8c6ef15f185af7547efb39885dba966b164797ac) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix cache error with connections

## 1.8.0

### Minor Changes

- [#386](https://github.com/learningeconomy/LearnCard/pull/386) [`3438685`](https://github.com/learningeconomy/LearnCard/commit/3438685d8a0ba2ac7d7fb6d05fe817f1763e2f55) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add autoConnectRecipients to Boost metadata

### Patch Changes

- Updated dependencies [[`3438685`](https://github.com/learningeconomy/LearnCard/commit/3438685d8a0ba2ac7d7fb6d05fe817f1763e2f55)]:
    - @learncard/types@5.4.0
    - @learncard/core@9.1.3
    - @learncard/helpers@1.0.10
    - @learncard/ceramic-plugin@1.0.7
    - @learncard/did-web-plugin@1.0.23
    - @learncard/didkey-plugin@1.0.7
    - @learncard/didkit-plugin@1.4.2
    - @learncard/learn-card-plugin@1.1.5
    - @learncard/vc-plugin@1.1.5
    - @learncard/vc-templates-plugin@1.0.10
    - @learncard/expiration-plugin@1.1.5
    - @learncard/crypto-plugin@1.0.7

## 1.7.0

### Minor Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Allow setting additional admins for Boosts

### Patch Changes

- [#388](https://github.com/learningeconomy/LearnCard/pull/388) [`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Emit declarationMap

- Updated dependencies [[`336876b`](https://github.com/learningeconomy/LearnCard/commit/336876b4b98e37157b8a133ed3b72801eb3d1cd8)]:
    - @learncard/did-web-plugin@1.0.22
    - @learncard/vc-templates-plugin@1.0.9
    - @learncard/helpers@1.0.9
    - @learncard/expiration-plugin@1.1.4
    - @learncard/learn-card-plugin@1.1.4
    - @learncard/types@5.3.4
    - @learncard/core@9.1.2
    - @learncard/ceramic-plugin@1.0.6
    - @learncard/crypto-plugin@1.0.6
    - @learncard/didkey-plugin@1.0.6
    - @learncard/didkit-plugin@1.4.1
    - @learncard/vc-plugin@1.1.4

## 1.6.5

### Patch Changes

- Updated dependencies [[`f4d07f1`](https://github.com/learningeconomy/LearnCard/commit/f4d07f1559308b3a91de67d43197073e35699163)]:
    - @learncard/didkit-plugin@1.4.0
    - @learncard/ceramic-plugin@1.0.5
    - @learncard/did-web-plugin@1.0.21
    - @learncard/learn-card-plugin@1.1.3
    - @learncard/vc-plugin@1.1.3
    - @learncard/expiration-plugin@1.1.3

## 1.6.4

### Patch Changes

- [`c01f006`](https://github.com/learningeconomy/LearnCard/commit/c01f006b58e054dff508355142db5be5f9459272) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Force redeploy

## 1.6.3

### Patch Changes

- [#380](https://github.com/learningeconomy/LearnCard/pull/380) [`9db67f82`](https://github.com/learningeconomy/LearnCard/commit/9db67f82abbbda840bad1c8b46301ff78da4e87a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Optimize did:web routes

## 1.6.2

### Patch Changes

- Updated dependencies [[`e0c2e3c`](https://github.com/learningeconomy/LearnCard/commit/e0c2e3cb202697b6875c729e35326d75bbae4f65)]:
    - @learncard/didkit-plugin@1.3.2
    - @learncard/ceramic-plugin@1.0.5
    - @learncard/did-web-plugin@1.0.20
    - @learncard/learn-card-plugin@1.1.2
    - @learncard/vc-plugin@1.1.2
    - @learncard/expiration-plugin@1.1.2

## 1.6.1

### Patch Changes

- Updated dependencies [[`56aef2d`](https://github.com/learningeconomy/LearnCard/commit/56aef2d7830a5c66fa3b569b3c25eb3ecb6cc465)]:
    - @learncard/types@5.3.3
    - @learncard/core@9.1.1
    - @learncard/helpers@1.0.8
    - @learncard/ceramic-plugin@1.0.5
    - @learncard/did-web-plugin@1.0.19
    - @learncard/didkey-plugin@1.0.5
    - @learncard/didkit-plugin@1.3.1
    - @learncard/learn-card-plugin@1.1.1
    - @learncard/vc-plugin@1.1.1
    - @learncard/vc-templates-plugin@1.0.8
    - @learncard/expiration-plugin@1.1.1
    - @learncard/crypto-plugin@1.0.5

## 1.6.0

### Minor Changes

- [#340](https://github.com/learningeconomy/LearnCard/pull/340) [`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add support for credentialSchema checks

### Patch Changes

- Updated dependencies [[`867d38c`](https://github.com/learningeconomy/LearnCard/commit/867d38c5f606ff73fa328a4616a8a58a8f49d0f0)]:
    - @learncard/expiration-plugin@1.1.0
    - @learncard/learn-card-plugin@1.1.0
    - @learncard/didkit-plugin@1.3.0
    - @learncard/vc-plugin@1.1.0
    - @learncard/did-web-plugin@1.0.18
    - @learncard/ceramic-plugin@1.0.4

## 1.5.8

### Patch Changes

- Updated dependencies [[`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196), [`1c4e09d`](https://github.com/learningeconomy/LearnCard/commit/1c4e09d136464286959000e5ed14cdf59dba9196)]:
    - @learncard/core@9.1.0
    - @learncard/didkit-plugin@1.2.0
    - @learncard/ceramic-plugin@1.0.4
    - @learncard/crypto-plugin@1.0.4
    - @learncard/did-web-plugin@1.0.17
    - @learncard/didkey-plugin@1.0.4
    - @learncard/expiration-plugin@1.0.13
    - @learncard/learn-card-plugin@1.0.13
    - @learncard/vc-plugin@1.0.13
    - @learncard/vc-templates-plugin@1.0.7

## 1.5.7

### Patch Changes

- Updated dependencies [[`5e102ff`](https://github.com/learningeconomy/LearnCard/commit/5e102ff8e41d171e26d1a070e2ca6b25a202845e)]:
    - @learncard/didkit-plugin@1.1.2
    - @learncard/vc-templates-plugin@1.0.6
    - @learncard/vc-plugin@1.0.12
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.16
    - @learncard/learn-card-plugin@1.0.12
    - @learncard/expiration-plugin@1.0.12

## 1.5.6

### Patch Changes

- Updated dependencies [[`1a17fd9`](https://github.com/learningeconomy/LearnCard/commit/1a17fd9e6f8f62df2814e6243a12a948203e5545)]:
    - @learncard/didkit-plugin@1.1.1
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.15
    - @learncard/learn-card-plugin@1.0.11
    - @learncard/vc-plugin@1.0.11
    - @learncard/expiration-plugin@1.0.11

## 1.5.5

### Patch Changes

- [#360](https://github.com/learningeconomy/LearnCard/pull/360) [`d4d7de7`](https://github.com/learningeconomy/LearnCard/commit/d4d7de7ac6eedddc3bb9a8ce7b77d83a03469915) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Use a queue for notifications

## 1.5.4

### Patch Changes

- [#357](https://github.com/learningeconomy/LearnCard/pull/357) [`d0f4aff`](https://github.com/learningeconomy/LearnCard/commit/d0f4affa82ce006238f91d94eec353893b26bfb0) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Batch set challenges in Redis

## 1.5.3

### Patch Changes

- [#353](https://github.com/learningeconomy/LearnCard/pull/353) [`568112b`](https://github.com/learningeconomy/LearnCard/commit/568112b50403a39e9482dcf4b645c8970a9afece) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add caching to storage routes

## 1.5.2

### Patch Changes

- Updated dependencies [[`92759e2`](https://github.com/learningeconomy/LearnCard/commit/92759e202017f1a9818ee781d216979e5fc64790)]:
    - @learncard/didkit-plugin@1.1.0
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.14
    - @learncard/learn-card-plugin@1.0.10
    - @learncard/vc-plugin@1.0.10
    - @learncard/expiration-plugin@1.0.10

## 1.5.1

### Patch Changes

- [#348](https://github.com/learningeconomy/LearnCard/pull/348) [`e2da6d0`](https://github.com/learningeconomy/LearnCard/commit/e2da6d000df9c7401850f1aa14c0a6d08ceb5335) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Increase Lambda Timeout for LCN

- [#349](https://github.com/learningeconomy/LearnCard/pull/349) [`8c1adac`](https://github.com/learningeconomy/LearnCard/commit/8c1adacffaa83b28333a86100d70f775411a8f84) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add Sentry integration

## 1.5.0

### Minor Changes

- [#346](https://github.com/learningeconomy/LearnCard/pull/346) [`4a1b411`](https://github.com/learningeconomy/LearnCard/commit/4a1b41143737d65126e2142d8c67edd7a7f23818) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add hard limits to all routes that return arrays.

    This is in preparation for deprecating these routes in favor of paginated routes that have a different return type

## 1.4.21

### Patch Changes

- Updated dependencies [[`535411f`](https://github.com/learningeconomy/LearnCard/commit/535411f6f8eb6a60eb607ba0cb8ebc58948808ca)]:
    - @learncard/vc-templates-plugin@1.0.5
    - @learncard/vc-plugin@1.0.9
    - @learncard/did-web-plugin@1.0.13
    - @learncard/expiration-plugin@1.0.9

## 1.4.20

### Patch Changes

- Updated dependencies [[`630fdcf`](https://github.com/learningeconomy/LearnCard/commit/630fdcf0f55dbef6693f21a32fcefe541e5ec9e6)]:
    - @learncard/didkit-plugin@1.0.8
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.12
    - @learncard/learn-card-plugin@1.0.9
    - @learncard/vc-plugin@1.0.8
    - @learncard/expiration-plugin@1.0.8

## 1.4.19

### Patch Changes

- [#337](https://github.com/learningeconomy/LearnCard/pull/337) [`2caacab`](https://github.com/learningeconomy/LearnCard/commit/2caacab80e7d6beda1f7c6366db85bc7350312c5) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Sync didkit/ssi with upstream

- Updated dependencies [[`2caacab`](https://github.com/learningeconomy/LearnCard/commit/2caacab80e7d6beda1f7c6366db85bc7350312c5)]:
    - @learncard/didkit-plugin@1.0.7
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.11
    - @learncard/learn-card-plugin@1.0.8
    - @learncard/vc-plugin@1.0.7
    - @learncard/expiration-plugin@1.0.7

## 1.4.18

### Patch Changes

- [#334](https://github.com/learningeconomy/LearnCard/pull/334) [`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add CLR context (https://www.imsglobal.org/spec/clr/v2p0)

- Updated dependencies [[`a4e4800`](https://github.com/learningeconomy/LearnCard/commit/a4e4800d05ead0336a0e9fb0140ffe2f63d847da)]:
    - @learncard/didkit-plugin@1.0.6
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.10
    - @learncard/learn-card-plugin@1.0.7
    - @learncard/vc-plugin@1.0.6
    - @learncard/expiration-plugin@1.0.6

## 1.4.17

### Patch Changes

- [#324](https://github.com/learningeconomy/LearnCard/pull/324) [`5d7ccdc`](https://github.com/learningeconomy/LearnCard/commit/5d7ccdc59792ff6e5fb7f5312c427396ab169068) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Fix LearnCard Network/Cloud deploys

## 1.4.16

### Patch Changes

- Updated dependencies [[`46aeb32`](https://github.com/learningeconomy/LearnCard/commit/46aeb32c38e5e0246bc04ad9b06fa7d5011701f6)]:
    - @learncard/helpers@1.0.7
    - @learncard/vc-templates-plugin@1.0.4
    - @learncard/vc-plugin@1.0.5
    - @learncard/core@9.0.3
    - @learncard/did-web-plugin@1.0.9
    - @learncard/didkey-plugin@1.0.3
    - @learncard/expiration-plugin@1.0.5
    - @learncard/ceramic-plugin@1.0.3
    - @learncard/crypto-plugin@1.0.3
    - @learncard/didkit-plugin@1.0.5
    - @learncard/learn-card-plugin@1.0.6

## 1.4.15

### Patch Changes

- Updated dependencies [[`a0b62f3`](https://github.com/learningeconomy/LearnCard/commit/a0b62f351d32c4e0a788b519dd852aa5df9e6c8a)]:
    - @learncard/types@5.3.2
    - @learncard/core@9.0.2
    - @learncard/helpers@1.0.6
    - @learncard/ceramic-plugin@1.0.2
    - @learncard/did-web-plugin@1.0.8
    - @learncard/didkey-plugin@1.0.2
    - @learncard/didkit-plugin@1.0.4
    - @learncard/learn-card-plugin@1.0.5
    - @learncard/vc-plugin@1.0.4
    - @learncard/vc-templates-plugin@1.0.3
    - @learncard/expiration-plugin@1.0.4
    - @learncard/crypto-plugin@1.0.2

## 1.4.14

### Patch Changes

- [#315](https://github.com/learningeconomy/LearnCard/pull/315) [`12e1360`](https://github.com/learningeconomy/LearnCard/commit/12e13605b518d2e041a379ec11034fdb64f9e75c) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Display version in health check

## 1.4.13

### Patch Changes

- Updated dependencies []:
    - @learncard/didkit-plugin@1.0.3
    - @learncard/ceramic-plugin@1.0.1
    - @learncard/did-web-plugin@1.0.7
    - @learncard/learn-card-plugin@1.0.4
    - @learncard/vc-plugin@1.0.3
    - @learncard/expiration-plugin@1.0.3

## 1.4.12

### Patch Changes

- [#304](https://github.com/learningeconomy/LearnCard/pull/304) [`543a622`](https://github.com/learningeconomy/LearnCard/commit/543a6227911d205c2d9254f3a16e21b4f748bdc7) Thanks [@goblincore](https://github.com/goblincore)! - [WE-2684][WE-2745] Add optional includeServiceProfiles(default = false) to searchProfiles, default orderby displayName

- Updated dependencies [[`543a622`](https://github.com/learningeconomy/LearnCard/commit/543a6227911d205c2d9254f3a16e21b4f748bdc7)]:
    - @learncard/learn-card-plugin@1.0.3
    - @learncard/did-web-plugin@1.0.6

## 1.4.11

### Patch Changes

- [#301](https://github.com/learningeconomy/LearnCard/pull/301) [`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Return unaccepted boost recipients in getBoostRecipients

- Updated dependencies [[`23b48d7`](https://github.com/learningeconomy/LearnCard/commit/23b48d7b8221e6191d089735f13d925f69d3c800)]:
    - @learncard/types@5.3.1
    - @learncard/core@9.0.1
    - @learncard/helpers@1.0.5
    - @learncard/ceramic-plugin@1.0.1
    - @learncard/did-web-plugin@1.0.5
    - @learncard/didkey-plugin@1.0.1
    - @learncard/didkit-plugin@1.0.2
    - @learncard/learn-card-plugin@1.0.2
    - @learncard/vc-plugin@1.0.2
    - @learncard/vc-templates-plugin@1.0.2
    - @learncard/expiration-plugin@1.0.2
    - @learncard/crypto-plugin@1.0.1

## 1.4.10

### Patch Changes

- Updated dependencies [[`aade76f`](https://github.com/learningeconomy/LearnCard/commit/aade76f0cad1dfe20633c7db007715c4da78cd1b), [`aade76f`](https://github.com/learningeconomy/LearnCard/commit/aade76f0cad1dfe20633c7db007715c4da78cd1b)]:
    - @learncard/vc-templates-plugin@1.0.1
    - @learncard/didkit-plugin@1.0.1
    - @learncard/did-web-plugin@1.0.4
    - @learncard/ceramic-plugin@1.0.0
    - @learncard/learn-card-plugin@1.0.1
    - @learncard/vc-plugin@1.0.1
    - @learncard/expiration-plugin@1.0.1

## 1.4.9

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

- [#294](https://github.com/learningeconomy/LearnCard/pull/294) [`b7ecae8`](https://github.com/learningeconomy/LearnCard/commit/b7ecae8ddb79419d998f8089213534eb2ecddf03) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add Boost Accept Notification

- [#300](https://github.com/learningeconomy/LearnCard/pull/300) [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Remove dist prior to building

- Updated dependencies [[`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209), [`2e80eb8`](https://github.com/learningeconomy/LearnCard/commit/2e80eb83fc5ee2b954b40cc020ad5c790b571209)]:
    - @learncard/ceramic-plugin@1.0.0
    - @learncard/crypto-plugin@1.0.0
    - @learncard/didkey-plugin@1.0.0
    - @learncard/didkit-plugin@1.0.0
    - @learncard/expiration-plugin@1.0.0
    - @learncard/learn-card-plugin@1.0.0
    - @learncard/vc-plugin@1.0.0
    - @learncard/vc-templates-plugin@1.0.0
    - @learncard/core@9.0.0
    - @learncard/did-web-plugin@1.0.3
    - @learncard/types@5.3.0
    - @learncard/helpers@1.0.4

## 1.4.8

### Patch Changes

- [`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Empty version bump

- Updated dependencies [[`74e459d`](https://github.com/learningeconomy/LearnCard/commit/74e459d0089497cbf031d18305f33fa539f2a96f)]:
    - @learncard/types@5.2.9
    - @learncard/core@8.5.5
    - @learncard/did-web-plugin@1.0.2

## 1.4.7

### Patch Changes

- [#289](https://github.com/learningeconomy/LearnCard/pull/289) [`4787227`](https://github.com/learningeconomy/LearnCard/commit/4787227c2e8a2b4ffa4c8b177920f80feed8a64b) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Don't send a notification when self-boosting

- Updated dependencies [[`4787227`](https://github.com/learningeconomy/LearnCard/commit/4787227c2e8a2b4ffa4c8b177920f80feed8a64b)]:
    - @learncard/types@5.2.8
    - @learncard/core@8.5.5
    - @learncard/did-web-plugin@1.0.2

## 1.4.6

### Patch Changes

- [#280](https://github.com/learningeconomy/LearnCard/pull/280) [`d6b7861`](https://github.com/learningeconomy/LearnCard/commit/d6b786120b803c7c940e560570438d5f688a2d0f) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add getBoost route

## 1.4.5

### Patch Changes

- [#282](https://github.com/learningeconomy/LearnCard/pull/282) [`4703488`](https://github.com/learningeconomy/LearnCard/commit/470348841414ecd4c91b0eed4a25b530e3fe4fa8) Thanks [@Custard7](https://github.com/Custard7)! - Fix: auto-accept credential when claiming boost

## 1.4.4

### Patch Changes

- No change, just forcible version bump

- Updated dependencies []:
    - @learncard/core@8.5.5
    - @learncard/types@5.2.7
    - @learncard/did-web-plugin@1.0.2

## 1.4.3

### Patch Changes

- [#281](https://github.com/learningeconomy/LearnCard/pull/281) [`abd556c`](https://github.com/learningeconomy/LearnCard/commit/abd556c63d7bf857bcc0d71e9cae769c115ade4c) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Add `sent` timestamp

- [#265](https://github.com/learningeconomy/LearnCard/pull/265) [`b471409`](https://github.com/learningeconomy/LearnCard/commit/b471409ccd9a4a7c169971d3d4906b6a85355066) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add Block User

- [#277](https://github.com/learningeconomy/LearnCard/pull/277) [`ed85667`](https://github.com/learningeconomy/LearnCard/commit/ed8566758f9218d41a97713bfc955ed14b49f5bf) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Small did:web fix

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

## 1.4.2

### Patch Changes

- [#274](https://github.com/learningeconomy/LearnCard/pull/274) [`106977b`](https://github.com/learningeconomy/LearnCard/commit/106977b379487286b40023e467c2cb720ca195aa) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Increase Timeouts

## 1.4.1

### Patch Changes

- [#272](https://github.com/learningeconomy/LearnCard/pull/272) [`cd55df3`](https://github.com/learningeconomy/LearnCard/commit/cd55df354d7786014727b3e8782e109a3fbc8b17) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Delete DID doc after registering SA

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

- Updated dependencies [[`82289ba`](https://github.com/learningeconomy/LearnCard/commit/82289bacb997880ae25eaf833afe5c9e4ad68c37)]:
    - @learncard/types@5.2.6
    - @learncard/core@8.5.4
    - @learncard/did-web-plugin@1.0.1

## 1.3.3

### Patch Changes

- [#259](https://github.com/learningeconomy/LearnCard/pull/259) [`8366a2c`](https://github.com/learningeconomy/LearnCard/commit/8366a2caeeda82febe373d4028f47970d94134f0) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Boost Notification / Receive Presentation Notification

- [#261](https://github.com/learningeconomy/LearnCard/pull/261) [`de46ebb`](https://github.com/learningeconomy/LearnCard/commit/de46ebb3d5f41677dacdce2bc50ea2fdd1450602) Thanks [@Custard7](https://github.com/Custard7)! - Fix: Increase memory size & timeouts and adds logs for LCN sendBoost()

- [#262](https://github.com/learningeconomy/LearnCard/pull/262) [`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912) Thanks [@Custard7](https://github.com/Custard7)! - Add Signing Authorities and Claim Links

    Adds the following plugin Methods to the LearnCard Network:

    - registerSigningAuthority: (endpoint: string, name: string, did: string) => Promise<boolean>;
    - getRegisteredSigningAuthorities: (endpoint: string, name: string, did: string) => Promise<LCNSigningAuthorityForUserType[]>;
    - getRegisteredSigningAuthority: (endpoint: string, name: string) => Promise<LCNSigningAuthorityForUserType>;

    - generateClaimLink: (boostUri: string, claimLinkSA: LCNBoostClaimLinkSigningAuthorityType, challenge?: string) => Promise<{ boostUri: string, challenge: string}>;
    - claimBoostWithLink: (boostUri: string, challenge: string) => Promise<string>;

- Updated dependencies [[`37133bf`](https://github.com/learningeconomy/LearnCard/commit/37133bf375a883c8086ba837c2155a609dea1912)]:
    - @learncard/types@5.2.5
    - @learncard/core@8.5.4
    - @learncard/did-web-plugin@1.0.1

## 1.3.2

### Patch Changes

- [#257](https://github.com/learningeconomy/LearnCard/pull/257) [`d0d4a33`](https://github.com/learningeconomy/LearnCard/commit/d0d4a333c7a53a5fa2d14dafbb1c14c8d54c1cda) Thanks [@Custard7](https://github.com/Custard7)! - Fix: CORS for did routes

## 1.3.1

### Patch Changes

- [#252](https://github.com/learningeconomy/LearnCard/pull/252) [`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c) Thanks [@Custard7](https://github.com/Custard7)! - Update to prepare for LCA Notifications Webhook

    Adds LCNNotification types for notification webhook payload
    Updates learn card core getDidAuthVp() to use learnCard.id.did() instead of 'key' did method.
    Removes previous notification microservice functions.
    Adds SendNotification for sending notifications to external webhook service

- Updated dependencies [[`f6abbd4`](https://github.com/learningeconomy/LearnCard/commit/f6abbd490e02f65d56465ec5853aa31cfd2ae40c)]:
    - @learncard/core@8.5.4
    - @learncard/types@5.2.4
    - @learncard/did-web-plugin@1.0.1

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

## 1.2.2

### Patch Changes

- [#249](https://github.com/learningeconomy/LearnCard/pull/249) [`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1) Thanks [@goblincore](https://github.com/goblincore)! - Republish

- Updated dependencies [[`6a1a143`](https://github.com/learningeconomy/LearnCard/commit/6a1a1431a3bfdec261e1c9386a774cadbca6a5a1)]:
    - @learncard/core@8.5.3
    - @learncard/types@5.2.3

## 1.2.1

### Patch Changes

- Updated dependencies [[`f1a8679`](https://github.com/learningeconomy/LearnCard/commit/f1a86796817fa20a0667a6b717b56d22038028c1)]:
    - @learncard/core@8.5.2

## 1.2.0

### Minor Changes

- [#231](https://github.com/learningeconomy/LearnCard/pull/231) [`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a) Thanks [@Custard7](https://github.com/Custard7)! - Feat: Add includeConnectionStatus option to searchProfiles, in brain-service and LCN Plugin

### Patch Changes

- Updated dependencies [[`e69af5a`](https://github.com/learningeconomy/LearnCard/commit/e69af5ab09b88d111ddf207f413552aa0bac991a)]:
    - @learncard/types@5.2.2
    - @learncard/core@8.5.1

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
    - @learncard/types@5.2.1

## 1.0.0

### Major Changes

- [#213](https://github.com/learningeconomy/LearnCard/pull/213) [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Initial Release

### Patch Changes

- Updated dependencies [[`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe), [`2508bba`](https://github.com/learningeconomy/LearnCard/commit/2508bba1950faed5ebe4c92f6a5e3bf82114b9fe)]:
    - @learncard/core@8.5.0
    - @learncard/types@5.2.0
