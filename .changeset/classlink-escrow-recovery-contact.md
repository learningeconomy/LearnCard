---
'@learncard/types': patch
'@learncard/lca-api-service': patch
---

ClassLink sign-ups get escrow recovery and the PIN step by default (LC-2485). lca-api adds a `recoveryContactEmail` claim for ClassLink accounts that don't use their school email as their sign-in email, and `AuthUser.recoveryContactEmail` lets the app seal escrow to it. It is never a sign-in email or an account-join key.
