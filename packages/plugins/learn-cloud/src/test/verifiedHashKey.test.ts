import { vi } from 'vitest';

const mockGetClient = vi.fn();

vi.mock('@learncard/learn-cloud-client', () => ({
    getClient: (...args: unknown[]) => mockGetClient(...args),
}));

import { getLearnCloudPlugin } from '../';

type Plugin = Awaited<ReturnType<typeof getLearnCloudPlugin>>;

const makeClient = () => ({
    user: { getDids: { query: vi.fn().mockResolvedValue([]) } },
    utilities: { getDid: { query: vi.fn().mockResolvedValue('did:key:z6MkLearnCloud') } },
    customStorage: { create: { mutate: vi.fn().mockResolvedValue('lc:cloud:credential') } },
    storage: { delete: { mutate: vi.fn().mockResolvedValue(true) } },
    index: {
        get: { query: vi.fn().mockResolvedValue({ records: [], hasMore: false }) },
        add: { mutate: vi.fn().mockResolvedValue(true) },
    },
});

const makeLearnCard = (awaitVerifiedEncryptionKey: () => Promise<void>) => ({
    id: { did: () => 'did:key:z6MkHolder' },
    invoke: {
        getDidAuthVp: vi.fn().mockResolvedValue('did-auth-jwt'),
        decryptDagJwe: vi.fn(async (value: unknown) => value),
        createDagJwe: vi.fn(async () => ({ ciphertext: 'encrypted' })),
        hash: vi.fn(async (value: string) => `hash:${value}`),
        crypto: () => globalThis.crypto,
        awaitVerifiedEncryptionKey,
    },
    debug: vi.fn(),
});

const settled = () => new Promise(resolve => setTimeout(resolve, 20));

describe('LearnCloud writes and the LCA API key check', () => {
    let client: ReturnType<typeof makeClient>;

    beforeEach(() => {
        client = makeClient();
        mockGetClient.mockResolvedValue(client);
    });

    it.each([
        [
            'index.add',
            (plugin: Plugin, lc: unknown) =>
                plugin.index!.add!(
                    lc as never,
                    { uri: 'lc:cloud:1', category: 'Achievement' } as never
                ),
            () => client.index.add.mutate,
        ],
        [
            'learnCloudCreate',
            (plugin: Plugin, lc: unknown) =>
                plugin.methods.learnCloudCreate(lc as never, { name: 'Ada' } as never),
            () => client.customStorage.create.mutate,
        ],
    ])('%s hashes nothing until the key is verified', async (_name, write, mutation) => {
        let verify!: () => void;
        const verified = new Promise<void>(resolve => {
            verify = resolve;
        });
        const learnCard = makeLearnCard(() => verified);
        const plugin = await getLearnCloudPlugin(learnCard as never, 'https://cloud.example');

        const pending = write(plugin, learnCard);
        await settled();
        expect(learnCard.invoke.hash).not.toHaveBeenCalled();
        expect(mutation()).not.toHaveBeenCalled();

        verify();
        await pending;
        expect(learnCard.invoke.hash).toHaveBeenCalled();
        expect(mutation()).toHaveBeenCalledOnce();
    });

    it('store.delete deletes nothing until the key is verified', async () => {
        let verify!: () => void;
        const verified = new Promise<void>(resolve => {
            verify = resolve;
        });
        const learnCard = makeLearnCard(() => verified);
        const plugin = await getLearnCloudPlugin(learnCard as never, 'https://cloud.example');

        const pending = plugin.store!.delete!(learnCard as never, 'lc:cloud:credential');
        await settled();
        expect(client.storage.delete.mutate).not.toHaveBeenCalled();

        verify();
        await pending;
        expect(client.storage.delete.mutate).toHaveBeenCalledWith({ uri: 'lc:cloud:credential' });
    });
});
