# @learncard/mcp

## 1.2.0

### Minor Changes

- [#2335](https://github.com/learningeconomy/LearnCard/pull/2335) [`395fab0f9a5bf62658655406500f5c790b988950`](https://github.com/learningeconomy/LearnCard/commit/395fab0f9a5bf62658655406500f5c790b988950) Thanks [@goblincore](https://github.com/goblincore)! - Let personal Recognition connections preview, save, and reuse badge templates with separate consent and a confirmation for each save or send.

- [#2328](https://github.com/learningeconomy/LearnCard/pull/2328) [`d9a2475063ee1b1e037fe32635046c7d932bb26a`](https://github.com/learningeconomy/LearnCard/commit/d9a2475063ee1b1e037fe32635046c7d932bb26a) Thanks [@goblincore](https://github.com/goblincore)! - Preview personal badges in a Recognition MCP client and confirm delivery with the sender’s LearnCard wallet.

### Patch Changes

- [#2329](https://github.com/learningeconomy/LearnCard/pull/2329) [`6e1634968369dda54d5ff98b36b6133608e73227`](https://github.com/learningeconomy/LearnCard/commit/6e1634968369dda54d5ff98b36b6133608e73227) Thanks [@goblincore](https://github.com/goblincore)! - Let the enrolled staging sender connect a LearnCard wallet once and confirm personal badge sends to LearnCard usernames or email addresses from the preview card in ChatGPT.

## 1.1.1

### Patch Changes

- [#2320](https://github.com/learningeconomy/LearnCard/pull/2320) [`c2015b2a9d4f90de5e8e65b91f4385789b3c85c8`](https://github.com/learningeconomy/LearnCard/commit/c2015b2a9d4f90de5e8e65b91f4385789b3c85c8) Thanks [@goblincore](https://github.com/goblincore)! - Let an enrolled learner authorize session badge offers through the existing staging Recognition connector. LearnCard limits the connection to the provider's approved badge and lets the learner decide whether to claim it.

## 1.1.0

### Minor Changes

- [#2224](https://github.com/learningeconomy/LearnCard/pull/2224) [`85310a5b883bfb9fb251e9ea137a28af91b09814`](https://github.com/learningeconomy/LearnCard/commit/85310a5b883bfb9fb251e9ea137a28af91b09814) Thanks [@goblincore](https://github.com/goblincore)! - Allow hosts to register authenticated MCP App HTML resources and link them to tool results.

### Patch Changes

- [#2216](https://github.com/learningeconomy/LearnCard/pull/2216) [`ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2`](https://github.com/learningeconomy/LearnCard/commit/ac4c6ed0abcfe7cdf04eda39ec68f411998f3ca2) Thanks [@goblincore](https://github.com/goblincore)! - Treat omitted MCP tool arguments as an empty object so clients can use tools with default inputs.

- [#2206](https://github.com/learningeconomy/LearnCard/pull/2206) [`822f3d93f26eb7e53d34bdb9c068f140bd217d2c`](https://github.com/learningeconomy/LearnCard/commit/822f3d93f26eb7e53d34bdb9c068f140bd217d2c) Thanks [@goblincore](https://github.com/goblincore)! - Allow hosts to set a fetch policy for upstream requests and preserve the configured OAuth issuer identifier in MCP discovery.

    Support an explicit MCP origin allowlist, return HTTP 405 for unsupported GET streams, and skip tool dispatch when a client disconnects during bearer verification.

## 1.0.0

### Major Changes

- [#2201](https://github.com/learningeconomy/LearnCard/pull/2201) [`ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7`](https://github.com/learningeconomy/LearnCard/commit/ec8255df81ecdcc6b75e0337b3f6558ccfa9cfa7) Thanks [@goblincore](https://github.com/goblincore)! - Require Node.js 24 or later for npm installation and use in Node.js. The LearnCard CLI and the CommonJS bundles for the Brain, LearnCloud, and LCA API clients now target Node.js 24. Upgrade Node.js before installing these releases.

## 0.1.0

### Minor Changes

- [#1955](https://github.com/learningeconomy/LearnCard/pull/1955) [`d0f7ac450c1b392e7b4c6a62304635a641a14161`](https://github.com/learningeconomy/LearnCard/commit/d0f7ac450c1b392e7b4c6a62304635a641a14161) Thanks [@TaylorBeeston](https://github.com/TaylorBeeston)! - Add `@learncard/mcp`, the shared MCP server core extracted from the AI Passport backend: Express + StreamableHTTP bootstrap, OAuth 2.1 proxy provider factory, tool registration that requires behavior annotations, optional skills serving, and typed error responses.

    Preserve verifier service failures as 500 responses and scope failures as 403. Hosts explicitly reject invalid tokens with `InvalidTokenError` (401). Emit a content-free event for verifier service failures.

    Publish this MIT-licensed package publicly on npm. Sanitize unknown tool-handler failures as generic `internal_error` results, preserve intended `McpToolError` messages, and emit only content-free diagnostics.

    Preserve authentication and cancellation context when a tool omits `inputSchema`, keeping request context out of handler arguments.

    Export the middleware SDK's OAuth error classes and use them in the AI Passport host so separate SDK copies do not turn intended 401 or 403 responses into 500s.
