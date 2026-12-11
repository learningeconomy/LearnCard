---
'learn-card-app': patch
---

Serve prerendered `/login` and `/legal/*` as 200s from the self-host nginx config, instead of 301ing to a trailing slash. The old `try_files` directory redirect used an absolute `http://` Location, which broke those pages behind a TLS proxy.
