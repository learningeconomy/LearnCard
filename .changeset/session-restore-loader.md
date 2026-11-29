---
'learn-card-app': patch
'learn-card-base': patch
---

Show the loading screen while a returning user's session restores, instead of the signed-in app with an empty profile ("Good evening, Welcome" and a placeholder avatar). The auth gate now also waits for the profile to load, using the existing `ready/loading` auth state. It skips the wait when offline, gives up after 8 seconds, and only applies once per session. Signed-out visits are unaffected.
