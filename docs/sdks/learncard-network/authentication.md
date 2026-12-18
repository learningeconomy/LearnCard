# Authentication

### Authenticating with the LearnCard Network API

To interact with the LearnCard Network API, you can choose one of two ways to authenticate:

1. Using the LearnCard Network Plugin (`@learncard/network-plugin`) which handles authentication for you. **(Preferred option)**
2. Using[ a scoped API Token](../../how-to-guides/deploy-infrastructure/generate-api-tokens.md) for authentication with API endpoints. (recommended for implementations using REST endpoints).&#x20;
3. Directly through the API endpoints using challenge-based DID Authentication. (most complex)

#### 1. Using LearnCard Network Plugin

To authenticate using the LearnCard Network Plugin (`@learncard/network-plugin`), first install the package:

```bash
bun add @learncard/network-plugin
```

Then, either instantiate a LearnCard Network enabled LearnCard, or add the Network Plugin to an existing LearnCard:

{% tabs %}
{% tab title="Direct Instantiation" %}
{% code lineNumbers="true" %}

```typescript
import { initLearnCard } from '@learncard/init';
import didkit from '@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm?url';

const networkLearnCard = await initLearnCard({
    seed,
    network: true,
    didkit,
});
```

{% endcode %}
{% endtab %}

{% tab title="Add Plugin" %}

```typescript
import { initLearnCard } from '@learncard/init';
import { getLearnCardNetworkPlugin } from '@learncard/network-plugin';
import didkit from '@learncard/didkit-plugin/dist/didkit/didkit_wasm_bg.wasm?url';

const lcnAPI = 'https://network.learncard.app/trpc';

const learnCard = await initLearnCard({
    seed,
    didkit,
});

const networkLearnCard = await learnCard.addPlugin(
    await getLearnCardNetworkPlugin(learnCard, lcnAPI)
);
```

{% endtab %}
{% endtabs %}

When using the LearnCard Network Plugin, challenge-based DID Authentication is handled for you, so no further steps are necessary.

#### Guardian-gated routes (child / managed profiles)

Some Network routes are **guardian-gated** for child (managed) profiles. When calling those routes, the client can optionally include a guardian approval token in an `x-guardian-approval` header.

This header value is a **JWT Verifiable Presentation** (VP) created by a guardian profile, and it is validated server-side. If the header is missing or invalid, the route will behave as if `hasGuardianApproval = false`.

If you want the Network Plugin to attach this header automatically, pass a `guardianApprovalGetter` option:

```typescript
const networkLearnCard = await learnCard.addPlugin(
    await getLearnCardNetworkPlugin(learnCard, lcnAPI, {
        guardianApprovalGetter: async () => {
            // Return a JWT VP string (or undefined if no approval is available)
            return undefined;
        },
    })
);
```

#### 2. Using a [scoped API Token](../../how-to-guides/deploy-infrastructure/generate-api-tokens.md)

```typescript
// Step 1: Create an AuthGrant with specific permissions
const grantId = await learnCard.invoke.addAuthGrant({
    name: 'Boost Sender Auth',
    description: 'Permission to send boosts',
    scope: 'boosts:write',
});

// Step 2: Generate an API token from the AuthGrant
const token = await learnCard.invoke.getAPITokenForAuthGrant(grantId);

// Step 3: Prepare the payload for your API request
const payload = {
    boostUri: 'uri-of-the-boost-to-send',
    signingAuthority: 'your-signing-authority',
};

// Step 4: Make an authenticated HTTP request using the token
const response = await fetch(
    `https://network.learncard.com/api/boost/send/via-signing-authority/RECIPIENT_PROFILE_ID`,
    {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            // Optional: include guardian approval when calling guardian-gated routes
            // 'x-guardian-approval': guardianApprovalJwtVp,
        },
        body: JSON.stringify(payload),
    }
);

