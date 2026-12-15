# Session awards pilot

A connected agent can tell the learner a badge is ready during the conversation. For example, after a new example confirms the learner can calculate a percentage, the agent can say, “You worked out the tip on your own. Your Percentages badge is ready to claim in LearnCard.”

## Enroll a disposable pilot

1. The provider creates and publishes a badge with the assessment criteria. Create a dedicated grant for that one badge using the existing `recognition:draft:<badge ID>` scope. Use a different grant from any tutor or Friday runner grant.
2. For the operator-enrolled Recognition server, bind the intended test learner’s verified OAuth subject, the pilot client, and the exact badge and grant. See the [staging configuration](./README.md). Set Brain’s `RECOGNITION_SESSION_AWARD_GRANT_ID` to this grant ID. Keep the Brain token in the server configuration.
3. Have the connected pilot agent draft a nomination for the test learner and prepare its review. The provider owner opens the review in LearnCard and uses **Session award settings** to confirm the badge version, learner, and weekly limit. It applies to future nominations. The owner can update or turn off the policy from the settings page.
4. Begin a new learning session and assess a fresh example. After a successful check, the agent drafts one nomination with a private 64-character lowercase hexadecimal idempotency key. It reuses that key when retrying the same assessment, then calls `prepare_recognition_batch` with the returned draft ID. After LearnCard confirms approval, use the **Claim badge** action or the returned LearnCard link. The learner signs in and accepts the badge. The provider’s registered signing authority signs at acceptance.

The scheduled Friday runner keeps its own grant and policy. Existing self-serve connections continue to use review. The enrolled grant grants no authoring capability, and approval stays bound to the confirmed badge revision, learner identity, and weekly limit. Any separate freeform badge design experience needs its own provider authorization.
