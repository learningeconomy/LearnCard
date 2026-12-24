import { beforeAll, describe, expect, it } from 'vitest';

import { bufferToBase64 } from './crypto';
import {
    EMAIL_RELAY_ALGORITHM,
    EMAIL_RELAY_V2_ALGORITHM,
    EMAIL_RELAY_V2_ENVELOPE_VERSION,
    decryptEmailRelayPayload,
    encryptEmailRelayPayload,
    generateEmailRelayConfirmationCode,
    parseEmailRelayEnvelope,
    type EmailRelayEnvelopeV2,
} from './email-relay-crypto';
import { generateXWingKeyPair, toArrayBuffer } from './xwing';

describe('email relay encryption', () => {
    let publicKeyBase64 = '';
    let privateKeyBase64 = '';

    beforeAll(async () => {
        const keyPair = await crypto.subtle.generateKey(
            { name: 'ECDH', namedCurve: 'P-256' },
            true,
            ['deriveBits']
        );
        const [publicKey, privateKey] = await Promise.all([
            crypto.subtle.exportKey('spki', keyPair.publicKey),
            crypto.subtle.exportKey('pkcs8', keyPair.privateKey),
        ]);

        publicKeyBase64 = bufferToBase64(publicKey);
        privateKeyBase64 = bufferToBase64(privateKey);
    });

    it('sends no raw recovery key and round-trips with the relay private key', async () => {
        const recoveryKey = `0001${'ab'.repeat(48)}`;
        const confirmationCode = '483920';
        const envelope = await encryptEmailRelayPayload(
            {
                targetEmail: 'Recovery@Example.com',
                recoveryKey,
                confirmationCode,
                branding: { brandName: 'Test Tenant', fromDomain: 'example.com' },
            },
            publicKeyBase64,
            'test-key-1'
        );

        expect(JSON.stringify(envelope)).not.toContain(recoveryKey);
        expect(JSON.stringify(envelope)).not.toContain(confirmationCode);
        await expect(decryptEmailRelayPayload(envelope, privateKeyBase64)).resolves.toEqual({
            version: 1,
            targetEmail: 'recovery@example.com',
            recoveryKey,
            confirmationCode,
            branding: { brandName: 'Test Tenant', fromDomain: 'example.com' },
        });
    });

    it('authenticates envelope metadata and ciphertext', async () => {
        const envelope = await encryptEmailRelayPayload(
            {
                targetEmail: 'recovery@example.com',
                recoveryKey: `0002${'cd'.repeat(48)}`,
                confirmationCode: '123456',
            },
            publicKeyBase64,
            'test-key-1'
        );

        await expect(
            decryptEmailRelayPayload({ ...envelope, keyId: 'other-key' }, privateKeyBase64)
        ).rejects.toThrow();

        const lastCharacter = envelope.ciphertext.at(-1);
        const tamperedCiphertext = `${envelope.ciphertext.slice(0, -1)}${
            lastCharacter === 'A' ? 'B' : 'A'
        }`;

        await expect(
            decryptEmailRelayPayload(
                { ...envelope, ciphertext: tamperedCiphertext },
                privateKeyBase64
            )
        ).rejects.toThrow();
    });

    it('generates exactly six decimal digits', () => {
        const codes = Array.from({ length: 100 }, generateEmailRelayConfirmationCode);

        expect(codes.every(code => /^\d{6}$/.test(code))).toBe(true);
    });

    it('dispatches 1,216-byte X-Wing public keys to v2 envelopes and round-trips decryption (N9)', async () => {
        const xwing = generateXWingKeyPair();
        const xwingPublicKeyBase64 = bufferToBase64(toArrayBuffer(xwing.publicKey));
        const xwingPrivateKeyBase64 = bufferToBase64(toArrayBuffer(xwing.secretKey));
        const recoveryKey = `0003${'ef'.repeat(48)}`;
        const confirmationCode = '901234';

        const envelope = await encryptEmailRelayPayload(
            {
                targetEmail: 'Hybrid@Example.com',
                recoveryKey,
                confirmationCode,
                branding: { brandName: 'PQC Tenant', fromDomain: 'example.com' },
            },
            xwingPublicKeyBase64,
            'xwing-key-1'
        );

        expect(envelope.version).toBe(EMAIL_RELAY_V2_ENVELOPE_VERSION);
        expect(envelope.algorithm).toBe(EMAIL_RELAY_V2_ALGORITHM);
        expect('kemCiphertext' in envelope).toBe(true);
        expect(JSON.stringify(envelope)).not.toContain(recoveryKey);
        expect(JSON.stringify(envelope)).not.toContain(confirmationCode);

        await expect(decryptEmailRelayPayload(envelope, xwingPrivateKeyBase64)).resolves.toEqual({
            version: 1,
            targetEmail: 'hybrid@example.com',
            recoveryKey,
            confirmationCode,
            branding: { brandName: 'PQC Tenant', fromDomain: 'example.com' },
        });
    });

    it('rejects wrong key, tampered kemCiphertext/ciphertext/AAD, and v1/v2 field confusion', async () => {
        const xwing = generateXWingKeyPair();
        const otherXwing = generateXWingKeyPair();
        const xwingPublicKeyBase64 = bufferToBase64(toArrayBuffer(xwing.publicKey));
        const xwingPrivateKeyBase64 = bufferToBase64(toArrayBuffer(xwing.secretKey));
        const otherPrivateKeyBase64 = bufferToBase64(toArrayBuffer(otherXwing.secretKey));

        const v2 = (await encryptEmailRelayPayload(
            {
                targetEmail: 'recovery@example.com',
                recoveryKey: `0004${'11'.repeat(48)}`,
                confirmationCode: '654321',
            },
            xwingPublicKeyBase64,
            'xwing-key-1'
        )) as EmailRelayEnvelopeV2;

        const v1 = await encryptEmailRelayPayload(
            {
                targetEmail: 'recovery@example.com',
                recoveryKey: `0004${'22'.repeat(48)}`,
                confirmationCode: '654321',
            },
            publicKeyBase64,
            'p256-key-1'
        );

        // Wrong X-Wing key & cross-algorithm keys
        await expect(decryptEmailRelayPayload(v2, otherPrivateKeyBase64)).rejects.toThrow();
        await expect(decryptEmailRelayPayload(v2, privateKeyBase64)).rejects.toThrow(
            /Invalid X-Wing private key length/i
        );
        await expect(decryptEmailRelayPayload(v1, xwingPrivateKeyBase64)).rejects.toThrow();

        // AAD (keyId) mismatch & tampered kemCiphertext / ciphertext
        await expect(
            decryptEmailRelayPayload({ ...v2, keyId: 'other-key' }, xwingPrivateKeyBase64)
        ).rejects.toThrow();

        const flip = (s: string): string =>
            `${s.slice(0, -2)}${s.at(-2) === 'A' ? 'B' : 'A'}${s.at(-1)}`;

        await expect(
            decryptEmailRelayPayload(
                { ...v2, kemCiphertext: flip(v2.kemCiphertext) },
                xwingPrivateKeyBase64
            )
        ).rejects.toThrow();
        await expect(
            decryptEmailRelayPayload(
                { ...v2, ciphertext: flip(v2.ciphertext) },
                xwingPrivateKeyBase64
            )
        ).rejects.toThrow();

        // Envelope field & version/algorithm confusion
        expect(() => parseEmailRelayEnvelope({ ...v1, kemCiphertext: v2.kemCiphertext })).toThrow(
            /Unexpected kemCiphertext/i
        );
        expect(() => parseEmailRelayEnvelope({ ...v2, ephemeralPublicKey: 'AAAA' })).toThrow(
            /Unexpected ephemeralPublicKey/i
        );
        expect(() => parseEmailRelayEnvelope({ ...v2, algorithm: EMAIL_RELAY_ALGORITHM })).toThrow(
            /Unsupported email relay algorithm/i
        );
        expect(() => parseEmailRelayEnvelope({ ...v2, version: 3 })).toThrow(
            /Unsupported email relay envelope version/i
        );
    });
});
