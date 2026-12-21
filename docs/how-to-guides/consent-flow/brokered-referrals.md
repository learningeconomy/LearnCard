---
description: Invite a learner to a partner, issue outcomes, and receive permissioned updates.
---

# Connect a learner to a partner through a referral

This workflow uses an existing LearnCard network profile for each partner, referrer, and learner. An email address alone cannot receive a generic request. The Salesforce Data Mediator is an external client of this workflow.

## Set up and preview a referral in the Developer Portal

1. In staging, open **Developer Portal → Build → Set up a referral** as the partner organization. Add each referring organization that your account manages directly. For a first-time referrer, open **Create referring organization**, enter its name and profile ID, and select **Create and add referrer**. This creates the organization in staging and adds it to the draft.
2. Choose the data to request and the outcome issuer. Switch between **Invite**, **Consent**, and **Outcome** in the learner preview as you edit. The first consent locks the recipients and outcome issuer, even if the learner later withdraws. Review who must consent again before applying changes to a published contract.
3. In **Go live**, select **Check setup**, review the plan, and apply it. Review the readiness checklist for the contract, signing, readable delivery, webhooks, and test access. Authorize readable delivery before the first consent if you need it. Set up each receiver in **Integration handoff**. Use **Re-enable webhook** for a paused receiver to resume contract events with its current address and secret. Use **Send test event** to check each endpoint.
4. Choose a published outcome template and select **Send me a test referral**. Switch to your personal profile, open **Privacy & Data**, and accept the referral. Switch back to the partner and select **Check test progress** to issue the outcome. This self-test deliberately sends a suggestion, which requires manual acceptance. On your personal profile, open **Alerts** and select **Claim** on the outcome. In **Privacy & Data → Connected apps & services**, open the referral and use **Edit Permissions** to share the outcome. Return to the partner profile and check progress again. The test waits for every referrer's webhook to acknowledge the credential sync event for that specific referral.
5. After every receiver acknowledges the event, select **Review production changes**. Sign in as the production partner, compare the current contract with the staging proposal, and select **Promote to production**. The verified staging review expires after 30 minutes. If it expires or the tested contract changes, reopen the review from staging. The production partner and managed referrers must already exist. Configure production signing and webhook delivery separately, using the receiver URLs, tokens, and signing secrets for that environment.

Use **Integration handoff** to copy or download a contract URI, environment, recipient-scoped token, webhook signing secret when issued, and the integration docs link. Save newly issued credentials in your secret manager before closing the handoff.

