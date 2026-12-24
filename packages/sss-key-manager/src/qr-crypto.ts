/**
 * QR Login Crypto Helpers
 *
 * Cross-device share transfer encryption supporting:
 *   - Legacy v1: X25519 ECDH + HKDF-SHA256 + AES-256-GCM (Web Crypto)
 *   - Hybrid v2: X-Wing (X25519 + ML-KEM-768) KEM + HKDF-SHA256 + AES-256-GCM
 *
 * Dual-key QR transition (Phase A -> Phase B):
 *   - Phase A (default): requesters generate only X25519 keys, while approvers
 *     and requesters already understand v2 X-Wing payloads.
 *   - Phase B (`enableXWing: true`): Device B generates both an ephemeral X25519
 *     keypair (for older approvers) and an ephemeral X-Wing keypair. The full
 *     1,216-byte X-Wing public key is stored on the relay session while the QR
 *     code carries only its compact SHA-256 commitment (~43 base64url chars).
 *     Device A fetches the full key from the relay, verifies it matches the QR
 *     commitment, and always prefers X-Wing when present.
 */

import { bufferToBase64, base64ToBuffer } from './crypto';
import {
    XWING_PUBLIC_KEY_BYTES,
    constantTimeEqualStrings,
    decapsulateXWing,
    encapsulateXWing,
    generateXWingKeyPair,
    sha256Base64Url,
    toArrayBuffer,
} from './xwing';

// ---------------------------------------------------------------------------
// Constants & Types
// ---------------------------------------------------------------------------

export const QR_LOGIN_V2_VERSION = 2 as const;
export const QR_LOGIN_V2_ALGORITHM = 'X-Wing-HKDF-SHA256-AES-256-GCM' as const;

const QR_LOGIN_V1_HKDF_INFO = 'learncard-qr-login-v1';
const QR_LOGIN_V2_HKDF_INFO = 'learncard-qr-login-v2';
const QR_LOGIN_V2_AAD = `${QR_LOGIN_V2_VERSION}|${QR_LOGIN_V2_ALGORITHM}`;

export interface GenerateEphemeralKeypairOptions {
    /**
     * Phase B write gate (default `false`): when `true`, generate an ephemeral
     * X-Wing keypair alongside the legacy X25519 keypair so updated approvers
     * use post-quantum hybrid encryption while older approvers still succeed.
     */
    enableXWing?: boolean;
}

export interface EphemeralKeypair {
    /** Base64-encoded X25519 public key (sent to server / encoded in QR for legacy approvers) */
    publicKey: string;

    /** Raw X25519 CryptoKey — kept in memory on Device B, never leaves the device */
    privateKey: CryptoKey;

    /**
     * Optional base64-encoded 1,216-byte X-Wing public key (uploaded to relay session only;
     * never placed raw into the QR code).
     */
    xwingPublicKey?: string;

    /**
     * Base64url-encoded SHA-256 digest of the raw 1,216-byte X-Wing public key.
     * Embedded in the QR payload so approvers verify the relay-fetched key out-of-band.
     */
    xwingPublicKeySha256?: string;

    /** Raw 32-byte X-Wing secret seed — kept in memory on Device B, never serialized */
    xwingPrivateKey?: Uint8Array;
}

export interface LegacyEncryptedSharePayload {
    /** Base64-encoded AES-256-GCM ciphertext */
    ciphertext: string;

    /** Base64-encoded 12-byte IV */
    iv: string;

    /** Base64-encoded ephemeral X25519 public key of the *sender* (Device A) */
    senderPublicKey: string;
}

export interface XWingEncryptedSharePayload {
    /** Protocol version 2 (post-quantum hybrid X-Wing) */
    version: typeof QR_LOGIN_V2_VERSION;

    /** Explicit algorithm identifier (prevents version/algorithm confusion) */
    algorithm: typeof QR_LOGIN_V2_ALGORITHM;

    /** Base64-encoded 1,120-byte X-Wing KEM ciphertext */
    kemCiphertext: string;

    /** Base64-encoded 12-byte AES-256-GCM IV */
    iv: string;

    /** Base64-encoded AES-256-GCM ciphertext */
    ciphertext: string;
}

export type EncryptedSharePayload = LegacyEncryptedSharePayload | XWingEncryptedSharePayload;

export interface EncryptShareOptions {
    /** Base64-encoded 1,216-byte X-Wing public key retrieved from the relay session */
    recipientXWingPublicKey?: string;

    /**
     * Base64url-encoded SHA-256 commitment scanned from the QR code.
     * When present, `recipientXWingPublicKey` MUST be present and match this digest;
     * otherwise encryption throws rather than downgrading or trusting a tampered key.
     */
    expectedXWingPublicKeySha256?: string;
}

const encodeUtf8 = (value: string): ArrayBuffer => toArrayBuffer(new TextEncoder().encode(value));

const isEphemeralKeypair = (key: CryptoKey | EphemeralKeypair): key is EphemeralKeypair =>
    typeof key === 'object' && key !== null && 'privateKey' in key;

