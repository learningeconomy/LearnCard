import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_X25519_JWE_ALG, XWING_JWE_ALG, XWING_JWK_CRV } from '@learncard/types';

const { createDagJwe, createDagJweForKeys, decryptDagJwe, deriveXWingKeyFromJwk } = vi.hoisted(
    () => ({
        createDagJwe: vi.fn(),
        createDagJweForKeys: vi.fn(),
        decryptDagJwe: vi.fn(),
        deriveXWingKeyFromJwk: vi.fn(),
    })
);

vi.mock('@helpers/learnCard.helpers', () => ({
    getLearnCard: async () => ({
        id: {
            did: () => 'did:key:brain',
            keypair: () => ({ kty: 'OKP', crv: 'Ed25519', x: 'ed-x', d: 'ed-d' }),
        },
        invoke: { createDagJwe, createDagJweForKeys, decryptDagJwe, deriveXWingKeyFromJwk },
    }),
}));

import {
    WEBHOOK_SECRET_JWE_PREFIX,
    decryptAndMaybeReencryptWebhookSecret,
    decryptWebhookSecret,
    encryptWebhookSecret,
    generateWebhookSecret,
} from './integration-webhook-secret.helpers';

const jwe = { protected: 'header', recipients: [], iv: 'iv', ciphertext: 'ciphertext', tag: 'tag' };

