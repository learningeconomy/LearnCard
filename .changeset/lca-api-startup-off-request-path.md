---
'@learncard/lca-api-service': patch
---

API requests no longer wait for cold-start work they don't need. The user-keys index check and the DIDKit prewarm still start at cold start (and restart after a failure), but tRPC and OpenAPI requests don't block on them: `createContext` builds the DIDKit wallet on demand and now shares the prewarm's build instead of starting a second one. Scheduled escrow jobs still wait for startup.
