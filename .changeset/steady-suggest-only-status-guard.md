---
'@learncard/network-brain-service': patch
---

HCP v1: a suggest-only client's revise or withdraw now checks that the entry is still a suggestion inside the store's atomic write, in both stores. A stale request that lands after the subject accepted the suggestion no longer deletes the accepted entry or turns it back into a suggestion. Withdrawing an already-withdrawn suggestion still succeeds, and direct writers are unchanged.
