---
'@learncard/network-brain-service': patch
---

HCP OAuth now signs with the KMS key its alias resolved to, not the alias, so a token's `kid` always matches the key that signed it. Warm instances re-resolve the alias every 5 minutes (right away on the first unknown `kid`) and keep a retired key in the JWKS and accepted for 25 minutes, so repointing the alias no longer breaks tokens until instances recycle. If lookups keep failing, an instance stops signing once a new token could outlive that window.
