---
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
---

Import each single-purpose HTTP app on its own function's first request. `lambdaApp.ts` is shared by every Lambda function, and it imported and built the skills viewer, status lists, credential refresh and campaign unsubscribe apps (brain) and the did:web app (lca-api) at load, so every tRPC cold start paid for them too. Their responses are unchanged. Local tRPC cold start drops by about 30–40 ms for each service.