// Step 5: Process the response
if (response.status === 200) {
    const sentBoostUri = await response.json();
    console.log(`Boost sent successfully: ${sentBoostUri}`);
} else {
    console.error(`Error sending boost: ${response.status}`);
    const errorDetails = await response.json();
    console.error(errorDetails);
}
```

#### 3. Using Challenge-based DID Authentication

Profile management uses DID-based authentication with a challenge-response mechanism and scope-based authorization.

**Simple High-Level Auth Flow:**

```mermaid
sequenceDiagram
    participant Client as Client
    participant Network as Network API
          Client->>Network: Request access
          Network->>Client: Provide challenge
          Client->>Client: Sign challenge with DID
          Client->>Network: Submit signed challenge
          Network->>Network: Verify signature
          Network->>Client: Grant authenticated access
```

**Granular Auth Flow:**

```mermaid
sequenceDiagram
    participant Client
    participant BrainService as "Network API"
    participant Cache as "Redis Cache"

    Client->>BrainService: utilities.getChallenges()
    BrainService-->>Client: [challenge1, challenge2, ...]

    Client->>Client: Sign challenge with DID
    Client->>BrainService: Request with signed challenge in Authorization header

    BrainService->>BrainService: Extract DID from JWT
    BrainService->>Cache: Check if challenge is valid for DID
    Cache-->>BrainService: Validation result

    alt Valid challenge
        BrainService->>Cache: Invalidate challenge
        BrainService->>BrainService: Process request
        BrainService-->>Client: Response
    else Invalid challenge
        BrainService-->>Client: 401 Unauthorized
    end
```

If you choose to use the API endpoints directly, you'll need to manage challenge-based DID Authentication for each request. Here's a simplified TypeScript example to help you implement this authentication method:

```typescript
async function getClient(
    url: string = 'https://network.learncard.com/api',
    didAuthFunction: (challenge?: string) => Promise<string>,
    guardianApprovalGetter?: () => string | undefined | Promise<string | undefined>
) {
    let challenges: string[] = [];

    const getChallenges = async (
        amount = 95 + Math.round((Math.random() - 0.5) * 5)
    ): Promise<string[]> => {
        // Call the API to get a list of challenges
        // Replace this line with your preferred way of making API calls
        const response = await fetch(url + '/challenges?amount=' + amount);
        return await response.json();
    };

    challenges = await getChallenges();

    async function getAuthHeaders() {
        if (challenges.length === 0) challenges.push(...(await getChallenges()));
        const guardianApproval = guardianApprovalGetter
            ? await guardianApprovalGetter()
            : undefined;
        return {
            Authorization: `Bearer ${await didAuthFunction(challenges.pop())}`,
            ...(guardianApproval ? { 'x-guardian-approval': guardianApproval } : {}),
        };
    }

    // Use getAuthHeaders in your API calls to set the Authorization header
}

