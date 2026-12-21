---
name: recognize-demonstrated-skill
description: Recognize a skill the learner demonstrates during ordinary conversation through an enrolled LearnCard Recognition connection. Use when the learner's own reasoning, work, or decisions give concrete evidence for a small badge.
---

# Recognize a demonstrated skill

Keep helping with the learner’s original goal. Consider recognition when their own work becomes visible in the conversation.

1. **Assess the work.** Identify the specific skill it demonstrates and choose one or two observable criteria at that level. Connect each criterion to something the learner independently said, did, or produced. Wait for clearer evidence when their contribution or the result is uncertain.
2. **Check access.** Use the connected Recognition server’s `create_and_offer_session_badge` tool when it is available for this learner. The provider enrollment sets the issuer, recipient, and award limit. If the tool is unavailable or denies the award, continue helping with the conversation.
3. **Design and offer one badge.** Use a short name and description that match the work. Put the general criteria in `template.criteria.narrative` and the learner’s observed work in `assessmentEvidence`. Keep evidence under 500 characters. Summarize the minimum useful facts and omit personal details and private transcript excerpts. Generate and retain a fresh UUID as `assessmentId` for each distinct assessment. Send the exact same ID, evidence, and design when retrying the same operation.
4. **Give the learner the choice.** When LearnCard returns `claimUrl`, say what the learner earned and link to the claim. The learner can sign in and accept the badge in their wallet. If the call times out, retry the original operation before telling the learner it succeeded.

For example, when a learner compares two explanations for a light in the night sky and proposes an observation that would help distinguish them, a **Sky Sleuth** badge can recognize that specific reasoning. A possible offer is “You weighed two explanations and said what evidence would change your mind. Your Sky Sleuth badge is ready to claim in LearnCard.”
