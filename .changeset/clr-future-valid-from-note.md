---
'learn-card-app': patch
'learn-card-base': patch
---

Show a CLR record whose start date (`validFrom`) is still in the future as verified, with a neutral "Valid from <date>" note, instead of a "not yet valid" warning. Shared-link checks for CLRs treat it the same way. Expired, revoked and badly signed records still fail.
