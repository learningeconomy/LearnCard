---
'learn-card-app': patch
---

Fix partner apps that send people to `/consent-flow?uri=…&returnTo=…`: someone who had already consented to the contract was left on the post-consent screen with only a Close button and never returned to the partner. `/consent-flow` now sends them back to `returnTo` with their DID, the same way `/consent-flow-login` already did. On both routes this only happens when the consent is still `live`. Withdrawn or used-up consent goes through the consent flow again. `needs_reconsent` or `suspended` terms open the review screen, and the person is sent back to `returnTo` once the review leaves their consent live.
