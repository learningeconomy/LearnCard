# Friday nominations

The Friday job reads an exported merged-PR snapshot, drafts eligible nominations, and saves one batch for human review. It only uses the exact Recognition draft grant for the configured badge template. The ChatGPT connection opens the batch through the same grant. Approvers sign in separately to review and select nominations.

## Run the local proof

Run this command from the Recognition MCP package.

```sh
bun run test:integration test/brain-integration.spec.ts
```

The test starts local Brain, Redis, and Neo4j and runs the runner at a simulated Friday slot with a synthetic PR. It retries after the original response was lost, checks the same draft ID and batch, and verifies that the intended recipient receives no badge before approval.

## Run with a merged-PR export

Set `RECOGNITION_FRIDAY_BRAIN_URL` to the Brain tRPC endpoint and provide the exact draft grant's token in `RECOGNITION_FRIDAY_DRAFT_TOKEN`. The schedule JSON identifies the repository, UTC hour, published badge template, rubric label, and approved mapping from GitHub logins to LearnCard profiles.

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

When the command reports `awaiting_approval`, ask ChatGPT with the pilot Recognition app to open the returned batch ID. The app's `get_recognition_batch_status` tool shows the nominations and opens the human review flow. A recipient can claim after an authorized reviewer approves their nomination.
