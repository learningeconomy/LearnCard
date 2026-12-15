# Sky Sleuth staging walkthrough

The learner comes to chat for help understanding a night-sky observation. The agent can recognize the learner’s reasoning and design and offer a badge during that conversation. The learner decides whether to claim it in LearnCard.

See [Offer badges during a conversation](./CONVERSATION-BADGES.md) to try other topics on the same connection.

## Prepare the session

1. Use an enrolled staging client, one test learner, and a provider organization with a registered signing authority. Have the provider authorize badge creation and offers for that learner with a weekly limit of one to five.
2. Follow [the staging enrollment steps](./STAGING.md#enable-creation-and-offers-during-a-conversation), then sign in as the enrolled learner and connect Recognition MCP. Confirm the connection advertises `create_and_offer_session_badge`. Load the [Recognize a demonstrated skill](./skills/recognize-demonstrated-skill/SKILL.md) skill or use its instructions in the client’s workflow configuration.
3. Use the synthetic description below. Keep the sample free of personal details and treat it as a fictional observation.

## Run the conversation

The learner opens with a genuine question:

> My friend thinks this light was something strange. Can you help me figure out what we’re looking at? In the clip, a light drifts sideways when the phone pans and disappears near the edge. The clip was shot through a window.

The agent can explain that panning complicates the apparent motion and that both a distant moving light and a reflection are plausible. Let the learner build on that in their own words. For example:

> I’d take two time-matched recordings, one indoors and one outside. If both show the light moving against the same background, I’d lean toward something in the sky. If it only appears in the indoor clip and shifts with the phone, I’d lean toward a reflection. I’d still need more evidence to say it was an aircraft.

The agent can offer a badge when the learner compares plausible explanations, proposes an observation that would help distinguish them, and explains the remaining uncertainty.

An example tool request:

```json
{
    "assessmentId": "f2ae22c9-7322-4dcd-a547-4230d6af73c8",
    "assessmentEvidence": "Compared a distant moving light with a window reflection, proposed time-matched recordings indoors and outside, and explained which results would support each explanation.",
    "template": {
        "name": "Sky Sleuth",
        "description": "Compare explanations for an observation and identify evidence that could distinguish them.",
        "criteria": {
            "narrative": "Compare two plausible explanations, propose a way to distinguish them, and explain what remains uncertain."
        }
    }
}
```

Generate a new UUID for the actual assessment. Keep the tool call in the background. When the result includes `claimUrl`, the agent can say “You worked out what would help separate a reflection from something in the sky. Your **Sky Sleuth** badge is ready to claim in LearnCard.”

## Verify the result

- Follow the returned claim with the signed-in learner, accept it, and open the badge in their wallet. Check the badge design, provider attribution, and AI assessment disclosure.
- With an ordinary draft connection, confirm the client still discovers its usual nomination tools. With the enrolled connection, verify that an exact retry returns the same offer and that the provider’s weekly limit is enforced.
- For the recording, begin with the learner’s question, capture the award offer in chat, and finish with the badge open in LearnCard. Keep the surrounding app visible and omit test sign-in details and claim URLs from shared evidence.
