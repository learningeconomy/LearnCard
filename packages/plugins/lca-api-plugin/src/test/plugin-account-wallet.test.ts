import { vi } from 'vitest';
import { getClient } from '@learncard/lca-api-client';

import { getLCAPlugin } from '../plugin';

vi.mock('@learncard/lca-api-client', () => ({ getClient: vi.fn() }));

const mockedGetClient = vi.mocked(getClient);

const URL = 'https://lca.example/trpc';
const KEY = { kty: 'OKP', crv: 'Ed25519', x: 'public', d: 'private' };

/** A wallet that reports did:key until its profile loads, then did:web, like the LCN plugin. */
const makeWallet = (getProfile: () => Promise<{ profileId: string } | undefined>) => {
    let did = 'did:key:z6MkAccount';
    return {
        id: { did: () => did },
        invoke: {
            getProfile: vi.fn(async () => {
                const profile = await getProfile();
                if (profile) did = `did:web:network.example.com:users:${profile.profileId}`;
                return profile;
            }),
            generateEd25519KeyFromBytes: vi.fn().mockResolvedValue(KEY),
            keyToDid: vi.fn(() => 'did:key:z6MkEncryption'),
            resolveDid: vi.fn().mockResolvedValue({ keyAgreement: [] }),
            addDidMetadata: vi.fn(),
            decryptDagJwe: vi.fn().mockResolvedValue('decrypted'),
            crypto: () => globalThis.crypto,
        },
    };
};

/** LCA API that never answers: the profile lookup, sign-in and key fetch all hang. */
const hangingLca = () => {
    const getEncryptionKey = vi.fn(() => new Promise<string>(() => undefined));
    mockedGetClient.mockImplementation(
        async () => ({ utilities: { getEncryptionKey: { query: getEncryptionKey } } }) as never
    );
    return { getEncryptionKey };
};

const settles = async (promise: Promise<unknown>) =>
    Promise.race([
        promise.then(value => ({ settled: true, value })),
        new Promise<{ settled: false }>(resolve =>
            setTimeout(() => resolve({ settled: false }), 50)
        ),
    ]);

describe('getLCAPlugin as the app builds the account wallet', () => {
    beforeEach(() => mockedGetClient.mockReset());

    // getBespokeLearnCard: getLCAPlugin(networkLearnCard, apiEndpoint, Boolean(didWeb), extraHeaders)
    // and an account wallet has no didWeb, so useCustomHash is false and it starts from a did:key.
    const buildAccountPlugin = (wallet: ReturnType<typeof makeWallet>) =>
        getLCAPlugin(wallet as never, URL, Boolean(undefined), undefined);

    it('hashes without waiting on LCA API, because the account wallet never uses its key', async () => {
        const { getEncryptionKey } = hangingLca();
        const wallet = makeWallet(() => new Promise(() => undefined));
        const plugin = await buildAccountPlugin(wallet);

        const result = await settles(
            plugin.methods.hash(wallet as never, '{"query":1}', 'PBKDF2-HMAC-SHA256')
        );

        expect(result).toEqual({ settled: true, value: undefined });
        expect(getEncryptionKey).not.toHaveBeenCalled();
    });

    it('hashes the same way once LCA API has answered', async () => {
        mockedGetClient.mockImplementation(
            async () =>
                ({
                    utilities: {
                        getEncryptionKey: { query: vi.fn().mockResolvedValue('ab'.repeat(32)) },
                    },
                }) as never
        );
        const wallet = makeWallet(async () => ({ profileId: 'alice' }));
        const plugin = await buildAccountPlugin(wallet);
        await plugin.methods.decryptDagJwe(wallet as never, {} as never);

        // undefined tells learn-cloud to hash with the wallet's own seed, as it always has.
        await expect(plugin.methods.hash(wallet as never, 'message')).resolves.toBeUndefined();
    });

    it('still hashes with the LCA key for a did:web wallet (a managed profile)', async () => {
        mockedGetClient.mockImplementation(
            async () =>
                ({
                    utilities: {
                        getEncryptionKey: { query: vi.fn().mockResolvedValue('ab'.repeat(32)) },
                    },
                }) as never
        );
        const wallet = makeWallet(async () => ({ profileId: 'child' }));
        const plugin = await getLCAPlugin(wallet as never, URL, true, undefined);

        const digest = await plugin.methods.hash(wallet as never, 'message');

        expect(digest).toMatch(/^[0-9a-f]{64}$/);
    });
});
