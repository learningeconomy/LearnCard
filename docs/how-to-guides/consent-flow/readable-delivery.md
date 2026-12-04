# Read Consented Credentials as an Organization

Readable delivery lets an organization request selected credentials and verification summaries through an authenticated API. Provision or enable an organization recipient **before** asking learners to consent. LearnCard then processes the selected encrypted credentials for that organization.

An operator must configure key custody and trusted storage origins for the network you use. Each organization explicitly opts in through recipient provisioning. It does not make existing encrypted records readable retroactively.

## Understand the delegation

The organization explicitly accepts LearnCard as a manager of the recipient. Managers participate in the recipient's DID document, including authentication and signing authority as well as encryption. This is broader than a permission to decrypt a single credential. Use the dedicated recipient only for this integration; do not use a learner, family, or existing organization identity as the delivery agent.

The consent screen names the recipient and explains that LearnCard can process the selected information on its behalf. Neither provisioning nor this API grants access without current learner consent and any required guardian approval.

```mermaid
sequenceDiagram
    Organization->>Network: Provision dedicated recipient
    Network->>KMS: Encrypt agent private key
    Learner->>LearnCard App: Select credentials and accept disclosure
    LearnCard App->>LearnCloud: Store recipient-encrypted copy
    Organization->>Network: Read with scoped bearer token
    Network->>Network: Check consent and recipient manager
    Network->>KMS: Unwrap agent key
    Network->>LearnCloud: Fetch encrypted copy
    Network->>Network: Decrypt, verify, recheck consent, audit
    Network-->>Organization: Selected credentials and summaries (no-store)
```

## Provision and request consent

Using an organization administrator's initialized SDK, call `learnCard.invoke.createReadableDeliveryRecipient` with:

| Field                      | Value                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ |
| `profileId`                | Optional existing organization profile you directly manage; omit to create one |
| `requestId`                | A UUID retained for retries of this operation                                  |
| `displayName`              | The organization name learners will see (1–100 characters)                     |
| `acceptDelegatedAuthority` | `true`, after accepting the delegation described above                         |
| `disclosureVersion`        | `"2"` for full credentials or `"1"` for summaries                              |

The response contains `profileId`, `did`, `displayName`, `agentDid`, `enabled`, and `disclosureVersion`. Repeating the same request ID, name and disclosure version returns the same enabled recipient. With `profileId`, the existing profile must be an organization directly managed by the caller, with the same display name and no previous readable-delivery setup. None of its contracts may have ever received consent, even withdrawn consent. The check and co-manager creation are atomic with first consent and audience changes. Existing contracts get a new audience version so an already-open consent screen must reload the disclosure. An existing organization keeps its identity, visibility, and service-profile flag. Provisioning marks the new delivery agent and any newly created recipient as service profiles. Learner and family profiles cannot opt in.

Include the returned `profileId` in `recipients` when creating the consent contract. Ask the learner to select credentials and accept through the app. Adding a recipient later requires the existing audience-change and renewed-consent process. Older ciphertext does not acquire the new key.

## Create a scoped API token

From the administrator's SDK, use `addAuthGrant` with a `name`, `scope: "contracts-data:read contracts-data:decrypt"`, and `actAs` set to the recipient's `profileId`. Exchange that grant ID using `getAPITokenForAuthGrant`. Keep the token in your backend secret store.

Both permissions are required. `contracts-data:read` alone and the usual read-only wildcard `*:read` cannot decrypt. The caller must still manage the selected recipient. Provisioning and disabling require `readableDelivery:write`.

## Read selected credentials

Send `POST /api/readable-delivery/data` on the configured network with:

- `Authorization: Bearer <token>`
- `X-LearnCard-Act-As: <recipient profileId>`
- `Content-Type: application/json`

The JSON body takes `contractUri`, the learner's `did`, an optional `limit` (1–25; default 10), and the previous page's optional, opaque `cursor`. Keep the same contract and learner DID when continuing. The equivalent SDK method is `getReadableDeliveryData(input)` on a client acting as the recipient.

The response contains `records`, `hasMore`, and a continuation `cursor` when applicable. Each record has its consented `uri`, `category`, and a status:

| Status        | Meaning                                                                          |
| ------------- | -------------------------------------------------------------------------------- |
| `readable`    | Decrypted and parsed; `credential` contains the summary                          |
| `unreadable`  | The copy could not be decrypted, including copies made before agent provisioning |
| `unavailable` | The configured storage could not supply the encrypted copy                       |
| `invalid`     | The decrypted object is not a supported credential                               |

