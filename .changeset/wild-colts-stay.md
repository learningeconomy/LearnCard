---
'@learncard/network-brain-service': patch
'@learncard/helpers': patch
'@learncard/network-plugin': patch
'@learncard/linked-claims-plugin': patch
'@learncard/types': patch
'learn-card-base': patch
'@learncard/lca-api-client': patch
'learn-card-app': patch
'@learncard/cli': patch
---

feat: [LC-2331] Request and manage endorsements for individual learning record items. Refresh expired Alerts authentication challenges.

List the learning record endorsement methods in `learncard call --list`.

Reopen a sent endorsement by request ID even when the recipient has more than 25 deliveries.
