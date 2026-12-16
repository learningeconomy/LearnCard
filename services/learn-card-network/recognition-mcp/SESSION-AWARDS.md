# Session awards pilot

A connected learning agent can offer an earned badge as soon as a learner demonstrates the provider’s published criteria. A learner can simply ask for help with a skill. The agent decides when to offer the badge based on the learner’s work. The provider owner sets the approval policy in advance. LearnCard still verifies the award and requires the learner to sign in and accept it.

## Enroll a disposable pilot

1. The provider publishes one badge with clear assessment criteria and creates a dedicated grant with the `recognition:draft:<badge ID>` scope. Use a separate grant from the tutor and scheduled nomination integrations.
2. Use [session enrollment on the existing staging connector](./STAGING.md#enable-a-session-award-for-one-learner). The learner signs in to LearnCard from ChatGPT and allows badge offers for the named badge.
3. Have the agent submit one practice assessment with `award_session_badge`. Open the resulting review notification as the provider owner. In **Session award settings** for that batch, enable automatic approval and confirm the badge revision, learner, and weekly limit. The policy applies to fresh assessments. The owner can update it or turn it off in LearnCard.
4. Include the badge’s published criteria in the agent’s session instructions. Ask the agent to teach the skill, assess a fresh example the learner completes independently, and offer recognition when the evidence meets the criteria.

The operator-enrolled host also supports this tool. A live test requires an enrolled learner. Ordinary self-serve connections use provider review. Scheduled nominations have their own grant and approval policy.

## Award during a learning session

For a **Dino Track Detective** badge, give the learner two fictional fossil cases. In the practice case, a boot print cuts into the rim of an animal track. Ask which impression came later and explain how the overlap gives a clue. Then give a fresh case without revealing the answer.

> At Fern Creek, a large three-toed print cuts through the edge of a smaller print. The museum label says a T. rex chased a smaller dinosaur. What can you actually tell from the tracks?

Award the badge if the learner independently identifies the large print as later, cites the broken edge as evidence, and explains at least one limit of the clue. The overlap alone leaves the species, elapsed time, and chase unknown. The agent can then call `award_session_badge` with a short account of what the learner demonstrated.

```json
{
    "assessmentId": "63709cfb-32c4-4797-a341-496021d11449",
    "assessmentEvidence": "The learner explained that the large print came later because it cuts the smaller print's edge. They also explained that the overlap cannot establish a T. rex chase."
}
```

Use specific, observable facts in at most 500 characters. Omit private transcript excerpts and personal details. The host supplies the enrolled badge and recipient. Generate a fresh UUID for each completed assessment, even if the evidence summary matches an earlier assessment. Reuse that UUID and the exact evidence text when retrying the same assessment.

- **Ready to claim.** When LearnCard returns a claim link, the agent can say, “Case closed. You read the tracks and caught the museum’s overclaim. Your Dino Track Detective badge is ready to claim in LearnCard.” Share the claim link with the learner. They sign in and accept, and the provider’s registered signing authority signs at acceptance.
- **Pending review.** If LearnCard sends the nomination for provider review, tell the learner it is pending. The provider receives the review alert and can act in LearnCard.

The provider’s standing approval applies to the confirmed badge revision, learner identity, and weekly limit. Freeform designs need a separate provider authorization.
