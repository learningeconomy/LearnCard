---
'@learncard/create-http-bridge': patch
---

Pin the CLI's `react` resolution to its own React 18 so Ink 3 / react-reconciler 0.26 no longer pick up the hoisted workspace React 19 and crash with `ReactCurrentOwner` before the first prompt.
