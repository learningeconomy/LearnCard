---
'learn-card-app': patch
---

The side menu waits for sign-in to settle before it mounts. On the public pages that render before sign-in (an app listing, a claim, a connect profile), a returning user already counts as logged in from the persisted store, so the menu mounted early and its unread-notifications badge could start a wallet beside the AuthCoordinator.