Use **Download YAML** or **Import setup** to move a setup between the guide and `org apply`. The guide imports its own format for a single program with directly issued outcomes, the LearnCard-hosted `outcomes` signing authority, and declared recipient profiles. It accepts an HTTPS receiver URL or a webhook environment variable name. Use the CLI for multi-program specs, learner-uploaded outcomes, or other organization settings outside the guide. [Configure a referral program with the CLI](../bootstrap-an-issuer-org.md#configure-a-referral-program)

## Try the flow in the local demo

The `examples/consent-referral-demo` app sets up three synthetic accounts: Hire Heroes USA, Alex Morgan, and Hiring Our Heroes. Its buttons call the checkout's real local APIs; the evidence panel shows what each organization can read and which verified signed updates arrived.

With workspace dependencies installed and OrbStack/Docker running, start it from the repository root:

```bash
bun --conditions=development examples/consent-referral-demo/start.ts
```

Open http://localhost:8812 and choose **Set up demo**. If the demo is already running and set up, use **Fresh scenario** to start again.

| View              | Action                                                       | What to check                                                                                                          |
| ----------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Hire Heroes USA   | Send referral                                                | The invitation is pending; neither organization has consented data yet.                                                |
| Veteran           | Accept & Connect, select permissions, then Confirm & Connect | Review both receiving organizations. Only selected fields appear in their data snapshots.                              |
| Hiring Our Heroes | Record enrollment outcome                                    | The outcome is pending for Alex and absent from both organizations' shared data.                                       |
| Veteran           | Claim & share outcome                                        | With outcome sharing enabled, both organizations can decrypt the approved copy and receive a correlated signed update. |
| Veteran           | Stop sharing                                                 | Both organization snapshots return no consented records. Previously delivered copies may remain.                       |

Use **Fresh scenario** for each alternative: decline the referral, dismiss and reopen the pending invitation, or remove Hire Heroes USA through the partner's controls after consent. To check cancellation during review, open the veteran's permission review, expand **Test cancellation during review**, cancel the invitation, and try **Confirm & Connect**. Confirmation should fail without recording consent.

The default launcher starts disposable databases and API containers. Ports 4000/4100/5200/8812/8813 must be free; Ctrl+C stops that stack and removes its database volumes. Add `--services-running` when the three synthetic local APIs are already running. The example README covers reusing an existing test database network.

This is a custom API test interface inspired by the VetPass mockup. Its **Claim & share outcome** action explicitly accepts and synchronizes the credential; it does not run the app's automatic acceptance of authorized direct writes. Use the actual app for automatic acceptance, guardian approval, production invitation screens, locales, and rollout flags. The existing `examples/consent-flow-test` still tests direct consent links and callbacks into LearnCard. Salesforce remains external to both examples.

## Configure the audience and request

The partner owns the contract. Include the referrer as a data recipient when it should receive approved outcomes. A writer can issue outcomes but does not automatically receive data. Use a separate contract for each partner's audience.

Install `@learncard/init` and `@learncard/lca-api-plugin`. Start with three existing network profiles and an `Achievement` Boost template owned by the partner. Use the [signing-authority guide](../create-signing-authority.md) and [Issue on Consent](../../core-concepts/consent-and-permissions/auto-boosts.md) if you need to create that template first. Keep all seeds and API tokens on your trusted server.

<!-- snippet: contract-requests/initialize.mjs -->

```javascript
import { initLearnCard } from '@learncard/init';
import { getLCAPlugin } from '@learncard/lca-api-plugin';

// Both accounts must already have profiles on the chosen network.
export const initializeReferralClients = async ({
    partnerSeed,
    referrerSeed,
    networkUrl,
    lcaApiUrl,
    clientOptions = {},
}) => {
    const partnerAccount = await initLearnCard({
        ...clientOptions,
        seed: partnerSeed,
        network: networkUrl,
    });
    const partner = await partnerAccount.addPlugin(await getLCAPlugin(partnerAccount, lcaApiUrl));
    const referrer = await initLearnCard({
        ...clientOptions,
        seed: referrerSeed,
        network: networkUrl,
    });
    return { partner, referrer };
};
```

<!-- /snippet -->

Call `initializeReferralClients({ partnerSeed, referrerSeed, networkUrl, lcaApiUrl })` and keep the returned `partner` and `referrer` clients for setup. The learner uses its own account and compatible app for consent and sharing.

The reusable modules below live in `docs/snippets/contract-requests/`. Copy them into your integration and import their functions. Inputs such as `partnerSeed`, `networkUrl`, `lcaApiUrl`, `boostUri` and the existing profile IDs come from your server's configuration; these examples do not provision real accounts.

### Register the signing authority and create the contract

The authority signs for the contract owner. Keep its name at 15 characters or fewer. The example registers it explicitly and attaches the Boost as an auto-boost; registration is necessary before consent can issue that credential. Later partner outcomes can use the same authority and an appropriate outcome template. This setup uses the owner's seed-backed client, before creating the limited runtime grant.

<!-- snippet: contract-requests/configure-partner.mjs -->

```javascript
// partner must have a network profile and the LCA API plugin installed.
// boostUri is an existing Achievement template owned by this partner.
export const configureReferralPartner = async (
    partner,
    { recipientProfileId, boostUri, authorityName = 'career-issuer' }
) => {
    const authority = await partner.invoke.createSigningAuthority(authorityName);
    if (!authority) throw new Error('Could not create signing authority');
    await partner.invoke.registerSigningAuthority(
        authority.endpoint,
        authority.name,
        authority.did
    );
    await partner.invoke.clearDidWebCache();
    const signingAuthority = { endpoint: authority.endpoint, name: authority.name };
    const contractUri = await partner.invoke.createContract({
        name: 'Career support',
        reasonForAccessing: 'To provide career support and return approved outcomes.',
        recipients: [recipientProfileId],
        contract: {
            read: {
                personal: {},
                credentials: { categories: { Achievement: { required: false } } },
            },
            write: {
                personal: {},
                credentials: { categories: { Achievement: { required: false } } },
            },
        },
        autoboosts: [{ boostUri, signingAuthority }],
    });
    return { contractUri, signingAuthority };
};
```

<!-- /snippet -->

Call `configureReferralPartner(partner, { recipientProfileId: referrerProfileId, boostUri })` and retain the returned `contractUri` and `signingAuthority`. Run setup once per contract, not for each referral. The current recipient list is disclosed during learner review.

### Create scoped runtime tokens

<!-- snippet: contract-requests/scoped-token.mjs -->

```javascript
// Run with the account's seed-backed client on your trusted server.
// Never log the returned token or include it in a browser bundle.
export const createReferralToken = async (
    account,
    scope = 'contracts:read contracts:write contracts-data:read contracts-data:write'
) => {
    const grantId = await account.invoke.addAuthGrant({ name: 'Referral integration', scope });
    const token = await account.invoke.getAPITokenForAuthGrant(grantId);
    return { grantId, token };
};
```

<!-- /snippet -->

| Scope                  | Purpose                                                             | Additional authorization                                            |
| ---------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `contracts:read`       | List sent requests and read request status.                         | Existing contract access and request visibility rules still apply.  |
| `contracts:write`      | Send, mark seen, deny or cancel a request; create/update contracts. | The action's owner, writer, recipient or target role still applies. |
| `contracts-data:read`  | Read the user's currently permitted data.                           | Owner or current data recipient, with valid consent.                |
| `contracts-data:write` | Issue an outcome through the contract.                              | Owner or explicit writer, with permitted category.                  |

Use `createReferralToken(partner)` for a backend that sends and polls referrals, reads permitted outcomes, and issues outcomes. A recipient-only referrer generally needs just `createReferralToken(referrer, 'contracts:read contracts:write contracts-data:read')`. Scopes authorize API operations across that account; they are not a per-contract grant and do not add a recipient or writer role. Store the returned token in your secret manager, retain `grantId` for revocation, and use `revokeAuthGrant(grantId)` when retiring access. Create the grant using a seed-backed admin client; do not give that seed to the external mediator.

Existing referrer grants containing **both** `contracts:write` and `contracts-data:read` continue to authorize sent-request listing (including pages) and request-status reads until those grants are rotated. Neither legacy scope alone permits polling. This exception applies only to these request reads: cancel and mark-seen require `contracts:write`, and reading consented outcomes still requires `contracts-data:read` plus current data access. New tokens should include `contracts:read`; existing grants are not modified automatically.

The snippet's default token includes `contracts-data:write` because the partner backend issues outcomes. The **Referral Integration** UI preset omits that scope: it is for referrers that send requests, poll status, and read permitted outcomes. An outcome issuer must explicitly add `contracts-data:write` and still hold the contract's writer role.

In **Admin Tools → API Tokens → Create** or **Developer Portal → API Tokens → Create**, choose **Referral Integration** for sending, polling, and reading permitted outcomes. Use **Custom scopes** (or **Custom** in Admin Tools) to enter a smaller space-separated set. **Contract Data (Read)** permits outcome reads only; it does not authorize request polling.

For runtime SDK calls, initialize a separate client with `initLearnCard({ apiKey: token, network: networkUrl })`. For HTTP calls, send `Authorization: Bearer <token>`. `brainApiUrl` below is the REST API base (for example `https://network.learncard.com/api` or `http://localhost:4000/api`); `networkUrl` is the SDK endpoint (for example `http://localhost:4000/trpc`).

### Send the attributed invitation

<!-- snippet: contract-requests/request-and-poll.mjs -->

```javascript
export const sendReferral = async (referrer, { contractUri, learnerProfileId, reference }) =>
    referrer.invoke.sendContractRequest({
        contractUri,
        targetProfileId: learnerProfileId,
        externalReferenceId: reference,
        message: 'Career support is available through this partner.',
    });

// Invite a person by email when you do not know their profile. The answer is always
// { requestId, status: 'pending' }, whether or not the email has an account.
export const sendReferralByEmail = async (referrer, { contractUri, email, reference }) =>
    referrer.invoke.sendContractRequest({
        contractUri,
        targetEmail: email,
        externalReferenceId: reference,
        message: 'Career support is available through this partner.',
    });

// Read one request by the ID that sendContractRequest returned. An email-addressed
// request shows target.email, and no profile or DID, until the person accepts.
export const trackReferral = async (referrer, { contractUri, requestId }) =>
    referrer.invoke.getContractRequest(contractUri, requestId);

export const cancelReferral = async (referrer, { contractUri, requestId }) =>
    referrer.invoke.cancelContractRequest(contractUri, { requestId });

// Reconcile current state when a webhook is delayed or unavailable.
// The caller sees only requests and data its role and current consent allow.
export const pollReferral = async (client, { contractUri, learnerDid }) => {
    const requests = [];
    let requestCursor;
    do {
        const page = await client.invoke.getPaginatedContractSentRequests(contractUri, {
            limit: 25,
            ...(requestCursor ? { cursor: requestCursor } : {}),
        });
        requests.push(...page.records);
        requestCursor = page.hasMore ? page.cursor : undefined;
    } while (requestCursor);
    const records = [];
    let cursor;
    let hasMore;
    do {
        // SDK name for the brain route getConsentedDataForDid.
        const page = await client.invoke.getConsentFlowDataForDid(learnerDid, {
            limit: 25,
            ...(cursor ? { cursor } : {}),
        });
        records.push(...page.records.filter(record => record.contractUri === contractUri));
        cursor = page.cursor;
        hasMore = page.hasMore;
    } while (hasMore);
    return { requests, records };
};
```

<!-- /snippet -->

Call `sendReferral(referrer, { contractUri, learnerProfileId, reference: 'referral-123' })`. The reference connects later permitted events to your external referral record. Sending the invitation grants no access to learner data.

The call returns `{ requestId, status }`. Store `requestId` with your referral record: `trackReferral(referrer, { contractUri, requestId })` reads the request and `cancelReferral(referrer, { contractUri, requestId })` cancels it. When you know only an email address, call `sendReferralByEmail(referrer, { contractUri, email, reference })`. The answer is always `pending`, whether or not that email has an account. If it has none, the person receives one invitation email and the request reaches them when they sign up and verify the address; an invitation that is still pending after 30 days expires. Until the person accepts, you see only the email in `target`, never their profile or DID. See [Invite by email](../../sdks/learncard-network/contract-requests-and-events.md#invite-by-email).

The owner manages recipients before the first consent. Additions freeze after that point; removals revoke future data discovery and require clients to review the new audience version. Sending a request does not authorize data access.

The owner and explicit writers can manage all referrals for the contract. A referrer that is only a data recipient can list and inspect only the requests it sent; the learner can inspect its own invitations. Other recipients cannot see those requests, including after acceptance. Request status returns `null` for both inaccessible and missing requests.

## Review and consent

The learner opens the invitation, reviews its purpose, requested permissions, and every receiving organization, then selects data through the consent flow. Accept & Connect opens review. Closing or dismissing leaves the request pending; Decline records a denial. Pending invitations remain accessible in Privacy & Data even after an alert is archived.

Compatible SDK clients fetch current details, display the audience, and pass `audienceVersion` to consent, update, and sync mutations. When accepting an invitation, include its `requestId` as `expectedRequestId` in the consent options. The server verifies that request is still pending when recording consent, so cancellation during review cannot accept the cancelled referral. New consent and re-consent reject expired contracts. Direct consent links omit this option and remain independent of invitation decisions. Owner-only legacy contracts continue to accept the existing version-free calls.

“Share all” applies to the selected **category**, including credentials from other sources. Separate audiences do not impose a credential-origin filter. For partner-specific outcome isolation, use distinct categories or individually selected credentials. The external client and learner must agree on categories and selection before rollout.

## Issue an outcome, then claim and synchronize

Register a signing authority using the LCA plugin before using the signing-authority API. Keep the authority's registered name at 15 characters or fewer. The caller must be the owner or an explicit writer and have `contracts-data:write` when using an auth grant. The current consent must permit the issued category.

<!-- snippet: contract-requests/write-outcome.mjs -->

```javascript
export const writeReferralOutcome = async ({
    brainApiUrl,
    writerApiToken,
    contractUri,
    learnerDid,
    boostUri,
    signingAuthority,
}) => {
    const response = await fetch(
        `${brainApiUrl}/consent-flow-contract/write/via-signing-authority`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${writerApiToken}`,
            },
            body: JSON.stringify({
                contractUri,
                did: learnerDid,
                boostUri,
                signingAuthority,
            }),
        }
    );
    if (!response.ok) throw new Error(`Outcome issuance failed (${response.status})`);
    return response.json();
};
```

<!-- /snippet -->

Call `writeReferralOutcome({ brainApiUrl, writerApiToken, contractUri, learnerDid, boostUri, signingAuthority })` with the runtime writer token. The returned URI identifies a pending credential.

Issuance sends a pending credential. When the active LearnCard app next synchronizes, it automatically stores and accepts an authorized direct write under the learner's existing write permissions; no separate Claim action is required. Suggestions, including deliveries explicitly sent with `mode: 'suggest'`, wait for the learner to accept them manually.

Acceptance does not itself share an outcome. For live, unexpired consent with category sharing and “share all” enabled, the app encrypts a sharing copy for the current audience and synchronizes its URI. When sharing only selected credentials, the learner must explicitly select the new outcome under valid consent. Expired or withdrawn consent does not permit sharing. One-time consent does not enable ongoing synchronization. Reporting therefore depends on client activity and permitted sharing, rather than being instantaneous after issuance; an unopened client or a read, store, acceptance, or synchronization failure can delay it.

The following custom-client example explicitly accepts and synchronizes one selected outcome. It is also useful for the local demo and lab, which do not run the app's automatic synchronization. A custom client must persist its personal index/cache consistently and respect its selected live-sync settings.

<!-- snippet: contract-requests/claim-and-sync.mjs -->

```javascript
import { randomUUID } from 'node:crypto';

