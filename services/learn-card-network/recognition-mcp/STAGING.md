# Recognition MCP staging pilot

The existing `mcp-learncard-staging` Fly app can serve Recognition on a second HTTPS hostname. The Recognition endpoint serves one published badge from one LearnCard organization to one pre-registered OAuth client. It can list the badge, draft a nomination, and return a link to the signed-in LearnCard batch review page. Use disposable staging accounts and sample evidence for the pilot.

## Prepare the enrollment

1. As the staging organization's owner, publish one badge and create a Brain API grant with only `recognition:draft:<badge-template-uuid>`. Store the issued Brain token in the host's secret store. Use the organization's chosen reviewer account when opening the review link.
2. Register one public Authorization Code + PKCE client on a Recognition-compatible staging issuer. For the MCP Inspector CLI, register `http://127.0.0.1:6276/oauth/callback` as its exact redirect URI.
3. Configure that issuer to authenticate the enrolled LearnCard DID, collect consent for `recognition:draft`, and bind the resulting authorization code to this resource, registered client, and exact Brain grant. The issuer must derive the grant from the operator-managed enrollment. It publishes its discovery metadata and JWKS alongside its OAuth endpoints.

The current AI Passport OAuth flow issues Passport scopes and uses the client ID as the token audience. Recognition expects an RFC 9068 access token from the configured issuer, with an asymmetric `RS256`, `PS256`, or `ES256` signature and a JWT type of `at+jwt` or `application/at+jwt`. The signed payload must contain the exact issuer as `iss`, the canonical Recognition resource URL as a single string `aud`, the verified LearnCard DID as `sub`, and `iat`, `exp`, and `jti`. The signed `client_id`, `grant_id`, and `scope` must match the enrollment and the single `recognition:draft` scope. Use a separate signing key for this authorization flow.

The MCP host checks the token against the configured signing keys and enrollment. Before each authorized MCP request it rechecks the Brain grant and confirms that the grant exposes only the enrolled badge. This catches a revoked, replaced, or broadened grant while the OAuth token is still valid.

## Enable Recognition on the existing staging app

| Setting                                          | Value                                                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `RECOGNITION_RESOURCE_URL`                       | Dedicated public HTTPS root URL, with a trailing slash in the issuer's audience policy                                          |
| `RECOGNITION_OAUTH_ISSUER_URL`                   | Exact issuer identifier from the authorization server's metadata                                                                |
| `RECOGNITION_OAUTH_JWKS_URL`                     | HTTPS JWKS endpoint on the issuer's origin                                                                                      |
| `RECOGNITION_PILOT_SUBJECT`                      | Verified LearnCard DID from the issuer's enrollment                                                                             |
| `RECOGNITION_PILOT_CLIENT_ID`                    | Pre-registered public client ID                                                                                                 |
| `RECOGNITION_PILOT_REDIRECT_URI`                 | Exact callback registered at the issuer                                                                                         |
| `RECOGNITION_PILOT_GRANT_ID`                     | The Brain draft grant's ID                                                                                                      |
| `RECOGNITION_PILOT_BRAIN_TOKEN`                  | The private credential for that grant, injected as a Fly secret                                                                 |
| `RECOGNITION_PILOT_BOOST_ID`                     | UUID of the published badge template                                                                                            |
| `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID` | Optional profile ID for the learner who owns the enrolled OAuth subject. Enables the [session award tool](./SESSION-AWARDS.md). |

For personal badge artwork in self-serve staging, set `RECOGNITION_PERSONAL_ARTWORK_ORIGIN` to the same first-party HTTPS asset origin in the MCP host and staging Brain. The default is the Recognition MCP origin. The asset host must serve the actual image at its approved URL. Keep this setting stable so previously saved designs can still be previewed and reused.

The staging app loads one Recognition configuration at a time. The operator-enrolled settings above apply when `RECOGNITION_SELF_SERVE` is unset or false.

Recognition uses `https://staging.network.learncard.com/trpc` for Brain and `https://staging.learncard.ai` for review links. The shared listener on port 3000 routes each configured hostname to its own MCP app. The existing Fly hostname continues serving AI Passport with its own OAuth issuer and scopes. Fly staging without Recognition settings still serves AI Passport on its configured hostname.

If the Recognition configuration is incomplete, invalid, or uses the Passport hostname, the server logs `recognition_staging_disabled` and keeps Passport available. Verify Recognition discovery separately after every pilot deploy. The Fly health check monitors Passport and its `Host` header must change whenever Passport's `MCP_SERVER_URL` hostname changes.