For a version 2 recipient, each readable record also contains `fullCredential`, the original credential JSON, including subject data, issuer-defined fields, and any proof. A mediator can map its fields into Salesforce. Use `credential.verification` to decide how to handle the result, including self-reported and unverified outcomes. Version 1 recipients receive summaries only. To switch, provision a fresh version 2 recipient and obtain fresh learner consent. The version is fixed at provisioning.

The API limits full credential content to 2 MiB per page and bounds page processing time. Follow the returned cursor even if fewer records than requested are returned: processing resumes at the first record that did not fit or could not finish in time. If the page makes no progress before its deadline, HTTP 503 with `READABLE_DELIVERY_PAGE_TIMEOUT` means to retry with the same cursor (or no cursor on the first page). The summary includes available name, types, issuer, dates, and boost URI. Each summary has a `verification` object:

| Field        | Values / meaning                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| `proof`      | `valid`, `invalid`, or `unavailable`                                                                               |
| `status`     | `valid`, `invalid`, `unavailable`, or `not_applicable` when the credential declares no status mechanism            |
| `dates`      | `valid` or `invalid`; expiry and not-before dates are checked                                                      |
| `label`      | The outcome label below                                                                                            |
| `issuerName` | Registry display name only for a valid proof from a recognized, non-learner signer with a matching learner subject |

| Label                   | Meaning                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `verified`              | Valid proof, learner subject match, applicable status/date checks passed, and an expected issuer for this contract                                                                    |
| `recognized_issuer`     | Valid proof, learner subject match and checks passed; issuer recognized in a configured registry but not expected for this contract                                                   |
| `signed_unknown_issuer` | Valid proof, learner subject match and checks passed; issuer neither expected nor recognized by successfully checked registries                                                       |
| `self_reported`         | Missing/invalid signature or signed by the learner's known identity, even if that identity was listed as expected                                                                     |
| `unverified`            | Missing/foreign learner subject, a required check could not complete, revoked/suspended/expired/not-yet-valid credential, or incomplete registry recognition for an unexpected issuer |

Expected issuers are the contract owner and explicit writers (both their stored DID and network DID), plus their registered signing-authority DIDs. The owner can supply additional DIDs with `contract.expectedIssuers` when creating or updating a contract; send an empty array to remove those additions. These expectations do not grant write permission or data access. Current expectations are checked again before a response is released.

Proof and status verification run in a disposable WASM worker. Public verification documents use bounded HTTPS GETs with DNS-pinned public addresses and no redirects; private addresses, credentials in URLs, and arbitrary outbound methods are rejected. Only the exact owned network origin is allowed over HTTP in local development. Verification has a time/request budget and incomplete checks never produce a positive label. Unsupported proof/status formats produce an explicit failure or unavailable result, not a verified credential. No status mechanism means `not_applicable`, not proof that the issuer can never revoke the credential. Integrators should use the label and individual checks together and set their own acceptance policy.

Pages reflect current consent, rather than a historical snapshot. Continuations use a stable category and URI order. If the selection or delivery context changes, HTTP 409 with `READABLE_DELIVERY_CURSOR_STALE` tells you to restart without a cursor and reconcile the fresh result rather than appending it to the old pages. Suspended, withdrawn, or pending-renewal consent is denied. The API checks consent again before releasing results and returns `Cache-Control: private, no-store`.

### Uploaded referral outcomes

Learners may upload an outcome credential they received outside LearnCard (including a JSON credential supplied by a partner) and attach it to a referral. Uploading makes the credential available through that referral's consented audience; it does not prove who issued it. OBv2 credentials re-signed by the learner are classified as `self_reported`, not as verified partner-issued credentials.

Choose **Add an outcome** on an accepted referral card or open its connection in **Privacy & Data**. Select one JSON credential (up to 1 MB, leaving room for encryption overhead), review the named audience, then confirm sharing. Outcomes are stored as separate selected URIs in `terms.outcomes`, not as category grants or entries in the general credential index; live-sync and other contracts never discover these uploads. Up to 100 outcomes may be attached to one consent. Uploads append rather than replace earlier outcomes. You can remove a selected outcome from the same screen. Withdrawing consent clears all selected outcomes; consenting again does not share them unless the learner explicitly attaches them again.

Renewing completed one-time consent or restarting consent that is paused pending review does not re-share earlier outcomes either.

