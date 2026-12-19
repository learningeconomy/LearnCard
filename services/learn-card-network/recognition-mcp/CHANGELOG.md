# @learncard/recognition-mcp

## 0.1.0

### Minor Changes

- [#2329](https://github.com/learningeconomy/LearnCard/pull/2329) [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227) Thanks [@goblincore](https://github.com/goblincore)! - Let the enrolled staging sender connect a LearnCard wallet once and confirm personal badge sends to LearnCard usernames or email addresses from the preview card in ChatGPT.

- [#2329](https://github.com/learningeconomy/LearnCard/pull/2329) [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227) Thanks [@goblincore](https://github.com/goblincore)! - Let users preview a personal badge addressed by email in Recognition MCP and confirm the email delivery in LearnCard.

- [#2335](https://github.com/learningeconomy/LearnCard/pull/2335) [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950) Thanks [@goblincore](https://github.com/goblincore)! - Let personal Recognition connections preview, save, and reuse badge templates with separate consent and a confirmation for each save or send.

- [#2328](https://github.com/learningeconomy/LearnCard/pull/2328) [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a) Thanks [@goblincore](https://github.com/goblincore)! - Preview personal badges in a Recognition MCP client and confirm delivery with the sender’s LearnCard wallet.

### Patch Changes

- [#2325](https://github.com/learningeconomy/LearnCard/pull/2325) [`359825c3f7cd7a2a3bd981f1eeed7c09215bcbc3`](https://github.com/learningeconomy/LearnCard/commit/359825c3f7cd7a2a3bd981f1eeed7c09215bcbc3) Thanks [@goblincore](https://github.com/goblincore)! - Let agent hosts schedule badge nominations and use the existing LearnCard approval flow. The provider submission command rejects duplicate nominations for the same recipient and badge before it saves any drafts.

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`f47a0b30b560ef155253cff9091a26defe0631d5`](https://github.com/learningeconomy/LearnCard/commit/f47a0b30b560ef155253cff9091a26defe0631d5), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a)]:
    - @learncard/types@7.7.0
    - @learncard/helpers@2.2.0
    - @learncard/mcp@1.2.0
    - @learncard/network-brain-client@3.2.2

## 0.0.6

### Patch Changes

- [#2320](https://github.com/learningeconomy/LearnCard/pull/2320) [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8) Thanks [@goblincore](https://github.com/goblincore)! - Let an enrolled learner authorize session badge offers through the existing staging Recognition connector. LearnCard limits the connection to the provider's approved badge and lets the learner decide whether to claim it.

- [#2315](https://github.com/learningeconomy/LearnCard/pull/2315) [`f8cb2fbf861ceddbb8fda26f0047bf7810fcb4d5`](https://github.com/learningeconomy/LearnCard/commit/f8cb2fbf861ceddbb8fda26f0047bf7810fcb4d5) Thanks [@goblincore](https://github.com/goblincore)! - Use plain language for badge designs, publication, and nominations in Recognition MCP tools and skills.

- [#2317](https://github.com/learningeconomy/LearnCard/pull/2317) [`8855e3aac796f994254d3f60662b57524d25dedd`](https://github.com/learningeconomy/LearnCard/commit/8855e3aac796f994254d3f60662b57524d25dedd) Thanks [@goblincore](https://github.com/goblincore)! - Let an enrolled learning agent offer a badge during a conversation using its assessment evidence. LearnCard checks the provider’s approval policy and gives the learner a claim action when eligible.

- [#2316](https://github.com/learningeconomy/LearnCard/pull/2316) [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e) Thanks [@goblincore](https://github.com/goblincore)! - Let an organization owner opt in to automatic badge approval for an enrolled chat pilot. A matching nomination becomes claimable during the conversation, and the recipient accepts it in LearnCard.

- [#2322](https://github.com/learningeconomy/LearnCard/pull/2322) [`df3ddef81e6ef1f0fb9796170da01aac2fec4afe`](https://github.com/learningeconomy/LearnCard/commit/df3ddef81e6ef1f0fb9796170da01aac2fec4afe) Thanks [@goblincore](https://github.com/goblincore)! - Add a learner consent option for new badge offers through the staging Recognition connector. The enrolled learning skill can design and offer a badge based on the learner's work in chat.

- [#2324](https://github.com/learningeconomy/LearnCard/pull/2324) [`8474dfb0b5e07f5efd454c13fa998d9f8f446c8b`](https://github.com/learningeconomy/LearnCard/commit/8474dfb0b5e07f5efd454c13fa998d9f8f446c8b) Thanks [@goblincore](https://github.com/goblincore)! - Let staging learners opt in to conversation badge offers from an enrolled chat client. Learners can finish account setup and return to consent, then claim badges in their own LearnCard wallet.

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/mcp@1.1.1
    - @learncard/helpers@2.1.5
    - @learncard/network-brain-client@3.2.1

## 0.0.5

### Patch Changes

- [#2304](https://github.com/learningeconomy/LearnCard/pull/2304) [`d186529052398cea7acb7b32f9b6c78f4c445a9b`](https://github.com/learningeconomy/LearnCard/commit/d186529052398cea7acb7b32f9b6c78f4c445a9b) Thanks [@goblincore](https://github.com/goblincore)! - Support reviewing Recognition nominations from Claude as well as ChatGPT. Review cards wait for link and approval confirmations, handle declined links, and follow the chat theme. The LearnCard review page uses wording that fits either chat app.

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/network-brain-client@3.2.0
    - @learncard/helpers@2.1.4

## 0.0.4

### Patch Changes

- Updated dependencies [[`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7)]:
    - @learncard/types@7.4.0
    - @learncard/network-brain-client@3.1.3
    - @learncard/helpers@2.1.3

## 0.0.3

### Patch Changes

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/helpers@2.1.2
    - @learncard/network-brain-client@3.1.2

## 0.0.2

### Patch Changes

- Updated dependencies [[`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/types@7.2.0
    - @learncard/network-brain-client@3.1.1

## 0.0.1

### Patch Changes

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`85310a5b883bfb9fb251e9ea137a28af91b09814`](https://github.com/learningeconomy/LearnCard/commit/85310a5b883bfb9fb251e9ea137a28af91b09814), [`ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2`](https://github.com/learningeconomy/LearnCard/commit/ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c)]:
    - @learncard/types@7.1.0
    - @learncard/mcp@1.1.0
    - @learncard/network-brain-client@3.1.0
