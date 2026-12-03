# LearnCard Network Brain Service

## Build & Development Commands

- Build: `bun run build` or `bun run build:docker`
- Dev: `bun run dev` - Watches files and rebuilds
- Start offline: `bun run start` (port 3000) or `bun run start-p-4000`.
  Run `bun run serverless login` or set `SERVERLESS_ACCESS_KEY` first.
  `bun run dev` does not require Serverless authentication.
- Deploy: `bun run serverless-deploy`

### Skill Framework Seeding

- Auto-bootstrap seeds default public skill frameworks in non-production when the database has no `SkillFramework` nodes.
- Disable auto-bootstrap with `SKIP_SKILL_FRAMEWORK_SEED=true`.
- Re-seed manually with `bun run skill-frameworks seed [local|staging]` from `services/learn-card-network/brain-service`.
- Grant framework admin access to an existing profile with `bun run skill-frameworks add-admin [local|staging]` and enter the profile id when prompted.
- If no stage is provided, the CLI defaults to `local` and prints a note.
- Use `SKILL_FRAMEWORK_SEED_OWNER_PROFILE_ID` to override the default `network-seed` owner profile when needed.
- The seed command is idempotent and will not duplicate framework or skill nodes.

## Test Commands

- Run all tests: `bun run test`
- Run all tests once (non-watch): `bun run test -- run` (equivalent to `vitest run`)
- Watch mode: `bun run test:watch`
- Run single test: `bun run test test/consentflow.spec.ts`
- Run single test once (non-watch): `bun run test -- run test/consentflow.spec.ts`
- Run specific test: `bun run test -t "should allow setting and retrieving the image field for a contract"`

## Code Style Guidelines

- **TypeScript**: Strict typing with interfaces/types defined in `src/types/`
- **Imports**: Use path aliases (`@helpers/*`, `@models`, `@routes`, etc.)
- **Error Handling**: Use trpc error codes (`UNAUTHORIZED`, `BAD_REQUEST`, etc.)
- **Naming**:
    - PascalCase for classes, types, interfaces
    - camelCase for variables, functions, methods
- **Models Structure**: Database models in `src/models/` with relationships defined
- **Access Layer**: Database operations go in `src/accesslayer/` folders
- **Routes**: API endpoints defined in `src/routes/` using tRPC
- **Variable Exports**: Avoid one-line default exports; use named exports
- **Return Types**: Always specify explicit return types for functions

## ConsentFlow Architecture

ConsentFlow is a consent management system where:

- **Profiles** can create and consent to **Contracts**
- **Contracts** define data access requirements (read/write permissions)
- **Terms** record a profile's consent to a contract
- **Transactions** record actions taken against Terms (consent, withdraw, update, sync)
- **Credentials** can be issued through contract consent or synced by users from their existing credentials

### Relationship Flow

1. Profile → Contract: Profiles create contracts defining data requirements
2. Profile → Terms → Contract: Profiles consent to contracts via Terms
3. Transaction → Terms: Transactions record actions against Terms
4. Credential → Transaction → Terms: Credentials issued via contract are linked to a transaction
5. Contract → Boost: Contracts can define AutoBoosts that are automatically issued when a user consents
6. Sync → Terms: Users can sync existing credentials to specific categories in their terms

### Transaction Types

- **Consent Transaction**: Created when a user initially consents to a contract
- **Update Transaction**: Created when a user updates their terms
- **Withdraw Transaction**: Created when a user withdraws consent
- **Sync Transaction**: Created when a user syncs credentials to specific categories
- **Write Transaction**: Created when credentials are issued through a contract (usually via auto-boosts)

### Neo4j & Neogma Integration

- Neo4j is used as the graph database for storing entities and relationships
- Neogma serves as an ORM providing model definitions with schemas
- Models define node labels, properties, relationships, and primary keys
- Relationships are defined with direction, name, and target model
- QueryBuilder is used for complex queries with relationship traversal

### Handling Nested Objects

- Neo4j can't store deeply nested objects directly
- The system uses:
    - `flattenObject()`: Converts nested structures to dot-notation keys
    - `inflateObject()`: Restores flattened objects to nested structure
- Example conversion:
    ```json
    // Original
    { "contract": { "read": { "personal": { "name": true } } } }
    // Flattened
    { "contract.read.personal.name": true }
    ```
- This pattern is essential for storing complex objects in Neo4j

### Common Data Flow Patterns

- **Data Queries**: Use `convertDataQueryToNeo4jQuery()` for Neo4j compatibility
- **Category Filtering**: Use `shouldIncludeCategory()` to filter credentials by category
- **Relationship Creation**: Follow the pattern shown in the relationship creation functions
- **Transaction Recording**: Create transactions for all important actions

### Signing Authorities

- Signing Authorities are external services that sign credentials on behalf of profiles
- Each profile can register multiple signing authorities via `usesSigningAuthority` relationships
- Signing authorities are stored in the SigningAuthority model with an endpoint URL
- The relationship between Profile and SigningAuthority contains:
    - `name`: A name identifier for the signing authority (e.g., "default")
    - `did`: The DID that the signing authority will use to sign credentials
- When issuing credentials through a signing authority:
    1. The system makes a request to the signing authority's endpoint
    2. It passes the unsigned credential, owner DID, and signing authority details
    3. The signing authority signs the credential and returns it
    4. The `issueCredentialWithSigningAuthority()` helper handles this flow
- A common pattern is to get a signing authority with `getSigningAuthorityForUserByName(profile, endpoint, name)`
- Known-recipient sends use the helper's `encrypt = true` default. Preserve its
  `IssuedCredential` wrapper through storage so public status-list coordinates remain
  available without decrypting the credential. Inbox finalization returns encrypted
  deliveries; the network SDK decrypts them locally before returning VCs to the app.
- Ordinary accepted inbox finalization signs and allocates status-list indices before
  opening its bounded Neo4j transaction (30 seconds). Retries or a lost claim race may
  leave indices unused; this is intentional to avoid signing while holding graph locks.
  The transaction atomically commits escrow removal, encrypted recovery, credential/
  boost/sent/received indexes, shared claim hooks, default claimed roles, and claim audit.
  Notifications remain outside it; invalidate permission-related caches only after commit.
  Failed graph writes leave the pending record retryable and concurrent claims cannot
  duplicate acceptance.
- CI runs `bunx nx run network-brain-service:test:inbox:e2e`, which includes
  `test/credential-storage.neo4j.spec.ts` and `test/inbox.spec.ts`. Keep the storage
  trust-boundary guard and finalization rollback/concurrency coverage in this CI-run
  configuration, not only the locally invoked integration suite.
- Unsigned inbox subjects are bound to the verified recipient before signing; supplied
  subject IDs are replaced. Pre-signed subjects are not rewritten.
- Ordinary unsigned finalization intentionally adds the issuer's profile DID as a reader
  alongside the managed/app owner DID. This preserves the issuer's `did:key` access when
  the signing authority uses an app `did:web` owner; it does not add the brain signer.
- Three interoperable delivery paths intentionally request plaintext (`LC-2201`):
    - `routes/workflows.ts`: boost claim-link exchanges return a VC inside a presentation
      to wallets that may not support LearnCard JWE decryption.
    - `routes/workflows.ts`: inbox claim-link exchanges have the same interoperability requirement.
    - `routes/boosts.ts`: federated `/send` forwards to another network's inbox endpoint,
      whose accepted encryption format is outside this server's control.
