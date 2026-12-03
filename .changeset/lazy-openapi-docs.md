---
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
'@learncard/learn-cloud-service': patch
---

Load the OpenAPI document only in the `/docs` function. `src/openapi` builds the whole document from every route's zod schemas when it's imported, and `lambdaApp.ts` imported it for every function, so the tRPC handlers built it on each cold start without using it. `swaggerUiHandler` now imports it on its first request and serves the same responses. Local cold start of the tRPC handler drops by about 90 ms for brain and 10–30 ms for lca-api and learn-cloud.
