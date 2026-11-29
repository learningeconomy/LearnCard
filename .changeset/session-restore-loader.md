---
'learn-card-app': patch
'learn-card-base': patch
---

Show skeletons for the signed-in user's name, avatar and role while their profile loads on app start, instead of an empty "Good evening, Welcome", a `#` avatar and a default "Learner" role. The app is usable as soon as the wallet is built, exactly as before; nothing waits on the profile. New `useIsProfileRestoring` hook and `SkeletonBlock` in `learn-card-base`; the dashboard header, the dashboard role switcher and `ProfilePicture` use them. Skeletons stop on error, offline and signed out, which keep their current behavior. The role switcher also no longer renders its Learner fallback for a frame right after the profile arrives.
