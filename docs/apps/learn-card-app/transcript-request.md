# Transcript Request Flow

The LearnCard App allows eligible students to request their transcript directly from their school records system. This feature provides a seamless way to receive and store academic records in the wallet.

## How It Works

When a student requests their transcript, the app communicates with the school records system. Once the transcript is ready, it is delivered directly to the student's wallet and automatically accepted.

```mermaid
sequenceDiagram
    participant Student
    participant App as LearnCard App
    participant Network as LearnCard Network
    participant Issuer as School Records System

    Student->>App: Taps "Get My Transcript"
    App->>Network: Requests transcript (with consent)
    Network->>Issuer: Forwards request with signed assertion
    Issuer-->>Network: Acknowledges request
    Network-->>App: Status: "requested"

    Note over App: App polls for incoming credentials

    Issuer->>Network: Issues transcript credential
    Network->>App: Delivers credential

    App->>App: Verifies sender, type, and subject
    App->>App: Auto-accepts matching transcript
    App->>Network: Marks request as received

    App-->>Student: Displays transcript summary
```

## Eligibility

The transcript request feature is available to students who:

1. Are signed in through a supported school single sign-on (SSO) provider.
2. Have a valid state student ID associated with their account.
3. Belong to a school district that has enabled transcript issuance.

## User Experience

