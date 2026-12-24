import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { bytesToHex, hexToBytes } from './crypto';
import {
    XWING_CIPHERTEXT_BYTES,
    XWING_PUBLIC_KEY_BYTES,
    XWING_SECRET_KEY_BYTES,
    XWING_SHARED_SECRET_BYTES,
    constantTimeEqualStrings,
    decapsulateXWing,
    deriveXWingKeyPairFromMasterSeed,
    encapsulateXWing,
    generateXWingKeyPair,
    sha256Base64Url,
    xwingKeyPairFromSeed,
} from './xwing';

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

describe('X-Wing (@noble/post-quantum@0.7.1) KATs and Rust<->TS interop (N2, N3)', () => {
    it('matches all three official draft-connolly-cfrg-xwing-kem-06 test vectors', () => {
        const vectors = [
            {
                seed: '7f9c2ba4e88f827d616045507605853ed73b8093f6efbc88eb1a6eacfa66ef26',
                eseed: '3cb1eea988004b93103cfb0aeefd2a686e01fa4a58e8a3639ca8a1e3f9ae57e235b8cc873c23dc62b8d260169afa2f75ab916a58d974918835d25e6a435085b2',
                ss: 'd2df0522128f09dd8e2c92b1e905c793d8f57a54c3da25861f10bf4ca613e384',
                pkSha256: '2e816deebcd76c5c80d0cd2d174478871658e8e2ff42bc9d4a6e486372e856bb',
                ctSha256: '17cd532d657e44c897ca6583e548a5424fc70bf54f99515a4d2bcf99e3469f33',
            },
            {
                seed: 'badfd6dfaac359a5efbb7bcc4b59d538df9a04302e10c8bc1cbf1a0b3a5120ea',
                eseed: '17cda7cfad765f5623474d368ccca8af0007cd9f5e4c849f167a580b14aabdefaee7eef47cb0fca9767be1fda69419dfb927e9df07348b196691abaeb580b32d',
                ss: 'f2e86241c64d60f6649fbc6c5b7d17180b780a3f34355e64a85749949c45f150',
                pkSha256: 'c42ba5f8430d7d2c83739338203819f090e8303ce9c8b02107c272bfa5376916',
                ctSha256: '1661ea86d608a1924ba30840cb0a65f13ae051e3aec9cf0f064efc0bc92f2154',
            },
            {
                seed: 'ef58538b8d23f87732ea63b02b4fa0f4873360e2841928cd60dd4cee8cc0d4c9',
                eseed: '22a96188d032675c8ac850933c7aff1533b94c834adbb69c6115bad4692d8619f90b0cdf8a7b9c264029ac185b70b83f2801f2f4b3f70c593ea3aeeb613a7f1b',
                ss: '953f7f4e8c5b5049bdc771d1dffada0dd961477d1a2ae0988baa7ea6898d893f',
                pkSha256: '6b080d6b84f095342092fa7a22423e58bd681397ad0ef00eac92bd254db4fa95',
                ctSha256: 'd3ca5578500344b5896cffc4fd740c9311946b82951df155e6fd86a7966b43c6',
            },
        ];

        for (const vector of vectors) {
            const seed = hexToBytes(vector.seed);
            const eseed = hexToBytes(vector.eseed);
            const kp = xwingKeyPairFromSeed(seed);

            expect(kp.publicKey.length).toBe(XWING_PUBLIC_KEY_BYTES);
            expect(kp.secretKey.length).toBe(XWING_SECRET_KEY_BYTES);
            expect(sha256Hex(kp.publicKey)).toBe(vector.pkSha256);

            const { cipherText, sharedSecret } = encapsulateXWing(kp.publicKey, eseed);

            expect(cipherText.length).toBe(XWING_CIPHERTEXT_BYTES);
            expect(sharedSecret.length).toBe(XWING_SHARED_SECRET_BYTES);
            expect(sha256Hex(cipherText)).toBe(vector.ctSha256);
            expect(bytesToHex(sharedSecret)).toBe(vector.ss);

            const decapsulated = decapsulateXWing(cipherText, kp.secretKey);

            expect(bytesToHex(decapsulated)).toBe(vector.ss);
        }
    });

    it('matches the pinned Rust<->TS HKDF derivation and deterministic encapsulation vector (N2, N3)', async () => {
        const masterSeed = new Uint8Array(32).fill(0x42);
        const derived = await deriveXWingKeyPairFromMasterSeed(masterSeed);

        expect(bytesToHex(derived.secretKey)).toBe(
            'e467df3efeddeb03deb82d915a408134b9e4bfbe653cf5e3bd04be0c9bd6def7'
        );
        expect(sha256Hex(derived.publicKey)).toBe(
            '185e1b24bc12e9f7cce813879df2d2b4af9765b89ab1713ae5396401ae873dfe'
        );

        const { cipherText, sharedSecret } = encapsulateXWing(
            derived.publicKey,
            new Uint8Array(64).fill(0x24)
        );

        expect(sha256Hex(cipherText)).toBe(
            '5343983d6823b32d987c4c17a342db85fd5acc5e3a3c42ed5768a25cfd1dd95a'
        );
        expect(bytesToHex(sharedSecret)).toBe(
            '742b595d42b342d98f898174044ec4ba498745418be859e699c14288af431f3e'
        );

        expect(bytesToHex(decapsulateXWing(cipherText, derived.secretKey))).toBe(
            bytesToHex(sharedSecret)
        );
    });

    it('generates distinct keys, fails with wrong secret key, and validates byte lengths', async () => {
        const kp1 = generateXWingKeyPair();
        const kp2 = generateXWingKeyPair();

        expect(bytesToHex(kp1.publicKey)).not.toBe(bytesToHex(kp2.publicKey));

        const { cipherText, sharedSecret } = encapsulateXWing(kp1.publicKey);
        const wrongSecret = decapsulateXWing(cipherText, kp2.secretKey);

        expect(bytesToHex(wrongSecret)).not.toBe(bytesToHex(sharedSecret));

        const h1 = await sha256Base64Url(kp1.publicKey);
        const h2 = await sha256Base64Url(kp2.publicKey);

        expect(h1).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(constantTimeEqualStrings(h1, h1)).toBe(true);
        expect(constantTimeEqualStrings(h1, h2)).toBe(false);

        expect(() => xwingKeyPairFromSeed(new Uint8Array(16))).toThrow(/Invalid X-Wing seed/);
        expect(() => encapsulateXWing(new Uint8Array(32))).toThrow(/Invalid X-Wing public key/);
        expect(() => decapsulateXWing(new Uint8Array(32), kp1.secretKey)).toThrow(
            /Invalid X-Wing ciphertext/
        );
        expect(() => decapsulateXWing(cipherText, new Uint8Array(16))).toThrow(
            /Invalid X-Wing secret key/
        );
    });
});
