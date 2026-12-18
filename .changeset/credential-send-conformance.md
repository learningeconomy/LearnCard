---
'@learncard/network-brain-service': patch
---

Run a non-blocking conformance check on credentials sent through `POST /credential/send/{profileId}`. After the send succeeds, a plaintext `ClrCredential`, `AchievementCredential` or `OpenBadgeCredential` gets a structural lint (no signature checks, no fetches) that logs one `CREDENTIAL_CONFORMANCE` line with the sender profile ID, the credential type and the codes found with counts: `valid_from_in_future`, `valid_until_past`, `subject_id_missing`, `subject_id_not_recipient`, `proof_missing`, `issuer_missing`, `context_unrecognized`, `nested_proof_missing`, `type_missing_clr_or_ob`. Encrypted sends are counted as `encrypted_skipped`. A scan that skips nested records at a traversal limit reports `incomplete` and retains any issues already found. The lint never throws, never changes the send or its response, and never logs the recipient, the credential URI or credential content.
