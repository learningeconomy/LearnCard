---
'@learncard/network-brain-service': patch
---

Import `@google/genai` when the legacy Google skill-embedding client is first created instead of at load. Only that path uses it, and evaluating it cost about 25–40 ms of local cold start on every brain function.
