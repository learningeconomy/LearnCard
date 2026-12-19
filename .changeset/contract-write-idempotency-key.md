---
'@learncard/network-brain-service': minor
---

Add an optional `idempotencyKey` to contract issuance through a signing authority.
Keys are scoped to the domain, contract and authenticated writer. Successful
requests replay the same credential URI for 24 hours after completion; different
requests and in-progress or unconfirmed attempts conflict. Every replay checks
current consent, contract version, expiry, writer permissions and any expected
external grant before returning a URI. Delivery and key completion commit together.
Unkeyed calls retain their existing behavior. The staging-only `referralSelfTest`
already has its own issuance fence and cannot be combined with this key.