- Managed refresh issuance is a separate existing boundary: refresh sends, inbox refresh
  finalization, and refresh publication inspect the signed VC before encrypting it for
  storage. LC-2201 does not change those refresh flows.
  Its separate inbox finalization path does not use the ordinary-claim index transaction;
  do not assume every refresh inbox finalization creates these network relationships.
  Refresh inbox creation always persists `refreshId` alongside its `pending_holder`
  aggregate; finalization dispatches those records to `finalizeInboxRefresh`, whose
  accepted binding transitions the aggregate directly to `active`. Ordinary records
  without `refreshId` do not own an `awaiting_claim` aggregate through this flow.
  Normal `acceptCredential` also attempts activation after its already-received guard,
  and the holder refresh endpoint can lazily reconcile acceptance.

### AutoBoosts

- AutoBoosts are credentials automatically issued when a user consents to a contract
- An existing Boost is attached to a Contract via the `AUTO_RECEIVE` relationship
- When creating a contract with autoboosts, an array of autoboosts must be provided, each with a boost URI and signing authority:
    ```typescript
    {
        // other contract fields
        autoboosts: [
            {
                boostUri: 'boost:123',
                signingAuthority: {
                    endpoint: 'https://signing-authority.example.com',
                    name: 'my-authority',
                },
            },
            {
                boostUri: 'boost:456',
                signingAuthority: {
                    endpoint: 'https://other-authority.example.com',
                    name: 'other-authority',
                },
            },
        ];
    }
    ```
- The signing authority information is stored on each `AUTO_RECEIVE` relationship
- When a user consents to a contract, all attached AutoBoosts are:
    1. Issued using the specified signing authority of the contract owner
    2. Sent to the consenting user
    3. Recorded with a 'write' action transaction on the terms
- AutoBoosts are processed during:
    - Initial consent via `consentToContract()`
    - Re-consent via `reconsentTerms()`
    - Terms update via `updateTerms()`
- The contract owner MUST have the specified signing authority configured for each autoboost to work correctly
- If a specified signing authority doesn't exist, that specific autoboost will be skipped with an error message
- Multiple autoboosts can use the same signing authority or different ones

### Credential Syncing

- Users can sync their existing credentials to a contract they've consented to
- Syncing uses the `syncCredentialsToContract` API endpoint
- The sync process:
    1. User identifies which credentials to share in which categories
    2. User calls `syncCredentialsToContract` with `termsUri` and a map of categories to credential URIs:
        ```typescript
        {
          termsUri: "terms:abc123",
          categories: {
            "Achievement": ["credential:123", "credential:456"],
            "Education": ["credential:789"]
          }
        }
        ```
    3. System performs validation:
        - Verifies the terms exist and belong to the requesting user
        - Ensures terms are still live (not withdrawn or expired)
        - Confirms all categories exist in the contract definition
    4. System creates a 'sync' transaction with the categorized credentials
    5. System updates the terms by adding the synced credentials to the shared arrays for each category
    6. Contract owner receives a notification about the sync action
- The transaction and terms data use the same structure format for categories
- All synced credentials are added to the existing shared arrays (if any) for each category
- Duplicate credential URIs are automatically deduplicated

## Service-Level Boost Sending via Signing Authority

New Boost issuance always stores the issuer's payload unchanged: `sendBoost()` does
not decrypt or counter-sign credentials. There is no rollout flag or legacy issuance
branch. Signing-authority encryption targets the subject and issuing owner, excluding
brain; the trusted signing authority still has access. Claim links and consent
autoboosts also request encryption. INSTANCE_OF, sent/received, contract/listing,
acceptance, and notification behavior is preserved.

VerifyBoost supports both existing wrapped credentials and new unwrapped credentials.
Display and unwrap-if-present helpers retain legacy support. The post-message handler
only passes `boostCredential` as a modal prop; it does not construct or sign a wrapper.
Compatibility tests create legacy fixtures independently of production issuance.

For encrypted storage, public status-list coordinates are retained from the unsigned SA request in an
in-memory sidecar and persisted as `Credential.statusEntries`. Revocation and suspension
use these coordinates without decrypting the credential. Issuers must allocate status
entries before signing; the SDK's `sendBoost` already does this. Inbox finalization and
VC-API presentations still explicitly request plaintext for their existing protocols.

### Context

For certain workflows, such as sending a boost (credential) to another profile via HTTP service routes, the server cannot access the user's key material for security reasons. To enable credential issuance in these cases, the system supports **Signing Authorities**.

### Signing Authorities & Credential Issuance

- **Signing Authority**: An external service registered by a user/profile that can sign credentials on their behalf.
- Users register signing authorities by specifying an endpoint and a name.
- When sending a boost via HTTP, the service uses the registered signing authority to sign the credential and deliver it to the recipient.

### Example: `/boost/send/via-signing-authority` Route

- **Input:** `{ profileId, boostUri, signingAuthority: { name, endpoint } }`
- **Flow:**
    1. Fetch the boost by URI.
    2. Fetch the recipient profile.
    3. Prepare an unsigned VC for the recipient.
    4. Use the specified signing authority to sign the VC.
    5. Deliver the signed VC to the recipient via the network.
- **Testing:** E2E tests should POST directly to the route using fetch, after registering a signing authority for the sender.

### Best Practices for AI Assistants

- Always check for the availability of key material before issuing credentials server-side. If unavailable, require a signing authority.
- Document the expected flow, security implications, and how to set up signing authorities in both code and tests.
- Prefer direct HTTP calls in E2E tests for service-only routes, and demonstrate signing authority setup in test code.

### Credential delivery write ordering (LC-2312 / CI-20)

App-event issuance uses `sendAppCredentialWithActivity`: complete the activity graph
before starting `sendBoost`, and carry the returned activity ID into delivery.
`sendBoost` awaits each relationship write; creating promises up front reintroduces
parallel auto-commit writes and Neo4j relationship-chain contention. A listing issuer
already gets a listing `CREDENTIAL_SENT` edge from `createSentCredentialRelationship`;
only add explicit listing attribution when it names a different listing or the issuer
is a profile/integration. Preserve the owner-profile edge in every case.

This ordering removes contention within one send, not all possible contention between
independent requests. Do not retry signing, credential storage or notifications as one
unit to hide a graph failure. Focused tests cover ordering/failure boundaries, and
`test/app-credential-delivery.neo4j.spec.ts` verifies real graph counts and activity
correlation in both the integration and CI inbox configurations.

## Profile Connection Invites

LearnCard supports creating and managing profile connection invitation links with single-use, multi-use, and unlimited usage, as well as optional expiration.

### Overview

- Invites are identified by a `challenge` string and are scoped to the profile that created them.

- Each invite tracks `maxUses` and `usesRemaining`.

- Unlimited invites have `maxUses = null` and `usesRemaining = null`.

- Expiration is expressed in seconds. `0` means no expiration.

### Routes

#### Generate Invite

- Method: `POST`

- Path: `/profile/generate-invite`

- Scope: `connections:write`

- Input:

    ```json
    {
        "expiration": 2592000,
        "challenge": "optional-custom-string",
        "maxUses": 1
    }
    ```

    - `expiration` (number, optional): Seconds until expiration. Defaults to 30 days. Use `0` for no expiration.

    - `challenge` (string, optional): Custom challenge; if omitted, a UUID is generated.

    - `maxUses` (integer, optional): Minimum `0`. Defaults to `1` (single-use). Use `0` for unlimited usage.

