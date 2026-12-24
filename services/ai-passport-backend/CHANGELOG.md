# ai-passport-backend

## 0.0.14

### Patch Changes

- Updated dependencies [[`05e8900a0edad4dfb89609cfbfcc7c8046a253fb`](https://github.com/learningeconomy/LearnCard/commit/05e8900a0edad4dfb89609cfbfcc7c8046a253fb), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227), [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950), [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a), [`359825c3f7cd7a2a3bd981f1eeed7c09215bcbc3`](https://github.com/learningeconomy/LearnCard/commit/359825c3f7cd7a2a3bd981f1eeed7c09215bcbc3)]:
    - @learncard/types@7.7.0
    - @learncard/mcp@1.2.0
    - @learncard/recognition-mcp@0.1.0
    - @learncard/network-brain-client@3.2.2
    - @learncard/init@5.0.3
    - @learncard/didkit-plugin@2.0.7

## 0.0.13

### Patch Changes

- Updated dependencies [[`8bfd3777272d7e10fcb0aa01b002a06193af42a4`](https://github.com/learningeconomy/LearnCard/commit/8bfd3777272d7e10fcb0aa01b002a06193af42a4), [`209d84b5e2d453d7444324c03ea6363b20e73b5b`](https://github.com/learningeconomy/LearnCard/commit/209d84b5e2d453d7444324c03ea6363b20e73b5b), [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8), [`f8cb2fbf861ceddbb8fda26f0047bf7810fcb4d5`](https://github.com/learningeconomy/LearnCard/commit/f8cb2fbf861ceddbb8fda26f0047bf7810fcb4d5), [`8855e3aac796f994254d3f60662b57524d25dedd`](https://github.com/learningeconomy/LearnCard/commit/8855e3aac796f994254d3f60662b57524d25dedd), [`b69188861512b411b5c1ad2427df78cb1084616e`](https://github.com/learningeconomy/LearnCard/commit/b69188861512b411b5c1ad2427df78cb1084616e), [`037ebad72b5f10dfdabfeac1d0bb72e8fb142a62`](https://github.com/learningeconomy/LearnCard/commit/037ebad72b5f10dfdabfeac1d0bb72e8fb142a62), [`df3ddef81e6ef1f0fb9796170da01aac2fec4afe`](https://github.com/learningeconomy/LearnCard/commit/df3ddef81e6ef1f0fb9796170da01aac2fec4afe), [`8474dfb0b5e07f5efd454c13fa998d9f8f446c8b`](https://github.com/learningeconomy/LearnCard/commit/8474dfb0b5e07f5efd454c13fa998d9f8f446c8b), [`76a6494f5d4ce73c01f142c3df4a265179edddf3`](https://github.com/learningeconomy/LearnCard/commit/76a6494f5d4ce73c01f142c3df4a265179edddf3), [`7e776cdd4bdf547fa371c6eaac21c7561c26744e`](https://github.com/learningeconomy/LearnCard/commit/7e776cdd4bdf547fa371c6eaac21c7561c26744e)]:
    - @learncard/types@7.6.0
    - @learncard/mcp@1.1.1
    - @learncard/recognition-mcp@0.0.6
    - @learncard/init@5.0.2
    - @learncard/network-brain-client@3.2.1
    - @learncard/didkit-plugin@2.0.6

## 0.0.12

### Patch Changes

- [#2236](https://github.com/learningeconomy/LearnCard/pull/2236) [`4ac5c193ecb6e289b7c46079c6672e035ad52cdc`](https://github.com/learningeconomy/LearnCard/commit/4ac5c193ecb6e289b7c46079c6672e035ad52cdc) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add inline tutor hints to AI Sessions. The tutor can mark an unfamiliar term or acronym as `{{term|short definition}}`, and the chat renders it as a subtly marked term with a small definition popover that opens on hover, keyboard focus, or tap. Hints are parsed in tutor output only, the incomplete-annotation cleanup runs only while the tutor message is streaming, Streamdown's default Markdown plugins (tables, strikethrough, task lists) are kept, and the popover renders inside the session modal's overlay so it appears above the modal.

    Code detection for hint annotations now uses the Markdown parser's own source ranges, so annotations inside blockquoted fences, indented code blocks, and inline code spans that cross a newline stay literal. One Escape closes every open hint at once and leaves focus where it was.

- Updated dependencies [[`54ce16f9d8949c96764a0b9d88be282e6064ca4f`](https://github.com/learningeconomy/LearnCard/commit/54ce16f9d8949c96764a0b9d88be282e6064ca4f), [`d186529052398cea7acb7b32f9b6c78f4c445a9b`](https://github.com/learningeconomy/LearnCard/commit/d186529052398cea7acb7b32f9b6c78f4c445a9b), [`2895ded47ce410659b0403239fd6c660d824305c`](https://github.com/learningeconomy/LearnCard/commit/2895ded47ce410659b0403239fd6c660d824305c)]:
    - @learncard/types@7.5.0
    - @learncard/recognition-mcp@0.0.5
    - @learncard/network-brain-client@3.2.0
    - @learncard/init@5.0.1
    - @learncard/didkit-plugin@2.0.5

## 0.0.11

### Patch Changes

- Updated dependencies [[`72b97d9018816575da590c4a320924ed2ef98b76`](https://github.com/learningeconomy/LearnCard/commit/72b97d9018816575da590c4a320924ed2ef98b76), [`6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7`](https://github.com/learningeconomy/LearnCard/commit/6fc2dd4edbd0e649af46321563d1f0e2a6cbefc7), [`191e7788779a754810992232edd7c632013a1b57`](https://github.com/learningeconomy/LearnCard/commit/191e7788779a754810992232edd7c632013a1b57)]:
    - @learncard/init@5.0.0
    - @learncard/didkit-plugin@2.0.4
    - @learncard/types@7.4.0
    - @learncard/network-brain-client@3.1.3
    - @learncard/recognition-mcp@0.0.4

## 0.0.10

### Patch Changes

- [#2195](https://github.com/learningeconomy/LearnCard/pull/2195) [`bcf415b2cbb7333b147e0dc09bdccf354a5b379d`](https://github.com/learningeconomy/LearnCard/commit/bcf415b2cbb7333b147e0dc09bdccf354a5b379d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Make the AI Sessions tutor ask one short question per turn, stop crediting vague or partly right answers until the learner states the idea precisely, and open a session with a quick check of what the learner already knows. The old "always answer every question with a question" instruction is gone.

- Updated dependencies [[`ea337166057bed7ebee4e1e1312b89d3031ce467`](https://github.com/learningeconomy/LearnCard/commit/ea337166057bed7ebee4e1e1312b89d3031ce467)]:
    - @learncard/types@7.3.0
    - @learncard/init@4.0.3
    - @learncard/didkit-plugin@2.0.3
    - @learncard/recognition-mcp@0.0.3

## 0.0.9

### Patch Changes

- Updated dependencies [[`bed313b3aba37777ae7b3cb20b19bdab98741713`](https://github.com/learningeconomy/LearnCard/commit/bed313b3aba37777ae7b3cb20b19bdab98741713)]:
    - @learncard/types@7.2.0
    - @learncard/init@4.0.2
    - @learncard/didkit-plugin@2.0.2

## 0.0.8

### Patch Changes

- Updated dependencies [[`74311059e5ec0b0af00e8be09f5243c226b58dc8`](https://github.com/learningeconomy/LearnCard/commit/74311059e5ec0b0af00e8be09f5243c226b58dc8), [`36681c3113deabdba4c9544b1667dd20c5b06ac2`](https://github.com/learningeconomy/LearnCard/commit/36681c3113deabdba4c9544b1667dd20c5b06ac2), [`85310a5b883bfb9fb251e9ea137a28af91b09814`](https://github.com/learningeconomy/LearnCard/commit/85310a5b883bfb9fb251e9ea137a28af91b09814), [`ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2`](https://github.com/learningeconomy/LearnCard/commit/ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`d8c27a75c3b049acb33937079cebb288cfc9b419`](https://github.com/learningeconomy/LearnCard/commit/d8c27a75c3b049acb33937079cebb288cfc9b419), [`244687da6f665b5b7b6ec53dface682123eeccb0`](https://github.com/learningeconomy/LearnCard/commit/244687da6f665b5b7b6ec53dface682123eeccb0), [`119b802c54cb77dd6c66b08dc6de9aecdeaefcdf`](https://github.com/learningeconomy/LearnCard/commit/119b802c54cb77dd6c66b08dc6de9aecdeaefcdf), [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c), [`862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1`](https://github.com/learningeconomy/LearnCard/commit/862c1d92dd979dccaa8ba84f9d03a971fd3c5ca1)]:
    - @learncard/types@7.1.0
    - @learncard/mcp@1.1.0
    - @learncard/didkit-plugin@2.0.1
    - @learncard/init@4.0.1

## 0.0.7

### Patch Changes

- [#2230](https://github.com/learningeconomy/LearnCard/pull/2230) [`01a2b742c759681b7357664c1d2d7cf1a196cccd`](https://github.com/learningeconomy/LearnCard/commit/01a2b742c759681b7357664c1d2d7cf1a196cccd) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Skip dependency lifecycle scripts in the AI Passport API Docker build stage so a cold Bun cache can't fail the staging deploy at mongodb-memory-server's postinstall.

- [#2211](https://github.com/learningeconomy/LearnCard/pull/2211) [`d1c00cfc560e86f9bf502309d79bc79f494ab1ae`](https://github.com/learningeconomy/LearnCard/commit/d1c00cfc560e86f9bf502309d79bc79f494ab1ae) Thanks [@dependabot](https://github.com/apps/dependabot)! - Pin Bun 1.4.5 across packageManager, CI, Docker images, and Netlify so those runtimes match the Dependabot oven/bun bump.

- [#2124](https://github.com/learningeconomy/LearnCard/pull/2124) [`4de4e98cb57ea3e160365745be47e714c5269c1d`](https://github.com/learningeconomy/LearnCard/commit/4de4e98cb57ea3e160365745be47e714c5269c1d) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Build with Vite 8.3.8 (Rolldown). scouts moves to @vitejs/plugin-react-swc 4, vite-plugin-svgr 5 and @vitejs/plugin-basic-ssl 2, and its dev-server pre-bundling now provides `process`, `Buffer` and `global` through Oxc `inject`/`define` instead of the esbuild-only NodeGlobalsPolyfillPlugin. The ai-passport admin bundle is built with Vite 8.

- Updated dependencies [[`3b63d99cda89b7f528cd7f76e60b48a824b03bd8`](https://github.com/learningeconomy/LearnCard/commit/3b63d99cda89b7f528cd7f76e60b48a824b03bd8), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a`](https://github.com/learningeconomy/LearnCard/commit/f9e5b671a5108bad9f0f3180e1ee5fbf27846d0a), [`4ed7c2118336bd3ab97faab700c6826160b6265f`](https://github.com/learningeconomy/LearnCard/commit/4ed7c2118336bd3ab97faab700c6826160b6265f), [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7)]:
    - @learncard/types@7.0.0
    - @learncard/didkit-plugin@2.0.0
    - @learncard/init@4.0.0
    - @learncard/mcp@1.0.0

## 0.0.6

### Patch Changes

- [#2110](https://github.com/learningeconomy/LearnCard/pull/2110) [`f29f91012022057bf6b4b5890c61de2bdd66a38a`](https://github.com/learningeconomy/LearnCard/commit/f29f91012022057bf6b4b5890c61de2bdd66a38a) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - LC-2435: switch default AI Sol model from gpt-6.1-sol to gpt-6.2-sol (OpenAI id and Bedrock us.openai / openai profiles).

- [#2118](https://github.com/learningeconomy/LearnCard/pull/2118) [`739cd5655b37bc6842ac5e5d527bdda66679d7af`](https://github.com/learningeconomy/LearnCard/commit/739cd5655b37bc6842ac5e5d527bdda66679d7af) Thanks [@rhen92](https://github.com/rhen92)! - chore: [LC-2358] Update Zod to 4.6.6 to address security vulnerability

- Updated dependencies [[`afb25c9b840c75db9eccfe792428b0327a98afb6`](https://github.com/learningeconomy/LearnCard/commit/afb25c9b840c75db9eccfe792428b0327a98afb6), [`b113454e247a67c301dbd42427a979ba3d201eb7`](https://github.com/learningeconomy/LearnCard/commit/b113454e247a67c301dbd42427a979ba3d201eb7), [`e168ad0d0e550700733b28eee656e7e375f0871d`](https://github.com/learningeconomy/LearnCard/commit/e168ad0d0e550700733b28eee656e7e375f0871d), [`818979835a305dea973eac06f7b2fd5a6f100305`](https://github.com/learningeconomy/LearnCard/commit/818979835a305dea973eac06f7b2fd5a6f100305), [`902aebe9ba82986c6be52c46bc16f22cc1822294`](https://github.com/learningeconomy/LearnCard/commit/902aebe9ba82986c6be52c46bc16f22cc1822294), [`8439138165e4c7406a123693480d2ed54a557fe6`](https://github.com/learningeconomy/LearnCard/commit/8439138165e4c7406a123693480d2ed54a557fe6), [`3f0df39d575604176fe5394eb738f5028531c7cc`](https://github.com/learningeconomy/LearnCard/commit/3f0df39d575604176fe5394eb738f5028531c7cc), [`29d6949fd19a6179bd012932ee40fe4014b18941`](https://github.com/learningeconomy/LearnCard/commit/29d6949fd19a6179bd012932ee40fe4014b18941)]:
    - @learncard/types@6.3.0
    - @learncard/init@3.0.1
    - @learncard/didkit-plugin@1.11.1

## 0.0.5

### Patch Changes

- Updated dependencies [[`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`ff6f013bdedc9aee84e9849fa5736a8ad4a90c81`](https://github.com/learningeconomy/LearnCard/commit/ff6f013bdedc9aee84e9849fa5736a8ad4a90c81), [`e096512e4291bcaa5e424b7abbfc0932ca2a2317`](https://github.com/learningeconomy/LearnCard/commit/e096512e4291bcaa5e424b7abbfc0932ca2a2317), [`154941805bd8e2aa626afe3582e7794921debd27`](https://github.com/learningeconomy/LearnCard/commit/154941805bd8e2aa626afe3582e7794921debd27), [`1e4a9e97b825c18300ae0f00c2b9324120be196f`](https://github.com/learningeconomy/LearnCard/commit/1e4a9e97b825c18300ae0f00c2b9324120be196f), [`bd450e7b0467a94bbd30573fa0aebfcd6333db22`](https://github.com/learningeconomy/LearnCard/commit/bd450e7b0467a94bbd30573fa0aebfcd6333db22), [`261e0f46814595d06460dc617ba50800671f03b1`](https://github.com/learningeconomy/LearnCard/commit/261e0f46814595d06460dc617ba50800671f03b1), [`acda1d1bd362add238a7c6ff8096c295e844e586`](https://github.com/learningeconomy/LearnCard/commit/acda1d1bd362add238a7c6ff8096c295e844e586), [`6d5afc9c348c20ac6ac9c7b35651e5b850b13401`](https://github.com/learningeconomy/LearnCard/commit/6d5afc9c348c20ac6ac9c7b35651e5b850b13401), [`0bb92c2cc8047aa4bf307fd0952c1714219286a9`](https://github.com/learningeconomy/LearnCard/commit/0bb92c2cc8047aa4bf307fd0952c1714219286a9)]:
    - @learncard/types@6.2.0
    - @learncard/didkit-plugin@1.11.0
    - @learncard/init@3.0.0

## 0.0.4

### Patch Changes

- Updated dependencies [[`f3f3d678156b46a67a2f916b62789aeef4e40bc7`](https://github.com/learningeconomy/LearnCard/commit/f3f3d678156b46a67a2f916b62789aeef4e40bc7)]:
    - @learncard/types@6.1.1
    - @learncard/init@2.5.12
    - @learncard/didkit-plugin@1.10.12

## 0.0.3

### Patch Changes

- [#1999](https://github.com/learningeconomy/LearnCard/pull/1999) [`f5a1ff17d26f571fccfb9d0f4feaf28194e84781`](https://github.com/learningeconomy/LearnCard/commit/f5a1ff17d26f571fccfb9d0f4feaf28194e84781) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add a guarded Fly deploy job for the AI Passport MCP server with post-deploy smoke checks.

- Updated dependencies [[`c245cba6fc162e6896c4f9439a8a8da42d4189c9`](https://github.com/learningeconomy/LearnCard/commit/c245cba6fc162e6896c4f9439a8a8da42d4189c9), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c), [`6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480`](https://github.com/learningeconomy/LearnCard/commit/6568ef03ecbaf3e29ca91ffabb9ef509e5cc0480), [`f086c95870f57896331b2bbbdd97a94f6ddc3339`](https://github.com/learningeconomy/LearnCard/commit/f086c95870f57896331b2bbbdd97a94f6ddc3339), [`7641006bae66bf2cd52666eb937f2e22154e301c`](https://github.com/learningeconomy/LearnCard/commit/7641006bae66bf2cd52666eb937f2e22154e301c)]:
    - @learncard/didkit-plugin@1.10.11
    - @learncard/types@6.1.0
    - @learncard/init@2.5.11

## 0.0.2

### Patch Changes

- Updated dependencies [[`e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5`](https://github.com/learningeconomy/LearnCard/commit/e9d738eea3b477dbd82bde171d3c5f8ffa2efbc5), [`69b80366c48e0f458b3bb50f25166c90ecaa2d6d`](https://github.com/learningeconomy/LearnCard/commit/69b80366c48e0f458b3bb50f25166c90ecaa2d6d), [`0caa0e478bce246793893e488f37ee90c9b00a1a`](https://github.com/learningeconomy/LearnCard/commit/0caa0e478bce246793893e488f37ee90c9b00a1a), [`d0f7ac450c1b392e7b4c6a62304635a641a14161`](https://github.com/learningeconomy/LearnCard/commit/d0f7ac450c1b392e7b4c6a62304635a641a14161), [`bde3fe0f15a780d9fafc699096a9a0307502f529`](https://github.com/learningeconomy/LearnCard/commit/bde3fe0f15a780d9fafc699096a9a0307502f529), [`784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3`](https://github.com/learningeconomy/LearnCard/commit/784f0c9b346a5f7e4e2c618a9b976dcaa90fafe3), [`751579d9c14116dbf6d0e7f7d62f489c81c39db2`](https://github.com/learningeconomy/LearnCard/commit/751579d9c14116dbf6d0e7f7d62f489c81c39db2), [`2c60b1a760958cbfe2525bc951d2381332e1aa48`](https://github.com/learningeconomy/LearnCard/commit/2c60b1a760958cbfe2525bc951d2381332e1aa48)]:
    - @learncard/types@6.0.0
    - @learncard/mcp@0.1.0
    - @learncard/init@2.5.10
    - @learncard/didkit-plugin@1.10.10
