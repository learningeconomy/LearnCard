---
'learn-card-app': patch
'learn-card-base': patch
'@learncard/lca-api-service': patch
'@learncard/lca-api-plugin': patch
---

Tier how an arriving transcript is judged: first whether it is this request's transcript (sender profile, issuer DID, `ClrCredential`, delivered after the request, request-ID echo), then how well it verifies. A transient or inconclusive verification problem (DID resolution, status-list fetch, network, JSON-LD context load, unrecognized errors) is retried and never cached as a rejection; after 3 inconclusive checks over at least 30 seconds the transcript is accepted anyway, and the viewer shows each record's verification status. A definitive problem (wrong subject, missing or bad signature, revoked, suspended, expired) is never claimed: the card and request flow say "We received a record from your school but couldn't confirm it" and offer **Request Again**, which replaces that request inside the dedupe window (`transcripts.request` takes an optional `replaceRequestId`; budget and lock still apply). `classifyVerificationProblems` in `learn-card-base` is the shared classifier, using the same evidence rules as the CLR viewer.
