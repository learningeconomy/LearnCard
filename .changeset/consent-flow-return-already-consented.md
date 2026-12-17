---
'learn-card-app': patch
---

Fix partner apps that send people to `/consent-flow?uri=…&returnTo=…`: someone who had already consented to the contract was left on the post-consent screen with only a Close button and never returned to the partner. `/consent-flow` now sends them back to `returnTo` with their DID, the same way `/consent-flow-login` already did. Withdrawn or used-up (one-time) consent no longer counts as consented on either route, so those people are asked to consent again instead.
