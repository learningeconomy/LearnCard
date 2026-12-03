---
'@learncard/network-brain-service': patch
---

Make dismissing an unclaimed contract suggestion terminal. Claim and dismiss take the same credential lock and check in the same statement as their write, so claiming a dismissed delivery is rejected ("Credential was dismissed"), a concurrent claim and dismiss cannot both succeed, and a retried acceptance of an already-accepted credential still succeeds.
