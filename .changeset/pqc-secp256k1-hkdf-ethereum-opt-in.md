---
'@learncard/didkey-plugin': major
'@learncard/init': major
'@learncard/lca-api-plugin': major
'@learncard/cli': major
'@learncard/learn-cloud-plugin': patch
'@learncard/didkit-plugin': patch
'@learncard/didkit-plugin-node': patch
---

Derive secp256k1 private keys from seeds using labelled HKDF-SHA256 instead of raw seed bytes, and make the Ethereum plugin opt-in (off by default) in `@learncard/init`.

- `@learncard/didkey-plugin`: derive secp256k1 keys via HKDF-SHA256 (fixed salt `learncard/v1/kdf`, info label `learncard/v1/secp256k1`, 32-byte output, deterministic counter retry on invalid scalars) and export the fixed-registry helpers `SEED_KDF_REGISTRY`, `SeedKdfPurpose`, `SEED_KDF_SALT`, `SECP256K1_KDF_LABEL`, `deriveKeyBytesFromSeed`, `deriveSecp256k1KeyBytesFromSeed`, and `isValidSecp256k1Scalar`. **Breaking:** secp256k1 private keys, secp256k1 DIDs (`did:key:zQ3s...`, `did:pkh`, `did:ethr`), and Ethereum addresses derived from a seed change; all-zero seeds (`'0'`, `'0'.repeat(64)`) are now explicitly rejected. Ed25519 keys and `did:key:z6Mk...` values are unchanged.
- `@learncard/init`: stop installing `@learncard/ethereum-plugin` by default in `learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`, and `initLearnCard`. Pass `ethereumConfig` (e.g. `{}` or `{ network: 'sepolia' }`) to opt in.
- `@learncard/lca-api-plugin`: **Breaking:** `LCALearnCard` and `initLCALearnCard()` inherit `@learncard/init`'s default wallet shape and no longer include the Ethereum plugin or its methods by default.
- `@learncard/cli`: omit optional Ethereum plugin methods from the default `call --list` catalog and require `--chain <name>` to enable the Ethereum plugin for Ethereum methods.
- `@learncard/learn-cloud-plugin`: keep the legacy LearnCloud index-field HMAC key byte-identical. Seed wallets (`invoke.getKey`, including did:web wallets built from a seed) now feed base64url of the zero-padded 32 seed bytes, which is exactly what raw-seed `secp256k1.d` was, so the HKDF secp256k1 key is never used. ID planes without `getKey` (imported keys, custom or hardware providers) still read `id.keypair('secp256k1').d` as before. Existing index hashes do not change.
- `@learncard/didkit-plugin` / `@learncard/didkit-plugin-node`: document `generateSecp256k1KeyFromBytes` as hazmat (do not pass a LearnCard seed); no behavior change.
