import { vi } from 'vitest';
const mockGetClient = vi.fn();

const makeMockClient = (learnCloudDid = 'did:key:z6MkLearnCloud') => ({
    user: {
        getDids: { query: vi.fn().mockResolvedValue([]) },
    },
    utilities: {
        getDid: { query: vi.fn().mockResolvedValue(learnCloudDid) },
    },
    customStorage: {
        count: { query: vi.fn().mockResolvedValue(0) },
        create: { mutate: vi.fn().mockResolvedValue('lc:cloud:credential') },
    },
    storage: {
        batchResolve: { query: vi.fn() },
    },
    index: {
        get: { query: vi.fn().mockResolvedValue({ records: [], hasMore: false }) },
    },
});

const mockClient = makeMockClient();

vi.mock('@learncard/learn-cloud-client', () => ({
    getClient: (...args: unknown[]) => mockGetClient(...args),
}));

import { LEGACY_X25519_JWE_ALG, XWING_JWE_ALG } from '@learncard/types';
import { getLearnCloudPlugin } from '../';

const makeW3cVc = () => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    type: ['VerifiableCredential', 'TestCredential'],
    issuer: 'did:web:issuer.example',
    credentialSubject: { id: 'did:key:holder', name: 'Ada' },
    validFrom: '2024-01-01T00:00:00.000Z',
    proof: {
        type: 'Ed25519Signature2020',
        created: '2024-01-01T00:00:00.000Z',
        proofPurpose: 'assertionMethod',
        verificationMethod: 'did:web:issuer.example#key-1',
    },
});

const makeLearnCard = (did = 'did:key:z6MkHolder') => ({
    id: {
        did: () => did,
    },
    invoke: {
        getDidAuthVp: vi.fn().mockResolvedValue('did-auth-jwt'),
        decryptDagJwe: vi.fn(async value => value),
        createDagJwe: vi.fn(async () => ({ ciphertext: 'encrypted' })),
        hash: vi.fn(async value => `hash:${value}`),
    },
    debug: vi.fn(),
});

