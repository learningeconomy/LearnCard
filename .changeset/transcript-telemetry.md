---
'learn-card-app': patch
---

Report why a requested transcript did or did not auto-accept, without identifying anyone. `assessTranscriptCandidate` returns the result with a closed reason code from the check that decided it (`evaluateTranscriptCandidate` still returns the result alone), and the app emits `transcript_candidate_evaluated`, `transcript_linked_outcome`, `transcript_fallback_scan`, `transcript_mark_received`, `transcript_poll_exhausted`, `transcript_invalid_record_shown` and `clr_viewer_fallback_rendered`. Every payload is sanitized against a schema of enum values, booleans, small counts, coarse duration buckets and a random per-request `request_ref`; the same payload is left as a Sentry breadcrumb. No DID, profile ID, credential URI, request ID, name, email, grade or credential content is ever sent.
