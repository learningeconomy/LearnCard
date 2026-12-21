---
'@learncard/lca-api-service': minor
'@learncard/lca-api-plugin': patch
'learn-card-app': patch
---

Retry a transcript issuer's transient failures durably. When the issuer is unreachable before the request is sent, or answers 429, 502, 503 or 504, the request stays `requested` with `issuerRetry` set, and the new `transcriptIssuerRetry` scheduled job (every minute, 60-second timeout, new attempts only in its first 30 seconds) re-sends it with the same `jti`/`request_id` in a freshly signed assertion: up to 6 attempts in all, backing off from 30 seconds to 8 minutes, honoring `Retry-After` between 30 seconds and 15 minutes. A 409 on a retry means the issuer already has it. A delivery stops the retries; running out of attempts marks the request `failed`. `transcripts.request` and `transcripts.getStatus` return `retrying: true` meanwhile, and the app says "We're getting your transcript from your school. We'll let you know." instead of an error. A timeout after sending is still kept as `requested` and never retried.

Only requests the issuer answered (accepted, `none_yet`, or ambiguous) count toward the per-account budget of 5 per hour; a separate cap of 15 raw attempts per hour, the lock, and dedupe (which now also covers a request still being retried) keep abuse protection.
