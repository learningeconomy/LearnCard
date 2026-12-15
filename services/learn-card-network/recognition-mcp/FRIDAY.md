# Friday nominations

The Friday job reads an exported merged-PR snapshot, drafts eligible nominations, and saves one batch. It uses the exact Recognition draft grant for the configured badge template. Human approval is the default. With Friday notifications enabled, LearnCard alerts the provider's owner and named delegate when nominations need review.

## Run the local proof

Run this command from the Recognition MCP package.

```sh
bun run test:integration test/brain-integration.spec.ts
```

The test starts local Brain, Redis, and Neo4j and runs the runner at a simulated Friday slot with a synthetic PR. It retries after the original response was lost, checks the same draft ID and batch, and verifies that the intended recipient receives no badge before approval.

To verify manual card approval, optional automatic approval, notifications, and signing on claim, run:

```sh
LEARNCARD_RECOGNITION_CLAIM_DEMO=1 bun run test:integration test/brain-integration.spec.ts --testTimeout 150000
```

The automatic approval test uses a locked badge, a signed-in owner, and a one-badge weekly limit. It checks that the previous batch and interactive nominations stay manual, a scheduler-authorized nomination can be approved automatically, and only the intended learner can claim it.

## Run with a merged-PR export

Set `RECOGNITION_FRIDAY_BRAIN_URL` to the Brain tRPC endpoint and provide the exact draft grant's token in `RECOGNITION_FRIDAY_DRAFT_TOKEN`. The schedule JSON identifies the repository, UTC hour, published badge template, rubric label, and approved mapping from GitHub logins to LearnCard profiles.

Set Brain's `RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID` to that same dedicated draft grant ID. Use this grant for the schedule. The runner can retry batch submission if a notification fails to enqueue.

For automatic approval, configure `RECOGNITION_FRIDAY_RUN_SECRET` in both Brain and the Friday runner. Use the same randomly generated 32-byte value encoded as 64 lowercase hexadecimal characters. Keep the key in the two service secret stores. The runner signs the grant, operation and validated request body. Brain checks each proof within a two-minute window before using the owner's automatic approval settings. Use HTTPS outside local development. Deploy the updated Brain and Friday runner together. Requests that omit the proof go to human review.

```json
{
    "id": "engineering-recognition",
    "hourUTC": 15,
    "repository": "example/engineering",
    "boostId": "abccba00-6dc8-429f-98ec-5735f85841ff",
    "nominationLabel": "recognition:l4",
    "contributorProfiles": { "contributor": "example-profile" },
    "binding": { "clientId": "recognition-client", "grantId": "exact-draft-grant-id" }
}
```

The export is an array of trusted merge records. The configured label should reflect the organization's rubric. Each marked PR contributes one canonical evidence link. Multiple PRs for the same profile produce one nomination.

```json
[
    {
        "repository": "example/engineering",
        "number": 42,
        "mergedAt": "2026-12-03T15:00:00Z",
        "authorLogin": "contributor",
        "labels": ["recognition:l4"]
    }
]
```

```sh
bun --conditions=development scripts/run-friday.ts schedule.json merged-prs.json /path/to/private-state
```

A job may invoke this command during the 30 minutes starting at the configured Friday hour. It considers merges from the previous Friday slot up to the current slot and caps the batch at 20 profiles. The private state directory preserves the selected evidence and the completed batch across retries. A loopback instance can simulate time by setting `RECOGNITION_FRIDAY_TEST_NOW` to an ISO timestamp.

The 30-minute scheduler window applies to preparing the batch. A standalone nomination is available for assembly for one hour after it is drafted. Once assembled, the batch remains open for review and approval for 24 hours. Each claim link remains valid for 24 hours after that nomination is approved.

An exact retry keeps the original nomination ID and expiration. Reusing the same idempotency key with different evidence, a different recipient, or a different template returns a conflict.

## Configure approval in LearnCard

To enable automatic approval, sign in as the organization owner and open **Approval settings** from a verified Friday batch. Choose the published badge designs and eligible recipients from the reviewed batch, then set a weekly limit. If a badge design changes, review the new version before the schedule can approve it again. The settings apply to new nominations made by the authorized Friday runner. The owner can return to **Approval settings** at `/recognition/approval-settings` at any time to change the limit or switch back to manual approval. The limit counts approvals from Monday at 00:00 UTC, including any approvals already made that week under a previous version of the settings.

The runner reports `awaiting_approval` when some nominations still need review and `approved` when all are approved. If any nominations are already approved, `batch.approvedCount` gives their count. Out-of-policy and over-limit nominations still appear in the review queue.

For nominations that need review, open the LearnCard notification or ask a connected chat app, such as ChatGPT or Claude, to open the returned batch ID. In the card, select the nominees, connect the exact selection as a signed-in LearnCard reviewer, and return to the card to approve. The connection lasts up to five minutes.

Each approved recipient receives a LearnCard claim notification. Brain uses the organization's registered signing authority when the intended recipient accepts the badge.

When a batch has automatic approvals, the owner receives one LearnCard alert that opens the signed-in batch review, where automatic approvals are marked. Brain records the draft ID, policy ID and version, owner DID and approval time in Neo4j before exposing the approval or claim. That record survives claim expiry and policy edits. If the audit write fails, retrying saves the same approval and keeps the original claim and weekly quota.
