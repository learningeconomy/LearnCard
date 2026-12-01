---
'@learncard/network-brain-service': patch
---

Claim and dismiss of a contract suggestion now take the same credential lock before checking, so a concurrent claim and dismiss cannot both succeed.
