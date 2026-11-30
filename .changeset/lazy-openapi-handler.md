---
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
'@learncard/learn-cloud-service': patch
---

Build the OpenAPI request handler on its first request instead of at import. `lambdaApp.ts` created it for every function, the tRPC handler included, and creating it walks every procedure. Because the Lambdas don't set `NODE_ENV=production`, `trpc-to-openapi` also generated the whole OpenAPI document at that point to validate the router. The OpenAPI handler's responses are unchanged. Local cold start of the tRPC handler drops by about 140 ms for brain, 45 ms for lca-api and 25 ms for learn-cloud. The test suites still generate the document, so an invalid router still fails CI.
