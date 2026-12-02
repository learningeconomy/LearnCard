---
'@learncard/network-brain-service': minor
'learn-card-base': minor
'learn-card-app': minor
---

`hcp.v1.entries.accept` now takes the `version` the person reviewed and, in both stores, only activates the entry if it is still `suggested` at that version. A suggestion revised mid-review fails with `version-conflict` instead of activating different content, and the suggestion-accepted audit event names the version actually accepted. My info passes the displayed version.
