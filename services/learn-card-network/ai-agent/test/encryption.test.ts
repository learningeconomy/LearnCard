import { LEGACY_X25519_JWE_ALG, XWING_JWE_ALG, XWING_JWK_CRV, type JWE } from '@learncard/types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AgentNetworkWallet } from '../src/helpers/learnCard.helpers';
import {
    createFieldAad,
    createLearnCardDagJweEncryptionService,
    isEncryptedEnvelope,
    needsXWingEnvelopeReencryption,
} from '../src/security/encryption';

const jwe: JWE = {
    protected: 'protected',
    iv: 'iv',
    ciphertext: 'ciphertext',
    tag: 'tag',
};

const aad = createFieldAad({
    collectionName: 'agentUserDocs',
    ownerDid: 'did:key:user',
    stableRecordId: 'memory-1',
    fieldPath: 'content',
});

const createWallet = (
    decrypted: unknown = { aad, value: { text: 'secret' } },
    extraInvoke: Record<string, unknown> = {}
): AgentNetworkWallet =>
    ({
        id: {
            did: vi.fn().mockReturnValue('did:key:agent'),
            keypair: vi.fn().mockReturnValue({ kty: 'OKP', crv: 'Ed25519', x: 'ed-x', d: 'ed-d' }),
        },
        invoke: {
            createDagJwe: vi.fn().mockResolvedValue(jwe),
            decryptDagJwe: vi.fn().mockResolvedValue(decrypted),
            ...extraInvoke,
        },
    }) as unknown as AgentNetworkWallet;

