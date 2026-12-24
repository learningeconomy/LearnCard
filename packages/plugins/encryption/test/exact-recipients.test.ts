import { describe, expect, it, vi } from 'vitest';
import { XWING_JWK_CRV } from '@learncard/types';
import { getEncryptionPlugin } from '../src';
import type { EncryptionDependentLearnCard, EncryptionPluginOptions } from '../src/types';

const setup = async (
    options?: EncryptionPluginOptions,
    extraInvoke: Record<string, unknown> = {},
    extraId: Record<string, unknown> = {}
) => {
    const createDagJwe = vi.fn().mockResolvedValue({ ciphertext: 'encrypted' });
    const createJwe = vi.fn().mockResolvedValue({ ciphertext: 'encrypted-str' });
    const wallet = {
        id: { did: () => 'did:key:issuer', ...extraId },
        invoke: { createDagJwe, createJwe, ...extraInvoke },
    } as unknown as EncryptionDependentLearnCard;
    const plugin = await getEncryptionPlugin(wallet, options);
    return { wallet, createDagJwe, createJwe, methods: plugin.methods };
};

describe('explicit-recipient DAG encryption', () => {
    it('does not add the issuer and preserves the explicit recipients', async () => {
        const { wallet, createDagJwe, methods } = await setup();
        const cleartext = { claim: 'private-value' };
        const recipients = ['did:key:holder', 'did:key:manager'];
        await methods.createDagJweExact(wallet, cleartext, recipients);
        expect(createDagJwe).toHaveBeenCalledExactlyOnceWith(cleartext, recipients);
        expect(recipients).toEqual(['did:key:holder', 'did:key:manager']);
    });

    it('delegates createDagJweExact to DIDKit exact mode when available (B6)', async () => {
        const createDagJweExact = vi.fn().mockResolvedValue({ ciphertext: 'exact' });
        const { wallet, createDagJwe, methods } = await setup(undefined, { createDagJweExact });
        const cleartext = { claim: 'private-value' };
        const recipients = ['did:key:holder', 'did:key:manager'];

        await methods.createDagJweExact(wallet, cleartext, recipients);

        expect(createDagJweExact).toHaveBeenCalledExactlyOnceWith(cleartext, recipients);
        expect(createDagJwe).not.toHaveBeenCalled();
    });

    it('preserves the caller-inclusive createDagJwe behavior when X-Wing self-encryption flag is off (B3)', async () => {
        const createDagJweForKeys = vi.fn();
        const { wallet, createDagJwe, methods } = await setup(undefined, { createDagJweForKeys });
        await methods.createDagJwe(wallet, 'private-value', ['did:key:holder']);
        expect(createDagJwe).toHaveBeenCalledExactlyOnceWith('private-value', [
            'did:key:issuer',
            'did:key:holder',
        ]);
        expect(createDagJweForKeys).not.toHaveBeenCalled();
    });

    it('self-encrypts via createDagJweForKeys with memoized derived X-Wing public JWK when enabled (B4, N-NB6)', async () => {
        const xwingKey = { kty: 'OKP', crv: XWING_JWK_CRV, x: 'xwing-pub-x', d: 'secret-d' };
        const createDagJweForKeys = vi.fn().mockResolvedValue({ ciphertext: 'xwing-encrypted' });
        const deriveXWingKeyFromJwk = vi.fn().mockReturnValue(xwingKey);
        const keypair = vi
            .fn()
            .mockReturnValue({ kty: 'OKP', crv: 'Ed25519', x: 'ed-x', d: 'ed-d' });

        const { wallet, createDagJwe, methods } = await setup(
            { enableXWingSelfEncryption: true },
            { createDagJweForKeys, deriveXWingKeyFromJwk },
            { keypair }
        );

        await methods.createDagJwe(wallet, { hello: 'world' }, ['did:web:other.example']);
        await methods.createDagJwe(wallet, { hello: 'again' }, ['did:web:other.example']);

        expect(createDagJwe).not.toHaveBeenCalled();
        expect(deriveXWingKeyFromJwk).toHaveBeenCalledTimes(1);
        expect(createDagJweForKeys).toHaveBeenCalledTimes(2);
        expect(createDagJweForKeys).toHaveBeenNthCalledWith(
            1,
            { hello: 'world' },
            [{ jwk: { kty: 'OKP', crv: XWING_JWK_CRV, x: 'xwing-pub-x' } }],
            ['did:web:other.example'],
            false
        );
    });

    it.each([[], ['did:key:holder', 'did:key:holder']])(
        'rejects an empty or duplicate recipient list before encryption: %j',
        async (...recipients) => {
            const { wallet, createDagJwe, methods } = await setup();
            await expect(methods.createDagJweExact(wallet, {}, recipients)).rejects.toThrow(
                'Explicit encryption recipients must be nonempty and unique'
            );
            expect(createDagJwe).not.toHaveBeenCalled();
        }
    );
});
