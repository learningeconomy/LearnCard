# Recognition MCP staging pilot

The staging host serves one published badge from one LearnCard organization to one pre-registered OAuth client. It can list the badge, draft a nomination, and return a link to the signed-in LearnCard batch review page. Use disposable staging accounts and sample evidence for the pilot.

## Prepare the enrollment

1. As the staging organization's owner, publish one badge and create a Brain API grant with only `recognition:draft:<badge-template-uuid>`. Store the issued Brain token in the host's secret store. Use the organization's chosen reviewer account when opening the review link.
2. Register one public Authorization Code + PKCE client on a Recognition-compatible staging issuer. For the MCP Inspector CLI, register `http://127.0.0.1:6276/oauth/callback` as its exact redirect URI.
3. Configure that issuer to authenticate the enrolled LearnCard DID, collect consent for `recognition:draft`, and bind the resulting authorization code to this resource, registered client, and exact Brain grant. The issuer must derive the grant from the operator-managed enrollment. It publishes its discovery metadata and JWKS alongside its OAuth endpoints.

The current AI Passport OAuth flow issues Passport scopes and uses the client ID as the token audience. Recognition expects an RFC 9068 access token from the configured issuer, with an asymmetric `RS256`, `PS256`, or `ES256` signature and a JWT type of `at+jwt` or `application/at+jwt`. The signed payload must contain the exact issuer as `iss`, the canonical Recognition resource URL as a single string `aud`, the verified LearnCard DID as `sub`, and `iat`, `exp`, and `jti`. The signed `client_id`, `grant_id`, and `scope` must match the enrollment and the single `recognition:draft` scope. Use a separate signing key for this authorization flow.

The MCP host checks the token against the configured signing keys and enrollment. Before each authorized MCP request it rechecks the Brain grant and confirms that the grant exposes only the enrolled badge. This catches a revoked, replaced, or broadened grant while the OAuth token is still valid.

## Configure and deploy the host

| Setting                          | Value                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| `RECOGNITION_RESOURCE_URL`       | Dedicated public HTTPS root URL, with a trailing slash in the issuer's audience policy |
| `RECOGNITION_OAUTH_ISSUER_URL`   | Exact issuer identifier from the authorization server's metadata                       |
| `RECOGNITION_OAUTH_JWKS_URL`     | HTTPS JWKS endpoint on the issuer's origin                                             |
| `RECOGNITION_PILOT_SUBJECT`      | Verified LearnCard DID from the issuer's enrollment                                    |
| `RECOGNITION_PILOT_CLIENT_ID`    | Pre-registered public client ID                                                        |
| `RECOGNITION_PILOT_REDIRECT_URI` | Exact callback registered at the issuer                                                |
| `RECOGNITION_PILOT_GRANT_ID`     | The Brain draft grant's ID                                                             |
| `RECOGNITION_PILOT_BRAIN_TOKEN`  | The private credential for that grant, injected as a Fly secret                        |
| `RECOGNITION_PILOT_BOOST_ID`     | UUID of the published badge template                                                   |

The stage entrypoint pins Brain to `https://staging.network.learncard.com/trpc` and review links to `https://staging.learncard.ai`. Fly uses port 8080. An operator with access to the staging organization supplies the issuer, Fly app, and enrollment settings before deploying. Use Fly secrets for the private token and keep the enrollment values out of Git.

Build the image or deploy to the assigned Fly app from the repository root.

```sh
docker build -f services/learn-card-network/recognition-mcp/Dockerfile.staging \
    -t learncard-recognition-mcp:staging .
```

```sh
fly deploy . --app "$RECOGNITION_STAGING_FLY_APP" \
    --config services/learn-card-network/recognition-mcp/fly.staging.toml \
    --dockerfile services/learn-card-network/recognition-mcp/Dockerfile.staging
```

## Run the staging check

1. With the enrolled host and issuer online, fetch `/.well-known/oauth-protected-resource` on the MCP origin. Check that the resource exactly matches the configured audience, the authorization server matches the configured issuer, and the supported scope is `recognition:draft`. Fetch authorization metadata at the advertised issuer and confirm its issuer identity and PKCE support.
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