- Response:

    ```json
    {
        "profileId": "alice",
        "challenge": "uuid-or-custom",
        "expiresIn": 2592000
    }
    ```

#### List Invites

- Method: `GET`

- Path: `/profile/invites`

- Scope: `connections:read`

- Output: Array of invites

    ```json
    [
        {
            "challenge": "abc123",
            "expiresIn": 1200,
            "usesRemaining": 2,
            "maxUses": 5
        },
        {
            "challenge": "unlimited",
            "expiresIn": null,
            "usesRemaining": null,
            "maxUses": null
        }
    ]
    ```

- Notes:

    - Exhausted invites (where `usesRemaining === 0`) are omitted.

    - `expiresIn` is `null` if the invite never expires.

#### Invalidate Invite

- Method: `POST`

- Path: `/profile/invite/{challenge}/invalidate`

- Scope: `connections:write`

- Output: `true` on success.

#### Connect Using Invite

- Method: `POST`

- Path: `/profile/{profileId}/connect/{challenge}`

- Scope: `profiles:write`

- Behavior:

    - Validates that the invite exists, is not expired, and has remaining uses (or is unlimited).

    - On successful connection, consumes one use for finite invites (decrements `usesRemaining`).

    - Returns `404` if invite is invalid or expired.

### Behavior & Storage Details

- Cache key format: `inviteChallenge:{profileId}:{challenge}`.

- Stored value is JSON with `{ maxUses, usesRemaining }`.

- Unlimited usage: `maxUses = null` and `usesRemaining = null`.

- Expiration TTL:

    - `expiration = 0` stores without TTL (never expires); `expiresIn` will be `null`.

    - Positive `expiration` stores the TTL in seconds; listing returns remaining seconds as `expiresIn`.

- When `usesRemaining` reaches `0`, the invite is considered exhausted and will not be listed. The key may be deleted during consumption.

- Backward compatibility: Older invites stored as `'valid'` or `'never'` are parsed and treated as single-use or unlimited, respectively.

### Examples

Create a 2-use invite expiring in 10 minutes:

```bash
curl -X POST \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"maxUses":2, "expiration":600}' \
  https://<host>/profile/generate-invite
```

List invites:

```bash
curl -H "Authorization: Bearer <token>" \
  https://<host>/profile/invites
```

Invalidate an invite:

```bash
curl -X POST \
  -H "Authorization: Bearer <token>" \
  https://<host>/profile/invite/<challenge>/invalidate
```

Connect using an invite:

```bash
curl -X POST \
  -H "Authorization: Bearer <token>" \
  https://<host>/profile/<profileId>/connect/<challenge>
```

### Testing

- See `test/profiles.spec.ts` for unit/integration coverage of generation, listing, consumption, unlimited behavior, and invalidation.

## Tracing & Performance Monitoring

The brain service includes a modular tracing system for performance monitoring and debugging. Located in `src/tracing/`.

### Architecture

- **TracingManager**: Central coordinator that manages providers and span lifecycle using `AsyncLocalStorage` for request-scoped trace context
- **TracingProvider**: Interface for output backends (console, JSON, Sentry)
- **Spans**: Represent timed operations with `traceId`, `spanId`, `parentSpanId`, timing, and status

### Trace Functions

Import from `@tracing`:

```typescript
import { trace, traceDb, traceHttp, traceCrypto, traceInternal } from '@tracing';
```

| Function        | Operation Type | Use Case                                      |
| --------------- | -------------- | --------------------------------------------- |
| `trace`         | Custom `op`    | Top-level route spans, custom categories      |
| `traceDb`       | `db`           | Database operations (Neo4j queries, writes)   |
| `traceHttp`     | `http`         | Outbound HTTP requests                        |
| `traceCrypto`   | `crypto`       | Cryptographic operations (signing, verifying) |
| `traceInternal` | `internal`     | Business logic, data transformations          |

### Usage Pattern

```typescript
// Top-level route tracing
.mutation(async ({ ctx, input }) => {
    return trace('route', 'send', async () => {
        // Trace database operations
        const boost = await traceDb('getBoostByUri', () => getBoostByUri(uri));

        // Trace internal logic
        const prepared = await traceInternal('prepareCredential', () =>
            prepareCredentialFromBoost(boost, options)
        );

        // Trace HTTP calls
        const signed = await traceHttp('signingAuthority', () =>
            issueCredentialWithSigningAuthority(profile, prepared, sa)
        );

        return result;
    }, { recipient: input.recipient }); // Optional metadata
});
```

### Providers

Providers are registered automatically on startup based on environment variables:

| Provider | Env Variable    | Default  | Output Format                                |
| -------- | --------------- | -------- | -------------------------------------------- |
| Console  | `TRACE_CONSOLE` | `true`   | Indented tree with timing: `✓ db:query 45ms` |
| JSON     | `TRACE_JSON`    | `false`  | Structured JSON per span (for log ingestion) |
| Sentry   | `SENTRY_DSN`    | disabled | Sentry performance transactions              |

**Console output example:**

```
[TRACE:a1b2c3]✓ route:send 234ms
[TRACE:a1b2c3]  ✓ db:getBoostByUri 12ms
[TRACE:a1b2c3]  ✓ internal:prepareCredential 45ms
[TRACE:a1b2c3]  ✓ http:signingAuthority 156ms
```

**JSON output example:**

```json
{
    "type": "TRACE_SPAN",
    "traceId": "a1b2c3",
    "spanId": "d4e5f6",
    "op": "db",
    "name": "getBoostByUri",
    "durationMs": 12,
    "status": "ok",
    "timestamp": "2024-01-15T10:30:00.000Z"
}
```

### Configuration

```bash
# Disable console tracing (enabled by default)
TRACE_CONSOLE=false

# Enable JSON tracing for log aggregation
TRACE_JSON=true

# Enable Sentry performance monitoring
SENTRY_DSN=https://xxx@sentry.io/xxx
```

### Best Practices

1. **Wrap entire route mutations** in a top-level `trace('route', 'routeName', ...)` call
2. **Use appropriate trace functions** for each operation type to enable filtering
3. **Include relevant metadata** in the optional `data` parameter for debugging
4. **Trace all async operations** that may have variable latency
5. **Name spans descriptively** using the format `operation` or `operation:variant`

### Adding New Providers

Implement the `TracingProvider` interface:

```typescript
import type { TracingProvider, SpanContext, SpanResult } from '../types';

export class MyProvider implements TracingProvider {
    name = 'my-provider';

    isEnabled(): boolean {
        return process.env.MY_PROVIDER_ENABLED === 'true';
    }

    onSpanStart(ctx: SpanContext): void {
        // Called when span begins
    }

    onSpanEnd(ctx: SpanContext, result: SpanResult): void {
        // Called when span completes (success or error)
    }
}
```

Register in `src/tracing/index.ts`:

```typescript
manager.register(new MyProvider());
```

## Credential Revocation System

### Purpose

Allows issuers to revoke credentials from recipients. When revoked:

1. Recipient removed from member/recipient lists
2. Permissions granted via claim hooks reversed
3. Connections created via auto-connect cleaned up
4. Credential marked as revoked (not deleted) for audit

### Neo4j Data Model

#### CREDENTIAL_RECEIVED relationship

