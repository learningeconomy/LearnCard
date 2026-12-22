---
'@learncard/lca-api-client': minor
'learn-card-base': patch
'learn-card-app': patch
'@learncard/lca-api-service': patch
---

perf: ClassLink sign-in calls lca-api's open authorize-URL and code-exchange routes through the new `getOpenClient` (one unsigned request each) instead of building a throwaway wallet and signing DID-Auth requests first, saving about 0.6 s per page; lca-api's HTTP API caches CORS preflights for 10 minutes