/** Type guard for v2 X-Wing QR login encrypted share payloads. */
export const isXWingEncryptedSharePayload = (
    payload: EncryptedSharePayload
): payload is XWingEncryptedSharePayload =>
    'version' in payload &&
    payload.version === QR_LOGIN_V2_VERSION &&
    'algorithm' in payload &&
    payload.algorithm === QR_LOGIN_V2_ALGORITHM;

// ---------------------------------------------------------------------------
// Key Generation & Commitment Verification
// ---------------------------------------------------------------------------

/**
 * Verify that a relay-fetched base64 X-Wing public key matches the SHA-256
 * base64url commitment scanned from Device B's QR code.
 */
export const verifyQrXWingPublicKeyCommitment = async (
    xwingPublicKeyBase64: string,
    expectedSha256: string
): Promise<boolean> => {
    const trimmedKey = xwingPublicKeyBase64.trim();
    const trimmedExpected = expectedSha256.trim();

    if (!trimmedKey || !trimmedExpected) return false;

    let keyBytes: Uint8Array;

    try {
        keyBytes = base64ToBuffer(trimmedKey);
    } catch {
        return false;
    }

    if (keyBytes.length !== XWING_PUBLIC_KEY_BYTES) return false;

    const actualHash = await sha256Base64Url(keyBytes);

    return constantTimeEqualStrings(actualHash, trimmedExpected);
};

/**
 * Generate an ephemeral keypair for the new device (Device B).
 *
 * Always generates an X25519 keypair for backward compatibility with older
 * approver builds. When `options.enableXWing` is `true` (Phase B), also
 * generates an ephemeral X-Wing keypair and its compact SHA-256 QR commitment.
 */
export const generateEphemeralKeypair = async (
    options: GenerateEphemeralKeypairOptions = {}
): Promise<EphemeralKeypair> => {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
        throw new Error(
            'Web Crypto API is not available. This feature requires a secure context (HTTPS). ' +
                'If you are running a Capacitor dev server over HTTP, use a production build or configure HTTPS.'
        );
    }

    const keyPair = (await crypto.subtle.generateKey({ name: 'X25519' }, false, [
        'deriveBits',
    ])) as CryptoKeyPair;

    const rawPublicKey = await crypto.subtle.exportKey('raw', keyPair.publicKey);

    const base: EphemeralKeypair = {
        publicKey: bufferToBase64(rawPublicKey),
        privateKey: keyPair.privateKey,
    };

    if (!options.enableXWing) return base;

    const xwing = generateXWingKeyPair();
    const xwingPublicKey = bufferToBase64(toArrayBuffer(xwing.publicKey));
    const xwingPublicKeySha256 = await sha256Base64Url(xwing.publicKey);

    return {
        ...base,
        xwingPublicKey,
        xwingPublicKeySha256,
        xwingPrivateKey: xwing.secretKey,
    };
};

// ---------------------------------------------------------------------------
// Shared Secret Derivation
// ---------------------------------------------------------------------------

/** Import a raw X25519 public key from base64. */
const importPublicKey = async (base64Key: string): Promise<CryptoKey> =>
    crypto.subtle.importKey(
        'raw',
        toArrayBuffer(base64ToBuffer(base64Key)),
        { name: 'X25519' },
        false,
        []
    );

/** Derive a 256-bit AES-GCM key from shared secret bytes using HKDF-SHA256. */
const deriveAesKeyFromSharedSecret = async (
    sharedSecret: ArrayBuffer,
    info: string
): Promise<CryptoKey> => {
    const hkdfKey = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, [
        'deriveKey',
    ]);

    return crypto.subtle.deriveKey(
        {
            name: 'HKDF',
            hash: 'SHA-256',
            salt: new Uint8Array(32), // fixed zero salt (ephemeral keys / KEM provide freshness)
            info: encodeUtf8(info),
        },
        hkdfKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    );
};

/**
 * Derive a 256-bit AES-GCM key from our X25519 private key + their X25519 public key
 * using X25519 ECDH -> HKDF-SHA256 (legacy v1).
 */
const deriveSharedAesKey = async (
    ourPrivateKey: CryptoKey,
    theirPublicKeyBase64: string
): Promise<CryptoKey> => {
    const theirPublicKey = await importPublicKey(theirPublicKeyBase64);

    const sharedBits = await crypto.subtle.deriveBits(
        { name: 'X25519', public: theirPublicKey },
        ourPrivateKey,
        256
    );

    return deriveAesKeyFromSharedSecret(sharedBits, QR_LOGIN_V1_HKDF_INFO);
};

// ---------------------------------------------------------------------------
// Encrypt / Decrypt
// ---------------------------------------------------------------------------

/**
 * Encrypt a device share for transfer to Device B.
 *
 * Called by Device A (the logged-in device):
 *   - If `options.expectedXWingPublicKeySha256` is present (QR scan), verifies
 *     `options.recipientXWingPublicKey` is present and matches the SHA-256
 *     commitment, then encrypts with X-Wing v2 (refuses to downgrade).
 *   - If `options.recipientXWingPublicKey` is present (e.g. short-code lookup),
 *     always prefers X-Wing v2 over legacy X25519.
 *   - Otherwise falls back to legacy v1 X25519 ECDH + AES-256-GCM.
 */
