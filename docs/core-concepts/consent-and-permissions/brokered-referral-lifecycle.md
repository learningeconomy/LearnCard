---
description: How referrals, consent, credential issuance and partner updates fit together.
---

# The brokered referral lifecycle

A referral introduces a learner to a partner. It does not share their information. The learner reviews the contract's purpose, permissions and receiving organizations before deciding whether to connect. For example, Hire Heroes USA can refer a veteran to Hiring Our Heroes; the veteran decides which information both organizations may receive.

The partner owns the contract and includes the referrer in `recipients` when it should receive approved outcomes. The owner and current recipients can read permitted data. Only the owner and explicit writers can issue outcomes, and only within the learner's write permissions. A recipient is not automatically a writer. Salesforce's Data Mediator is an external client of these APIs and webhooks, outside the scope of LC-2226.

## From referral to a shared outcome

```mermaid
sequenceDiagram
    participant R as Referrer (Hire Heroes USA)
    participant N as LearnCard Network
    participant U as Learner + LearnCard client
    participant S as Registered signing authority
    participant P as Partner (Hiring Our Heroes)
    R->>N: sendContractRequest(contractUri, learner profile or email, reference)
    N-->>R: requestId, status pending
    N-->>U: Referral invitation (signed webhook)
    U->>N: Read current contract, audience and request
    U->>U: Review permissions and complete guardian approval if required
    U->>N: Consent with audienceVersion + expectedRequestId
    N->>N: Save consent + accepted request + event intent atomically
    opt Auto-boost configured
        N->>S: Sign configured auto-boost for learner
        S-->>N: Signed credential
        N-->>U: Authorized auto-boost available for app synchronization
    end
    N-->>P: Consent webhook
    N-->>R: Consent webhook (approved audience)
    P->>N: Write permitted outcome via signing authority
    N->>S: Sign partner outcome
    S-->>N: Signed credential
    N-->>U: Outcome pending acceptance
    alt Authorized direct write
        U->>U: Active app stores personal copy
        U->>N: App automatically accepts credential
    else Suggestion
        U->>U: Learner chooses to accept and save credential
        U->>N: Accept credential
    end
    opt Current consent permits sharing this outcome
        U->>U: Encrypt sharing copy for current audience
        U->>N: Sync permitted URI + current audienceVersion
        N->>N: Save sync + durable event intent
        N-->>P: Signed credentials_synced webhook
        N-->>R: Signed credentials_synced webhook
    end
    R->>N: Read current consented data (polling fallback)
    N-->>R: Only currently permitted records
```

The diagram shows the logical order; webhook transport is asynchronous and at least once. Consent and event intents are committed together, while signing, delivery and client synchronization are separate operations. An auto-boost is a configured credential issued on consent, such as a connection badge. A partner write is a later outcome, such as enrollment. The active app automatically stores and accepts authorized direct writes under the learner's existing write permissions. Suggestions wait for manual acceptance. Neither issuance nor acceptance alone makes a credential available in the audience's encrypted data view.

## What consent controls

An invitation can remain pending, be accepted through consent, or be denied or cancelled. An invitation sent to an email address that is still pending after 30 days expires, whether or not it reached an account. Dismissing an alert leaves it pending. Referral acceptance is bound to the reviewed request ID; the server rejects a cancelled, replaced or otherwise terminal invitation. Direct legacy consent links remain available independently of invitation decisions.

A new request can replace the current one after denial, cancellation, or the end of its accepted consent. Earlier consent transactions and integration events keep their referral details. A live connection can also receive a new reference. A profile-addressed update applies immediately when the sender is eligible. An email-addressed update requires the learner to accept the specific invitation. Both update referral attribution while preserving the consent and its permissions.

Consent defines permitted fields, categories and receiving organizations. Recipient additions freeze after the first consent; removals revoke future API discovery and invalidate stale audience acknowledgements. Withdrawal and expiry stop future authorized reads and synchronization. Copies already delivered cannot be recalled. A one-time consent keeps its permitted snapshot until withdrawal or expiry and does not authorize live updates.

Sharing all credentials in a category includes credentials from different sources. Use separate categories or individually selected credentials when partner outcome streams must stay separate. Recipients can inspect only referrals they sent; the owner and explicit writers can manage all referrals. Other audience members receive approved data without another referrer's private message or external reference.

## Referring someone by email

A referrer often knows a person's email address and nothing else. It can address the invitation to that email. The network answers the same way every time, with a request ID and the status `pending`, so the referrer cannot learn whether the email belongs to an account or what that person has already agreed to.

If no account has verified the email, the person receives one invitation email. The invitation waits until a profile verifies that address, at sign-up or later, and then appears to the person as an ordinary pending referral. Until the person accepts, the referrer sees only the email it typed in: no profile, no DID and no read state. Acceptance through consent is the moment the person's identity reaches the referrer, together with the referrer's own reference. See [Invite by email](../../sdks/learncard-network/contract-requests-and-events.md#invite-by-email) for the API.

## Live sharing depends on the learner's client

The server does not continuously scan the learner's personal account. The active LearnCard app automatically accepts authorized direct writes when it next synchronizes; suggestions require manual acceptance. A compatible active client must then encrypt and synchronize the outcome under the selected sharing permissions.

Automatic sharing requires live, unexpired consent with category sharing and “share all” enabled. When sharing only selected credentials, the learner must explicitly select the new outcome under valid consent. Expired or withdrawn consent does not permit sharing. One-time consent does not authorize ongoing synchronization. An unopened client, disabled sharing, a suggestion awaiting acceptance, or a failed read, store, acceptance, or synchronization delays reporting. Webhooks and polling report only the state already saved on the network; polling does not trigger acceptance or sync.

Consumers verify signed webhook authentication, store events durably before acknowledging them, and deduplicate by `data.metadata.deliveryKey`. If delivery is unavailable or exhausts its bounded retries, poll request status and current permitted data to reconcile. A webhook is a change signal; current data APIs remain the authority for access.

Follow the [integrator how-to](../../how-to-guides/consent-flow/brokered-referrals.md) for signing authority setup, scoped tokens, requests and outcomes. See [Contract Requests and Events](../../sdks/learncard-network/contract-requests-and-events.md) for payload fields, privacy rules and delivery limits.
