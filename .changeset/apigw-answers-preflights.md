---
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
'@learncard/learn-cloud-service': patch
---

**Deploy change, needs Taylor's OK.** The tRPC and OpenAPI HTTP API routes list their methods instead of using `ANY`, so `OPTIONS` no longer matches a Lambda route and API Gateway answers CORS preflights from the existing `httpApi.cors` config. CORS preflights also get `maxAge: 86400`, so browsers reuse them (Chrome caps this at 2 hours) instead of sending one before each cross-origin call.
