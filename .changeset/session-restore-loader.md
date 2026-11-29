---
'learn-card-app': patch
'learn-card-base': patch
---

Show skeletons for the signed-in user's name, avatar, role and role-dependent UI while their profile loads on app start, instead of an empty "Good evening, Welcome", a `#` avatar, a default "Learner" role or the empty "Set your direction" card. The app is usable as soon as the wallet is built, exactly as before; nothing waits on the profile. New `useIsProfileRestoring` hook and `SkeletonBlock` in `learn-card-base`; the dashboard header, role switcher and hero card, the Skills tab row and plus button, the admin tools list, the launchpad action modal, the ID card and `ProfilePicture` use them. Skeletons stop on error, offline and signed out, which keep their current behavior. The role switcher also no longer renders its Learner fallback for a frame right after the profile arrives.
