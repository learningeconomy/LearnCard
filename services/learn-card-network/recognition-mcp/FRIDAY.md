# Scheduled badge nominations

In a connected chat, ask the agent to create badges from your rubric, show you the L4 design, and scan merged PRs every Friday for nominations to review. The agent uses its host's scheduler for the recurrence and its approved repository connection for the scan. For the scheduled task, agree on the time zone, repositories, review window, rubric, LearnCard profile mapping, and reviewer. Friday is the example cadence. A scheduled task can submit nominations whenever its host runs it.

## Run from an agent

1. Connect the approved PR source and the Recognition MCP. Authorize the agent for the badge templates it can use and load the [engineering recognition skill](./skills/draft-engineering-recognition/SKILL.md). If the host cannot use both connections in a scheduled task, the same instructions work interactively.
2. Ask the agent to use the host's scheduler to review the agreed PRs. The agent applies the rubric, verifies the nominees' profile mappings, and uses shareable PR links as evidence. Tell the agent where to deliver each review.
3. On each run, the agent saves nominations with `draft_recognition`, then groups them with `prepare_recognition_batch`. The agent keeps the draft and batch receipts in private task state and shares the returned review card or link for pending nominations. Human review is the default.
4. Open the card, select the nominations, and connect the selection as a signed-in LearnCard reviewer. Return to the card to approve or complete the review from the link. Each approved recipient can choose to claim their badge in LearnCard. The organization's registered signing authority signs on claim.

Use a stable idempotency key and the same nomination inputs for retries. A draft can be assembled for one hour. An assembled batch stays open for review for 24 hours. A recipient's claim link remains valid for 24 hours after approval.

## Run the local proof

Run this command from the Recognition MCP package:

```sh
bun run test:integration test/brain-integration.spec.ts
```

The fixture starts local Brain, Redis, and Neo4j and submits a test nomination to the same Brain routes. It checks receipt recovery after a retry and verifies the recipient receives no badge before approval. To exercise approval, notifications, and signing on claim:

```sh
LEARNCARD_RECOGNITION_CLAIM_DEMO=1 bun run test:integration test/brain-integration.spec.ts --testTimeout 150000
```

## Configure approval in LearnCard

For a provider that wants automatic approval, use its dedicated scheduler integration. The integration may use the command below to submit nominations already selected by the authorized agent or another approved workflow. The command signs and submits nominations for the provider’s configured grant. It runs on demand and takes one private JSON file with a `binding` and a `nominations` array of 1 to 20 entries. Use this shape:

```json
{
    "binding": {
        "clientId": "organization-scheduler",
        "grantId": "exact-draft-grant-id"
    },
    "nominations": [
        {
            "boostId": "abccba00-6dc8-429f-98ec-5735f85841ff",
            "recipientProfileId": "example-profile",
            "evidenceRefs": ["https://github.com/example/engineering/pull/42"],
            "idempotencyKey": "6b95f27832a1c1a280c126c71f627533db95f26980f85dadb822aa16aaf3b030"
        }
    ]
}
```

```sh
bun --conditions=development scripts/submit-nominations.ts nominations.json
```

Include each recipient and badge pair at most once per submission. Combine the supporting evidence in that entry and use one idempotency key for it. The command rejects duplicate pairs before writing any drafts.

Set `RECOGNITION_NOMINATION_BRAIN_URL`, `RECOGNITION_NOMINATION_DRAFT_TOKEN`, and, for automatic approval, `RECOGNITION_NOMINATION_RUN_SECRET` on the integration. Existing integrations can still use the corresponding `RECOGNITION_FRIDAY_*` variables. Brain's `RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID` must match the dedicated draft grant ID to send the provider's review alerts. For automatic approval, store the same randomly generated 32-byte secret in the integration and in Brain's `RECOGNITION_FRIDAY_RUN_SECRET`, encoded as 64 lowercase hexadecimal characters. Brain verifies the signed operation and input, exact grant, and two-minute freshness. Ordinary agent requests and unsigned submissions still need human approval.

The provider owner opens **Approval settings** from a verified batch, selects the badge revisions and eligible recipients, and sets a weekly limit. Settings apply to future nominations. The owner can change the settings or return to manual approval at `/recognition/approval-settings`. The quota starts Monday at 00:00 UTC and counts approvals from earlier versions of the policy during that week.

Nominations outside the policy or over the limit remain available for review. The owner receives an alert for automatic approvals and can inspect them in the signed-in batch. Brain records the approving grant policy and owner before exposing the approval. The audit record survives claim expiry and policy edits.
