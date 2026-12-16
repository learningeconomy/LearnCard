# Recognition in ChatGPT

To use Claude, start here and then follow the [Claude pilot](./CLAUDE-PILOT.md).

The pilot uses a synthetic organization, test accounts, and a registered test signing authority. Brain, Redis, and Neo4j run locally. The temporary HTTPS connection exposes the pilot MCP and the two test-account views. The test accounts are separate from the ChatGPT user and the fixture grants live only for this run.

## Start the pilot

The local server listens on `127.0.0.1`, which is an address only this computer can reach. ChatGPT runs remotely, so give it the temporary HTTPS address from the Cloudflare tunnel in the **Server URL** field. The tunnel forwards requests to the local Recognition service, and OAuth controls what ChatGPT can do. The temporary address stops working when the tunnel closes. A deployed app uses its hosted MCP endpoint.

1. Use the repository-pinned Bun and Node, install workspace dependencies, and make Docker available. Reserve a free loopback port and create a fresh private temp directory.
2. Set `LEARNCARD_RECOGNITION_PILOT_URL` to the exact origin of a temporary HTTPS tunnel forwarding to that port. Set `LEARNCARD_RECOGNITION_PILOT_PORT` and `LEARNCARD_RECOGNITION_PILOT_DIR` accordingly.
3. Run `LEARNCARD_RECOGNITION_CLAIM_DEMO=1 bun run test:integration test/chatgpt-pilot.spec.ts` from this package. The fixture writes `private-session.json` with disposable codes after it is ready. Keep that file private.

## Run the demo

This walkthrough uses manual approval. The [scheduled nominations guide](./FRIDAY.md) covers host scheduling and the organization's optional automatic approval settings.

1. In ChatGPT Plugins, add the temporary HTTPS root as a custom MCP server with OAuth and dynamic client registration. Continue to LearnCard Recognition and use the test organization code.
2. Start a fresh chat with the plugin and paste a synthetic engineering rubric with L3, L4, and L5 criteria. Ask “Make a badge for each level in this rubric and show me the L4 design.” After reviewing the designs, say “Looks good. Make those three badges available to award.” ChatGPT can preview, save, and publish the approved designs using their IDs in the background. Publishing keeps the badges editable by default.
3. For the pilot setup, get the published L4 badge ID from the publish tool result. Put `{"boostId":"<published L4 id>"}` in `published-l4.json` inside the private pilot directory. The fixture enrolls the exact published template in the scheduled draft grant and submits synthetic nominations through the same Brain routes an agent uses. Reconnect and consent to the draft scope after enrollment.
4. Ask ChatGPT “Show me the Friday badge nominations” and supply the batch ID from `friday-batch.json` so the pilot can open the right review card. Select nominations and choose **Review selected in LearnCard**. Sign in to LearnCard as the test reviewer, check the selected nominations and evidence, and choose **Connect to chat**. Return to the card and choose **Approve selected**. The card displays the updated status.
5. The disposable fixture exposes a test inbox at `/pilot/notifications/reviewer` and `/pilot/notifications/recipient`. These views render the Brain test notifications for the signed-in account. As the recipient, open the **Claim badge** notice and accept the badge on the claim screen. The pilot verifies the registered authority's signature and checks that the recipient has exactly one badge.

The fixture verifies the claim and terminates its temporary services. Stop the HTTPS tunnel and disconnect the disposable ChatGPT plugin after recording. The browser fixture uses dedicated test views backed by the same Brain procedures as the LearnCard app. A staging rollout uses the first-party LearnCard pages and hosted identity. For a recurring demo, configure the cadence and PR scan in the chat host using the [scheduled nominations guide](./FRIDAY.md).

## Verify the recipient’s LearnCard Passport

Run the opt-in wallet journey from the repository root on a Linux host configured for `lc verify`.

```bash
verification_dir="$(mktemp -d)"
bun run --cwd apps/learn-card-app lc verify up --dir "$verification_dir"
bun run --cwd apps/learn-card-app lc verify script \
    ../../services/learn-card-network/recognition-mcp/test/verification/recipient-wallet.ts \
    --dir "$verification_dir" --video
bun run --cwd apps/learn-card-app lc verify down --dir "$verification_dir"
```

The journey approves a fresh nomination, accepts the badge in the signed-in LearnCard app, and reopens it in Passport → Achievements after a page reload. It checks that the saved badge matches the recipient’s accepted claim and verifies the organization’s signature.
