---
'@learncard/service-config': patch
'@learncard/network-brain-service': patch
'@learncard/lca-api-service': patch
'@learncard/learn-cloud-service': patch
---

Answer CORS preflights in the Lambda entry points before bootstrapping. API Gateway sends `OPTIONS` to the tRPC and OpenAPI handlers (they're `ANY` routes), and a cold preflight used to wait for the secrets bundle, the full app import, DIDKit, the database and (brain) the consent-flow migration check before getting the same fixed response. It now returns right after module load. The request that follows a cold preflight still pays the rest of the cold start.
