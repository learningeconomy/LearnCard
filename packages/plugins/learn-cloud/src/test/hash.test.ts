import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { describe, expect, it, vi } from 'vitest';
import { getDidKitPlugin } from '@learncard/didkit-plugin';

import { hash } from '../helpers';

const wasm = readFile(
    new URL('../../../didkit/src/didkit/pkg/didkit_wasm_bg.wasm', import.meta.url)
);

const fromHex = (hex: string): Uint8Array => Uint8Array.from(Buffer.from(hex, 'hex'));

// Golden digests computed on origin/main (where LearnCloud read raw-seed secp256k1.d from DIDKit)
// for message `category:"Achievement"`. Pinned as literals so any drift in key material or
// PBKDF2/HMAC parameters fails this test immediately.
const GOLDEN_VECTORS: ReadonlyArray<{ label: string; seedHex: string; expectedDigest: string }> = [
    {
        label: 'repeating 0xaa seed',
        seedHex: 'a'.repeat(64),
        expectedDigest: 'e3294d73449b03afb13cedf911bb0993b3a4669d58e0999dcd7914005c40f114',
    },
    {
        label: 'leading-zero minimal seed (00...01)',
        seedHex: `${'0'.repeat(63)}1`,
        expectedDigest: '78959e3852afe24bdc7f2b6c05f75d6f27706f5582f940b2d148f9fdae7fd222',
    },
    {
        label: '16 leading-zero bytes seed',
        seedHex: `${'00'.repeat(16)}${'12'.repeat(16)}`,
        expectedDigest: '4390e4a6b5c65654e772b8962bba94a5a9f1114bffb8b8eec80677510df8d025',
    },
];

describe('LearnCloud hash helper', () => {
    it.each(GOLDEN_VECTORS)(
        'matches pinned origin/main golden digest with real DIDKit WASM ($label)',
        async ({ seedHex, expectedDigest }) => {
            const didkit = await getDidKitPlugin(await wasm);
            const seedBytes = fromHex(seedHex);

            // Confirm DIDKit's ed25519.d equals the old raw-seed secp256k1.d byte-for-byte.
            const ed25519 = didkit.methods.generateEd25519KeyFromBytes({} as never, seedBytes);
            const oldRawSecp256k1 = didkit.methods.generateSecp256k1KeyFromBytes(
                {} as never,
                seedBytes
            );

            expect(ed25519.d).toBe(oldRawSecp256k1.d);

            const keypair = vi.fn((algorithm?: string) => {
                if (algorithm !== 'ed25519') throw new Error(`unexpected algorithm: ${algorithm}`);

                return ed25519;
            });

            const learnCard = {
                id: { keypair },
                invoke: { crypto: () => webcrypto as unknown as Crypto },
            } as never;

            const actual = await hash(learnCard, 'category:"Achievement"');

            expect(keypair).toHaveBeenCalledTimes(1);
            expect(keypair).toHaveBeenCalledWith('ed25519');
            expect(actual).toBe(expectedDigest);
        }
    );

    it('uses custom invoke.hash when present without calling keypair', async () => {
        const keypair = vi.fn();
        const learnCard = {
            id: { keypair },
            invoke: {
                hash: vi.fn(async () => 'custom-digest'),
                crypto: () => webcrypto as unknown as Crypto,
            },
        } as never;

        expect(await hash(learnCard, 'hello')).toBe('custom-digest');
        expect(keypair).not.toHaveBeenCalled();
    });
});
