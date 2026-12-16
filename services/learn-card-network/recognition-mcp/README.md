# Recognition MCP

Recognition MCP uses `@learncard/mcp` for Streamable HTTP and OAuth discovery. A draft grant can list eligible published templates and save nominations. When configured, it can also prepare a batch review card and check its status. A separate author grant enables previewing, saving, and publishing templates.

For connecting a custom agent or SDK client, see the [Recognition MCP quickstart](./QUICKSTART.md). For designing and offering badges across learning topics, see [Offer badges during a conversation](./CONVERSATION-BADGES.md).

## Host integration

Mount `createRecognitionMcpApp` at the root of a dedicated Recognition origin. Configure the exact issuer identifier published by the authorization server and the exact audience advertised by Recognition. Provide a verifier that returns the exact Recognition `grantId` bound to the access token through signed claims or trusted introspection. The live grant resolver receives the verified subject, client, and grant ID. Return that grant ID only while the binding is active. Replacing a grant requires a new authorization bound to the replacement. The MCP endpoint verifies the resource and the `recognition:draft` scope on each call. The OAuth proxy forwards authorization parameters to the upstream server. Configure that server to enforce allowed resources, scopes, and clients throughout authorization, token exchange, and refresh.

Use `createRecognitionBrain` with the Brain tRPC URL and a server-owned lookup for the dedicated Brain API token corresponding to the grant and OAuth client. After the host checks the subject's enrollment, call the `RecognitionBrainClient` adapter's `resolveGrant` method to verify the live Brain grant. It returns the requested grant ID when the credential matches an active grant, and `null` when it does not. The adapter supplies the expected grant ID on each Brain request. Brain checks that ID when present and verifies the token, template ownership, and permissions. Direct Brain clients can use a valid draft grant token without the binding header. The MCP OAuth bearer stays on the MCP resource. Keep credentials in the host's credential store. The host can emit a content-free event from `getBrainCredential` to distinguish a failed credential lookup from a Brain outage.

Recognition's protected-resource metadata advertises the exact `issuerUrl` in `authorization_servers`. Clients following that discovery fetch authorization-server metadata for the advertised issuer. Serve metadata there with the same issuer identifier and endpoints configured for the Recognition resource and draft scope. Clients use the Recognition proxy routes when the metadata they consume advertises those routes. Recognition also serves authorization-server metadata on its own origin for clients that discover there.

Requests to the MCP endpoint can omit the `Origin` header. If they send one, it must match the configured Recognition origin. The endpoint uses POST for JSON-RPC and returns HTTP 405 on GET because it does not offer a separate event stream.

Use direct upstream URLs for OAuth and Brain. Credential-bearing requests fail on redirects. Cancellation in this draft is tied to the tool's HTTP connection. On disconnect, the shared transport aborts the tool's request to Brain. Brain may already have saved a draft when a tool response is lost, so treat the result as unconfirmed and avoid retrying the same nomination automatically.

Use `createRecognitionAuthorBrain` and `auth.resolveAuthorGrant` to enable the author tools. Bind the exact author grant to the verified OAuth subject and client. A session may hold both dedicated grants after consent. A token with draft access cannot author templates, and a token with author access does not confer draft access.

An author grant can publish Recognition templates that its LearnCard profile owns and may edit. Brain allows each author grant to create up to 100 new template drafts per 24-hour window.

Set `batchReview.siteOrigin` to the LearnCard site using the same Brain environment. The card opens a signed-in LearnCard review page for a human to confirm the selection. Brain releases recipient-bound claim links there. A card refresh only reads approval status.

See [scheduled nominations](./FRIDAY.md) to set up a recurring run in your agent host, or the [ChatGPT pilot](./CHATGPT-PILOT.md) and [Claude pilot](./CLAUDE-PILOT.md) for the disposable browser demo.

For the dedicated staging host and single organization enrollment, see the [staging pilot runbook](./STAGING.md).

## Session badge pilot

An operator-enrolled connection can expose `award_session_badge` when configured for a specific learner. The agent can offer an award after the learner demonstrates the provider’s criteria. LearnCard returns a claim link when the award qualifies under the provider’s standing approval policy. See the [session awards pilot](./SESSION-AWARDS.md) for setup and an example conversation.

## Verification

Run `bunx nx run recognition-mcp:test` and `bunx nx run recognition-mcp:typecheck` after installing the workspace dependencies. The tests exercise the app and the Brain client over loopback HTTP with fixture credentials.

With Docker running, run `bun run test:integration` from this package. The test starts disposable Neo4j and Redis containers, runs the standalone client over loopback, and uses a real Brain grant for template listing, drafting, and revocation. The OAuth issuer and enrollment use a local fixture. The organization owner opens the pending batch through Brain. The draft is stored in Redis, and the recipient receives no badge during the test.

### Try the draft skill in Codex

With Docker running and the Codex CLI signed in, run `bun run demo:codex` from this package. The same test stack opens a temporary Codex workspace, makes the engineering recognition skill available there, and connects Codex to the loopback MCP endpoint for that run. It uses a sample badge, recipient, and PR as evidence.

The demo checks that Codex reads the skill, lists templates, and creates one draft. Brain stores the draft with an expiry, and grant revocation blocks further access. This demo uses fixture OAuth and a temporary workspace configured for local skill discovery.

### Try approval and claiming

Run `bun run demo:claim` to continue the same Codex draft through a review, approval, and recipient claim. The disposable harness uses a published L4 badge, simulated approver and recipient accounts, and a loopback signing authority with its own registered key. It checks that the approver can review the exact nomination, a different account cannot claim, and retries produce one signed badge in the recipient's wallet.

For a pilot, Brain's optional `RECOGNITION_APPROVAL_DELEGATES` JSON setting maps the issuing organization's stored controller DID to its named delegate's stored controller DID. Use the registered identities, such as `did:key`, rather than the public LearnCard `did:web` addresses that follow profile handles. Replace any pilot configuration that used profile IDs before delegating approval. The organization profile and its named delegate must use their own authenticated sessions. The claim link is valid for 24 hours and binds the recipient's profile and controller, the reviewed template revision, and the registered signing authority. Revoking an agent’s draft grant blocks new nominations and approvals under that grant. A badge with an existing human approval can still be claimed before its link expires if the approved recipient, current template, and signing authority pass the claim checks. Retrying the same approval returns the original receipt. An edit to a provisional template requires a fresh nomination and approval. Links from older pilot approvals without controller bindings also require a fresh nomination and approval. The pilot keeps internal draft evidence in its approval record, and the signed badge discloses the AI assessment and human approval.

The terminal demo starts with a prepublished badge and simulates the approval action through Brain. The ChatGPT demo needs in-chat authoring, graphical review, and hosted enrollment.
