---
'learn-card-app': patch
'scoutpass-app': patch
---

Follow-up React Router 8 fixes: default `NODE_ENV` to `production` in `docker-build` and `lc.ts` builds, preserve `location.state` on `BoostCMS` leave confirmation, restrict chunk-prefetch HTML injection to app shells in `finalizeStaticBuild`, migrate share-links and visual test harnesses to RR8 routing, and initialize Sentry before mounting Scouts routes so RR8 route instrumentation attaches.