For SDK integrations, encrypt the credential for the contract owner and recipients using the current audience, then call `learnCard.invoke.attachReferralOutcome(termsUri, encryptedUri, audienceVersion)`. Use `detachReferralOutcome` with the same arguments to remove it. Pass the version the learner reviewed; omitting it snapshots the server's current audience, not a prior client review. Both require the learner's current consent and authorization; neither changes category sharing. Only bounded `lc:network:...:credential:...` and `lc:cloud:...:credential:...` storage references are accepted. An already attached URI or already absent removal returns `false` without creating another transaction/event or increasing the term mutation version. Audit transactions and event payloads describe the delta in `outcomeChange: { uri, remove }`, not a pre-lock snapshot. Recipient data exposes selections with `category: "Outcome"` and respects category query filters even when broad category sharing is off.

New attachments must use the supported storage-reference format above. Removal also accepts an existing legacy reference that no longer passes attachment validation; it only removes that exact selection and does not fetch or validate its content.

Use `verification.label` as a signal, not as an authorization decision. Positive labels require a valid proof and a credential subject matching a known DID of the consenting learner. A valid credential for someone else is `unverified`, even when its issuer is expected. `verified` also requires applicable status/date checks and an expected issuer for this contract; it does not establish that the outcome meets a program's substantive criteria. HHUSA determines and documents its own acceptance policy for each label, including whether any `unverified` or `self_reported` outcomes may be considered. Registry recognition alone never makes an issuer expected for the referral.

Subject matching uses the request's learner DID and the learner's current stored and network DIDs. It does not resolve historical or rotated `did:key` identities, holder-continuity history, or other identifiers. A credential issued before a key migration may therefore remain `unverified` despite a valid proof and an expected issuer. This fails closed; HHUSA's acceptance policy must account for these cases rather than treating the label as proof that the credential is fraudulent.

## Stop access

Learners can withdraw consent using the existing app flow. The creating administrator can also call `disableReadableDelivery(profileId)`. Disabling removes the agent as a manager and blocks this API. It cannot recall credentials or summaries already delivered. There is no re-enable operation; provision a fresh recipient and obtain fresh consent when starting again.

## Operator configuration

| Variable                               | Purpose                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| `READABLE_DELIVERY_KMS_KEY_ARN`        | Exact symmetric KMS key ARN, supplied by this service's infrastructure               |
| `READABLE_DELIVERY_CLOUD_URL`          | Trusted public LearnCloud HTTPS origin, without `/trpc`                              |
| `READABLE_DELIVERY_CLOUD_INTERNAL_URL` | Optional trusted internal origin; HTTPS required outside local development           |
| `READABLE_DELIVERY_LOCAL_KEY`          | 64 hex characters, accepted only by an offline, nonproduction runtime outside Lambda |

For Lambda, set the trusted origins in the brain service's checked-in per-stage configuration (`config/config.<stage>.json`); they are applied at cold start. LearnCard staging uses `https://staging.cloud.learncard.com` (`config.dev.json`), and production uses `https://cloud.learncard.com` (`config.production.json`). An absent trusted origin makes LearnCloud-backed credentials return `unavailable`; network-backed credentials do not use this origin. The deployment helper supplies the KMS ARN and deliberately never forwards a local wrapping key. Local standalone processes can use their own `.env`.

The infrastructure creates a retained, automatically rotating KMS wrapping key restricted to the brain service execution role and the readable-delivery encryption context. That role is shared by the existing brain service functions; it is the runtime trust boundary. The recipient, domain, and key version are bound to each ciphertext. KMS failure never falls back to a local key. Automatic KMS rotation preserves access to existing envelopes; rotating a recipient's agent identity is not supported by this API.

The graph stores encrypted private-key envelopes separately from public profiles. Provisioning, disabling, and reads admitted by the rate limiter write audit events containing actor, recipient, action, outcome, timestamp, and result count, without credential content or learner identifiers. An unavailable audit store prevents successful delivery. Read requests are limited to 60 per minute per actor and recipient before audit writes, including requests with insufficient permissions. Throttled traffic is rejected at the counter without creating additional audit nodes. Retain and restrict these audit records under your organization's operational policy.

Only the network's own storage and the explicitly configured LearnCloud origin are read. Redirects are refused, ciphertext is limited to 2 MiB, and plaintext is neither persisted nor cached. Other storage backends return `unavailable`.

The `consent-flow` verification journey exercises existing-organization provisioning, app disclosure, encrypted LearnCloud delivery, verified outcome labels, token scopes, withdrawal, and disablement on a disposable stack. Local verification uses an ephemeral wrapping key; it does not prove deployed AWS permissions. Validate KMS permissions in the target nonproduction environment before provisioning organization recipients there.