```
(Credential)-[:CREDENTIAL_RECEIVED]->(Profile)
```

| Property    | Type     | Description                                                   |
| ----------- | -------- | ------------------------------------------------------------- |
| `status`    | string   | `null` (claimed), `'pending'` (not yet accepted), `'revoked'` |
| `date`      | datetime | When received/claimed                                         |
| `revokedAt` | datetime | When revoked (if revoked)                                     |

#### CONNECTED_WITH relationship

```
(Profile)-[:CONNECTED_WITH]->(Profile)
```

| Property  | Type     | Description                                       |
| --------- | -------- | ------------------------------------------------- |
| `sources` | string[] | Source keys like `['boost:uuid1', 'boost:uuid2']` |

### Key Queries

```cypher
-- Get recipients (excluding revoked)
MATCH (c:Credential)-[r:CREDENTIAL_RECEIVED]->(p:Profile)
WHERE c.boostId = $boostId
  AND (r.status IS NULL OR r.status <> 'revoked')
  AND ($includeUnacceptedBoosts = true OR r.status IS NULL)
RETURN p

-- Set revoked status
MATCH (credential:Credential { id: $credentialId })
MATCH (profile:Profile { profileId: $profileId })
MERGE (credential)-[received:CREDENTIAL_RECEIVED]->(profile)
ON CREATE SET received.status = "revoked", received.revokedAt = $revokedAt, received.date = $revokedAt
ON MATCH SET received.status = "revoked", received.revokedAt = $revokedAt
```

### Revoke Hooks (`src/helpers/revoke-hooks.helpers.ts`)

| Hook                            | Purpose                                                           |
| ------------------------------- | ----------------------------------------------------------------- |
| `processPermissionsRevokeHooks` | Removes HAS_ROLE relationships from GRANT_PERMISSIONS claim hooks |
| `processAutoConnectRevokeHooks` | Removes AUTO_CONNECT_RECIPIENT relationships                      |
| `processAdminRevokeHooks`       | Removes admin roles from ADD_ADMIN claim hooks                    |
| `processConnectionRevoke`       | Removes CONNECTED_WITH relationships sourced from the boost       |

### Connection Source Keys

- Pattern: `boost:${boostId}`
- Connections can have multiple sources (from multiple boosts)
- On revoke, only the source key from the revoked boost is removed
- Connection deleted only when all source keys are removed

### Parent Boost Handling

`processConnectionRevoke` checks:

1. Direct boost (if `autoConnectRecipients=true`)
2. All parent boosts with `autoConnectRecipients=true`
3. All boosts targeted by AUTO_CONNECT claim hooks

### getRevokedCredentials Endpoint

```typescript
// In credentials.ts router — returns revoked credential URIs for authenticated user
getRevokedCredentials: profileRoute
    .input(z.object({}).default({}))
    .output(z.array(z.string()))
    .query(async ({ ctx }) => {
        return getRevokedCredentialUrisForProfile(ctx.domain, ctx.user.profile);
    });
```

### Key Files

| File                                  | Purpose                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------ |
| `src/accesslayer/credential/read.ts`  | `getReceivedCredentialsForProfile` (filters revoked), `getRevokedCredentialUrisForProfile` |
| `src/routes/credentials.ts`           | `getRevokedCredentials` endpoint                                                           |
| `src/helpers/revoke-hooks.helpers.ts` | All revoke hook processors                                                                 |
| `test/revoke-credential.spec.ts`      | Revocation tests                                                                           |
| `test/claim-hooks.spec.ts`            | Claim hook tests                                                                           |

## Integration Events (webhooks and change feed)

A second delivery channel for contract events, addressed to an `Integration` instead of a profile. It is separate from profile notification webhooks (`ConsentFlowEvent` deliveries, `notificationsWebhook`). Client-facing behaviour is documented in `docs/sdks/learncard-network/integration-webhooks.md`.

### Data model

- `Integration` stores `webhookUrl`, `webhookSecretEnc`, `webhookSecretPrevEnc` + `webhookSecretPrevExpiresAt` (previous secret, valid 24 hours after a rotation), `contractEventsEnabledAt` (`null` = disabled), `eventSeq` (last sequence allocated), `eventPurgedThroughSeq` (highest sequence removed by retention), `webhookSecretVersion` (1 for the first secret, +1 per rotation; a secret without a stored version counts as 1) and delivery health (`webhookLastSuccessAt`, `webhookLastFailureAt`, `webhookLastFailureReason`). Only `webhookUrl`, `hasWebhookSecret` and `contractEventsEnabledAt` are on the public Integration (`PRIVATE_INTEGRATION_PROPERTIES` in `integrations.helpers.ts` lists the rest); health and the secret version are returned only by `getIntegrationWebhook`; encrypted secrets never leave the access layer.
- `IntegrationEvent`: one node per Integration and source event. `id` is `${eventId}:${integrationId}` (unique constraint) and is the public `deliveryKey`. The acceptance record uses `${eventId}:accepted:${integrationId}`. Public fields are the feed record and the exact webhook body (`toIntegrationEvent`). Bookkeeping fields (`deliveryState`: `none | pending | delivered | failed | rejected`, `attempts`, `nextAttemptAt`, `lease`, `leaseUntil`, `lastStatus`, `failureReason`, `purgeAt`) are never returned.
- Indexes and the constraint are created by `ensureContractEventMaintenance` (`src/helpers/contract-event-maintenance.helpers.ts`).

### Flow