describe('integration webhook secret helpers', () => {
    beforeEach(() => {
        createDagJwe.mockReset();
        createDagJweForKeys.mockReset();
        decryptDagJwe.mockReset();
        deriveXWingKeyFromJwk.mockReset();
        deriveXWingKeyFromJwk.mockReturnValue({
            kty: 'OKP',
            crv: XWING_JWK_CRV,
            x: 'xwing-pub-x',
            d: 'xwing-priv-d',
        });
        delete process.env.PQC_WRITE_XWING;
        delete process.env.PQC_LAZY_REENCRYPT_XWING;
    });

    afterEach(() => {
        delete process.env.PQC_WRITE_XWING;
        delete process.env.PQC_LAZY_REENCRYPT_XWING;
    });

    it('generates whsec_ plus 32 random bytes in base64url', () => {
        const first = generateWebhookSecret();
        const second = generateWebhookSecret();

        expect(first).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
        expect(second).toMatch(/^whsec_[A-Za-z0-9_-]{43}$/);
        expect(first).not.toBe(second);
    });

    it('encrypts to the brain-service DID and never stores the plaintext', async () => {
        createDagJwe.mockResolvedValue(jwe);

        const stored = await encryptWebhookSecret('whsec_plaintext-value');

        expect(stored.startsWith(WEBHOOK_SECRET_JWE_PREFIX)).toBe(true);
        expect(stored).toBe(`lc-whsec-jwe:v1:${JSON.stringify(jwe)}`);
        expect(stored).not.toContain('whsec_plaintext-value');
        expect(createDagJwe).toHaveBeenCalledWith({ secret: 'whsec_plaintext-value' }, [
            'did:key:brain',
        ]);
    });

    it('decrypts a stored secret', async () => {
        decryptDagJwe.mockResolvedValue({ secret: 'whsec_plaintext-value' });

        await expect(decryptWebhookSecret(`lc-whsec-jwe:v1:${JSON.stringify(jwe)}`)).resolves.toBe(
            'whsec_plaintext-value'
        );
        expect(decryptDagJwe).toHaveBeenCalledWith(jwe);
    });

    it('rejects a stored value without the prefix', async () => {
        await expect(decryptWebhookSecret('whsec_plaintext-value')).rejects.toThrow(
            'Webhook secret is not encrypted'
        );
        expect(decryptDagJwe).not.toHaveBeenCalled();
    });

    it.each(['', null, {}, { secret: 123 }, { secret: '' }])(
        'rejects an invalid decrypted envelope: %j',
        async decrypted => {
            decryptDagJwe.mockResolvedValue(decrypted);

            await expect(decryptWebhookSecret('lc-whsec-jwe:v1:{}')).rejects.toThrow(
                'Unable to decrypt webhook secret'
            );
        }
    );

    describe('X-Wing Phase B/C flags and best-effort lazy re-encryption (N-B2, N-NB5)', () => {
        const legacyJwe = {
            protected: 'header',
            iv: 'old-iv',
            ciphertext: 'old-ct',
            tag: 'old-tag',
            recipients: [
                {
                    header: {
                        alg: LEGACY_X25519_JWE_ALG,
                        iv: 'r-iv',
                        tag: 'r-tag',
                        kid: 'did:key:brain#k',
                    },
                    encrypted_key: 'ek-old',
                },
            ],
        };
        const xwingJwe = {
            protected: 'header',
            iv: 'new-iv',
            ciphertext: 'new-ct',
            tag: 'new-tag',
            recipients: [
                {
                    header: {
                        alg: XWING_JWE_ALG,
                        iv: 'r-iv2',
                        tag: 'r-tag2',
                        ek: 'kem-ct',
                        kid: 'urn:ietf:params:oauth:jwk-thumbprint:sha-256:abc',
                    },
                    encrypted_key: 'ek-new',
                },
            ],
        };

        it('encrypts via createDagJweForKeys when PQC_WRITE_XWING=true', async () => {
            process.env.PQC_WRITE_XWING = 'true';
            createDagJweForKeys.mockResolvedValue(xwingJwe);

            const stored = await encryptWebhookSecret('whsec_pqc');

            expect(stored).toBe(`${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(xwingJwe)}`);
            expect(createDagJwe).not.toHaveBeenCalled();
            expect(createDagJweForKeys).toHaveBeenCalledWith(
                { secret: 'whsec_pqc' },
                [{ jwk: { kty: 'OKP', crv: XWING_JWK_CRV, x: 'xwing-pub-x' } }],
                [],
                true
            );
        });

        it('does not re-encrypt when PQC_LAZY_REENCRYPT_XWING is off (a)', async () => {
            decryptDagJwe.mockResolvedValue({ secret: 'whsec_plain' });

            const result = await decryptAndMaybeReencryptWebhookSecret(
                `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(legacyJwe)}`
            );

            expect(result).toEqual({ secret: 'whsec_plain' });
            expect(createDagJweForKeys).not.toHaveBeenCalled();
        });

        it('verifies and returns an X-Wing replacement for legacy secrets, then no-ops on X-Wing (b, e)', async () => {
            process.env.PQC_LAZY_REENCRYPT_XWING = 'true';
            createDagJweForKeys.mockResolvedValue(xwingJwe);
            decryptDagJwe.mockResolvedValue({ secret: 'whsec_plain' });

            const upgraded = await decryptAndMaybeReencryptWebhookSecret(
                `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(legacyJwe)}`
            );

            expect(upgraded.secret).toBe('whsec_plain');
            expect(upgraded.reencrypted).toBe(
                `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(xwingJwe)}`
            );

            createDagJweForKeys.mockClear();

            // Second read on already-X-Wing secret terminates (no write)
            const second = await decryptAndMaybeReencryptWebhookSecret(upgraded.reencrypted!);

            expect(second).toEqual({ secret: 'whsec_plain' });
            expect(createDagJweForKeys).not.toHaveBeenCalled();
        });

        it('keeps webhook delivery working if verification fails or re-encryption throws (d, N-NB5)', async () => {
            process.env.PQC_LAZY_REENCRYPT_XWING = 'true';
            createDagJweForKeys.mockResolvedValue(xwingJwe);
            decryptDagJwe
                .mockResolvedValueOnce({ secret: 'whsec_plain' })
                .mockResolvedValueOnce({ secret: 'whsec_corrupted' });

            const result = await decryptAndMaybeReencryptWebhookSecret(
                `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(legacyJwe)}`
            );

            expect(result).toEqual({ secret: 'whsec_plain' });

            // Decrypt error on original secret still throws and never triggers re-encryption
            createDagJweForKeys.mockClear();
            decryptDagJwe.mockRejectedValueOnce(new Error('JWE_NO_MATCHING_RECIPIENT'));

            await expect(
                decryptAndMaybeReencryptWebhookSecret(
                    `${WEBHOOK_SECRET_JWE_PREFIX}${JSON.stringify(legacyJwe)}`
                )
            ).rejects.toThrow(/JWE_NO_MATCHING_RECIPIENT/);
            expect(createDagJweForKeys).not.toHaveBeenCalled();
        });
    });
});
