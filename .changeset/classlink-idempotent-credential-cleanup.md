---
'@learncard/learn-cloud-service': patch
---

Make removing all credential records idempotent when the index is already empty, so normal account cleanup can retry safely.
