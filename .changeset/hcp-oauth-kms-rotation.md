---
'@learncard/network-brain-service': patch
---

HCP OAuth now signs with the KMS key its alias resolved to, not the alias, so a token's `kid` always matches the key that signed it. Warm instances re-resolve the alias every 5 minutes (sooner when they see an unknown `kid`) and keep a retired key in the JWKS and accepted for 20 minutes, so repointing the alias no longer breaks tokens until instances recycle.
