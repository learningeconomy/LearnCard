import { hkdfSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';
import { getDidKitPlugin } from '@learncard/didkit-plugin';

import {
    SEED_KDF_REGISTRY,
    SEED_KDF_SALT,
    SECP256K1_KDF_LABEL,
    type SeedKdfPurpose,
    deriveKeyBytesFromSeed,
    deriveSecp256k1KeyBytesFromSeed,
    getDidKeyPlugin,
    isValidSecp256k1Scalar,
} from '../src';
import { deriveSecp256k1Scalar } from '../src/kdf';
import kdfSpec from './kdf-vectors.v1.json';

const wasm = readFile(new URL('../../didkit/src/didkit/pkg/didkit_wasm_bg.wasm', import.meta.url));

const fromHex = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex');

const toBase64Url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

const SECP256K1_ORDER_HEX = 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141';
const SECP256K1_ORDER_MINUS_ONE_HEX =
    'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364140';
const SECP256K1_ORDER_PLUS_ONE_HEX =
    'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364142';

describe('deriveKeyBytesFromSeed (normative HKDF-SHA256 registry)', () => {
    it('matches the shared normative JSON spec metadata and every known-answer vector', () => {
        expect(SEED_KDF_SALT).toBe(kdfSpec.salt);
        expect(SEED_KDF_REGISTRY).toEqual(kdfSpec.purposes);

        // Every registered purpose must have a distinct info label and avoid reserved retry labels.
        const infos = Object.values(SEED_KDF_REGISTRY).map(entry => entry.info);
        expect(new Set(infos).size).toBe(infos.length);

        for (const info of infos) {
            expect(info).not.toMatch(/^learncard\/v1\/secp256k1\/\d+$/);
        }

        for (const vector of kdfSpec.vectors) {
            const purpose = vector.purpose as SeedKdfPurpose;
            const seedBytes = fromHex(vector.seedHex);
            const derived = deriveKeyBytesFromSeed(seedBytes, purpose);
            const nodeCrypto = Buffer.from(
                hkdfSync(
                    'sha256',
                    seedBytes,
                    Buffer.from(vector.salt, 'utf8'),
                    Buffer.from(vector.info, 'utf8'),
                    vector.length
                )
            );

            expect(derived.length).toBe(vector.length);
            expect(toHex(derived)).toBe(vector.expectedHex);
            expect(toHex(derived)).toBe(nodeCrypto.toString('hex'));
        }
    });

    it('derives distinct keys for distinct purposes and distinct seeds', () => {
        const seedA = new Uint8Array(32).fill(0xaa);
        const seedB = new Uint8Array(32).fill(0xbb);

        const secpA = deriveKeyBytesFromSeed(seedA, 'secp256k1');
        const mldsaA = deriveKeyBytesFromSeed(seedA, 'ml-dsa-65');
        const xwingA = deriveKeyBytesFromSeed(seedA, 'x-wing');
        const secpB = deriveKeyBytesFromSeed(seedB, 'secp256k1');

        expect(toHex(secpA)).not.toBe(toHex(seedA));
        expect(toHex(secpA)).not.toBe(toHex(mldsaA));
        expect(toHex(secpA)).not.toBe(toHex(xwingA));
        expect(toHex(mldsaA)).not.toBe(toHex(xwingA));
        expect(toHex(secpA)).not.toBe(toHex(secpB));
    });

    it('rejects empty seeds and unregistered purposes', () => {
        const seed = new Uint8Array(32).fill(1);

        expect(() => deriveKeyBytesFromSeed(new Uint8Array(0), 'secp256k1')).toThrow(
            'Seed bytes must not be empty'
        );
        expect(() => deriveKeyBytesFromSeed(seed, 'unknown' as SeedKdfPurpose)).toThrow(
            'Unknown seed KDF purpose'
        );
        expect(() => deriveKeyBytesFromSeed(seed, 'toString' as SeedKdfPurpose)).toThrow(
            'Unknown seed KDF purpose'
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

    it('deterministically retries with reserved counter-suffixed labels when candidates are invalid', () => {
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

    it.each(['f'.repeat(64), SECP256K1_ORDER_HEX])(
        'derives a valid secp256k1 keypair even when raw seed %s is >= n',
        async seed => {
            const { plugin, learnCard } = await buildPlugin(seed);
            const secp256k1 = plugin.id.keypair(learnCard, 'secp256k1');

            expect(secp256k1.crv).toBe('secp256k1');
            expect(secp256k1.d).toBe(toBase64Url(deriveSecp256k1KeyBytesFromSeed(fromHex(seed))));
        }
    );

    // Pinned from origin/main: an existing all-zero seed must keep its ed25519 key and did:key.
    it.each(['0'.repeat(64), '0', '00'])(
        'keeps deriving the existing all-zero seed %j exactly as main did',
        async seed => {
            const { plugin, learnCard } = await buildPlugin(seed);

            expect(plugin.id.keypair(learnCard, 'ed25519')).toEqual({
                kty: 'OKP',
                crv: 'Ed25519',
                x: 'O2onvM62pC1io6jQKm8Nc2UyFXcd4kOmOsBIoYtZ2ik',
                d: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
            });
            expect(plugin.id.did(learnCard, 'key')).toBe(
                'did:key:z6MkiTBz1ymuepAQ4HEHYSF1H8quG5GLVVQR3djdX3mDooWp'
            );
            expect(plugin.id.keypair(learnCard, 'secp256k1').d).toBe(
                toBase64Url(deriveSecp256k1KeyBytesFromSeed(new Uint8Array(32)))
            );
        }
    );
});
