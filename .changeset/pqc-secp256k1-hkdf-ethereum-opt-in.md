---
'@learncard/didkey-plugin': major
'@learncard/init': major
'@learncard/cli': major
'@learncard/learn-cloud-plugin': patch
---

Derive secp256k1 private keys from seeds using labelled HKDF-SHA256 instead of raw seed bytes, and make the Ethereum plugin opt-in (off by default) in `@learncard/init`.

- `@learncard/didkey-plugin`: derive secp256k1 keys via HKDF-SHA256 (fixed salt `learncard/v1/kdf`, info label `learncard/v1/secp256k1`, 32-byte output, deterministic counter retry on invalid scalars) and export reusable `deriveKeyBytesFromSeed`, `deriveSecp256k1KeyBytesFromSeed`, `isValidSecp256k1Scalar`, `SEED_KDF_SALT`, and `SECP256K1_KDF_LABEL`. Ed25519 keys and `did:key` values are unchanged.
- `@learncard/init`: stop installing `@learncard/ethereum-plugin` by default in `learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`, and `initLearnCard`. Pass `ethereumConfig` (e.g. `{}` or `{ network: 'sepolia' }`) to opt in.
- `@learncard/learn-cloud-plugin`: derive the default LearnCloud index-field HMAC key from `id.keypair('ed25519').d` instead of `id.keypair('secp256k1').d`, preserving identical index hashes for existing users without invoking secp256k1 derivation.
- `@learncard/cli`: omit optional Ethereum plugin methods from the default `call --list` catalog and require `--chain <name>` to enable the Ethereum plugin for Ethereum methods.
