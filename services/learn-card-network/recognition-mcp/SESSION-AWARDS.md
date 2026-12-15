# Session awards pilot

A connected learning agent can offer an earned badge as soon as a learner demonstrates the provider’s published criteria. A learner can simply ask for help with a skill. The agent decides when to offer the badge based on the learner’s work. The provider owner sets the approval policy in advance. LearnCard still verifies the award and requires the learner to sign in and accept it.

## Enroll a disposable pilot

1. The provider publishes one badge with clear assessment criteria and creates a dedicated grant with the `recognition:draft:<badge ID>` scope. Use a separate grant from the tutor and scheduled nomination integrations.
2. Use the [operator-enrolled staging configuration](./STAGING.md#prepare-the-enrollment) to bind the learner’s verified OAuth subject, the pilot client, the badge, and the exact grant. Set `RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID` on the MCP host to the enrolled learner’s LearnCard profile ID. This optional setting enables `award_session_badge` for that connection. Set Brain’s `RECOGNITION_SESSION_AWARD_GRANT_ID` to the same grant ID and keep the Brain token in the host’s credential store.
3. Have the connected pilot agent call `draft_recognition` for the enrolled learner and `prepare_recognition_batch` with that draft ID to create the first review. The provider owner opens the review in LearnCard, enables automatic approval in **Session award settings**, and confirms the badge revision, the same learner, and a weekly limit. The policy applies to future nominations. The owner can update it or turn it off in LearnCard.
4. Include the badge’s published criteria in the agent’s session instructions. Ask the agent to teach the skill, assess a fresh example the learner completes independently, and offer recognition when the evidence meets the criteria.

This tool is available on the operator-enrolled pilot host. A live test in ChatGPT or Claude still requires that host and the test learner to be enrolled. Self-serve connections continue to use provider review. Scheduled nominations have their own grant and approval policy.

## Award during a learning session

For an Everyday Percentages badge, the learner might ask, “Can we practice figuring out a tip?” After a lesson and one independently solved example, the agent can call `award_session_badge` with a short account of what the learner demonstrated.

```json
{
    "assessmentId": "63709cfb-32c4-4797-a341-496021d11449",
    "assessmentEvidence": "The learner independently found 15% of $80 by adding $8 and $4, then explained why 5% is half of 10%."
}
```

Use specific, observable facts in at most 500 characters. Omit private transcript excerpts and personal details. The host supplies the enrolled badge and recipient. Generate a fresh UUID for each completed assessment, even if the evidence summary matches an earlier assessment. Reuse that UUID and the exact evidence text when retrying the same assessment.

- **Ready to claim.** When LearnCard returns a claim link, the agent can say, “You worked out the tip on your own. Your Everyday Percentages badge is ready to claim in LearnCard.” Share the claim link with the learner. They sign in and accept, and the provider’s registered signing authority signs at acceptance.
- **Pending review.** If LearnCard sends the nomination for provider review, tell the learner it is pending. The provider receives the review alert and can act in LearnCard.

The provider’s standing approval applies to the confirmed badge revision, learner identity, and weekly limit. Freeform designs need a separate provider authorization.