1. **Opt-In**: Eligible students see a "Get your transcript" card in their wallet or during onboarding. If LearnCard knows whether the school sends official or unofficial records, the card says so ("Get your unofficial transcript"); otherwise it uses neutral wording.
2. **Requesting**: After consenting, what the student sees depends on how long the school says delivery takes (see [Delivery estimate](#delivery-estimate)):
    - **No estimate, or 30 seconds or less**: live steps ("Request sent", "Your school is preparing your transcript", "Adding it to your account").
    - **Up to 5 minutes**: a progress bar with the time left ("About 2 minutes left"). Past the estimate it keeps moving slowly and reads "Almost there" until the transcript arrives.
    - **Longer**: "Transcript requested" with when to expect it ("Your school expects to send it tomorrow") and a **Continue** button. The School Connect card shows the same estimate.

    In every case the student can move on, and the transcript is added whenever it arrives. The app checks for the incoming transcript every 5 seconds at first, backing off to once a minute, and stops after 30 minutes in an app session. Returning to the app or receiving a credential notification triggers another check.

3. **Arrival**: When the transcript arrives, it is automatically verified and added to the wallet. The card updates to show a summary of the transcript (e.g., school name, graduation year, GPA) and a button to view the full details.
4. **Notifications**: If the student leaves the app before the transcript arrives, they will receive a push notification. Tapping the notification adds the transcript to their Passport, confirms it with a short message, and opens the transcript card. If the record is from the school for this request but cannot be confirmed (for example, it is for another student or its signature fails), the card explains that instead of showing the claim screen. The app waits up to 5 seconds for the request status; if it cannot confirm the match in time, or the credential is not for this request, it shows the normal claim screen instead.
5. **Still waiting**: If the request is more than 24 hours old (or 24 hours past the school's estimate, if that is later), or the app has stopped checking and the estimate has passed, the card says the transcript may already be in their notifications and offers **Check Again** and **Open Notifications**. **Check Now** and **Check Again** show that they are checking, then say "Not here yet" if nothing has arrived. Once a full day has passed with nothing, the card also offers **Request Again**, which asks for the student's consent and sends a new request in place of the old one.

## Partner Issuer Contract (draft)

{% hint style="warning" %}
The partner contract is not signed yet. This section describes what LearnCard sends today. Field names are provider neutral so they do not change if another school sign-in provider is added.
{% endhint %}

### Request

LearnCard Network sends `POST <issuer endpoint>` with `Authorization: Bearer <assertion>` and this JSON body:

```json
{
    "assertion": "<signed JWT>",
    "request_id": "6f1c2a5e-0c4f-4b8e-9d2a-3e7b1f0a9c11"
}
```

The assertion is a 5-minute EdDSA JWT. Verify it against the `did:web` document of the `iss` (the `kid` is `<iss>#owner`). `iss` is always the configured LearnCard Network domain, for example `did:web:api.learncard.app`, never the hostname a request happened to use.

| Claim              | Meaning                                                          |
| ------------------ | ---------------------------------------------------------------- |
| `iss`              | LearnCard Network's `did:web`                                    |
| `aud`              | The audience configured for your issuer                          |
| `sub`              | The student's DID. Issue the transcript to this DID              |
| `jti`              | Unique request ID. Reject replays                                |
| `request_id`       | Same value as `jti`, and the `request_id` in the body            |
| `iat`, `exp`       | Issue and expiry time (unix seconds)                             |
| `state`            | State code of the student's district, for example `CA`           |
| `state_student_id` | The student's state-issued ID                                    |
| `idp`              | The school sign-in provider, for example `classlink`             |
| `idp_tenant`       | The provider's district (tenant) ID                              |
| `auth_time`        | When the student last signed in with the provider (unix seconds) |
| `consent_at`       | When the student agreed to the request (unix seconds)            |

Respond with HTTP `200` or `202` and `{ "status": "accepted" }`, or HTTP `200` and `{ "status": "none_yet" }` when there is no transcript yet. Any other response is treated as a failure.

#### Delivery estimate

An accepted response can say when you expect to deliver the transcript. This is optional but recommended: it lets the app set the right expectation instead of showing a spinner.

```json
{ "status": "accepted", "expectedInSeconds": 120 }
```

| Field               | Description                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expectedInSeconds` | Seconds until you expect to deliver, counted from when LearnCard sent the request (not from your response). Preferred, because it ignores clock skew. |
| `expectedBy`        | ISO 8601 time with an offset, for example `2026-11-12T09:00:00-05:00`.                                                                                |

If both are valid, `expectedInSeconds` wins; a malformed field is ignored without discarding the other. An estimate that is malformed, already past, or more than 30 days away is ignored; the request still succeeds. Deliver as soon as you can: arriving early is always fine.

Respond within 15 seconds. Return `202` as soon as the request is queued and do the work afterwards. If LearnCard gets no response in time (or the connection drops after the request was sent), it cannot tell whether you accepted the request, so it keeps the request pending and keeps waiting for a transcript that echoes that `request_id`. Treat `request_id` as idempotent: process each one at most once.

#### Retries

If LearnCard cannot connect to your endpoint, or you answer `429`, `502`, `503` or `504`, LearnCard keeps the request pending and sends it again later, up to 6 attempts in all over roughly 20 minutes (30 seconds, then doubling, up to 8 minutes apart). A `Retry-After` header (seconds or an HTTP date) is honored between 30 seconds and 15 minutes. Each retry carries the **same `request_id` and `jti`** in a freshly signed assertion (new `iat` and `exp`), because the original assertion expires after 5 minutes. Answer a retry exactly as you would the first attempt. If you already have that `request_id` (an earlier attempt reached you after all), answer `202` `accepted` again or `409`; LearnCard treats `409` on a retry as "already received" and keeps waiting for the transcript. Any other answer (including `500`) ends the request as failed.

The student sees "We're getting your transcript from your school" while retries are pending, never an error. Only requests you answered (`accepted`, `none_yet`, or no answer after sending) count toward the student's limit of 5 requests per hour; attempts that never reached you do not. A separate, higher limit caps raw attempts.

### Delivery

Send the transcript credential to the student's DID (`sub`) through the LearnCard Network send API, from the LearnCard Network profile LearnCard has configured for your district (its profile ID). Sign it with the issuer DID LearnCard has configured for your district.

The credential **should** echo the request ID so the app can tie it to the exact request. Add one entry to the top-level `evidence` array whose `id` is `urn:uuid:<request_id>`:

```json
{
    "evidence": [
        {
            "id": "urn:uuid:6f1c2a5e-0c4f-4b8e-9d2a-3e7b1f0a9c11",
            "type": ["Evidence"]
        }
    ]
}
```

The app auto-accepts a transcript only when all of these hold:

- It was sent by the configured LearnCard Network profile. The network authenticates the sender, and the app checks the sending profile's ID. It does not check the profile's DID, because the network reports every profile's DID as its own `did:web:<network>:users:<profileId>`.
- The credential's own `issuer` is the configured issuer DID (for example your own `did:web:records.example.org`). This DID does not need to be the sending profile's DID.
- It is a `ClrCredential`, is signed, and is for the student's current DID.
- Its verification shows no definitive problem: a bad signature, a revoked or suspended status, or an expired credential. A problem that may be temporary (your `did:web` host or status list briefly unreachable, a JSON-LD context that would not load) is checked again; if the transcript passes every other rule here, the app adds it after about 30 seconds of inconclusive checks, and the transcript view shows each record's verification status.
- The LearnCard Network delivered it after the request. The app uses the time the network recorded the send (allowing 5 minutes of server clock difference), not the credential's own dates. `validFrom` and `proof.created` can be any time in the past, so you can re-send a CLR you signed earlier if its data has not changed, as long as its `credentialSubject.id` is the DID in this request's `sub`. A `validFrom` in the future does not stop the match: the app still accepts the transcript. We recommend setting `validFrom` no later than when you sign the CLR, though, because other verifiers treat a credential as not yet valid until that time.
- If the credential echoes a request ID (the `urn:uuid:` evidence entry above, or `requestId` / `request_id` on `credentialSubject` or an evidence entry), it equals the student's current request. Do not add unrelated top-level evidence entries with a `urn:uuid:` ID: the app treats them as a mismatch.

If something that passes the sender, issuer, type, delivery-time and request-ID rules fails definitively (the wrong student, no or a bad signature, revoked, suspended or expired), the app never adds it. It tells the student "We received a record from your school but couldn't confirm it. Contact your school or try again." and offers **Request Again**, which sends a new request in place of that one.

Any other transcript that does not match stays in the student's notifications for a manual accept. If the student accepts the requested transcript by hand, the app still recognises it (using the same rules) among the credentials already accepted from your profile and marks the request received.

`id` is a core Verifiable Credentials term. `Evidence` is defined by the Open Badges 3.0 and CLR 2.0 contexts that transcript credentials normally use; if you sign with a different context, check that it defines `Evidence` before signing. The app still accepts a transcript without it when the other rules hold. A CLR you re-send without re-signing cannot gain the evidence entry (it is part of the signed data), and that is fine.

### Delivery checks

When you send a plaintext CLR (`ClrCredential`) or Open Badge (`AchievementCredential` or `OpenBadgeCredential`) through the LearnCard Network send API, the network runs a quick structural check on it after the send has succeeded. The check never blocks, delays or changes your send, and the send API's response does not change. It does not verify signatures or fetch anything. Encrypted (JWE) sends are skipped because their content cannot be read.

The check can report these codes. If the check reaches either inspection limit (four levels deep or 500 nested records) and has to skip a record, it reports `incomplete`, not `clean`. Codes and counts cover only the outer credential and nested records that were inspected.

| Code                       | What it means                                                                                                                                              | What to do                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `valid_from_in_future`     | A `validFrom` (or `issuanceDate`) is more than 5 minutes in the future, on the outer credential or a nested one. Many verifiers treat it as not yet valid. | Set `validFrom` no later than when you sign. Put term or course dates in the achievement data instead.       |
| `valid_until_past`         | A `validUntil` (or `expirationDate`) has already passed. Verifiers treat the credential as expired.                                                        | Check how you compute end dates, or leave `validUntil` out.                                                  |
| `subject_id_missing`       | The outer `credentialSubject` has no `id`.                                                                                                                 | Issue the credential to the student's DID (the `sub` of the request).                                        |
| `subject_id_not_recipient` | The outer `credentialSubject.id` is not the DID of the profile you sent it to.                                                                             | Use the DID from the request's `sub`, and send to that student.                                              |
| `proof_missing`            | The outer credential is not signed.                                                                                                                        | Sign the credential with your configured issuer DID before sending.                                          |
| `issuer_missing`           | The credential has no `issuer`, or its `issuer` object has no `id`.                                                                                        | Set `issuer` (or `issuer.id`) to your issuer DID.                                                            |
| `context_unrecognized`     | An `@context` entry is not one LearnCard bundles, so verifying it needs a network fetch that strict verifiers refuse.                                      | Use the published contexts, for example `https://purl.imsglobal.org/spec/clr/v2p0/context.json` for CLR 2.0. |
| `nested_proof_missing`     | A credential nested in the CLR (`credentialSubject.verifiableCredential`) is not signed.                                                                   | Sign each nested credential, or leave unsigned records out of `verifiableCredential`.                        |
| `type_missing_clr_or_ob`   | The credential uses CLR or Open Badges contexts but its `type` has none of `ClrCredential`, `AchievementCredential` or `OpenBadgeCredential`.              | Add the matching type.                                                                                       |

LearnCard monitors these codes per sending organization, never per student, and may reach out if your credentials start reporting them. A code does not by itself mean a student could not receive your credential: the app's own matching rules above decide that.
