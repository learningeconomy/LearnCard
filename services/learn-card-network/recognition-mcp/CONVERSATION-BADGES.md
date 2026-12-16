# Offer badges during a conversation

A learning app can offer a badge when a learner demonstrates a skill in ordinary chat. The agent can spot the moment, design a badge that fits, and offer it while continuing the conversation. The learner chooses whether to claim it in LearnCard.

## Connect your chat client

1. Ask the LearnCard pilot operator for the Recognition MCP URL and the enrolled chat client. The operator sets the issuing organization, eligible learners, and weekly offer limits once for the pilot. See the [staging enrollment runbook](./STAGING.md#enable-creation-and-offers-during-a-conversation).
2. Connect from that chat client and sign in to your own LearnCard account. Choose **Allow badge creation and offers**. First-time users can create a LearnCard account and profile from the sign-in flow, then return to the consent screen. Reconnect if the staging session expires.
3. Load [Recognize a demonstrated skill](./skills/recognize-demonstrated-skill/SKILL.md) or paste its instructions into your agent’s configuration. Check that the connection lists `create_and_offer_session_badge`. If it shows only the nomination tools, check the enrollment and reconnect.

## Try a new topic

Add a short instruction to the agent before starting the conversation. Describe what you want the learner to demonstrate in their own words or work. Topic and evidence criteria live in the agent’s instructions. The same enrolled connection works across topics, with one provider setup and badges designed as the learner demonstrates each skill.

Use this instruction for a bread-making coach:

> Help the learner figure out why a loaf rose slowly. If they independently propose changing only proofing temperature and describe how they’d compare rise after the same amount of time, offer a badge that describes what they demonstrated. Keep helping with the bread either way.

The learner could start with “My dough barely rose overnight. How could I find out whether my kitchen was too cold?” Wait until they explain a comparison in their own words. For example, they might split the dough, keep one half warmer, and mark how high both halves rise after an hour. A badge such as **Bread Proofing Investigator** can recognize that work.

| Topic                  | What the learner could demonstrate                                                                       | Possible badge               |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Bread making           | Vary one condition and explain how to measure the rise.                                                  | Bread Proofing Investigator  |
| Street photography     | Explain how a crop separates the subject from the background and compare two versions at thumbnail size. | Visual Composition and Depth |
| Night-sky observations | Compare two explanations for a light and propose an observation that could distinguish them.             | Sky Sleuth                   |

Each badge name is an example. To let the agent notice skills across subjects, give it an evidence standard such as “Offer a badge when the learner independently explains a choice, tests an idea, or improves a piece of work with a clear reason.” The agent should wait for evidence from the learner before making an offer.

## Check the experience

Start with a question about the topic. When the learner demonstrates the skill and LearnCard returns a claim link, the agent can say “You worked out a fair way to compare two proofing temperatures. Your **Bread Proofing Investigator** badge is ready to claim in LearnCard.” Open the link as that learner, accept the offer, and find the badge under **Passport → Achievements**. The provider’s registered signing authority signs at claim time. A different topic uses the same steps and shares the same weekly limits.

Use a fresh conversation that stays at the level of asking for advice to check that the agent keeps helping without offering a badge. If you need the exact tool payload, see the [Sky Sleuth walkthrough](./SKY-SLEUTH.md). If the provider wants a published badge with fixed criteria, use the [session awards pilot](./SESSION-AWARDS.md).
