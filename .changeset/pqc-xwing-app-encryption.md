---
'@learncard/types': minor
'@learncard/helpers': minor
'@learncard/didkit-plugin': minor
'@learncard/didkit-plugin-node': minor
'@learncard/encryption-plugin': minor
'@learncard/lca-api-plugin': minor
'@learncard/learn-cloud-plugin': minor
'@learncard/sss-key-manager': minor
'@learncard/cli': patch
'learn-card-base': minor
'@learncard/network-brain-service': minor
'@learncard/learn-cloud-service': minor
'@learncard/lca-api-service': minor
---

Add post-quantum hybrid X-Wing (X25519 + ML-KEM-768, draft-06) app-layer encryption across DIDKit JWE (WASM + Node N-API), SDK plugins, network services, QR cross-device login, and email recovery relay. Phase A readers and wire-format compatibility (`ek` + `.passthrough()` in `JWEValidator`, 32-byte compatibility `epk` on X-Wing recipients, typed WASM decrypt errors, and multi-candidate holder-refresh slots) are always enabled; Phase B X-Wing writes/key publication and Phase C verified CAS lazy re-encryption are gated behind default-off environment and client flags.
