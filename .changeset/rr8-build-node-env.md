---
'learn-card-app': patch
---

Build the app in production mode when `NODE_ENV` is set but empty, as the staging deploy does, so prerendering `/login` no longer crashes with `dispatcher.getOwner is not a function`.
