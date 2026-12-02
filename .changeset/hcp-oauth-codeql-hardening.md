---
'@learncard/network-brain-service': patch
---

HCP OAuth/MCP CodeQL hardening (LC-2419): rate-limit `POST /mcp`, `GET /oauth/authorize`, and `GET /.well-known/oauth-authorization-server`; parse Bearer tokens without a backtracking regex; tighten a unit assertion that tripped incomplete URL sanitization.
