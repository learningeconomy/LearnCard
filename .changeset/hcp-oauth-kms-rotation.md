---
'@learncard/network-brain-service': patch
---

HCP OAuth now signs with the KMS key its alias resolved to, not the alias, so a token's `kid` always matches the key that signed it. Rotation is staged: when an instance sees the alias move, it publishes the new key in the JWKS first and only signs with it 10 minutes later, once every instance publishes it and cached JWKS responses have expired. The old key stays published and accepted for 25 minutes after the switch. If lookups keep failing, an instance stops signing once a new token could outlive that window.
