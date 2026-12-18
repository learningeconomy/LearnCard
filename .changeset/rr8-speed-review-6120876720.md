---
'learn-card-app': patch
'learn-card-base': patch
---

Connect: a signed-in profile read is cached per viewer (account and switched-to managed profile), and another viewer's copy is dropped when the viewer changes, so a managed profile never sees contact details only the parent may see. Moving from one `/connect/:profileId` to another shows a loader instead of the previous person, and Request connection waits for the current viewer's own read.

Claiming: the credential card's Join button is disabled like the footer while the account restores, and the shared claim handler does nothing until then. App listing: the install check, the `?launch=1` launch and the install-intent auto install wait for the account to restore. The public listing and install count stay fresh for 30 seconds, so the page reuses what the route loader just fetched.
