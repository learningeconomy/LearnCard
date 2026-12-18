---
'learn-card-app': patch
---

Match a requested transcript by when the LearnCard Network delivered it, not by the credential's own `validFrom` or signing time, so backdated or previously signed CLRs are recognized and auto-accepted.
