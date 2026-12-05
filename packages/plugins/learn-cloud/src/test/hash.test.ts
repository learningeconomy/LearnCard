import { webcrypto } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';
import pbkdf2Hmac from 'pbkdf2-hmac';

import { hash } from '../helpers';

describe('LearnCloud hash helper', () => {
    it('derives the HMAC key from ed25519.d without requesting secp256k1', async () => {
        const seedBase64Url = Buffer.alloc(32, 0xaa).toString('base64url');
        const keypair = vi.fn((algorithm?: string) => {
            if (algorithm !== 'ed25519') throw new Error(`unexpected algorithm: ${algorithm}`);

            return { kty: 'OKP', crv: 'Ed25519', x: 'x', d: seedBase64Url };
        });

        const learnCard = {
            id: { keypair },
            invoke: { crypto: () => webcrypto as unknown as Crypto },
        } as never;

        const message = 'category:"Achievement"';
        const actual = await hash(learnCard, message);

        // Compute the historical expected digest from base64url(rawSeed).
        const hmacKey = await pbkdf2Hmac(seedBase64Url, 'salt', 1000, 32);
        const cryptoKey = await webcrypto.subtle.importKey(
            'raw',
            hmacKey,
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign']
        );
        const expected = Buffer.from(
            await webcrypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message))
        ).toString('hex');

        expect(keypair).toHaveBeenCalledTimes(1);
        expect(keypair).toHaveBeenCalledWith('ed25519');
        expect(actual).toBe(expected);
    });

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
