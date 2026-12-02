---
'@learncard/network-brain-service': patch
---

HCP contract grants can be tied to the person's ConsentFlow terms with `source.termsUri`. The grant and its OAuth bearer tokens work only while those terms are live and unexpired (withdrawn or expired terms give 401 `revoked_grant`), read fresh on each use. The OAuth resource server now applies the contract's current section to contract grants too. An `access` selection on a contract grant is intersected with the contract's HCP section instead of being ignored.
