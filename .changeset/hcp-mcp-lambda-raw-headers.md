---
'@learncard/network-brain-service': patch
---

Fix HTTP 415 from the HCP MCP endpoint (`/mcp`) on the `hcpAuth` Lambda. serverless-http's mock request fills `headers` but not `rawHeaders`, and the MCP SDK's transport (through `@hono/node-server`) reads `Content-Type` from `rawHeaders`, so it saw no Content-Type behind API Gateway. `hcpAuthHandler` now passes a `request` option that fills `rawHeaders` from `headers`. A regression test runs the OAuth flow and MCP `initialize` plus `tools/list` through the serverless-http handler with API Gateway HTTP API v2 events.