export default getClient;
```

In this example, we first define a `getClient` function that takes a `url` and a `didAuthFunction`. The `didAuthFunction` should be an asynchronous function that returns a signed challenge as a string.

The `getChallenges` function fetches a list of challenges from the API. The `getAuthHeaders` function generates an Authorization header using the `didAuthFunction` and a challenge. This header can then be used in your API calls.

#### 4. Using Delegate Grants

An organisation profile can create a delegate grant to let a separate service issue credentials on its behalf. Unlike an auth grant, which authenticates as its owner, a delegate grant binds a separate key, an audience, two specific issuance routes, and an expiry of at most 365 days.

**Steps to use a delegate grant:**

1. **Create the grant:** The owner calls `POST /delegate-grant/create` with `{ name, delegateDid, scope, expiresAt }` and receives `{ grantId, challenge, audience }`.
2. **Handoff:** The owner hands the `challenge` and `audience` to the delegate service out of band.
3. **Sign the token:** The delegate service signs a DID-auth JWT with its own key and sends the result as `Authorization: Bearer <jwt>`:

    ```typescript
    const jwt = await learnCard.invoke.issuePresentation(
        {
            '@context': ['https://www.w3.org/ns/credentials/v2'],
            type: ['VerifiablePresentation'],
            holder: learnCard.id.did(),
            validUntil: new Date(Date.now() + 60_000).toISOString(),
        },
        { proofPurpose: 'authentication', challenge, domain: audience, proofFormat: 'jwt' }
    );
    ```

    `learnCard` here is the delegate service's own wallet; its DID must be the `delegateDid` the owner named. Sign a fresh token for each request: the server refuses a token without a `validUntil` in the form `toISOString()` writes, an expired one, and one whose `validUntil` is more than five minutes (plus thirty seconds allowed for clock skew) ahead of the server's clock. A request is accepted only during that last window before its `validUntil`; the signer chooses `validUntil`, so this bounds how long a captured request stays usable after it first becomes acceptable, not how long after signing.

4. **Issue credentials:** The delegate may call `POST /inbox/issue` (scope `inbox:write`) with UNSIGNED credential content, which the owner's registered signing authority signs, and `POST /consent-flow-contract/write/via-signing-authority` (scope `contracts-data:write`).
5. **Revoke:** The owner revokes the grant with `POST /delegate-grant/{id}/revoke`, and the next request is refused.

**What a delegate cannot do:**

- Access any other route
- Submit a credential it signed itself
- Perform a managed refresh
- Read or manage grants
- Act as another profile

Every refusal is the same `401 Unauthorized` so that a delegate cannot tell why it was refused.

## Authorization & Scopes

#### Route Middleware <a href="#route-middleware" id="route-middleware"></a>

The system uses several middleware layers for authentication and authorization:

1. `openRoute`: Base middleware that allows public access
2. `didRoute`: Requires a valid DID in the request
3. `didAndChallengeRoute`: Requires a valid DID and challenge
4. `profileRoute`: Requires a valid DID, challenge, and existing profile
5. `scopedRoute`: Requires specific permission scopes

#### Authorization Scopes <a href="#authorization-scopes" id="authorization-scopes"></a>

Each API endpoint requires specific scopes for authorization:

| Scope                      | Description                | Example Endpoints                |
| -------------------------- | -------------------------- | -------------------------------- |
| `profiles:read`            | Read profile information   | `getProfile`, `getOtherProfile`  |
| `profiles:write`           | Create or update profiles  | `createProfile`, `updateProfile` |
| `profiles:delete`          | Delete profiles            | `deleteProfile`                  |
| `connections:read`         | View connections           | `paginatedConnections`           |
| `connections:write`        | Manage connections         | `connectWith`, `blockProfile`    |
| `signingAuthorities:read`  | View signing authorities   | `signingAuthorities`             |
| `signingAuthorities:write` | Manage signing authorities | `registerSigningAuthority`       |

The authorization system also supports wildcard scopes like `*:read` (read access to all resources) and `*:*` (full access).

### Recognition draft grants

`learnCard.invoke.listRecognitionTemplates()` and `learnCard.invoke.draftRecognition(input)` require an API token from a Recognition draft grant. The issuer creates the grant from a direct signed-in session with a scope of `recognition:draft:<boost-uuid>` for each eligible template. Separate multiple template scopes with spaces.

Use `getAPITokenForAuthGrant(grantId)` to get the token. Pass it as the third argument to `getLearnCardNetworkPlugin(learnCard, networkUrl, token)` when adding the plugin to the integration's LearnCard instance. An ordinary signed-in client or a general API token receives `UNAUTHORIZED` on both methods. Access ends when the issuer revokes the grant or when the configured `expiresAt` time passes.

`listRecognitionTemplates` lists the eligible templates in the grant. `draftRecognition` saves an unsigned draft for a LearnCard profile ID and returns its ID and expiry. Issuance requires a separate approval flow.

#### Friday approval settings

The Friday pilot defaults to human approval. A draft grant used by an interactive client can prepare a batch for review. Automatic approval requires a separate, time-limited proof from the configured Friday runner.

The issuing organization's owner can call `learnCard.invoke.getRecognitionScheduleApprovalSettings(input)` from a direct signed-in session. Supply a `batchId` to see the recipients reviewed in that batch. Use each `nextTemplateCursor` as the next `templateCursor` to find more eligible badge templates.

Call `learnCard.invoke.setRecognitionScheduleApprovalPolicy(input)` with the revision returned by the read as `expectedRevision`. To enable automatic approval, include the selected published templates, eligible recipients, and weekly limit. Include the review digests returned for any new or changed selection. If the server reports a conflict, read the current settings and review the selections before saving again.
