---
'@learncard/sss-key-manager': patch
---

Keep the Nitro attestation verifier in its own chunk in the ESM build. `verifyNitroAttestationDocument` already loads it on first call, but the single-file build hoisted its imports (`reflect-metadata`, `cborg`, `@peculiar/x509`) to the top of `sss-key-manager.esm.js`, so every consumer loaded them at startup. The ESM build now uses code splitting (`dist/chunks/`), and the entry file name is unchanged. This cuts about 35 ms from lca-api's local Lambda cold-start bench.
