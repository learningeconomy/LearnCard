import { hkdfSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';
import { getDidKitPlugin } from '@learncard/didkit-plugin';

import {
    SEED_KDF_SALT,
    SECP256K1_KDF_LABEL,
    deriveKeyBytesFromSeed,
    deriveSecp256k1KeyBytesFromSeed,
    getDidKeyPlugin,
    isValidSecp256k1Scalar,
} from '../src';
import { deriveSecp256k1Scalar } from '../src/kdf';

const wasm = readFile(new URL('../../didkit/src/didkit/pkg/didkit_wasm_bg.wasm', import.meta.url));

const fromHex = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const toBase64Url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

const SECP256K1_ORDER_HEX = 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141';
const SECP256K1_ORDER_MINUS_ONE_HEX =
    'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364140';
const SECP256K1_ORDER_PLUS_ONE_HEX =
    'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364142';

const TEST_SEED_HEX = '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f';

describe('deriveKeyBytesFromSeed (HKDF-SHA256)', () => {
    it('matches pinned known-answer vectors and independent Node crypto HKDF-SHA256', () => {
        const seedBytes = fromHex(TEST_SEED_HEX);
        const saltBytes = Buffer.from(SEED_KDF_SALT, 'utf8');

        const vectors: ReadonlyArray<[string, number, string]> = [
            [
                SECP256K1_KDF_LABEL,
                32,
                '0e9e77fdd1e8e27579d82bb290bf293ba73f0b03eb8ccfc1710cc9a00744a8e4',
            ],
            [
                'learncard/v1/ml-dsa-65',
                32,
                'ef55c8a794e8a621c5947693ab5a9001b62e7f74ba2ffd4fd779d95f1e60b0b4',
            ],
            [
                'learncard/v1/x-wing',
                32,
                'b562626b5cac9698177ba032b46f3b93c41c1da650be45a730d0f3e7a60e7e55',
            ],
            [
                'learncard/v1/x-wing',
                64,
                'b562626b5cac9698177ba032b46f3b93c41c1da650be45a730d0f3e7a60e7e55263688bcad8e37f6774c708ca275f1bd0c2d1dc9dbc98f9294c375f465364a15',
            ],
        ];

        for (const [label, length, expectedHex] of vectors) {
            const derived = deriveKeyBytesFromSeed(seedBytes, label, length);
            const nodeCrypto = Buffer.from(
                hkdfSync('sha256', seedBytes, saltBytes, Buffer.from(label, 'utf8'), length)
            );

            expect(toHex(derived)).toBe(expectedHex);
            expect(toHex(derived)).toBe(nodeCrypto.toString('hex'));
        }
    });

    it('derives distinct keys for distinct labels and distinct seeds', () => {
        const seedA = new Uint8Array(32).fill(0xaa);
        const seedB = new Uint8Array(32).fill(0xbb);

        const secpA = deriveKeyBytesFromSeed(seedA, SECP256K1_KDF_LABEL);
        const mldsaA = deriveKeyBytesFromSeed(seedA, 'learncard/v1/ml-dsa-65');
        const secpB = deriveKeyBytesFromSeed(seedB, SECP256K1_KDF_LABEL);

        expect(toHex(secpA)).toBe(
            '0f8b1a907e920b7bafee943ac769ef730a0e4565868b0ef22013062bf9c8eb09'
        );
        expect(toHex(secpA)).not.toBe(toHex(seedA));
        expect(toHex(secpA)).not.toBe(toHex(mldsaA));
        expect(toHex(secpA)).not.toBe(toHex(secpB));
    });

    it('rejects empty seed, empty label, and invalid lengths', () => {
        const seed = new Uint8Array(32).fill(1);

        expect(() => deriveKeyBytesFromSeed(new Uint8Array(0), SECP256K1_KDF_LABEL)).toThrow(
            'Seed bytes must not be empty'
        );
        expect(() => deriveKeyBytesFromSeed(seed, '')).toThrow('KDF label must not be empty');
        expect(() => deriveKeyBytesFromSeed(seed, SECP256K1_KDF_LABEL, 0)).toThrow(
            'Derived key length'
        );
        expect(() => deriveKeyBytesFromSeed(seed, SECP256K1_KDF_LABEL, -1)).toThrow(
            'Derived key length'
        );
        expect(() => deriveKeyBytesFromSeed(seed, SECP256K1_KDF_LABEL, 1.5)).toThrow(
            'Derived key length'
        );
        expect(() => deriveKeyBytesFromSeed(seed, SECP256K1_KDF_LABEL, 255 * 32 + 1)).toThrow(
            'Derived key length'
        );
    });
});

describe('isValidSecp256k1Scalar & invalid-scalar handling', () => {
    it('validates secp256k1 scalar bounds [1, n - 1]', () => {
        expect(isValidSecp256k1Scalar(new Uint8Array(32))).toBe(false);
        expect(isValidSecp256k1Scalar(fromHex('0'.repeat(63) + '1'))).toBe(true);
        expect(isValidSecp256k1Scalar(fromHex(SECP256K1_ORDER_MINUS_ONE_HEX))).toBe(true);
        expect(isValidSecp256k1Scalar(fromHex(SECP256K1_ORDER_HEX))).toBe(false);
        expect(isValidSecp256k1Scalar(fromHex(SECP256K1_ORDER_PLUS_ONE_HEX))).toBe(false);
        expect(isValidSecp256k1Scalar(new Uint8Array(32).fill(0xff))).toBe(false);
        expect(isValidSecp256k1Scalar(new Uint8Array(31).fill(1))).toBe(false);
        expect(isValidSecp256k1Scalar(new Uint8Array(33).fill(1))).toBe(false);
    });

    it('deterministically retries with counter-suffixed labels when candidates are invalid', () => {
        const seed = new Uint8Array(32).fill(0x42);
        const validScalar = fromHex('0'.repeat(63) + '7');
        const outputs = [
            new Uint8Array(32), // 0 (invalid)
            fromHex(SECP256K1_ORDER_HEX), // n (invalid)
            new Uint8Array(32).fill(0xff), // > n (invalid)
            validScalar, // valid
        ];
        const derive = vi.fn(() => outputs.shift()!);

        const scalar = deriveSecp256k1Scalar(seed, derive);

        expect(scalar).toEqual(validScalar);
        expect(derive).toHaveBeenCalledTimes(4);
        expect(derive).toHaveBeenNthCalledWith(1, seed, SECP256K1_KDF_LABEL, 32);
        expect(derive).toHaveBeenNthCalledWith(2, seed, `${SECP256K1_KDF_LABEL}/1`, 32);
        expect(derive).toHaveBeenNthCalledWith(3, seed, `${SECP256K1_KDF_LABEL}/2`, 32);
        expect(derive).toHaveBeenNthCalledWith(4, seed, `${SECP256K1_KDF_LABEL}/3`, 32);
    });

    it('throws if every retry produces an invalid scalar', () => {
        const seed = new Uint8Array(32).fill(0x42);
        const alwaysZero = vi.fn(() => new Uint8Array(32));

        expect(() => deriveSecp256k1Scalar(seed, alwaysZero)).toThrow(
            'Failed to derive a valid secp256k1 private key scalar from seed'
        );
        expect(alwaysZero).toHaveBeenCalledTimes(256);
    });
});

describe('getDidKeyPlugin with real DIDKit WASM', () => {
    const buildPlugin = async (seed: string) => {
        const didkit = await getDidKitPlugin(await wasm);
        const invoke = Object.fromEntries(
            Object.entries(didkit.methods).map(([name, method]) => [
                name,
                (...args: unknown[]) => (method as (...a: unknown[]) => unknown)({}, ...args),
            ])
        );
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- minimal LearnCard stand-in
        const learnCard = { invoke } as any;
        const plugin = await getDidKeyPlugin(learnCard, seed, 'key');

        return { plugin, learnCard };
    };

    it('derives secp256k1 via HKDF (not the raw seed) while keeping ed25519 unchanged', async () => {
        const seed = 'a'.repeat(64);
        const seedBytes = fromHex(seed);
        const { plugin, learnCard } = await buildPlugin(seed);

        const ed25519 = plugin.id.keypair(learnCard, 'ed25519');
        const secp256k1 = plugin.id.keypair(learnCard, 'secp256k1');
        const expectedSecpBytes = deriveSecp256k1KeyBytesFromSeed(seedBytes);

        // Ed25519 identity and JWK are unchanged for existing users.
        expect(plugin.id.did(learnCard, 'key')).toBe(
            'did:key:z6Mkv1o2GEgtXjFdEMfLtupcKhGRydM8V7VHzii7Uh4aHoqH'
        );
        expect(ed25519).toEqual({
            kty: 'OKP',
            crv: 'Ed25519',
            x: '5zTqbCtiV95yNV5HKqBaTEh-a0Y8Ap7TBt8vAbVja1g',
            d: 'qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqo',
        });

        // secp256k1 private scalar comes from HKDF, not the raw seed bytes.
        expect(secp256k1.crv).toBe('secp256k1');
        expect(secp256k1.d).not.toBe(toBase64Url(seedBytes));
        expect(secp256k1.d).not.toBe(ed25519.d);
        expect(secp256k1.d).toBe(toBase64Url(expectedSecpBytes));
    });

    it.each(['0'.repeat(64), 'f'.repeat(64), SECP256K1_ORDER_HEX])(
        'derives a valid secp256k1 keypair even when raw seed %s is not a valid scalar',
        async seed => {
            const { plugin, learnCard } = await buildPlugin(seed);
            const secp256k1 = plugin.id.keypair(learnCard, 'secp256k1');

            expect(secp256k1.crv).toBe('secp256k1');
            expect(secp256k1.d).toBe(toBase64Url(deriveSecp256k1KeyBytesFromSeed(fromHex(seed))));
        }
    );
});
