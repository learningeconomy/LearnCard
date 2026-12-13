---
'@learncard/network-brain-service': patch
---

HCP OAuth now signs with the KMS key its alias resolved to, not the alias, so a token's `kid` always matches the key that signed it. Rotation is staged: when an instance sees the alias move, it publishes the new key in the JWKS first and only signs with it 10 minutes later, once every instance publishes it and cached JWKS responses have expired. Each key only signs tokens that expire within 30 minutes of the last lookup that saw it behind the alias (refresh interval + switch delay + the longest token lifetime the signer is built for), and a key that leaves the alias stays published and accepted for that same window. If lookups keep failing, an instance stops signing once a new token could outlive that window. Unknown-`kid` lookups now respect the retry backoff, and the authorization server refuses an access-token lifetime its signer was not built for.