1. **Emit.** Every site that creates a `ConsentFlowEvent` sets `integrationFanoutPending = true` on it. Events that only integrations see (`contract_retired`, `consent_paused`, `consent_suspended`, `consent_expired`, and `consent_withdrawn` with reason `contract_retired`) are `ConsentFlowEvent` nodes with no profile deliveries. A new emit site must set the flag or integrations will never see the event.
2. **Fan-out pass** (`fanOutIntegrationEvents`). For each flagged event: find the audience (consent and lifecycle events: owner, `CAN_WRITE` writers and current `SHARES_DATA_WITH` recipients, the same rule as profile notifications, so a requester removed as a recipient gets none; request events and the extra `request_accepted` record: owner and requester), find their Integrations with `contractEventsEnabledAt <= event.createdAt`, allocate the next `eventSeq` under a lock on the Integration node, `MERGE` the `IntegrationEvent` by id, then remove the flag. Safe to retry and to run concurrently. `externalReferenceId` is written only for contract managers and the requester. An Integration is not tied to contracts: it gets the events of every contract where its owner profile is owner, writer or recipient (and request events where it is the requester), each with its own `sequence`, so Integrations of different customers must not share a profile. Order is kept per contract: an event is not fanned out while an older flagged event of the same contract is waiting, due or in backoff, so a newer event never gets an earlier `sequence`; other contracts are unaffected. An event that keeps failing to fan out is retried with a backoff (60 seconds doubling to 1 hour, `MAX_FANOUT_ATTEMPTS` = 80, about three days) and then abandoned, which unblocks its contract and leaves a gap for that event. `consent_updated` with reason `expiry_extended` is written by the non-breaking contract update (`versions.ts`) for a consent that had expired and now sits on an unexpired version.
3. **Signed delivery** (`dispatchIntegrationWebhooks`). Records start as `pending` when the Integration has a `webhookUrl`, otherwise `none`. The worker claims due records with a 60-second lease and POSTs them with `fetchNotificationWebhook` (no SQS, no `sendNotification`). Headers: `X-LearnCard-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, t + "." + body)>` (a second `v1=` while the previous secret is valid), `X-LearnCard-Event-Id`, `X-LearnCard-Delivery`. Up to 12 attempts within 24 hours, 60 s doubling to 1 hour; a 4xx other than 408/425/429 is `rejected`. Each pass claims at most 5 due records per Integration and interleaves Integrations round-robin, so a slow endpoint slows only itself. Webhook configuration is read at send time, so a disable, URL change or removal, or secret rotation applies to the next delivery. `webhookUrl` must be exactly `http` or `https` and carry no username or password (`lcn.ts` validator). A failed delivery never removes the record from the feed. Records of an Integration whose contract events are disabled (or were disabled after the record's event) become final `rejected` with `failureReason` `disabled` and are not sent.
4. **Webhook health** (`getIntegrationWebhook` → `readIntegrationWebhookStatus`). `state` is `disabled` (no URL or events disabled), `failing` (latest attempt failed) or `active` (`deriveIntegrationWebhookState`). The dispatcher remembers the latest success and failure per Integration during a pass and writes them once after the loop (`recordIntegrationWebhookOutcomes`: at most one write per Integration per pass, values only move forward); `sendIntegrationTestEvent` records its result the same way. Only attempts that reached the send step count: `no_webhook`, `disabled`, `retry_expired` and `retry_exhausted` do not change health. A changed URL clears health. `pendingDeliveries` (`pending`, 0 attempts) and `retryingDeliveries` (`pending`, ≥1 attempt) are counted from the `IntegrationEvent(integrationId, deliveryState, attempts)` index; the route has no `USING INDEX` hint because read routes do not run schema setup (the index is created at service start via `models/index.ts` and by every worker pass).
5. **Feed** (`getIntegrationEvents`). Ordered by `sequence`; the cursor is an opaque encoding of the sequence bound to one Integration. A malformed cursor, one from another Integration, or one ahead of `eventSeq` is `BAD_REQUEST` (HTTP 400). A `since` below `eventPurgedThroughSeq` is rejected with tRPC `CONFLICT` (HTTP 409) and a message starting `CURSOR_EXPIRED: ` — tRPC cannot return 410 (`src/constants/integration-events.ts`).
6. **Retention** (`purgeExpiredIntegrationEvents`). Records are deleted 30 days after they are written (`purgeAt`), in batches, and `eventPurgedThroughSeq` advances.

`getContractConnections` (`src/accesslayer/consentflowcontract/relationships/connections.ts`) is the snapshot a feed client pairs with the feed.

### Where the jobs run

| Job                | Lambda                                                                                                                                          | Docker (`src/docker-entry.ts`)                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Fan-out, inline    | `tryDispatchContractEvent` in `contract-events.helpers.ts` (one event, 1-second budget)                                                         | Same code path                                                                                  |
| Fan-out + delivery | `contractEventsLambdaApp.ts`: `runIntegrationEventPass` runs first with at most a third of the budget (15 s cap), then `dispatchContractEvents` | The 60-second contract-event timer runs `runIntegrationEventPass` then `dispatchContractEvents` |
| Retention          | `inboxMaintenanceHandler` in `lambdaApp.ts` (daily)                                                                                             | Its own 24-hour timer, first run 60 seconds after start                                         |

A failure of the integration pass is caught and logged; it must never stop profile notifications.

### Rules

- **Import restriction.** `src/helpers/integration-events.helpers.ts` is loaded by the slim `contractEvents` Lambda and by `contract-events.helpers.ts`. Keep its static imports light: `uri.helpers`, `did.helpers` and `@accesslayer/integration/webhook` (which decrypts secrets and pulls in the wallet stack) are loaded with dynamic `import()` inside the functions that need them. Do not turn them into top-level imports, and do not add other static imports that reach the wallet stack.
- **Never log** webhook URLs, secrets, subject identifiers or reference ids. Log lines are fixed strings such as `integration_events: delivery_failed`.
- **The secret is returned in two places only, once each:** `setIntegrationWebhook` when it creates the Integration's first secret, and `rotateIntegrationWebhookSecret`. The webhook URL is written only by `setIntegrationWebhook` (`updateIntegration` does not accept it). No read route returns a secret, encrypted or not.
- `sendIntegrationTestEvent` posts an `integration.test` event synchronously, returns `{ delivered, httpStatus, latencyMs, error }`, never writes it to the feed, works while events are disabled, and is limited to 10 per Integration per minute with `enforceRateLimits` (Redis fixed window, key `integration-webhook-test:<id>`, fails closed).
- `consent_expired` is keyed by the expiry instant (`${termsId}:expired:${expiresAt}`, instants remembered in `terms.expiredEventFor`), so a renewed consent that expires again emits again. A category's `shareUntil` passing emits `consent_updated` with `reason: 'share_until_passed'` (id `${termsId}:share_until:${category}:${shareUntilIso}`, integration-only): every terms write sets `terms.nextShareUntil` (earliest future `shareUntil` among shared categories, ISO string, `consent-share-until.helpers.ts`; the sync/prune writes do not change dates and leave it alone), and `emitShareUntilPassedEvents` finds `nextShareUntil <= now` through its index, emits, and advances the field in the same statement. `backfillNextShareUntil` (cursor in `ConsentFlowJobState` `share-until-backfill-v1`, `completedAt` when finished) fills it for consents that predate the field. The connection stays live; only that category's data reads stop.
- Routes authorize with `isIntegrationAssociatedWithProfile`: the caller must own the Integration.

### Key Files

| File                                                   | Purpose                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------- |
| `src/routes/integrations.ts`                           | Webhook set/read (health), rotation, test event, feed      |
| `src/accesslayer/integration/webhook.ts`               | Stores config and secrets; delivery config; health read    |
| `src/accesslayer/integration-event/read.ts`            | Feed reads and sequence state                              |
| `src/helpers/integration-events.helpers.ts`            | Fan-out, signed delivery, retention, worker pass           |
| `src/helpers/integration-webhook-signature.helpers.ts` | Signature header                                           |
| `src/helpers/integration-webhook-secret.helpers.ts`    | Secret generation and encryption                           |
| `src/helpers/integration-event-cursor.helpers.ts`      | Feed cursor encoding                                       |
| `src/constants/integration-events.ts`                  | Retention, previous-secret TTL, `CURSOR_EXPIRED` constants |

---

## App Notifications

Apps can send notifications to users via the `APP_NOTIFICATION` type. There are two delivery paths:

### 1. SDK Self-Notification (via `appEvent`)

When the user has the app open in LearnCard, the Partner Connect SDK can trigger a self-notification via the `send-notification` app event type. This is handled by `handleSendNotificationEvent` in `src/routes/app-store.ts`.

- **Rate limit**: 10 notifications per user per app per hour (Redis key: `app-notif-rate:{listingId}:{profileId}`)
- **Auth**: User must have the app installed or own the integration

### 2. Server-to-Server Route (Primary)

App backends send notifications to arbitrary users who have the app installed.

- **Route**: `POST /app-store/listing/{listingId}/notify`
- **Scope**: `app-store:write`
- **Auth**: Caller must own the listing's integration (`verifyListingOwnership`)

**Input:**

```json
{
    "listingId": "my-app-id",
    "recipient": "user123",
    "title": "New content available!",
    "body": "Check out the latest challenge",
    "actionPath": "/challenges",
    "category": "announcement",
    "priority": "normal"
}
```

- `recipient`: Accepts a profileId, `did:web:...`, or `did:key:...` (resolved via `getProfileIdFromString`)
- `title` / `body`: At least one required
- `actionPath`: Deep link path within the app
- `category`: Grouping category (e.g. `'reward'`, `'announcement'`)
- `priority`: `'normal'` (default) or `'high'`

**Guards:**

- Recipient must have the app installed (`hasProfileInstalledApp`)
- Rate limit: 60 notifications per listing per hour (Redis key: `app-notif-server-rate:{listingId}`)

**Notification shape:**

```json
{
    "type": "APP_NOTIFICATION",
    "to": { "did": "did:web:...:users:user123", "profileId": "user123" },
    "from": { "did": "did:web:...:apps:my-app", "displayName": "My App" },
    "message": { "title": "...", "body": "..." },
    "data": {
        "metadata": {
            "listingId": "...",
            "listingSlug": "...",
            "actionPath": "/challenges",
            "category": "announcement",
            "priority": "normal"
        }
    }
}
```

### Querying App Notifications (lca-api)

Notifications can be filtered by app using the `data.metadata.listingId` field in the `queryNotifications` endpoint on `lca-api`.

### Key Files

| File                                   | Purpose                                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/routes/app-store.ts`              | `sendAppNotification` route + `handleSendNotificationEvent` handler                       |
| `src/helpers/notifications.helpers.ts` | `addNotificationToQueue` — SQS / webhook delivery                                         |
| `@learncard/types` `lcn.ts`            | `LCNNotificationTypeEnumValidator` (`APP_NOTIFICATION`), `SendNotificationEventValidator` |

## App Counters

Apps can store per-user, per-app counters (e.g. coins, streaks, levels) via `APP_COUNTER` relationships in Neo4j.

### Data Model

Counters are stored as `APP_COUNTER` relationships between `Profile` and `AppStoreListing`:

```
(Profile)-[:APP_COUNTER {key, value, createdAt, updatedAt}]->(AppStoreListing)
```

Multiple parallel `APP_COUNTER` relationships (one per key) can exist between the same Profile and AppStoreListing.

### Event Types

| Event               | Validator                        | Purpose                                                   |
| ------------------- | -------------------------------- | --------------------------------------------------------- |
| `increment-counter` | `IncrementCounterEventValidator` | Atomic increment/decrement via `MERGE ON CREATE/ON MATCH` |
| `get-counter`       | `GetCounterEventValidator`       | Read single counter (returns `{ value: 0 }` if missing)   |
| `get-counters`      | `GetCountersEventValidator`      | Read multiple or all counters for a (user, app) pair      |

### Limits

- Max **50 counter keys** per user per app (`MAX_COUNTER_KEYS_PER_USER_PER_APP`)
- Max **100 writes** per user per app per minute (Redis rate limit key: `app-counter-rate:{listingId}:{profileId}`)
- Counter keys: alphanumeric + `_` / `-`, max 64 chars
- Amount: any finite integer

### Key Files

| File                                    | Purpose                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/accesslayer/app-counter/create.ts` | `incrementAppCounter` — atomic `MERGE`-based upsert                                       |
| `src/accesslayer/app-counter/read.ts`   | `getAppCounter`, `getAppCounters`, `countAppCounterKeys`                                  |
| `src/helpers/app-counter.helpers.ts`    | Event handlers with validation + rate limiting                                            |
| `src/types/app-counter.ts`              | TypeScript types for counter I/O                                                          |
| `@learncard/types` `lcn.ts`             | `IncrementCounterEventValidator`, `GetCounterEventValidator`, `GetCountersEventValidator` |
| `test/app-counters.spec.ts`             | Counter tests                                                                             |

### Useful Cypher Queries

```cypher
-- List all counters for a user in an app
MATCH (p:Profile {profileId: 'user123'})-[c:APP_COUNTER]->(l:AppStoreListing {listing_id: 'abc'})
RETURN c.key, c.value, c.updatedAt

-- Delete all counters (test cleanup)
MATCH ()-[r:APP_COUNTER]->() DELETE r
```

## Seed Dev App Script

Location: `scripts/seed-dev-app.ts`

An idempotent script that seeds a fully functional partner app listing into the local Neo4j + MongoDB databases for development and testing. It creates all the infrastructure needed to test notifications, counters, and credential issuance.

### What It Creates

1. **Profile** — owner profile (default: `dev-owner`)
2. **Integration** — integration node linked to the owner
3. **AppStoreListing** — listed app with embed URL, slug, display name, icon
4. **Signing Authority** — in MongoDB, linked to the listing via Neo4j relationship
5. **Boost Template** — credential template attached to the listing
6. **(Optional) Install** — installs the app for another profile via `--install-for`
7. **(Optional) Rate Limit Reset** — clears Redis rate limit keys via `--reset-rate-limits`

### Usage

```bash
cd services/learn-card-network/brain-service

# Basic (defaults to http://localhost:4321)
bun run seed:dev-app

# Custom app URL
bun run seed:dev-app -- --app-url http://localhost:4321

# Install for a specific user (needed for notifications)
bun run seed:dev-app -- --install-for my-profile-id

# Reset rate limits (useful when testing repeatedly)
bun run seed:dev-app -- --reset-rate-limits

# Custom name, slug, permissions
bun run seed:dev-app -- --app-name "My Game" --slug my-game
bun run seed:dev-app -- --permissions request_identity,send_credential

# Custom signing authority endpoint
bun run seed:dev-app -- --sa-endpoint http://localhost:5100/api

# Custom promotion level
bun run seed:dev-app -- --promotion FEATURED_CAROUSEL
```

### All Flags

| Flag                  | Default                     | Description                              |
| --------------------- | --------------------------- | ---------------------------------------- |
| `--app-url`           | `http://localhost:4321`     | Embed URL for the partner app            |
| `--app-name`          | `Dev Partner App`           | Display name                             |
| `--slug`              | derived from app-name       | URL slug                                 |
| `--profile`           | `dev-owner`                 | Owner profile ID                         |
| `--install-for`       | _(none)_                    | Profile ID to install the app for        |
| `--domain`            | hostname from app-url       | Domain for DID construction              |
| `--app-image`         | _(none)_                    | Custom app icon URL                      |
| `--template-alias`    | `default`                   | Alias for the boost template             |
| `--sa-endpoint`       | `http://localhost:5100/api` | Signing authority endpoint               |
| `--sa-seed`           | `'d'.repeat(64)`            | Seed for signing authority key           |
| `--permissions`       | all permissions             | Comma-separated permission list          |
| `--promotion`         | `FEATURED_CAROUSEL`         | Promotion level for app store visibility |
| `--reset-rate-limits` | _(flag)_                    | Clear Redis rate limit keys for this app |

### Prerequisites

- Neo4j running (`bun run dev:services` from `apps/learn-card-app` or local Docker)
- Redis running (same)
- MongoDB running (same)
- Falls back to local docker-compose defaults if no `.env` is present

### Re-running

The script is **idempotent** — it uses slug-based lookup and updates existing nodes rather than creating duplicates. Safe to re-run at any time.

## Debugging

### Docker Logs

```bash
docker logs lcn-brain-service --tail 100 -f
```

### Useful Cypher Queries

```cypher
-- Check connection sources
MATCH (p:Profile {profileId: 'some-id'})-[r:CONNECTED_WITH]-(other)
RETURN other.profileId, r.sources

-- Check credential status
MATCH (c:Credential)-[r:CREDENTIAL_RECEIVED]->(p:Profile {profileId: 'some-id'})
RETURN c.id, r.status, r.revokedAt
```

## Email Delivery & Tenant Branding

Transactional emails (inbox-claim, endorsement-request, guardian-approval, account-approved, contact-method-verification, credential-awaiting-guardian, guardian-credential-approval, guardian-approved-claim, guardian-rejected-credential, guardian-email-otp) are rendered locally via [`@learncard/email-templates`](../../../packages/email-templates/README.md) and sent as raw HTML through Postmark.

### Architecture

```
route handler → deliveryService.send({ templateAlias, templateModel, branding, ... })
                    │
                    ▼
           PostmarkAdapter.send()
                    │
                    ├─ LOCAL_TEMPLATE_MAP[alias] → local TemplateId?
                    │     │ yes
                    │     ▼
                    │  renderEmail(id, branding, data) → { html, text, subject }
                    │     │
                    │     ▼
                    │  Postmark.sendEmail (raw HTML)
                    │
                    └─ no → Postmark.sendEmailWithTemplate (legacy fallback)
```

### Tenant Resolution

Tenant is resolved once per request in `createContext` via `resolveTenantFromRequest(headers)` from `@learncard/email-templates` and attached as `ctx.tenant`. Priority: `X-Tenant-Id` header → `Origin` / `Referer` → `DEFAULT_TENANT_ID` env → `'learncard'`.

### Rules for Route Authors

- **Always pass `branding: ctx.tenant?.emailBranding`** to `deliveryService.send()`. Emails sent without it render with LearnCard defaults regardless of the caller's tenant.
- **Use `getFrom({ mailbox, branding })`** for the from-address so the domain matches the tenant (e.g. `recovery@vetpass.app` for VetPass).
- **Use the local template ID as the `templateAlias`** (e.g. `'inbox-claim'`, `'guardian-approval'`). These are pre-registered as sentinels in `LOCAL_TEMPLATE_MAP` — env-var overrides are optional, never required.
- **Do not write plain-text fallbacks.** If local rendering fails for a sentinel alias, the adapter re-throws so the error surfaces — don't silently send unbranded text.

### Adding a New Template

1. Add the template to `@learncard/email-templates` (see that package's `AGENTS.md`).
2. Register the alias in `LOCAL_TEMPLATE_MAP` in `src/services/delivery/adapters/postmark.adapter.ts`.
3. If the service's `templateModel` shape differs from the package's `TemplateDataMap` shape, extend `mapTemplateModel()` in the adapter.
4. Call `deliveryService.send()` from the route, passing `branding: ctx.tenant?.emailBranding`.

See [Tenant-Branded Emails (architecture)](../../../docs/core-concepts/tenant-branded-emails.md) for the end-to-end flow and [Configure Tenant-Branded Emails](../../../docs/how-to-guides/configure-tenant-branded-emails.md) for operator-facing setup.

### Attributed contract requests and event delivery

- Integrator documentation lives in `docs/how-to-guides/consent-flow/brokered-referrals.md`, with the complete lifecycle sequence in `docs/core-concepts/consent-and-permissions/brokered-referral-lifecycle.md` and webhook fields in `docs/sdks/learncard-network/contract-requests-and-events.md`. Keep embedded `docs/snippets/contract-requests/` modules synchronized with `node scripts/check-docs-snippets.mjs --fix`; `tests/e2e/tests/docs-contract-requests.spec.ts` executes them against synthetic local services. The brain route `getConsentedDataForDid` is the SDK's `getConsentFlowDataForDid`; polling reconciles current state but cannot trigger learner claim/live sync. Scope grants never replace role or consent authorization.
- Generic `REQUESTED_FOR` edges have `requestId`, `requestedBy`, optional `externalReferenceId`/`message`, and `requestedAt`. Exact pending retries are idempotent. A new eligible request replaces a denied, cancelled, or inactive accepted request on the same edge. Each sender has separate rolling caps for direct requests and email attachments for a given profile and contract. Legacy AI request behavior remains separate.
- A referral update on live consent writes a `referral` transaction and a `referral_attached` integration event under the audience lock. Direct updates notify the learner through the first-party in-app feed. For an email update, the pending request stores the consent transaction ID, or the Terms ID for legacy consent. Acceptance checks that identity and the exact request ID so a stale invite cannot attach after re-consent.
- Snapshot referral identity onto Terms and every related transaction, including issuance and maintenance. Do not infer historical correlation from the latest mutable request edge.
- Append `ConsentFlowEvent` + per-recipient `ConsentFlowEventDelivery` in the same locked query as consent/request state changes. The contract audience lock serializes request decisions, consent and recipient changes.
- `contract-events.helpers.ts` dispatches a bounded batch with leases; scheduler Lambda and Docker use the same worker. Contract notification callers opt in to typed permanent rejection errors (missing/disabled webhook or definitive HTTP 4xx, excluding 408/425/429); legacy boolean notification callers keep their behavior. Temporary failures and negative storage acknowledgements retry with exponential backoff (1 minute up to 1 hour), at most 12 claims or 24 hours from event creation. Count claims before external work so abandoned leases consume the budget. Terminal deliveries are delivered/skipped/rejected/failed; cleanup discards payload/message once all deliveries are terminal, retaining stable IDs and coarse failure reasons. Serialize fan-out completion on the event lock and recheck the lease before updating delivery state. Cleanup requires a running worker. Successful SQS enqueue completes the outbox delivery; its consumer acknowledges permanent contract rejection and leaves temporary failures to the queue policy. Consumers deduplicate `data.metadata.deliveryKey`.
- Recheck current audience membership and consent/category permissions before outbox delivery and again in the SQS consumer. Nonaudience requesters receive only a decision, no transaction payload or Terms URI.
- Referral management is separate from data access: owner/writers can inspect all requests; recipient-only callers can inspect only their own `requestedBy` requests, and targets their own incoming status. Enforce the role predicate in the Neo4j read query too, not just an earlier route check. Hidden status returns null like a missing request. Denial/cancellation fan-out is owner plus original requester, excluding the actor; suppress former broad queued deliveries. Consent data still reaches the current audience, but redact another referrer's `externalReferenceId` from metadata AND transaction.referral (and private message) unless the recipient is owner/writer or the original requester. Keep the full stored snapshot for learner-only history/exports.
- Referral clients pass `expectedRequestId` through SDK/consent options. Check exact ID + pending status and contract expiry under the same contract lock as consent/re-consent writes, including after a route loaded a snapshot. Direct/legacy calls omit the ID and remain independent of invitation cancellation, but expired contracts cannot accept new consent. Only actual already-consented errors count as idempotent success in the app; other conflicts return to review.
- Contract integration tests use `bun run test:integration -- test/contract-requests.spec.ts`; the default unit config excludes them.
- From the repository root, `bun run test:referrals` wraps the referral and notification integration suites with Docker preflight, a synthetic seed, container reuse disabled, readable suite results, and temporary logs. `--full` includes consent/credential regressions. It uses the existing integration global setup and mock-instance database, never a configured live database; it does not start HTTP services or test the app.
- Inline dispatch matches one event by its unique ID. Global cleanup uses indexed `cleanupPending=true`, removed on final cleanup; pending deliveries carry immutable `eventCreatedAt` and use separate indexed UNION branches for next attempt, age and attempts, deduplicated before claiming. The global worker runs a serialized one-time `indexed-outbox-v1` backfill for older retained bodies/pending deliveries. Drain old service writers before that backfill during rollout. Never replace this with a nullable event-ID OR or an every-tick history scan. Preserve the event lock and recheck pending deliveries after locking. The 12-attempt schedule normally exhausts after about six hours of uninterrupted failures; 24 hours is an additional age ceiling.

### Contract requests addressed to an email (LC-2372)

- `sendContractRequest` takes exactly one of `targetProfileId` or `targetEmail` and returns `{ requestId, status }`. An email-targeted send always creates a `ContractRequestInvite` node (`(ConsentFlowContract)-[:HAS_REQUEST_INVITE]->(ContractRequestInvite)`, raw Cypher only, no neogma model) and always answers `pending`. Never add a branch that answers differently depending on whether the email has an account or on that account's consent state.
- Invite properties: `id` (the request ID), `email` (trimmed, lower case; always go through `normalizeInviteEmail`), `requestedBy`, `externalReferenceId`, `message`, `requestedAt`, `expiresAt` (30 days), `tenantId`, `status` (`pending | attached | cancelled | expired`), `emailSentAt`, `attachedProfileId`, `attachedAt`, `cancelledAt`, `expiredAt`. Times are `toISOString()` strings and are compared as strings.
- `createRequestForProfile` in `src/helpers/contract-requests.helpers.ts` is the only place that creates a `REQUESTED_FOR` request. Both the profile-targeted send and `attachContractRequestInvitesForProfile` call it. An attached invite becomes a request with the same `requestId` and `addressedByEmail = true`.
- `attachContractRequestInvitesForProfile(profile, domain)` runs after every path that verifies an email on a profile (`routes/profiles.ts` sign-up, both verification routes in `routes/contact-methods.ts`, the inbox claim in `routes/workflows.ts`) and lazily in `getAllContractRequestsForProfile` (20 per call). It never throws. A new verification path must call it too.
- Email comparison is lower case on both sides: `invite.email` is stored normalised and contact methods are compared with `toLower(trim(value))`.
- Privacy: for a request with `addressedByEmail`, parties other than the target see `target: { email }` and no profile, DID or read state until the status is `accepted`. This holds in `getContractRequest`, `getContractSentRequests`, `getRequestStatusForProfile` (answers `null`), `cancelContractRequest` by profile ID (answers as if no request existed) and the decision notifications (`hideActor` on the event). The DID reaches the sender only through the consent event on acceptance.
- The invite email (`contract-request-invite`, rendered by `@learncard/email-templates`) is sent only when no profile has the email verified, at most 3 times per contract and address in 24 hours (`claimContractRequestInviteEmail`), and never on an identical retry. It does not contain the sender's free-text message. Never log an invite email address or a provider error for this template.
- The request rate limit is counted in `authorizeContractRequestSend` before any target lookup.
- Expiry is the same whether or not the invite reached an account. An attached request copies the invite's `expiresAt`; past that date a pending email-addressed request reads as `expired` (`effectiveRequestStatus`), cannot be denied or cancelled (CONFLICT, as for an overdue invite), and a later consent does not accept it. `expireContractRequestInvites` marks overdue pending invites and still-pending attached requests `expired` and writes `request_expired`; an attached invite whose request was decided earlier becomes `closed`. It runs in the daily `inboxMaintenanceHandler` Lambda and on an hourly timer in `src/docker-entry.ts`. The target's own request list leaves expired email-addressed requests out.
- Use `invite.attachedProfileId`, not `invite.status = 'attached'`, to tell whether an invite became a request: an attached invite later turns `expired` or `closed`.
- A sender or owner cancelling an email-addressed request notifies no profile (no `HAS_DELIVERY`), the same as cancelling an unattached invite. Only the integration `request_cancelled` is written.
- `attachContractRequestInvitesForProfile` picks only invites that can attach (contract not expired, sender still has a role, no live consent), so invites that never can do not hold back newer ones.
- A profile-targeted send can replace the same sender's own email-addressed request. For another sender's pending email request, the direct send moves that invitation to a private `PENDING_EMAIL_REQUEST` edge under the audience lock and keeps its original ID, attribution, expiry and read state. Legacy AI sends use the same private edge when the public request would allow a legacy send. The sender-facing cap histories stay on `REQUESTED_FOR`. The learner can review and act on either request by ID. Email attachment, resend, cancellation, expiry and notification delivery all recognize the private edge.
- Request edges use `REQUESTED_FOR` for the current request and cap history, `PREVIOUS_VISIBLE_REQUEST` for the last externally visible request during private attachment, `PENDING_EMAIL_REQUEST` for the email invitation held alongside a direct request, and `CLOSED_DIRECT_REQUEST` for direct history displaced by email acceptance. Closed rows remain until the contract or profile is deleted. They are available by request ID and omitted from the learner’s pending list.
- Until acceptance, everything a sender or writer can observe about an email request comes from the invite record alone. Checks for this: an identical resend applies the expiry date to attached and unattached invites alike, and an invite from the same sender replaces their own cancelled, expired or overdue email request on the profile (so the resend reaches the person either way). A writer's `markContractRequestAsSeen` only updates an existing legacy request (`markLegacyContractRequestSeen`) and never creates one. `cancelContractRequestById` passes the request ID into the locked write, so a request that replaced it in between is never cancelled.
- Delivery is queued. `sendContractRequestToEmail` only writes the invite (with `deliveryPending`) and its `request_sent` event, so its answer takes the same time either way. `deliverContractRequestInvites` (in the `contractEvents` Lambda every minute and the Docker contract-events timer) looks the email up, attaches or sends the invite email, releases the email claim and retries with backoff when delivery fails (8 attempts). Everything that can fail before the send is read before the claim; a failed attach write is retried like a failed email. The claim pushes `deliveryNextAt` to the end of a 5-minute lease and can be retaken after it, so a worker that stopped mid-send leads to a resend, not a lost email. A claim answers `leased` while another worker's lease is live; the worker then leaves the invite queued instead of finishing it. The verification and lazy-listing lookup (`getPendingContractRequestInvitesForProfile`) shares replacement eligibility and the cap with `createRequestForProfile`. Both use the prior profile-attachment event to skip an already-superseded invite. Specs that check attach or email after a send must run that pass.
- Integration events (the LC-2370 feed and webhooks) must not reveal whether the email has an account. Creating, cancelling and expiring an invite each write an integration-only `ConsentFlowEvent` in the same statement as the invite change (`inviteIntegrationEventCypher` in `src/accesslayer/contract-request-invite/events.ts`): `<id>:invited` (`request_sent`), `<id>:cancelled` (`request_cancelled`), `<id>:expired` (`request_expired`), all with `subjectHidden`. In `requestEventCypher`, a request with `addressedByEmail` gets `subjectHidden` on every event, and its `request_sent` (written when the invite attaches) is not flagged for fan-out, because integrations already had one. `request_accepted` names the subject as usual. The audience is the request audience: owner and requester.
- Tests: `bun run test:integration -- test/contract-request-invite-send.spec.ts` and the other `test/contract-request-*.spec.ts` files.