describe('AI Agent DAG-JWE encryption service', () => {
    it('wraps JSON with LearnCard DAG-JWE metadata', async () => {
        const wallet = createWallet();
        const service = createLearnCardDagJweEncryptionService({
            keyId: 'agent-key-v1',
            getWallet: async () => wallet,
        });

        const envelope = await service.encryptJson({ text: 'secret' }, aad);

        expect(wallet.invoke.createDagJwe).toHaveBeenCalledWith(
            { aad, value: { text: 'secret' } },
            ['did:key:agent']
        );
        expect(envelope).toEqual({
            __learnCardAiAgentEncrypted: true,
            version: 1,
            format: 'dag-jwe',
            kid: 'agent-key-v1',
            recipientDid: 'did:key:agent',
            jwe,
        });
        expect(isEncryptedEnvelope(envelope)).toBe(true);
    });

    it('decrypts envelopes and rejects mismatched field metadata', async () => {
        const wallet = createWallet();
        const service = createLearnCardDagJweEncryptionService({
            keyId: 'agent-key-v1',
            getWallet: async () => wallet,
        });
        const envelope = await service.encryptJson({ text: 'secret' }, aad);

        await expect(
            service.decryptJson<typeof envelope>(envelope, 'different-aad')
        ).rejects.toThrow('Encrypted AI Agent field metadata mismatch.');
        await expect(service.decryptJson<{ text: string }>(envelope, aad)).resolves.toEqual({
            text: 'secret',
        });
    });

    it('marks legacy plaintext without decrypting it', async () => {
        const wallet = createWallet();
        const service = createLearnCardDagJweEncryptionService({
            keyId: 'agent-key-v1',
            getWallet: async () => wallet,
        });

        await expect(service.decryptLegacyOrEnvelope('plaintext', aad)).resolves.toEqual({
            value: 'plaintext',
            legacyPlaintext: true,
        });
        expect(wallet.invoke.decryptDagJwe).not.toHaveBeenCalled();
    });

    describe('X-Wing Phase B/C write and lazy re-encryption (N-B2)', () => {
        const legacyJwe: JWE = {
            protected: 'p',
            iv: 'old-iv',
            ciphertext: 'old-ct',
            tag: 'old-tag',
            recipients: [
                {
                    header: {
                        alg: LEGACY_X25519_JWE_ALG,
                        iv: 'iv1',
                        tag: 't1',
                        kid: 'did:key:agent#k',
                    },
                    encrypted_key: 'ek1',
                },
            ],
        };
        const xwingJwe: JWE = {
            protected: 'p',
            iv: 'new-iv',
            ciphertext: 'new-ct',
            tag: 'new-tag',
            recipients: [
                {
                    header: {
                        alg: XWING_JWE_ALG,
                        iv: 'iv2',
                        tag: 't2',
                        ek: 'kem-ct',
                        kid: 'urn:ietf:params:oauth:jwk-thumbprint:sha-256:abc',
                    },
                    encrypted_key: 'ek2',
                },
            ],
        };

        afterEach(() => {
            delete process.env.PQC_WRITE_XWING;
            delete process.env.PQC_LAZY_REENCRYPT_XWING;
        });

        it('writes X-Wing via createDagJweForKeys when PQC_WRITE_XWING=true', async () => {
            process.env.PQC_WRITE_XWING = 'true';
            const createDagJweForKeys = vi.fn().mockResolvedValue(xwingJwe);
            const deriveXWingKeyFromJwk = vi.fn().mockReturnValue({
                kty: 'OKP',
                crv: XWING_JWK_CRV,
                x: 'xwing-pub',
                d: 'xwing-priv',
            });
            const wallet = createWallet(undefined, { createDagJweForKeys, deriveXWingKeyFromJwk });
            const service = createLearnCardDagJweEncryptionService({
                keyId: 'agent-key-v1',
                getWallet: async () => wallet,
            });

            const envelope = await service.encryptJson({ text: 'secret' }, aad);

            expect(wallet.invoke.createDagJwe).not.toHaveBeenCalled();
            expect(createDagJweForKeys).toHaveBeenCalledWith(
                { aad, value: { text: 'secret' } },
                [{ jwk: { kty: 'OKP', crv: XWING_JWK_CRV, x: 'xwing-pub' } }],
                [],
                true
            );
            expect(envelope.jwe).toEqual(xwingJwe);
        });

        it('re-encrypts legacy envelopes with verification when flag is on, skips when flag off or already X-Wing, and throws on verify mismatch', async () => {
            const createDagJweForKeys = vi.fn().mockResolvedValue(xwingJwe);
            const deriveXWingKeyFromJwk = vi.fn().mockReturnValue({
                kty: 'OKP',
                crv: XWING_JWK_CRV,
                x: 'xwing-pub',
                d: 'xwing-priv',
            });
            const wallet = createWallet(
                { aad, value: { text: 'secret' } },
                {
                    createDagJweForKeys,
                    deriveXWingKeyFromJwk,
                }
            );
            const service = createLearnCardDagJweEncryptionService({
                keyId: 'agent-key-v1',
                getWallet: async () => wallet,
            });

            const legacyEnvelope = {
                __learnCardAiAgentEncrypted: true as const,
                version: 1 as const,
                format: 'dag-jwe' as const,
                kid: 'agent-key-v1',
                recipientDid: 'did:key:agent',
                jwe: legacyJwe,
            };

            // (a) Flag off -> no re-encryption
            expect(needsXWingEnvelopeReencryption(legacyEnvelope)).toBe(false);
            await expect(service.reencryptEnvelopeToXWing!(legacyEnvelope, aad)).resolves.toEqual({
                value: { text: 'secret' },
            });
            expect(createDagJweForKeys).not.toHaveBeenCalled();

            // (b) Flag on -> verified X-Wing replacement
            process.env.PQC_LAZY_REENCRYPT_XWING = 'true';
            expect(needsXWingEnvelopeReencryption(legacyEnvelope)).toBe(true);

            const upgraded = await service.reencryptEnvelopeToXWing!(legacyEnvelope, aad);

            expect(upgraded.value).toEqual({ text: 'secret' });
            expect(upgraded.reencrypted?.jwe).toEqual(xwingJwe);

            // (e) Already X-Wing -> terminates (no write)
            createDagJweForKeys.mockClear();
            expect(needsXWingEnvelopeReencryption(upgraded.reencrypted)).toBe(false);
            await expect(
                service.reencryptEnvelopeToXWing!(upgraded.reencrypted!, aad)
            ).resolves.toEqual({ value: { text: 'secret' } });
            expect(createDagJweForKeys).not.toHaveBeenCalled();

            // (d) Verification mismatch -> rejects
            vi.mocked(wallet.invoke.decryptDagJwe)
                .mockResolvedValueOnce({ aad, value: { text: 'secret' } })
                .mockResolvedValueOnce({ aad, value: { text: 'tampered' } });

            await expect(service.reencryptEnvelopeToXWing!(legacyEnvelope, aad)).rejects.toThrow(
                /verification failed/i
            );
        });
    });
});
