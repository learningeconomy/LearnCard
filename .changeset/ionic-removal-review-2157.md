---
"learn-card-base": patch
"scoutpass-app": patch
---

fix: address #2157 review findings after the Ionic removal:
- Route Android hardware Back through the overlay stack (Capacitor `backButton` listener): the top-most overlay is dismissed when it allows it, otherwise Back goes back in history, then leaves the app.
- Anchor `AppSelect` menus opened from the keyboard (Enter / Space) to the select button instead of the viewport's top-left corner.
- `animated={false}` overlays now jump to their visible end state instead of staying at the first keyframe.
- ScoutPass Android live reload: `start:android-server` serves plain HTTP so the WebView's `http://localhost:3000` matches the dev server.
- `AppSpinner` pauses under `prefers-reduced-motion` again: the per-variant `animation` shorthands were overriding the reduced-motion pause.