export const encryptShareForTransfer = async (
    deviceShare: string,
    recipientPublicKey: string,
    options: EncryptShareOptions = {}
): Promise<EncryptedSharePayload> => {
    const expectedHash = options.expectedXWingPublicKeySha256?.trim();
    const recipientXWingKey = options.recipientXWingPublicKey?.trim();

    if (expectedHash) {
        if (!recipientXWingKey) {
            throw new Error(
                'QR login X-Wing public key missing from session despite QR commitment'
            );
        }

        const verified = await verifyQrXWingPublicKeyCommitment(recipientXWingKey, expectedHash);

        if (!verified) {
            throw new Error('QR login X-Wing public key commitment mismatch');
        }
    }

    if (recipientXWingKey) {
        const xwingPublicKeyBytes = base64ToBuffer(recipientXWingKey);

        if (xwingPublicKeyBytes.length !== XWING_PUBLIC_KEY_BYTES) {
            throw new Error('Invalid QR login X-Wing public key length');
        }

        const { cipherText, sharedSecret } = encapsulateXWing(xwingPublicKeyBytes);
        const aesKey = await deriveAesKeyFromSharedSecret(
            toArrayBuffer(sharedSecret),
            QR_LOGIN_V2_HKDF_INFO
        );

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertextBuffer = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: encodeUtf8(QR_LOGIN_V2_AAD) },
            aesKey,
            encodeUtf8(deviceShare)
        );

        return {
            version: QR_LOGIN_V2_VERSION,
            algorithm: QR_LOGIN_V2_ALGORITHM,
            kemCiphertext: bufferToBase64(toArrayBuffer(cipherText)),
            iv: bufferToBase64(toArrayBuffer(iv)),
            ciphertext: bufferToBase64(ciphertextBuffer),
        };
    }

    // Legacy v1: X25519 ECDH + AES-256-GCM
    const senderKeypair = await generateEphemeralKeypair();
    const aesKey = await deriveSharedAesKey(senderKeypair.privateKey, recipientPublicKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));

    const ciphertextBuffer = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        aesKey,
        encodeUtf8(deviceShare)
    );

    return {
        ciphertext: bufferToBase64(ciphertextBuffer),
        iv: bufferToBase64(toArrayBuffer(iv)),
        senderPublicKey: senderKeypair.publicKey,
    };
};

/**
 * Decrypt a device share received from Device A.
 *
 * Accepts either Device B's full `EphemeralKeypair` (supports both v1 X25519
 * and v2 X-Wing payloads) or a bare legacy X25519 `CryptoKey` (v1 only).
 */
export const decryptShareFromTransfer = async (
    payload: EncryptedSharePayload,
    recipientKey: CryptoKey | EphemeralKeypair
): Promise<string> => {
    const raw = payload as unknown as Record<string, unknown>;
    const hasV2Field = 'version' in raw || 'algorithm' in raw || 'kemCiphertext' in raw;

    if (hasV2Field) {
        if (
            raw.version !== QR_LOGIN_V2_VERSION ||
            raw.algorithm !== QR_LOGIN_V2_ALGORITHM ||
            typeof raw.kemCiphertext !== 'string' ||
            typeof raw.iv !== 'string' ||
            typeof raw.ciphertext !== 'string' ||
            'senderPublicKey' in raw
        ) {
            throw new Error('Invalid or unsupported v2 QR login encrypted payload');
        }

        const xwingPrivateKey = isEphemeralKeypair(recipientKey)
            ? recipientKey.xwingPrivateKey
            : undefined;

        if (!xwingPrivateKey) {
            throw new Error('X-Wing private key is required to decrypt a v2 QR login payload');
        }

        const sharedSecret = decapsulateXWing(base64ToBuffer(raw.kemCiphertext), xwingPrivateKey);

        const aesKey = await deriveAesKeyFromSharedSecret(
            toArrayBuffer(sharedSecret),
            QR_LOGIN_V2_HKDF_INFO
        );

        const plaintextBuffer = await crypto.subtle.decrypt(
            {
                name: 'AES-GCM',
                iv: toArrayBuffer(base64ToBuffer(raw.iv)),
                additionalData: encodeUtf8(QR_LOGIN_V2_AAD),
            },
            aesKey,
            toArrayBuffer(base64ToBuffer(raw.ciphertext))
        );

        return new TextDecoder().decode(plaintextBuffer);
    }

    if (
        typeof raw.senderPublicKey !== 'string' ||
        typeof raw.iv !== 'string' ||
        typeof raw.ciphertext !== 'string'
    ) {
        throw new Error('Invalid legacy QR login encrypted payload');
    }

    const privateKey = isEphemeralKeypair(recipientKey) ? recipientKey.privateKey : recipientKey;
    const aesKey = await deriveSharedAesKey(privateKey, raw.senderPublicKey);

    const plaintextBuffer = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toArrayBuffer(base64ToBuffer(raw.iv)) },
        aesKey,
        toArrayBuffer(base64ToBuffer(raw.ciphertext))
    );

    return new TextDecoder().decode(plaintextBuffer);
};
