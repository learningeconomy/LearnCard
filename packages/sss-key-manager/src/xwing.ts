/**
 * Shared X-Wing (X25519 + ML-KEM-768, draft-connolly-cfrg-xwing-kem-06) helpers
 * backed by @noble/post-quantum@0.7.1.
 *
 * Used by QR cross-device login (v2) and the email recovery relay (v2).
 * Wire sizes:
 *   - seed / secretKey: 32 bytes
 *   - publicKey:        1,216 bytes (1,184B ML-KEM-768 ek || 32B X25519 pk)
 *   - cipherText:       1,120 bytes (1,088B ML-KEM-768 ct || 32B X25519 ct)
 *   - sharedSecret:     32 bytes
 */

import { ml_kem768_x25519 } from '@noble/post-quantum/hybrid.js';
import { XWING_HKDF_INFO } from '@learncard/types';

export const XWING_PUBLIC_KEY_BYTES = 1216 as const;
export const XWING_SECRET_KEY_BYTES = 32 as const;
export const XWING_CIPHERTEXT_BYTES = 1120 as const;
export const XWING_SHARED_SECRET_BYTES = 32 as const;
export const XWING_ENCAP_RANDOMNESS_BYTES = 64 as const;

export interface XWingKeyPair {
    /** 1,216-byte X-Wing encapsulation (public) key */
    publicKey: Uint8Array;

    /** 32-byte X-Wing seed (decapsulation key) */
    secretKey: Uint8Array;
}

export interface XWingEncapsulation {
    /** 1,120-byte X-Wing KEM ciphertext */
    cipherText: Uint8Array;

    /** 32-byte combined shared secret */
    sharedSecret: Uint8Array;
}

/** Copy a Uint8Array into a fresh standalone ArrayBuffer for Web Crypto APIs. */
export const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
    const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));

    copy.set(bytes);

    return copy.buffer;
};

/** Generate a fresh ephemeral X-Wing keypair using Web Crypto CSPRNG. */
export const generateXWingKeyPair = (): XWingKeyPair => {
    const seed = new Uint8Array(XWING_SECRET_KEY_BYTES);

    crypto.getRandomValues(seed);

    return ml_kem768_x25519.keygen(seed);
};

/** Deterministically expand a 32-byte X-Wing seed into an X-Wing keypair. */
export const xwingKeyPairFromSeed = (seed: Uint8Array): XWingKeyPair => {
    if (seed.length !== XWING_SECRET_KEY_BYTES) {
        throw new Error(
            `Invalid X-Wing seed length: expected ${XWING_SECRET_KEY_BYTES}, got ${seed.length}`
        );
    }

    return ml_kem768_x25519.keygen(seed);
};

/**
 * Derive a deterministic X-Wing keypair from a 32-byte master seed via HKDF-SHA256
 * with empty salt and domain-separated info (default: "learncard/v1/x-wing").
 *
 * Matches Rust `didkit::jwe::derive_xwing_seed_from_seed` bit-for-bit.
 */
export const deriveXWingKeyPairFromMasterSeed = async (
    masterSeed: Uint8Array,
    info: string = XWING_HKDF_INFO
): Promise<XWingKeyPair> => {
    if (masterSeed.length !== 32) {
        throw new Error(`Invalid master seed length: expected 32, got ${masterSeed.length}`);
    }

    const hkdfKey = await crypto.subtle.importKey('raw', toArrayBuffer(masterSeed), 'HKDF', false, [
        'deriveBits',
    ]);

    const derivedBits = await crypto.subtle.deriveBits(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(0),
            info: toArrayBuffer(new TextEncoder().encode(info)),
        },
        hkdfKey,
        XWING_SECRET_KEY_BYTES * 8
    );

    return xwingKeyPairFromSeed(new Uint8Array(derivedBits));
};

/** Encapsulate a fresh (or deterministic, for KAT tests) shared secret to an X-Wing public key. */
export const encapsulateXWing = (
    publicKey: Uint8Array,
    randomness?: Uint8Array
): XWingEncapsulation => {
    if (publicKey.length !== XWING_PUBLIC_KEY_BYTES) {
        throw new Error(
            `Invalid X-Wing public key length: expected ${XWING_PUBLIC_KEY_BYTES}, got ${publicKey.length}`
        );
    }

    if (randomness !== undefined && randomness.length !== XWING_ENCAP_RANDOMNESS_BYTES) {
        throw new Error(
            `Invalid X-Wing encapsulation randomness length: expected ${XWING_ENCAP_RANDOMNESS_BYTES}, got ${randomness.length}`
        );
    }

    return ml_kem768_x25519.encapsulate(publicKey, randomness);
};

/** Decapsulate an X-Wing KEM ciphertext using a 32-byte X-Wing secret seed. */
export const decapsulateXWing = (cipherText: Uint8Array, secretKey: Uint8Array): Uint8Array => {
    if (cipherText.length !== XWING_CIPHERTEXT_BYTES) {
        throw new Error(
            `Invalid X-Wing ciphertext length: expected ${XWING_CIPHERTEXT_BYTES}, got ${cipherText.length}`
        );
    }

    if (secretKey.length !== XWING_SECRET_KEY_BYTES) {
        throw new Error(
            `Invalid X-Wing secret key length: expected ${XWING_SECRET_KEY_BYTES}, got ${secretKey.length}`
        );
    }

    return ml_kem768_x25519.decapsulate(cipherText, secretKey);
};

/** Encode bytes as unpadded RFC 4648 base64url. */
export const encodeBase64Url = (bytes: Uint8Array): string => {
    let binary = '';

    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);

    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

/** Compute the base64url-encoded SHA-256 digest of a byte slice (e.g. X-Wing QR commitment). */
export const sha256Base64Url = async (bytes: Uint8Array): Promise<string> => {
    const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));

    return encodeBase64Url(new Uint8Array(digest));
};

/** Constant-time byte array equality check. */
export const constantTimeEqual = (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;

    let diff = 0;

    for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;

    return diff === 0;
};

/** Constant-time UTF-8 string equality check (e.g. for comparing SHA-256 commitments). */
export const constantTimeEqualStrings = (a: string, b: string): boolean => {
    const encoder = new TextEncoder();

    return constantTimeEqual(encoder.encode(a), encoder.encode(b));
};
