import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { utf8ToBytes } from '@noble/hashes/utils';

/**
 * Fixed domain-separation salt for LearnCard v1 seed HKDF derivations (UTF-8).
 *
 * A fixed application-specific salt binds the HKDF-Extract PRK to LearnCard v1 key
 * derivation instead of using RFC 5869's all-zero default salt, while keeping derivation
 * stateless and deterministic across JS and Rust implementations.
 */
export const SEED_KDF_SALT = 'learncard/v1/kdf';

/** HKDF info label for deriving a secp256k1 private key from a LearnCard seed. */
export const SECP256K1_KDF_LABEL = 'learncard/v1/secp256k1';

const SEED_KDF_SALT_BYTES = utf8ToBytes(SEED_KDF_SALT);
const MAX_HKDF_SHA256_BYTES = 255 * 32;
const MAX_SECP256K1_ATTEMPTS = 256;

/** secp256k1 group order n = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141. */
const SECP256K1_ORDER_BYTES = new Uint8Array([
    0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xfe,
    0xba, 0xae, 0xdc, 0xe6, 0xaf, 0x48, 0xa0, 0x3b, 0xbf, 0xd2, 0x5e, 0x8c, 0xd0, 0x36, 0x41, 0x41,
]);

/**
 * Derives domain-separated key material from a LearnCard seed using HKDF-SHA256 (RFC 5869).
 *
 * Parameters:
 * - Hash: SHA-256
 * - IKM: raw seed bytes (typically 32 bytes from `didKeySeedToBytes`)
 * - Salt: UTF-8(`"learncard/v1/kdf"`) — fixed domain-separation salt (see `SEED_KDF_SALT`)
 * - Info: UTF-8(`label`), following the `learncard/v1/<alg>` convention (e.g.
 *   `"learncard/v1/secp256k1"`, `"learncard/v1/ml-dsa-65"`, `"learncard/v1/x-wing"`)
 * - Output length: `length` bytes (default 32)
 */
export const deriveKeyBytesFromSeed = (
    seedBytes: Uint8Array,
    label: string,
    length = 32
): Uint8Array => {
    if (seedBytes.length === 0) throw new Error('Seed bytes must not be empty');

    if (label.length === 0) throw new Error('KDF label must not be empty');

    if (!Number.isInteger(length) || length <= 0 || length > MAX_HKDF_SHA256_BYTES) {
        throw new Error(
            `Derived key length must be an integer between 1 and ${MAX_HKDF_SHA256_BYTES}`
        );
    }

    return hkdf(sha256, seedBytes, SEED_KDF_SALT_BYTES, utf8ToBytes(label), length);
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
    derive: (
        seed: Uint8Array,
        label: string,
        length?: number
    ) => Uint8Array = deriveKeyBytesFromSeed
): Uint8Array => {
    for (let attempt = 0; attempt < MAX_SECP256K1_ATTEMPTS; attempt++) {
        const label = attempt === 0 ? SECP256K1_KDF_LABEL : `${SECP256K1_KDF_LABEL}/${attempt}`;
        const candidate = derive(seedBytes, label, 32);

        if (isValidSecp256k1Scalar(candidate)) return candidate;
    }

    throw new Error('Failed to derive a valid secp256k1 private key scalar from seed');
};

/**
 * Derives a valid 32-byte secp256k1 private key scalar from a LearnCard seed via HKDF-SHA256.
 *
 * Uses `deriveKeyBytesFromSeed(seedBytes, 'learncard/v1/secp256k1', 32)` on attempt 0. In the
 * negligible (~2^-128) case where the output is `0` or `>= n`, deterministically retries with
 * info labels `'learncard/v1/secp256k1/1'`, `'learncard/v1/secp256k1/2'`, etc. until a valid
 * scalar in `[1, n - 1]` is produced.
 */
export const deriveSecp256k1KeyBytesFromSeed = (seedBytes: Uint8Array): Uint8Array =>
    deriveSecp256k1Scalar(seedBytes);
