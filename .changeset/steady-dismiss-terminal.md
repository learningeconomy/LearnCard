---
'@learncard/network-brain-service': patch
---

Make dismissing an unclaimed contract suggestion terminal: claiming a dismissed credential delivery is now rejected at the write, while retries of an already-accepted credential still succeed.