describe('LearnCloud Plugin', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetClient.mockResolvedValue(mockClient);
    });

    it('reads the current encrypted record without the cached index for CAS', async () => {
        const current = { id: 'field', uri: 'answer' };
        const encryptedRecord = { ...current, ciphertext: 'revision' };
        const encryptedPage = { ciphertext: 'page' };
        const getForUpdate = vi.fn().mockResolvedValue(encryptedPage);
        const replaceIfCurrent = vi.fn().mockResolvedValue(true);
        mockGetClient.mockResolvedValue({
            ...mockClient,
            index: {
                get: { query: vi.fn() },
                getForUpdate: { query: getForUpdate },
                replaceIfCurrent: { mutate: replaceIfCurrent },
            },
        });
        const learnCard = makeLearnCard();
        // Model the decrypted stored record separately from its ciphertext.
        learnCard.invoke.decryptDagJwe.mockImplementation(async value =>
            value === encryptedPage ? { records: [{ encryptedRecord }] } : current
        );
        const plugin = await getLearnCloudPlugin(learnCard as never, 'https://cloud.example');

        expect(
            await plugin.methods.learnCloudGetIndexRecordForUpdate(learnCard as never, 'field')
        ).toEqual([current]);
        expect(
            await plugin.methods.learnCloudCompareAndSwapIndexRecord(learnCard as never, current, {
                id: 'field',
                uri: 'new',
            })
        ).toBe(true);
        expect(getForUpdate).toHaveBeenCalledTimes(2);
        expect(getForUpdate).toHaveBeenCalledWith({ id: 'hash:field' });
        expect(replaceIfCurrent).toHaveBeenCalledWith(
            expect.objectContaining({
                id: 'hash:field',
                expectedCiphertext: 'revision',
            })
        );
    });

    it.each([undefined, { category: 'Achievement' }])(
        'normalizes a restored null cursor before querying the index with %j',
        async query => {
            const learnCard = makeLearnCard();
            const plugin = await getLearnCloudPlugin(
                learnCard as never,
                'https://cloud.example',
                [],
                [],
                false
            );
            // Persisted infinite-query page parameters can restore undefined as null.
            const pagination = JSON.parse('{"cursor":null,"limit":12}');
            await plugin.index.getPage!(learnCard as never, query, pagination);

            expect(mockClient.index.get.query).toHaveBeenCalledWith(
                expect.objectContaining({ cursor: undefined, limit: 12 })
            );
        }
    );

    it('defers remote identity requests until a method needs them', async () => {
        await getLearnCloudPlugin(makeLearnCard() as never, 'https://cloud.example');

        expect(mockClient.user.getDids.query).not.toHaveBeenCalled();
        expect(mockClient.utilities.getDid.query).not.toHaveBeenCalled();
    });

    it('shares discovery in flight, but allows an index read to recover after discovery fails', async () => {
        let rejectDiscovery!: (reason: Error) => void;
        const discovery = new Promise<string>((_resolve, reject) => {
            rejectDiscovery = reject;
        });
        const getDid = vi
            .fn()
            .mockReturnValueOnce(discovery)
            .mockResolvedValue('did:key:z6MkLearnCloud');
        const getPage = vi.fn().mockResolvedValue({ records: [], hasMore: false });
        mockGetClient.mockResolvedValue({
            ...mockClient,
            utilities: { getDid: { query: getDid } },
            index: { get: { query: getPage } },
        });
        const learnCard = makeLearnCard();
        const plugin = await getLearnCloudPlugin(learnCard as never, 'https://cloud.example');
        const first = plugin.index!.getPage!(learnCard as never, { category: 'Social Badge' });
        const second = plugin.index!.getPage!(learnCard as never, { category: 'Achievement' });
        const failures = Promise.allSettled([first, second]);
        await vi.waitFor(() => expect(getDid).toHaveBeenCalledTimes(1));
        rejectDiscovery(new Error('Temporarily offline'));
        expect((await failures).map(result => result.status)).toEqual(['rejected', 'rejected']);
        await expect(
            plugin.index!.getPage!(learnCard as never, { category: 'Social Badge' })
        ).resolves.toEqual({ records: [], hasMore: false });
        await expect(
            plugin.index!.getPage!(learnCard as never, { category: 'Achievement' })
        ).resolves.toEqual({ records: [], hasMore: false });
        expect(getDid).toHaveBeenCalledTimes(2);
        expect(getPage).toHaveBeenCalledTimes(2);
    });

    it('does not load associated DIDs when automatic association is disabled', async () => {
        const learnCard = makeLearnCard();
        const plugin = await getLearnCloudPlugin(
            learnCard as never,
            'https://cloud.example',
            [],
            [],
            false
        );

        await plugin.methods.learnCloudCount(
            makeLearnCard('did:web:holder.example') as never,
            undefined as never,
            false
        );

        expect(mockClient.user.getDids.query).not.toHaveBeenCalled();
        expect(mockClient.customStorage.count.query).toHaveBeenCalledWith({
            includeAssociatedDids: false,
        });
    });

    it('refreshes the LearnCloud recipient DID after the active wallet changes', async () => {
        const firstClient = {
            ...mockClient,
            utilities: {
                getDid: { query: vi.fn().mockResolvedValue('did:key:z6MkFirstLearnCloud') },
            },
            customStorage: {
                ...mockClient.customStorage,
                create: { mutate: vi.fn().mockResolvedValue('first-record') },
            },
        };
        const secondClient = {
            ...mockClient,
            utilities: {
                getDid: { query: vi.fn().mockResolvedValue('did:key:z6MkSecondLearnCloud') },
            },
            customStorage: {
                ...mockClient.customStorage,
                create: { mutate: vi.fn().mockResolvedValue('second-record') },
            },
        };
        mockGetClient.mockResolvedValueOnce(firstClient).mockResolvedValueOnce(secondClient);

        const firstLearnCard = makeLearnCard('did:key:z6MkFirstHolder');
        const secondLearnCard = makeLearnCard('did:key:z6MkSecondHolder');
        const plugin = await getLearnCloudPlugin(
            firstLearnCard as never,
            'https://cloud.example',
            [],
            [],
            false
        );

        await plugin.methods.learnCloudCreate(firstLearnCard as never, { id: 'first' });
        await plugin.methods.learnCloudCreate(secondLearnCard as never, { id: 'second' });

        expect(firstClient.utilities.getDid.query).toHaveBeenCalledTimes(1);
        expect(secondClient.utilities.getDid.query).toHaveBeenCalledTimes(1);
        expect(firstLearnCard.invoke.createDagJwe).toHaveBeenLastCalledWith(expect.anything(), [
            'did:key:z6MkFirstLearnCloud',
        ]);
        expect(secondLearnCard.invoke.createDagJwe).toHaveBeenLastCalledWith(expect.anything(), [
            'did:key:z6MkSecondLearnCloud',
        ]);
    });

    it('keeps an in-flight write bound to the wallet client that encrypted it', async () => {
        const firstClient = {
            ...mockClient,
            utilities: {
                getDid: { query: vi.fn().mockResolvedValue('did:key:z6MkFirstLearnCloud') },
            },
            customStorage: {
                ...mockClient.customStorage,
                create: { mutate: vi.fn().mockResolvedValue('first-record') },
            },
        };
        const secondClient = {
            ...mockClient,
            utilities: {
                getDid: { query: vi.fn().mockResolvedValue('did:key:z6MkSecondLearnCloud') },
            },
            customStorage: {
                ...mockClient.customStorage,
                create: { mutate: vi.fn().mockResolvedValue('second-record') },
            },
        };
        mockGetClient.mockResolvedValueOnce(firstClient).mockResolvedValueOnce(secondClient);

        const firstLearnCard = makeLearnCard('did:key:z6MkFirstHolder');
        const secondLearnCard = makeLearnCard('did:key:z6MkSecondHolder');
        let releaseFirstEncryption: (() => void) | undefined;
        let markFirstEncryptionStarted: (() => void) | undefined;
        const firstEncryptionStarted = new Promise<void>(resolve => {
            markFirstEncryptionStarted = resolve;
        });
        const firstEncryptionReleased = new Promise<void>(resolve => {
            releaseFirstEncryption = resolve;
        });
        let firstEncryptionCalls = 0;

        firstLearnCard.invoke.createDagJwe.mockImplementation(async () => {
            firstEncryptionCalls += 1;

            if (firstEncryptionCalls === 2) {
                markFirstEncryptionStarted?.();
                await firstEncryptionReleased;
            }

            return { ciphertext: `first-${firstEncryptionCalls}` };
        });

        const plugin = await getLearnCloudPlugin(
            firstLearnCard as never,
            'https://cloud.example',
            [],
            [],
            false
        );
        const firstWrite = plugin.methods.learnCloudCreate(firstLearnCard as never, {
            id: 'first',
        });

        await firstEncryptionStarted;

        const secondWrite = plugin.methods.learnCloudCreate(secondLearnCard as never, {
            id: 'second',
        });

        await secondWrite;
        releaseFirstEncryption?.();
        await firstWrite;

        expect(firstClient.customStorage.create.mutate).toHaveBeenCalledWith({
            item: { ciphertext: 'first-2' },
        });
        expect(secondClient.customStorage.create.mutate).toHaveBeenCalledTimes(1);
    });

    it('keys cross-cloud clients by both URL and active wallet DID', async () => {
        const otherAuthCallbacks: Array<(challenge: string) => Promise<string>> = [];
        const crossCloudClient = {
            ...mockClient,
            storage: {
                ...mockClient.storage,
                resolve: { query: vi.fn().mockResolvedValue(makeW3cVc()) },
            },
        };

        mockGetClient.mockImplementation(
            async (clientUrl: string, authenticate: (challenge: string) => Promise<string>) => {
                if (clientUrl === 'https://other.example') {
                    otherAuthCallbacks.push(authenticate);

                    return crossCloudClient;
                }

                return mockClient;
            }
        );

        const firstLearnCard = makeLearnCard('did:key:z6MkFirstHolder');
        const secondLearnCard = makeLearnCard('did:key:z6MkSecondHolder');
        const plugin = await getLearnCloudPlugin(
            firstLearnCard as never,
            'https://cloud.example',
            [],
            [],
            false
        );
        const uri = 'lc:cloud:other.example:credential:1';

        await plugin.read.get(firstLearnCard as never, uri);
        await plugin.read.get(secondLearnCard as never, uri);

        expect(otherAuthCallbacks).toHaveLength(2);

        await otherAuthCallbacks[0]!('first-challenge');
        await otherAuthCallbacks[1]!('second-challenge');

        expect(firstLearnCard.invoke.getDidAuthVp).toHaveBeenCalledWith({
            proofFormat: 'jwt',
            challenge: 'first-challenge',
        });
        expect(secondLearnCard.invoke.getDidAuthVp).toHaveBeenCalledWith({
            proofFormat: 'jwt',
            challenge: 'second-challenge',
        });
    });

    it('projects envelope-backed credentials in learnCloudBatchResolve', async () => {
        const compact =
            'eyJhbGciOiJFZERTQSIsInR5cCI6ImRjK3NkLWp3dCJ9.eyJpc3MiOiJkaWQ6d2ViOmlzc3Vlci5leGFtcGxlIiwiaWF0IjoxNzAwMDAwMDAwLCJ2Y3QiOiJodHRwczovL2V4YW1wbGUuY29tL2NyZWRlbnRpYWxzL2VtcGxveW1lbnQiLCJuYW1lIjoiQWRhIn0.AAAA~';

        mockClient.storage.batchResolve.query.mockResolvedValue([
            makeW3cVc(),
            { format: 'dc+sd-jwt', data: compact },
        ]);

        const learnCard = makeLearnCard();
        const plugin = await getLearnCloudPlugin(learnCard as never, 'https://cloud.example');

        const results = await plugin.methods.learnCloudBatchResolve(learnCard as never, [
            'lc:cloud:https%3A%2F%2Fcloud.example:cred:1',
            'lc:cloud:https%3A%2F%2Fcloud.example:cred:2',
        ]);

        expect(results).toHaveLength(2);
        expect(results[0]).toMatchObject({
            issuer: 'did:web:issuer.example',
            type: ['VerifiableCredential', 'TestCredential'],
        });
        expect(results[1]).toMatchObject({
            issuer: 'did:web:issuer.example',
            type: ['VerifiableCredential', 'SdJwtVcCredential', 'Employment'],
            credentialSubject: { name: 'Ada' },
        });
    });

    describe('LearnCloud index CAS lazy re-encryption (N-B2)', () => {
        const makeRecordJwe = (alg: string, ciphertext: string) => ({
            protected: 'p',
            iv: 'iv',
            ciphertext,
            tag: 'tag',
            recipients: [
                {
                    header: { alg, iv: 'riv', tag: 'rtag', kid: 'did:key:z6MkHolder#k' },
                    encrypted_key: 'ek',
                },
            ],
        });

        it('respects enableXWingLazyReencryption flag, verifies before replaceIfCurrent CAS, handles CAS loss, and terminates', async () => {
            const current = { id: 'rec-1', uri: 'lc:cred:1' };
            const legacyJwe = makeRecordJwe(LEGACY_X25519_JWE_ALG, 'old-ct');
            const xwingJwe = makeRecordJwe(XWING_JWE_ALG, 'new-xwing-ct');
            const encryptedPage = { ciphertext: 'page' };
            const getForUpdate = vi.fn().mockResolvedValue(encryptedPage);
            const replaceIfCurrent = vi.fn().mockResolvedValue(true);

            mockGetClient.mockResolvedValue({
                ...mockClient,
                index: {
                    get: { query: vi.fn() },
                    getForUpdate: { query: getForUpdate },
                    replaceIfCurrent: { mutate: replaceIfCurrent },
                },
            });

            // (a) Default flag OFF -> no replaceIfCurrent write
            const lcOff = makeLearnCard();
            lcOff.invoke.decryptDagJwe.mockImplementation(async value =>
                value === encryptedPage ? { records: [{ encryptedRecord: legacyJwe }] } : current
            );
            const pluginOff = await getLearnCloudPlugin(lcOff as never, 'https://cloud.example');

            await expect(
                pluginOff.methods.learnCloudGetIndexRecordForUpdate(lcOff as never, 'rec-1')
            ).resolves.toEqual([current]);
            expect(replaceIfCurrent).not.toHaveBeenCalled();

            // (b) Flag ON + legacy record -> verified CAS replaceIfCurrent called with expectedCiphertext
            const lcOn = makeLearnCard();
            lcOn.invoke.createDagJwe.mockResolvedValue(xwingJwe);
            lcOn.invoke.decryptDagJwe.mockImplementation(async value =>
                value === encryptedPage ? { records: [{ encryptedRecord: legacyJwe }] } : current
            );
            const pluginOn = await getLearnCloudPlugin(
                lcOn as never,
                'https://cloud.example',
                [],
                [],
                true,
                { enableXWingLazyReencryption: true }
            );

            await expect(
                pluginOn.methods.learnCloudGetIndexRecordForUpdate(lcOn as never, 'rec-1')
            ).resolves.toEqual([current]);
            expect(replaceIfCurrent).toHaveBeenCalledWith(
                expect.objectContaining({
                    id: 'hash:rec-1',
                    expectedCiphertext: 'old-ct',
                })
            );

            // (c) Concurrent CAS loses (replaceIfCurrent returns false) -> read still succeeds
            replaceIfCurrent.mockResolvedValueOnce(false);
            await expect(
                pluginOn.methods.learnCloudGetIndexRecordForUpdate(lcOn as never, 'rec-1')
            ).resolves.toEqual([current]);

            // (d) Verification mismatch -> no replaceIfCurrent write, read still succeeds
            replaceIfCurrent.mockClear();
            lcOn.invoke.decryptDagJwe.mockImplementation(async value => {
                if (value === encryptedPage) return { records: [{ encryptedRecord: legacyJwe }] };
                if (value === xwingJwe) return { id: 'rec-1', uri: 'corrupted' };

                return current;
            });
            await expect(
                pluginOn.methods.learnCloudGetIndexRecordForUpdate(lcOn as never, 'rec-1')
            ).resolves.toEqual([current]);
            expect(replaceIfCurrent).not.toHaveBeenCalled();

            // (e) Already X-Wing -> no replaceIfCurrent write (termination)
            lcOn.invoke.decryptDagJwe.mockImplementation(async value =>
                value === encryptedPage ? { records: [{ encryptedRecord: xwingJwe }] } : current
            );
            await expect(
                pluginOn.methods.learnCloudGetIndexRecordForUpdate(lcOn as never, 'rec-1')
            ).resolves.toEqual([current]);
            expect(replaceIfCurrent).not.toHaveBeenCalled();
        });
    });
});
