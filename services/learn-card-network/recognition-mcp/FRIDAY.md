# Friday nominations

The Friday job reads an exported merged-PR snapshot, drafts eligible nominations, and saves one batch for human review. It uses the exact Recognition draft grant for the configured badge template. With Friday notifications enabled, LearnCard alerts the provider's owner and named delegate when the batch is ready.

## Run the local proof

Run this command from the Recognition MCP package.

```sh
bun run test:integration test/brain-integration.spec.ts
```

The test starts local Brain, Redis, and Neo4j and runs the runner at a simulated Friday slot with a synthetic PR. It retries after the original response was lost, checks the same draft ID and batch, and verifies that the intended recipient receives no badge before approval.

To verify in-card approval, test notifications, and signing on claim, run:

```sh
LEARNCARD_RECOGNITION_CLAIM_DEMO=1 bun run test:integration test/brain-integration.spec.ts --testTimeout 150000
```

## Run with a merged-PR export

Set `RECOGNITION_FRIDAY_BRAIN_URL` to the Brain tRPC endpoint and provide the exact draft grant's token in `RECOGNITION_FRIDAY_DRAFT_TOKEN`. The schedule JSON identifies the repository, UTC hour, published badge template, rubric label, and approved mapping from GitHub logins to LearnCard profiles.

Set Brain's `RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID` to that same dedicated draft grant ID. Use this grant for the schedule. The runner can retry batch submission if the review notification fails to enqueue.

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

When the command reports `awaiting_approval`, the reviewer can open the LearnCard notification or ask a connected chat app, such as ChatGPT or Claude, to open the returned batch ID. In the card, select the nominees, connect the exact selection as a signed-in LearnCard reviewer, and return to the card to approve. The connection lasts up to five minutes. Each approved recipient can open their LearnCard claim notification and accept the badge.
