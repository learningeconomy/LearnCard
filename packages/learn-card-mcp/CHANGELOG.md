# @learncard/mcp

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
