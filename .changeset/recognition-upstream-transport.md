---
'@learncard/mcp': patch
'@learncard/network-brain-client': patch
---

Allow hosts to set a fetch policy for upstream requests and preserve the configured OAuth issuer identifier in MCP discovery.

Support an explicit MCP origin allowlist, return HTTP 405 for unsupported GET streams, and skip tool dispatch when a client disconnects during bearer verification.
