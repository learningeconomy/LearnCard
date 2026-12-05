/**
 * Tests for QR Login Crypto Helpers (X25519 ECDH + AES-256-GCM)
 */

import { describe, it, expect } from 'vitest';

import {
    QR_LOGIN_V2_ALGORITHM,
    QR_LOGIN_V2_VERSION,
    generateEphemeralKeypair,
    encryptShareForTransfer,
    decryptShareFromTransfer,
    isXWingEncryptedSharePayload,
    type EncryptedSharePayload,
    type XWingEncryptedSharePayload,
} from './qr-crypto';

// Node 20+ supports X25519 in crypto.subtle.
// jsdom doesn't provide its own Web Crypto — it falls through to Node's.
// If this environment doesn't support X25519, skip gracefully.
const supportsX25519 = async (): Promise<boolean> => {
    try {
        await crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']);
        return true;
    } catch {
        return false;
    }
};

describe('QR Crypto (X25519 ECDH + AES-GCM)', async () => {
    const supported = await supportsX25519();

    it.skipIf(!supported)(
        'generateEphemeralKeypair returns a public key string and private CryptoKey',
        async () => {
            const keypair = await generateEphemeralKeypair();

            expect(keypair.publicKey).toBeTruthy();
            expect(typeof keypair.publicKey).toBe('string');

            // X25519 public keys are 32 bytes → 44 chars in base64
            expect(keypair.publicKey.length).toBeGreaterThanOrEqual(40);

            expect(keypair.privateKey).toBeTruthy();
            expect(keypair.privateKey.type).toBe('private');
        }
    );

    it.skipIf(!supported)('generates unique keypairs on each call', async () => {
        const kp1 = await generateEphemeralKeypair();
        const kp2 = await generateEphemeralKeypair();

        expect(kp1.publicKey).not.toBe(kp2.publicKey);
    });

    it.skipIf(!supported)('encrypt + decrypt round-trip produces the original share', async () => {
        const deviceShare = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab';

        // Device B generates keypair
        const deviceB = await generateEphemeralKeypair();

        // Device A encrypts the share for Device B
        const encrypted = await encryptShareForTransfer(deviceShare, deviceB.publicKey);

        expect(encrypted.ciphertext).toBeTruthy();
        expect(encrypted.iv).toBeTruthy();
        expect(encrypted.senderPublicKey).toBeTruthy();

        // Device B decrypts
        const decrypted = await decryptShareFromTransfer(encrypted, deviceB.privateKey);

        expect(decrypted).toBe(deviceShare);
    });

    it.skipIf(!supported)('decryption with wrong private key fails', async () => {
        const deviceShare = 'secret-share-data-12345';

        const deviceB = await generateEphemeralKeypair();
        const wrongKey = await generateEphemeralKeypair();

        const encrypted = await encryptShareForTransfer(deviceShare, deviceB.publicKey);

        // Try to decrypt with a different private key — should fail
        await expect(decryptShareFromTransfer(encrypted, wrongKey.privateKey)).rejects.toThrow();
    });

    it.skipIf(!supported)(
        'encrypted payload is different each time (unique IV + sender key)',
        async () => {
            const deviceShare = 'some-share';

            const deviceB = await generateEphemeralKeypair();

            const enc1 = await encryptShareForTransfer(deviceShare, deviceB.publicKey);
            const enc2 = await encryptShareForTransfer(deviceShare, deviceB.publicKey);

            // Different IVs
            expect(enc1.iv).not.toBe(enc2.iv);

            // Different sender keys (each call generates a new ephemeral pair)
            expect(enc1.senderPublicKey).not.toBe(enc2.senderPublicKey);

            // Different ciphertexts
            expect(enc1.ciphertext).not.toBe(enc2.ciphertext);

            // But both decrypt to the same share
            const dec1 = await decryptShareFromTransfer(enc1, deviceB.privateKey);
            const dec2 = await decryptShareFromTransfer(enc2, deviceB.privateKey);

            expect(dec1).toBe(deviceShare);
            expect(dec2).toBe(deviceShare);
        }
    );

    it.skipIf(!supported)('handles various share lengths correctly', async () => {
        const shares = [
            'short',
            'a'.repeat(66), // typical SSS hex share
            'a'.repeat(1000), // unusually long
            '🔐🔑', // unicode
        ];

        for (const share of shares) {
            const deviceB = await generateEphemeralKeypair();
            const encrypted = await encryptShareForTransfer(share, deviceB.publicKey);
            const decrypted = await decryptShareFromTransfer(encrypted, deviceB.privateKey);

            expect(decrypted).toBe(share);
        }
    });

    // -----------------------------------------------------------------------
    // X-Wing v2 hybrid QR login (B3, B9, N10, N12)
    // -----------------------------------------------------------------------

    it.skipIf(!supported)(
        'keeps Phase A default on legacy X25519 without X-Wing keys (B3)',
        async () => {
            const kp = await generateEphemeralKeypair();

            expect(kp.xwingPublicKey).toBeUndefined();
            expect(kp.xwingPublicKeySha256).toBeUndefined();
            expect(kp.xwingPrivateKey).toBeUndefined();
        }
    );

    it.skipIf(!supported)(
        'round-trips X-Wing v2 with verified SHA-256 QR commitment (B9)',
        async () => {
            const deviceShare =
                'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789ab';
            const deviceB = await generateEphemeralKeypair({ enableXWing: true });

            expect(deviceB.xwingPublicKey).toBeTruthy();
            expect(deviceB.xwingPublicKeySha256).toMatch(/^[A-Za-z0-9_-]{43}$/);
            expect(deviceB.xwingPrivateKey?.length).toBe(32);

            const encrypted = await encryptShareForTransfer(deviceShare, deviceB.publicKey, {
                recipientXWingPublicKey: deviceB.xwingPublicKey,
                expectedXWingPublicKeySha256: deviceB.xwingPublicKeySha256,
            });

            expect(isXWingEncryptedSharePayload(encrypted)).toBe(true);

            if (isXWingEncryptedSharePayload(encrypted)) {
                expect(encrypted.version).toBe(QR_LOGIN_V2_VERSION);
                expect(encrypted.algorithm).toBe(QR_LOGIN_V2_ALGORITHM);
                expect(Buffer.from(encrypted.kemCiphertext, 'base64').length).toBe(1120);
            }

            await expect(decryptShareFromTransfer(encrypted, deviceB)).resolves.toBe(deviceShare);
        }
    );

    it.skipIf(!supported)(
        'rejects QR X-Wing commitment mismatch and relay key stripping (B9, N12)',
        async () => {
            const deviceB = await generateEphemeralKeypair({ enableXWing: true });
            const attacker = await generateEphemeralKeypair({ enableXWing: true });

            // Attacker swaps relay xwingPublicKey while QR commitment belongs to Device B
            await expect(
                encryptShareForTransfer('share-data', deviceB.publicKey, {
                    recipientXWingPublicKey: attacker.xwingPublicKey,
                    expectedXWingPublicKeySha256: deviceB.xwingPublicKeySha256,
                })
            ).rejects.toThrow(/commitment mismatch/i);

            // Relay strips xwingPublicKey to attempt downgrade to legacy X25519
            await expect(
                encryptShareForTransfer('share-data', deviceB.publicKey, {
                    expectedXWingPublicKeySha256: deviceB.xwingPublicKeySha256,
                })
            ).rejects.toThrow(/missing from session despite QR commitment/i);
        }
    );

    it.skipIf(!supported)(
        'interoperates in both directions during Phase A -> Phase B transition (B3, B9)',
        async () => {
            const share = 'mixed-version-share-0123456789';

            // Phase B requester + legacy v1 approver (ignores X-Wing, encrypts to X25519)
            const phaseBRequester = await generateEphemeralKeypair({ enableXWing: true });
            const legacyPayload = await encryptShareForTransfer(share, phaseBRequester.publicKey);

            expect(isXWingEncryptedSharePayload(legacyPayload)).toBe(false);
            await expect(decryptShareFromTransfer(legacyPayload, phaseBRequester)).resolves.toBe(
                share
            );

            // Legacy Phase A requester + updated approver (no X-Wing key -> falls back to v1)
            const legacyRequester = await generateEphemeralKeypair();
            const fallbackPayload = await encryptShareForTransfer(
                share,
                legacyRequester.publicKey,
                {}
            );

            expect(isXWingEncryptedSharePayload(fallbackPayload)).toBe(false);
            await expect(
                decryptShareFromTransfer(fallbackPayload, legacyRequester.privateKey)
            ).resolves.toBe(share);

            // Short-code flow (no QR commitment, relay carries xwingPublicKey) -> prefers X-Wing v2
            const shortCodePayload = await encryptShareForTransfer(
                share,
                phaseBRequester.publicKey,
                {
                    recipientXWingPublicKey: phaseBRequester.xwingPublicKey,
                }
            );

            expect(isXWingEncryptedSharePayload(shortCodePayload)).toBe(true);
            await expect(decryptShareFromTransfer(shortCodePayload, phaseBRequester)).resolves.toBe(
                share
            );
        }
    );

    it.skipIf(!supported)(
        'rejects wrong key, tampered kemCiphertext/iv/ciphertext, and v1/v2 field confusion',
        async () => {
            const deviceB = await generateEphemeralKeypair({ enableXWing: true });
            const wrongDevice = await generateEphemeralKeypair({ enableXWing: true });
            const encrypted = (await encryptShareForTransfer('secret-share', deviceB.publicKey, {
                recipientXWingPublicKey: deviceB.xwingPublicKey,
                expectedXWingPublicKeySha256: deviceB.xwingPublicKeySha256,
            })) as XWingEncryptedSharePayload;

            // Wrong X-Wing keypair
            await expect(decryptShareFromTransfer(encrypted, wrongDevice)).rejects.toThrow();

            // Bare X25519 CryptoKey cannot decrypt v2
            await expect(decryptShareFromTransfer(encrypted, deviceB.privateKey)).rejects.toThrow(
                /X-Wing private key is required/i
            );

            const flipChar = (s: string): string =>
                `${s.slice(0, -2)}${s.at(-2) === 'A' ? 'B' : 'A'}${s.at(-1)}`;

            // Tampered kemCiphertext, iv, ciphertext
            await expect(
                decryptShareFromTransfer(
                    { ...encrypted, kemCiphertext: flipChar(encrypted.kemCiphertext) },
                    deviceB
                )
            ).rejects.toThrow();
            await expect(
                decryptShareFromTransfer({ ...encrypted, iv: flipChar(encrypted.iv) }, deviceB)
            ).rejects.toThrow();
            await expect(
                decryptShareFromTransfer(
                    { ...encrypted, ciphertext: flipChar(encrypted.ciphertext) },
                    deviceB
                )
            ).rejects.toThrow();

            // v1/v2 field confusion & algorithm confusion
            await expect(
                decryptShareFromTransfer(
                    {
                        ...encrypted,
                        senderPublicKey: deviceB.publicKey,
                    } as unknown as EncryptedSharePayload,
                    deviceB
                )
            ).rejects.toThrow(/Invalid or unsupported v2/i);

            await expect(
                decryptShareFromTransfer(
                    {
                        ...encrypted,
                        algorithm: 'X25519-FAKE',
                    } as unknown as EncryptedSharePayload,
                    deviceB
                )
            ).rejects.toThrow(/Invalid or unsupported v2/i);
        }
    );
});