// Call only after the learner approves sharing this Achievement with this audience.
export const claimAndShareOutcome = async (learner, { contractUri, termsUri, credentialUri }) => {
    const details = await learner.invoke.getContract(contractUri);
    await learner.invoke.acceptCredential(credentialUri);
    const credential = await learner.read.get(credentialUri);
    if (!credential) throw new Error('Outcome could not be loaded');
    const personalUri = await learner.store.LearnCloud.uploadEncrypted(credential);
    await learner.index.LearnCloud.add({
        id: randomUUID(),
        uri: personalUri,
        category: 'Achievement',
    });
    const sharedUri = await learner.store.LearnCloud.uploadEncrypted(credential, {
        recipients: [details.owner.did, ...(details.recipients ?? []).map(profile => profile.did)],
    });
    await learner.invoke.syncCredentialsToContract(
        termsUri,
        { Achievement: [sharedUri] },
        details.audienceVersion
    );
    return sharedUri;
};
```

<!-- /snippet -->

Call `claimAndShareOutcome(learner, { contractUri, termsUri, credentialUri })` only after the learner approves sharing that outcome with the latest audience. For a suggestion, wait for manual acceptance before sharing. This explicit one-credential example does not replace the app's automatic direct-write acceptance or its checks of consent, audience, and chosen live-sync settings.

The app retains shared URIs using the entire audience as the cache key. When membership changes, it creates a new audience-specific copy rather than reusing a removed recipient's ciphertext.

## Consume correlated events

Verify the webhook's bearer JWT against the sending brain service's DID document. Persist events before acknowledging `true` (or `{ "success": true }`) and deduplicate by `data.metadata.deliveryKey`. Deliveries are at least once. Use `eventId`, `contractUri`, and `requestId` to correlate events. The owner, original referrer, and explicit writers with data access can also use `externalReferenceId` to reconcile with the external referral record. Never use display text as a correlation key.

Declines and cancellations notify only the owner and original referrer, excluding whoever performed the action. Owners and current recipients receive consent and permitted sync events, but other recipients do not receive the private referral reference or invitation message. This filtering covers both event metadata and the transaction's referral fields. A requester outside the audience receives only the minimal decision metadata. The learner's own history and export retain the full referral details.

The scheduled/Docker recovery worker retries pending intents; delivery authorization rechecks current audience membership and consent permissions. It also suppresses unrelated recipients' old queued decline/cancellation notifications and removes private referral details from queued consent-data events before delivery.

Withdrawal, expiry, or recipient removal stops future authorized discovery/sharing. Copies already delivered cannot be recalled. One-time consent keeps its permitted snapshot until withdrawal/expiry and does not authorize ongoing sync.

See [the referral lifecycle concept page](../../core-concepts/consent-and-permissions/brokered-referral-lifecycle.md) for the complete referral → consent → auto-boost → partner write → acceptance → sync → webhook sequence.

## Refer someone again

Send a new request after the earlier one was declined, cancelled, or the accepted consent ended. LearnCard issues a new request ID. By default, a person can receive three new requests for the same contract in 30 days.

If you own the contract or are the current referrer, send a different `externalReferenceId` to the profile to update an existing live connection. An authorized sender can also attach its first referral. A profile send returns `accepted` when the reference attaches. For an email send, wait for the learner to accept the invitation before reconciling the update. In both cases, use `referral_attached` from the [integration change feed](../../sdks/learncard-network/integration-webhooks.md) to update your records.

## Poll when webhooks are unavailable

Call `pollReferral(referrer, { contractUri, learnerDid })` from the module above on a bounded schedule suited to your integration. The example follows `getPaginatedContractSentRequests` pages of 25 visible invitations. Each page returns `{ records, hasMore, cursor? }`; pass the cursor back only when `hasMore` is true. The maximum page size is 200, and limits must be positive integers. Email-addressed rows have `target.email` and no `profile` until accepted.

For large integrations, process each page before fetching the next. `getContractSentRequests` keeps its array return type and the updated SDK follows pages without truncation, but that convenience method and this example accumulate the full list in client memory. The legacy REST array endpoint remains available and unbounded, so large calls can still exceed the approximately 29-second timeout. Use `GET /consent-flow-contracts/sent-requests/page` for bounded HTTP requests. See [pagination and compatibility](../../sdks/learncard-network/contract-requests-and-events.md#polling-fallback) for ordering, cursor rules and server compatibility.

The brain route `getConsentedDataForDid` is named `getConsentFlowDataForDid` in the SDK; it returns paginated current data across permitted contracts, so the example reads every page and filters by `contractUri`. These reads retain their default of 25 and now reject limits above 200 rather than silently truncating outcomes.

For HTTP-only clients, use `GET /consent-flow-contracts/sent-requests/page` with a bearer token containing `contracts:read` or both legacy scopes `contracts:write contracts-data:read`. The caller must still have contract access, and each page includes only requests visible to that caller. Start without a cursor, process `records`, and follow the returned opaque cursor while `hasMore` is true:

<!-- snippet: contract-requests/http-request-pages.mjs -->

```javascript
// brainApiUrl is the REST base, such as http://localhost:4000/api.
export async function* getReferralRequestPages({ brainApiUrl, token, contractUri }) {
    let cursor;
    do {
        const url = new URL(`${brainApiUrl}/consent-flow-contracts/sent-requests/page`);
        url.searchParams.set('contractUri', contractUri);
        url.searchParams.set('limit', '25');
        if (cursor) url.searchParams.set('cursor', cursor);

        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`Request listing failed: HTTP ${response.status}`);
        const page = await response.json(); // { records, hasMore, cursor? }
        yield page.records;
        if (!page.hasMore) return;
        if (!page.cursor) throw new Error('Missing request-list continuation cursor');
        cursor = page.cursor;
    } while (cursor);
}

