---
'@learncard/network-brain-service': minor
'learn-card-base': minor
'learn-card-app': minor
---

HCP grants now keep the duration the person picked (LC-2462). `Grant.duration` is `1h`, `4h`, `24h` or `ongoing`, or null for a direct grant or one stored before this change (no backfill; the app guesses those from the grant's issue and end times). A terms-edit re-issue keeps its predecessor's duration, as it keeps its end. New `hcp.v1.grants.setDuration` (`POST /hcp/v1/grants/{grantId}/duration`) changes how long an OAuth sign-in's contract grant lasts, from now, in place: the grant keeps its id, so the host's tokens keep working with no new sign-in, and its refresh token families move to the new end. It is guarded by the same parental approval check as issuing a grant, refuses a length the contract does not offer, and records a `https://learncard.com/hcp/v1/events/grant-duration-changed` audit event. `learn-card-base`: `setHcpGrantDuration`. The app detail page's time limit picker now starts from the stored duration and works for OAuth apps too.
