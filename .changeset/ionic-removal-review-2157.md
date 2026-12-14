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
- Android hardware Back closes an open side menu (`AppMenu`) before going back in history.
- iOS: a focused text field that the keyboard covers is scrolled into view when the keyboard opens, replacing Ionic's input scroll assist.
- Content padding overrides on `AppContent` use `[&>.app-content-scroll]:px-0` instead of the dead `[&::part(scroll)]:px-0`, so VC modal and boost preview/claim cards are edge to edge again.
- Add `NOTICES` with the MIT license text for the vendored Ionic Framework and Ionicons code.
