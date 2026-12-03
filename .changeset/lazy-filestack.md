---
'@learncard/lca-api-service': patch
---

Import `filestack-js` on the first AI image generation instead of at load. It also loads Filestack's browser picker and HTTP stack, and only image generation uses it. lca-api's local cold start drops by about 40 ms.
