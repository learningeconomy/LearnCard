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

- `@learncard/didkey-plugin`: derive secp256k1 keys via HKDF-SHA256 (fixed salt `learncard/v1/kdf`, info label `learncard/v1/secp256k1`, 32-byte output, deterministic counter retry on invalid scalars) and export the fixed-registry helpers `SEED_KDF_REGISTRY`, `SeedKdfPurpose`, `SEED_KDF_SALT`, `SECP256K1_KDF_LABEL`, `deriveKeyBytesFromSeed`, `deriveSecp256k1KeyBytesFromSeed`, and `isValidSecp256k1Scalar`. **Breaking:** secp256k1 private keys, secp256k1 DIDs (`did:key:zQ3s...`, `did:pkh`, `did:ethr`), and Ethereum addresses derived from a seed change. Ed25519 keys and `did:key:z6Mk...` values are unchanged. All-zero seeds (`'0'`, `'0'.repeat(64)`) are still accepted when deriving from an existing seed and keep the same ed25519 keys and DIDs. The new `assertNewSeedIsStrong` export rejects them, and only new-seed creation calls it (the CLI's `generateRandomSeed`).
- `@learncard/init`: stop installing `@learncard/ethereum-plugin` by default in `learnCardFromSeed`, `networkLearnCardFromSeed`, `didWebLearnCardFromSeed`, `didWebNetworkLearnCardFromSeed`, and `initLearnCard`. Pass `ethereumConfig` (e.g. `{}` or `{ network: 'sepolia' }`) to opt in.
- `@learncard/lca-api-plugin`: **Breaking:** `LCALearnCard` and `initLCALearnCard()` inherit `@learncard/init`'s default wallet shape and no longer include the Ethereum plugin or its methods by default. Pass `ethereumConfig` to `initLCALearnCard()` to opt in; it now has default and Ethereum overloads mirroring `initLearnCard`, and returns the new `LCALearnCardWithEthereum` type.
- `@learncard/cli`: omit optional Ethereum plugin methods from the default `call --list` catalog and require `--chain <name>` to enable the Ethereum plugin for Ethereum methods. New identities also reject an all-zero seed via `assertNewSeedIsStrong`; existing seeds in `.env` are never re-checked.
- `@learncard/learn-cloud-plugin`: keep the legacy LearnCloud index-field HMAC key byte-identical to main. The seed comes from the `getKey` of the plugin that owns the active `id.keypair('secp256k1')` (found the way core routes the ID plane, not the last-plugin-wins `invoke.getKey`), and is used only when that active key is exactly the key `@learncard/didkey-plugin` derives from the seed (DIDKey wallets, including did:web wallets built from a seed); then the input is base64url of the zero-padded 32 seed bytes, which is what raw-seed `secp256k1.d` was. In every other case (no `getKey`, an unrelated `getKey`, imported or custom keys) the active `secp256k1.d` is used as before. Existing index hashes do not change. Adds a runtime dependency on `@learncard/didkey-plugin` for the HKDF helper.
- `@learncard/didkit-plugin` / `@learncard/didkit-plugin-node`: document `generateSecp256k1KeyFromBytes` as hazmat (do not pass a LearnCard seed); no behavior change.
