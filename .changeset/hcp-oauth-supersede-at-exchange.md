---
'@learncard/network-brain-service': patch
---

HCP OAuth re-login supersedes the earlier same-client, same-scope grant only after a successful code-to-token exchange. An abandoned code or failed exchange leaves the working grant usable; supersede is a conditional, idempotent revocation of strictly older grants, so overlapping exchanges converge on the newest grant without an in-process lock.
