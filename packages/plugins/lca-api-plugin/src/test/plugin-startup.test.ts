import { vi } from 'vitest';
import { getClient } from '@learncard/lca-api-client';

import { getLCAPlugin } from '../plugin';

vi.mock('@learncard/lca-api-client', () => ({ getClient: vi.fn() }));

const mockedGetClient = vi.mocked(getClient);

const KEY = { kty: 'OKP', crv: 'Ed25519', x: 'public', d: 'private' };

/** A wallet that reports did:key until its profile loads, then did:web, like the LCN plugin. */
const makeWallet = (profile: { profileId: string } | undefined) => {
    let did = 'did:key:z6MkTest';
    const keyAgreement = [{ id: '#k', type: 'X25519', publicKeyBase58: 'same' }];
    return {
        id: { did: () => did },
        invoke: {
            getProfile: vi.fn(async () => {
                if (profile) did = `did:web:network.example.com:users:${profile.profileId}`;
                return profile;
            }),
            generateEd25519KeyFromBytes: vi.fn().mockResolvedValue(KEY),
            keyToDid: vi.fn(() => 'did:key:z6MkEncryption'),
            resolveDid: vi.fn().mockResolvedValue({ keyAgreement }),
            addDidMetadata: vi.fn(),
            decryptDagJwe: vi.fn().mockResolvedValue('decrypted'),
        },
    };
};

const mockClients = () => {
    const getEncryptionKey = vi.fn().mockResolvedValue('ab'.repeat(32));
    mockedGetClient.mockImplementation(
        async () => ({ utilities: { getEncryptionKey: { query: getEncryptionKey } } }) as never
    );
    return { getEncryptionKey };
};

describe('getLCAPlugin startup', () => {
    beforeEach(() => {
        mockedGetClient.mockReset();
    });

    it('signs in once for the did:web encryption key when the profile loads', async () => {
        const { getEncryptionKey } = mockClients();
        const wallet = makeWallet({ profileId: 'alice' });

        const plugin = await getLCAPlugin(wallet as never, 'https://example.com/trpc');
        await plugin.methods.decryptDagJwe(wallet as never, {} as never);

        // One client for the did:key wallet, one for its did:web: no third sign-in.
        expect(mockedGetClient).toHaveBeenCalledTimes(2);
        expect(getEncryptionKey).toHaveBeenCalledOnce();
        expect(wallet.invoke.decryptDagJwe).toHaveBeenCalledWith({}, [KEY]);
    });

    it('reuses the first client for the key when there is no profile', async () => {
        const { getEncryptionKey } = mockClients();
        const wallet = makeWallet(undefined);

        const plugin = await getLCAPlugin(wallet as never, 'https://example.com/trpc');
        await plugin.methods.decryptDagJwe(wallet as never, {} as never);

        expect(mockedGetClient).toHaveBeenCalledOnce();
        expect(getEncryptionKey).toHaveBeenCalledOnce();
        expect(wallet.invoke.decryptDagJwe).toHaveBeenCalledWith({}, [KEY]);
    });
});
