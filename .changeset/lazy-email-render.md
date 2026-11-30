---
'@learncard/email-templates': patch
---

Load React, `@react-email` and the templates on the first `renderEmail()` call instead of when the package is imported. Services that only import branding or tenant helpers no longer pay for them on a Lambda cold start (about 170–190 ms of local cold-start time in brain-service and lca-api).