// Process each batch before requesting the next page.
export const pollReferralRequests = async (options, processRecords) => {
    for await (const records of getReferralRequestPages(options)) {
        await processRecords(records);
    }
};
```

<!-- /snippet -->

Call `pollReferralRequests({ brainApiUrl, token, contractUri }, processRecords)` with your batch processor. `URL.searchParams` encodes the contract URI and cursor once. The paths are relative to `brainApiUrl`, the REST API base described above. Existing integrations can continue using `GET /consent-flow-contracts/sent-requests?contractUri=<encoded-uri>` for the legacy full array, with the same listing authorization.

Pages reflect current state on each request; they do not provide a snapshot across concurrent changes. An invitation attaching to a profile can appear again after the cursor. HTTP/page consumers can reconcile nonempty `requestId` values; legacy rows without an ID must be retained separately. The SDK's automatic array traversal keeps the first occurrence of each nonempty request ID and retains all rows without an ID. This prevents repeats for identified requests, but does not recover rows that move behind the cursor or guarantee their latest status. Reconcile again on a later polling cycle.

Read current consented outcomes with `POST /consent-flow-contract/data-for-did`, passing `{ "did": "<learner-did>", "limit": 25 }` and a bearer token with `contracts-data:read` plus current data access. Follow `hasMore`/`cursor` for that response too. Request status alone is not proof of current consent: an accepted referral remains accepted after withdrawal, while current data reads return no permitted record. Polling cannot recover a missed event history or trigger credential acceptance and client synchronization.

## Enable and verify the app experience

Both `features.contractRequests` in tenant configuration and the boolean LaunchDarkly `enableContractRequests` flag must be `true`. Missing/off flags fail closed. The tenant setting defaults to `false`; VetPass enables it in its base configuration, while LaunchDarkly controls which users see invitations. Enabling the tenant setting alone does not enable invitations for all VetPass users. `branding.contractRequestLabel` optionally sets the invitation eyebrow. These controls affect presentation, not backend authorization.

Release the consent audience foundation, request/event API, and compatible clients in stack order before enabling a production tenant. Review audience disclosure, guardian behavior, all supported locales, mobile insets, and legacy AI requests. Account provisioning, the Military Service Badge template/authority, external CRM identity mapping, and outcome category conventions require integrator setup.

Developers can run `bun --conditions=development scripts/lc-2226/referral-lab.ts` from a repository checkout against loopback brain/cloud/LCA services (defaults 4000/4100/5200). It creates synthetic profiles, two audiences, autoboosts and outcomes, then verifies encrypted sync, isolation, lifecycle boundaries, and signed correlated webhooks. It leaves synthetic history for inspection. The same executable is exercised by `tests/e2e/tests/contract-referral.spec.ts`. That spec advertises `host.docker.internal` to the containerized brain and binds its synthetic webhook receiver on all host interfaces. For a manual Docker run, set `LC2226_WEBHOOK_HOST=host.docker.internal`; host-only services use the default `127.0.0.1`. Service URLs remain HTTP loopback addresses. Leave `NOTIFICATIONS_SERVICE_WEBHOOK_URL` unset in this disposable stack so a local service-wide override does not redirect the lab profiles' webhooks.

For browser coverage of the actual app screens with synthetic API responses, run from `apps/learn-card-app`:

```bash
bun run test-mock -- contract-request.mocked.spec.ts --retries=0
```

This checks invitation gates, permission details, decline, dismissed invitation recovery, and audience disclosure before consent and while editing existing access. Contracts without extra recipients keep their existing layout. These browser tests use mocked network responses; the separate referral lab verifies the real APIs, encryption and webhooks.

To retain videos of successful browser tests:

```bash
PW_RECORD_VIDEO=true bun run test-mock -- contract-request.mocked.spec.ts --retries=0 --workers=1
```

Videos are saved under the app's ignored `test-results/` directory. The recording option does not change ordinary test runs.

See [Contract Requests and Events](../../sdks/learncard-network/contract-requests-and-events.md) for status transitions, API methods, retry semantics, and scope requirements.

### Request profile fields at consent

Tenant configuration defines the field labels, types (`text`, `select`, or ISO `date`), and preset select values in `verifiableDataSchemas`. Add `{ "type": "custom" }` among the select values to offer a self-described answer in that position. A tenant can set `verifiableDataConsentNotice` to display a notice once above the requested field form. A field may declare `maxAgeDays` to require a fresh answer. VetPass production, staging, and local configurations include the `military-profile` fields: branch of service, disability status, gender, and date of birth. Each answer belongs to the learner: its encrypted credential uses the learner’s DID as issuer and subject. A contract can request any subset. Confirm accepted values, required fields and Salesforce mappings with each partner before provisioning its production contract.

Use `requestProfileFields` from `@learncard/types` to build a contract's read categories. The following requests just the branch field. Omitting the field list expands the schema to its current field keys when creating the contract.

```typescript
import { requestProfileFields } from '@learncard/types';

const categories = requestProfileFields(
    'vetpass',
    'military-profile',
    tenantConfig.verifiableDataSchemas,
    ['branch'],
    true // required for this contract
);
const contract = { read: { credentials: { categories } } };
```

For REST clients the equivalent category is `"VerifiableData:vetpass:military-profile:branch": { "required": true }` under `contract.read.credentials.categories`. Each field has its own category so existing ConsentFlow audience, sync and versioning rules apply independently. A request for branch does not include other profile fields.

At consent the learner reviews the audience, chooses whether to allow a field once or keep it updated, and can decline optional fields. Each answer is saved as an encrypted self-issued credential with the field category in `credentialSubject.dataKey` and a single field in `credentialSubject.dataPayload`. A stale or invalid stored answer requires a new value. An unknown required field prevents confirmation.
