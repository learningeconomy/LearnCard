import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { utf8ToBytes } from '@noble/hashes/utils';

/**
 * Fixed domain-separation salt for LearnCard v1 seed HKDF derivations (UTF-8).
 *
 * A fixed application-specific salt binds the HKDF-Extract PRK to LearnCard v1 key
 * derivation instead of using RFC 5869's all-zero default salt, while keeping derivation
 * stateless and deterministic across JS and Rust implementations.
 *
 * Normative cross-language spec and known-answer vectors:
 * `packages/plugins/didkey/test/kdf-vectors.v1.json`
 */
export const SEED_KDF_SALT = 'learncard/v1/kdf';

/**
 * Closed registry of LearnCard v1 seed KDF purposes.
 *
 * Each purpose maps to exactly one HKDF `info` label and one fixed output length so that
 * two keys can never share a prefix via different output lengths under the same HKDF label
 * (RFC 5869 HKDF-Expand does not bind the output length `L` into `info`).
 *
 * Rules for extending this registry:
 * - Never change an existing entry's `info` or `length`.
 * - Any new algorithm or different output length (e.g. a 64-byte ML-KEM seed) must register
 *   its own distinct `learncard/v1/<alg>` label.
 * - Reserved retry labels: `learncard/v1/secp256k1/<n>` (`n = 1..255`) are reserved for
 *   deterministic secp256k1 invalid-scalar rejection sampling and must never be registered
 *   as a purpose label.
 *
 * Normative cross-language test vectors: `packages/plugins/didkey/test/kdf-vectors.v1.json`.
 */
export const SEED_KDF_REGISTRY = {
    secp256k1: { info: 'learncard/v1/secp256k1', length: 32 },
    'ml-dsa-65': { info: 'learncard/v1/ml-dsa-65', length: 32 },
    'x-wing': { info: 'learncard/v1/x-wing', length: 32 },
} as const;

/** Registered LearnCard v1 seed KDF purpose key. */
export type SeedKdfPurpose = keyof typeof SEED_KDF_REGISTRY;

/** HKDF info label for deriving a secp256k1 private key from a LearnCard seed. */
export const SECP256K1_KDF_LABEL = SEED_KDF_REGISTRY.secp256k1.info;

const SEED_KDF_SALT_BYTES = utf8ToBytes(SEED_KDF_SALT);
const MAX_SECP256K1_ATTEMPTS = 256;

/** secp256k1 group order n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141. */
const SECP256K1_ORDER_BYTES = new Uint8Array([
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xfe,
    0xba, 0xae, 0xdc, 0xe6, 0xaf, 0x48, 0xa0, 0x3b, 0xbf, 0xd2, 0x5e, 0x8c, 0xd0, 0x36, 0x41, 0x41,
]);

/** Internal HKDF-SHA256 helper; not exported so callers cannot pass arbitrary (label, length) pairs. */
const hkdfExpandFromSeed = (seedBytes: Uint8Array, info: string, length: number): Uint8Array => {
    if (seedBytes.length === 0) throw new Error('Seed bytes must not be empty');

    return hkdf(sha256, seedBytes, SEED_KDF_SALT_BYTES, utf8ToBytes(info), length);
};

/**
 * Derives domain-separated key material from a LearnCard seed using HKDF-SHA256 (RFC 5869)
 * for a fixed purpose in `SEED_KDF_REGISTRY`.
 *
 * Parameters (normative vectors in `packages/plugins/didkey/test/kdf-vectors.v1.json`):
 * - Hash: SHA-256
 * - IKM: raw seed bytes (32 bytes from `didKeySeedToBytes`)
 * - Salt: UTF-8(`"learncard/v1/kdf"`) — see `SEED_KDF_SALT`
 * - Info & output length: uniquely fixed per `purpose` in `SEED_KDF_REGISTRY`
 */
export const deriveKeyBytesFromSeed = (
    seedBytes: Uint8Array,
    purpose: SeedKdfPurpose
): Uint8Array => {
    const entry = Object.prototype.hasOwnProperty.call(SEED_KDF_REGISTRY, purpose)
        ? SEED_KDF_REGISTRY[purpose]
        : undefined;

    if (!entry) throw new Error(`Unknown seed KDF purpose: ${String(purpose)}`);

    return hkdfExpandFromSeed(seedBytes, entry.info, entry.length);
};

/** Returns true iff `bytes` is a 32-byte big-endian integer in `[1, n - 1]` for secp256k1. */
export const isValidSecp256k1Scalar = (bytes: Uint8Array): boolean => {
    if (bytes.length !== 32) return false;

    let nonZero = 0;

    for (let i = 0; i < 32; i++) nonZero |= bytes[i]!;

    if (nonZero === 0) return false;

    for (let i = 0; i < 32; i++) {
        const b = bytes[i]!;
        const n = SECP256K1_ORDER_BYTES[i]!;

        if (b < n) return true;

        if (b > n) return false;
    }

    return false;
};

/**
 * Internal implementation of `deriveSecp256k1KeyBytesFromSeed` accepting a custom derivation
 * function so rejection sampling on invalid scalars can be tested deterministically.
 */
export const deriveSecp256k1Scalar = (
    seedBytes: Uint8Array,
    derive: (seed: Uint8Array, info: string, length: number) => Uint8Array = hkdfExpandFromSeed
): Uint8Array => {
    const { info: baseInfo, length } = SEED_KDF_REGISTRY.secp256k1;

    for (let attempt = 0; attempt < MAX_SECP256K1_ATTEMPTS; attempt++) {
        const info = attempt === 0 ? baseInfo : `${baseInfo}/${attempt}`;
        const candidate = derive(seedBytes, info, length);

        if (isValidSecp256k1Scalar(candidate)) return candidate;
    }

    throw new Error('Failed to derive a valid secp256k1 private key scalar from seed');
};

/**
 * Derives a valid 32-byte secp256k1 private key scalar from a LearnCard seed via HKDF-SHA256.
 *
 * Uses `SEED_KDF_REGISTRY.secp256k1` (`info = "learncard/v1/secp256k1"`, 32 bytes) on
 * attempt 0. In the negligible (~2^-128) case where the output is `0` or `>= n`,
 * deterministically retries with reserved info labels `"learncard/v1/secp256k1/1"`,
 * `"learncard/v1/secp256k1/2"`, etc. until a valid scalar in `[1, n - 1]` is produced.
 */
export const deriveSecp256k1KeyBytesFromSeed = (seedBytes: Uint8Array): Uint8Array =>
    deriveSecp256k1Scalar(seedBytes);
