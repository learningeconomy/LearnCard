---
'@learncard/lca-api-service': minor
'@learncard/lca-api-plugin': patch
'learn-card-app': patch
---

Link a delivered transcript to its request on the server. When the network delivers a credential from a configured transcript issuer's profile, lca-api records `deliveredAt` (the network's `sent` time) and `deliveredCredentialUri` on the recipient account's open request, using only authenticated facts: the sender profile, the recipient and the delivery time (at most 5 minutes before the request). Linking never overwrites a link, never touches a received request, and never fails notification ingest. `transcripts.getStatus` exposes both fields, and a scheduled check (`transcriptDeliveryReconciler`, every 15 minutes) logs `transcripts.delivery.unclaimed` with counts only when a linked delivery is still not received after 15 minutes.

The app claims exactly the linked credential (still checking its issuer DID, `ClrCredential` type, subject and verification) and falls back to scanning when there is no link or the linked credential fails those checks. The transcript card shows "Arrived, adding it to your Passport" as soon as a delivery is linked.