1. Add the approved Recognition hostname to the existing staging app with `fly certs add "$RECOGNITION_HOST" --app mcp-learncard-staging`. Apply the [DNS records Fly requests](https://docs.fly.io/networking/custom-domain) and wait for its TLS certificate. Set `RECOGNITION_RESOURCE_URL` to that hostname's HTTPS root URL.
2. Stage all Recognition settings together on that app. Use an operator-managed secrets file outside the repository with only the settings listed above, then run `fly secrets import --stage --app mcp-learncard-staging < "$RECOGNITION_SECRETS_FILE"`.
3. Deploy through the existing [AI Passport MCP staging process](../../ai-passport-backend/MCP-STAGING.md). Its health check uses the original AI Passport hostname.

## Run the staging check

1. Fetch `/.well-known/oauth-protected-resource` on both hostnames. Confirm that AI Passport still advertises `mcp:read` and `mcp:write`. Recognition should advertise its own exact resource, configured issuer, and `recognition:draft` scope. Fetch authorization metadata at the Recognition issuer and confirm its issuer identity and PKCE support.
2. From a separate working directory, launch the [MCP Inspector CLI](https://github.com/modelcontextprotocol/inspector/blob/main/clients/cli/README.md) with the pre-registered client. With a fresh client session, sign in as the enrolled LearnCard account and consent when prompted.

    ```sh
    npx @modelcontextprotocol/inspector --cli "$RECOGNITION_RESOURCE_URL" \
        --transport http --client-id "$RECOGNITION_PILOT_CLIENT_ID" \
        --callback-url "$RECOGNITION_PILOT_REDIRECT_URI" --method tools/list
    ```

3. Use the same client to call `list_recognition_templates` and confirm it returns the one published badge. Call `draft_recognition` with that `boostId`, the test recipient's `recipientProfileId`, and sample `evidenceRefs`. Confirm the receipt contains a `draftId` and `expiresAt`.
4. Call `prepare_recognition_batch` with that one draft ID. Open the returned `reviewUrl` as the reviewer and verify that the pending nomination matches the recipient and badge.
5. At the end of the pilot, revoke the disposable grant in Brain and retry the list call with the same unexpired OAuth session. It should be denied. Keep sanitized evidence of the new connection, badge, draft, and revocation outcome.

The repository integration test can prove signed-token verification through a real disposable Brain without staging keys or accounts.

```sh
bun run --cwd services/learn-card-network/recognition-mcp test:integration \
    test/brain-integration.spec.ts -t "serves staging discovery"
```

## Self-serve sign-in with ChatGPT

With self-serve enabled, the user adds the Recognition URL as a custom MCP server, chooses OAuth with Client ID Metadata Documents (CIMD), then signs in to LearnCard to select an organization and a published badge. LearnCard shows organizations the signed-in account directly controls or manages. Consent creates one revocable draft grant for the selected badge. Scheduled draft approval and claiming use the existing LearnCard flows.

The first self-serve slice uses 15-minute access tokens. After a token expires, the user reconnects and consents again. Use the server's ChatGPT CIMD option with the public-client token endpoint authentication method (`none`).

1. Deploy Brain and the LearnCard app with the Recognition OAuth endpoints and `/recognition/connect` page. The staging issuer is `https://staging.network.learncard.com/recognition/oauth`. The discovery document is at `/.well-known/oauth-authorization-server/recognition/oauth`. Configure Brain's staged runtime below. Leave production unset.

    | Brain setting                   | Value                                                                                   |
    | ------------------------------- | --------------------------------------------------------------------------------------- |
    | `RECOGNITION_OAUTH_ISSUER_URL`  | Canonical Brain issuer URL above                                                        |
    | `RECOGNITION_RESOURCE_URL`      | The canonical HTTPS Recognition MCP origin, including its root slash                    |
    | `RECOGNITION_SITE_URL`          | `https://staging.learncard.ai`                                                          |
    | `RECOGNITION_OAUTH_SIGNING_KEY` | A dedicated P-256 private key in PEM form, base64-encoded, in the staging secret bundle |
    | `RECOGNITION_OAUTH_BROKER_KEY`  | A 32-byte unpadded base64url key in the staging secret bundle and on the Fly app        |

    If LearnCard staging is deployed without a runtime bundle, set the three URLs as variables and the two keys as secrets in the `learn-cloud-network-api-staging` GitHub environment. The Brain deploy only forwards these fallback values for LearnCard staging. Leave the settings unset until enabling the issuer.

2. Attach the Recognition hostname and enable `RECOGNITION_SELF_SERVE=true` on the existing staging MCP app. Set the same resource and issuer URLs, `RECOGNITION_OAUTH_JWKS_URL` to the issuer URL plus `/jwks.json`, and the same broker key as a Fly secret. Use the existing **Deploy AI Passport MCP server** staging job.
3. In ChatGPT, add and connect the MCP URL. In LearnCard, choose an organization and a published badge and allow draft access. Back in chat, list the badge and draft a sample nomination. Revoke the grant in LearnCard, then confirm the same ChatGPT connection can no longer list the badge.

### Connect Claude

Claude uses the same staging issuer. Its connector metadata at `https://claude.ai/oauth/mcp-oauth-client-metadata` is on the trusted CIMD origin list. Add the Recognition URL as a custom connector with its trailing slash and choose Claude's OAuth client (CIMD) if asked. Then follow the same consent, drafting, and revocation check. Self-serve sign-in grants draft access only, so use the [Claude pilot](./CLAUDE-PILOT.md) to show badge authoring.

The integration test uses a fresh Neo4j and Redis stack, a real Brain consent request, an ES256 access token, and the MCP transport.

```sh
bun run --cwd services/learn-card-network/recognition-mcp test:integration \
    test/self-serve-integration.spec.ts
```

## Enable a session award for one learner

Use the same staging Recognition URL and CIMD sign-in. The provider needs a published badge and a dedicated single-badge draft grant from the provider's LearnCard organization. Use a disposable learner account and enroll only the client that will run the demo.

1. In the **Brain staging runtime bundle**, set the following values and reload the staging runtime after the bundle syncs.

    | Setting                                             | Purpose                                                  |
    | --------------------------------------------------- | -------------------------------------------------------- |
    | `RECOGNITION_SESSION_AWARD_GRANT_ID`                | Dedicated provider draft grant ID                        |
    | `RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID` | Profile ID of the provider that owns the badge and grant |
    | `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID`    | Profile ID of the learner who signs in and can claim     |
    | `RECOGNITION_PILOT_SESSION_RECIPIENT_DID`           | Learner's current controller DID stored in Brain         |
    | `RECOGNITION_PILOT_BOOST_ID`                        | Published badge template UUID                            |
    | `RECOGNITION_PILOT_CLIENT_ID`                       | Exact CIMD client ID for this enrollment                 |

2. With `RECOGNITION_SELF_SERVE=true`, stage the matching `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID`, `RECOGNITION_PILOT_BOOST_ID`, and `RECOGNITION_PILOT_CLIENT_ID` as Fly secrets on the **staging MCP host** so they survive redeploys. Also set `RECOGNITION_PILOT_GRANT_ID` to the same dedicated grant ID and store the scoped Brain token as `RECOGNITION_PILOT_BRAIN_TOKEN`. Apply the settings together, then deploy. Brain checks the learner's current controller DID before MCP accepts its OAuth binding.
3. Reconnect from the enrolled ChatGPT client and sign in as the learner. Choose **Allow badge offers**. Have the agent use `award_session_badge` for one practice assessment. The provider owner opens the pending batch from the review notification. In **Session award settings** for that batch, enable automatic approval and confirm the badge revision, learner, and weekly limit.
4. Run a fresh assessment. Verify that the learner can claim the badge and open it in their wallet. Check that an ordinary sign-in still exposes the nomination tools.
5. After the pilot, revoke the dedicated Brain grant. Confirm an existing pilot session can no longer call the tool.

Use the [Dino Track Detective scenario](./SESSION-AWARDS.md#award-during-a-learning-session) to verify the award during a lesson.

## Enable creation and offers during a conversation

Use the same staging server and enrolled CIMD client for [conversation badges](./CONVERSATION-BADGES.md). Use a test provider organization with a primary registered signing authority. To try another topic, change the agent’s instructions.

### Let staging learners opt in

Any signed-in learner with a primary LearnCard staging profile can opt in from the configured chat client. The provider authorizes the pilot once. Each learner connects and gives consent for their own account, then chooses whether to claim each badge.

The fixed-badge and open pilots share one configured provider profile and CIMD client. To keep the fixed-badge pilot available, use its existing provider and client when adding open enrollment. If either setting changes, update both enrollments together and verify both flows after deploy.

1. Sign in directly as the provider organization and use the LearnCard SDK to create a dedicated grant with scope `recognition:session:design:staging-opt-in:<learner-weekly-limit>:<provider-weekly-limit>`. Use a whole number from one to five for each learner's weekly offer limit and one to fifty for the provider's weekly total across the pilot. For example, `recognition:session:design:staging-opt-in:2:20` allows up to two offers per learner and twenty across the provider each week.
2. On the **staging MCP host**, keep `RECOGNITION_SELF_SERVE=true` and stage `RECOGNITION_SESSION_DESIGN_SELF_SERVE=true` with the new `RECOGNITION_SESSION_DESIGN_GRANT_ID` and the exact CIMD ID as `RECOGNITION_PILOT_CLIENT_ID`. Use a different ID from any existing fixed-badge pilot grant. Deploy using the existing self-serve process and check that the Recognition resource metadata returns HTTP 200 before enabling consent in Brain. If discovery returns HTTP 404 and Fly logs `recognition_staging_disabled`, check the two flags, the grant ID and the HTTPS CIMD URL. The learner's signed OAuth session binds the offer to their wallet and replaces the recipient settings and provider Brain token used in the named-learner setup below.
3. Set `RECOGNITION_SESSION_DESIGN_GRANT_ID` and `RECOGNITION_PILOT_CLIENT_ID` to the same values in the **Brain staging runtime bundle**. Set `RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID` to the provider's profile ID. Reload Brain after the bundle syncs. If the chat client completes consent and reports that Recognition access is unavailable, check the grant ID, client ID, and the open-pilot flag on the MCP host.
4. From the configured chat client, reconnect to the staging Recognition server and sign in to LearnCard with your primary profile. Choose **Allow badge creation and offers**. Check the provider and your weekly badge offer limit shown on the consent screen. Load the [host-neutral skill](./skills/recognize-demonstrated-skill/SKILL.md) or add its instructions to the chat client. The chat connection expires after 15 minutes. Reconnect if a longer session prompts you to sign in again.

    A first-time learner can create their LearnCard account and profile from the same sign-in. After setup, LearnCard returns them to the consent screen. If setup takes more than 10 minutes and the request expires, start Connect again from the chat client. Each new offer is tied to the profile that gave consent.

5. Before inviting others, verify that your test account receives a real badge offer from a regular conversation where you demonstrate a skill. Use the [conversation examples](./CONVERSATION-BADGES.md#try-a-new-topic). Open the returned claim in LearnCard and verify the badge appears in your wallet after you accept it. Repeat from a second staging account to verify that both learners can connect and claim their own offers with the same provider setup. If the fixed-badge pilot is enabled, reconnect as its enrolled learner and confirm that `award_session_badge` is still available for the published badge.
6. A learner can disconnect Recognition in their chat client. An access token already issued to that learner remains valid until its 15-minute expiry. To end the pilot for everyone immediately, revoke the dedicated provider grant in Brain. Confirm that a previously connected session can no longer request an offer. Remove `RECOGNITION_SESSION_DESIGN_SELF_SERVE` from the staging MCP host and redeploy.

### Enroll one learner for new badge designs

Use a disposable learner account when the provider wants to limit the pilot to one person. Remove `RECOGNITION_SESSION_DESIGN_SELF_SERVE` from the staging MCP host before applying these settings.

1. Sign in directly as the provider organization. Use the LearnCard SDK to create a dedicated grant with scope `recognition:session:design:<learner-profile-id>:<weekly-limit>`. The limit is a whole number from one to five. Obtain the Brain API token for that grant and store it securely on the staging MCP host.
2. Set `RECOGNITION_SESSION_DESIGN_GRANT_ID` in the **Brain staging runtime bundle** to the resulting grant ID. Set `RECOGNITION_SESSION_DESIGN_RECIPIENT_DID` to the learner's current profile controller DID as stored in Brain. Set `RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID`, `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID`, and `RECOGNITION_PILOT_CLIENT_ID` to the enrolled provider, learner, and exact CIMD client. Reload Brain after the staging bundle syncs.
3. On the **staging MCP host**, stage the enrollment as persistent Fly secrets. In an operator-managed secrets file outside the repository, set `RECOGNITION_SESSION_DESIGN_GRANT_ID` to the same grant ID, `RECOGNITION_SESSION_DESIGN_BRAIN_TOKEN` to its token, `RECOGNITION_SELF_SERVE=true`, and the matching `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID` and `RECOGNITION_PILOT_CLIENT_ID`. Keep the existing self-serve settings in the Fly secret store too, so the enrollment survives automated staging deploys. Run `fly secrets import --stage --app mcp-learncard-staging < "$RECOGNITION_SECRETS_FILE"`, then deploy the MCP host.
4. Reconnect from ChatGPT as the enrolled learner and choose **Allow badge creation and offers**. Install the [host-neutral skill](./skills/recognize-demonstrated-skill/SKILL.md) or use its instructions in the host. The signed-in connection exposes the single design-and-offer tool. The provider's grant sets the learner and weekly cap.
5. Run the [walkthrough](./SKY-SLEUTH.md). Revoke the dedicated grant after the pilot and verify that an already connected client cannot request another award.
