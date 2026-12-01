---
"@learncard/credential-library": minor
"learn-card-base": patch
"@learncard/network-plugin": minor
"learn-card-app": patch
---

Verify signed records inside learner record collections independently, with separate signature, validity, lifecycle and learner-match results. Show issuer-specific verification in wallet and shared views, including wrapped transcripts, without losing endorsements or original credential data. Add signed multi-issuer test fixtures and preserve conservative verification for ordinary shares.

Verify wrapped transcript signatures and status separately from Boost authenticity. Require matching Boost IDs and a trusted wrapper issuer before showing an all-clear for the share; let readers retry inconclusive proof, status, and registry checks. The network plugin exposes `checkBoostAuthenticity` so callers can check association and registry trust without rerunning credential proofs.
