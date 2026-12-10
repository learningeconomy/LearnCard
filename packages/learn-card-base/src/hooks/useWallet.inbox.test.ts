/// <reference lib="es2024.promise" />
import 'fake-indexeddb/auto';

import { webcrypto } from 'node:crypto';
import { getCredentialPayloadRecordId } from '../helpers/credentialStorageIdentity';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { VC } from '@learncard/types';
import type { QueryClient as QueryClientType } from '@tanstack/react-query';

const mocks = vi.hoisted(() => ({
    get: vi.fn(),
    add: vi.fn(),
    upload: vi.fn(),
    read: vi.fn(),
    receipt: vi.fn(),
    verify: vi.fn(),
    getConsentedContracts: vi.fn(),
    sharedUri: vi.fn(),
    syncContract: vi.fn(),
    getBespoke: vi.fn(),
    removeAll: vi.fn(),
    refreshAiPassport: vi.fn(),
    logError: vi.fn(),
    saveFact: vi.fn(),
    queryClient: null as QueryClientType | null,
    wallet: null as unknown,
}));
vi.mock('localforage', () => ({
    default: {
        INDEXEDDB: 'asyncStorage',
        createInstance: () => ({
            setItem: mocks.saveFact,
            keys: async () => [],
            clear: async () => undefined,
        }),
    },
}));
vi.mock('../logging/logger', () => ({
    getLogger: () => ({ error: mocks.logError, debug: vi.fn() }),
}));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@learncard/init', () => ({ initLearnCard: vi.fn() }));
vi.mock('learn-card-base', () => ({
    CredentialCategoryEnum: {},
    contractCategoryNameToCategoryMetadata: vi.fn(),
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({ useIsLoggedIn: () => true }));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: { get: { switchedDid: () => undefined } },
    walletStore: {
        get: { wallet: () => mocks.wallet },
        set: { wallet: (wallet: unknown) => (mocks.wallet = wallet) },
    },
}));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getBespokeLearnCard: mocks.getBespoke,
}));
vi.mock('learn-card-base/helpers/privateKeyHelpers', () => ({
    getCurrentUserPrivateKey: vi.fn(),
    requireCurrentUserPrivateKey: vi.fn(),
}));
vi.mock('learn-card-base/SQL/sqliteReady', () => ({ waitForSQLiteReady: vi.fn() }));
vi.mock('learn-card-base/helpers/credentialHelpers', () => ({
    getDefaultCategoryForCredential: () => 'Achievement',
    isBoostCredential: () => false,
    unwrapBoostCredential: () => undefined,
}));
vi.mock('@tanstack/react-query', async importOriginal => {
    const actual = await importOriginal<typeof import('@tanstack/react-query')>();
    return { ...actual, useQueryClient: () => mocks.queryClient! };
});
vi.mock('./useSharedUrisInTerms', () => ({ getOrCreateSharedUriForWallet: mocks.sharedUri }));
vi.mock('./consentAudience', () => ({
    loadContractAudience: vi.fn(async () => ({
        recipients: ['did:key:owner'],
        audienceVersion: 1,
    })),
}));
vi.mock('./useConsentedContracts', () => ({
    getOrFetchConsentedContracts: mocks.getConsentedContracts,
}));
vi.mock('learn-card-base/react-query/mutations/ai-passport', () => ({
    queueAiInsightCredentialRefresh: mocks.refreshAiPassport,
}));
vi.mock('learn-card-base/constants/aiPassport', () => ({
    isLearnCardAiPassportContractUri: () => false,
}));
import { InfiniteQueryObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { useWallet } from './useWallet';
import { CREDENTIAL_INDEX_STALE_TIME } from '../react-query/queries/credentialIndexCache';
import {
    clearPendingContractSyncJob,
    hydratePendingContractSyncJobs,
    pendingContractSyncStore,
} from '../stores/pendingContractSyncStore';
import {
    addCredentialSummary,
    clearCredentialFacts,
    loadCredentialFacts,
} from '../in-app-messages/credentialFactsStore';
import {
    clearInAppMessageEvents,
    getRecentInAppMessageEvents,
} from '../in-app-messages/inAppMessageEvents';

const credential = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    issuer: 'did:key:issuer',
    type: ['VerifiableCredential'],
    credentialSubject: {},
} as VC;
const credentialProof = {
    type: 'DataIntegrityProof',
    cryptosuite: 'eddsa-jcs-2022',
    proofPurpose: 'assertionMethod',
    verificationMethod: 'did:key:issuer#key-1',
};
let records: { id: string; uri: string; inboxDeliveryId?: string }[];

beforeEach(async () => {
    vi.clearAllMocks();
    await hydratePendingContractSyncJobs();
    await Promise.all(
        Object.keys(pendingContractSyncStore.get.jobs()).map(clearPendingContractSyncJob)
    );
    clearInAppMessageEvents();
    await clearCredentialFacts();
    vi.stubGlobal('crypto', webcrypto);
    records = [];
    mocks.queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
    });
    mocks.wallet = {
        id: { did: () => 'did:example:claiming-account' },
        store: { LearnCloud: { uploadEncrypted: mocks.upload } },
        index: { LearnCloud: { get: mocks.get, add: mocks.add, removeAll: mocks.removeAll } },
        read: { get: mocks.read },
        invoke: {
            getCredentialRefreshReceipt: mocks.receipt,
            verifyCredential: mocks.verify,
            syncCredentialsToContract: mocks.syncContract,
        },
    };
    mocks.getBespoke.mockResolvedValue(mocks.wallet);
    mocks.removeAll.mockReset().mockResolvedValue(true);
    mocks.saveFact.mockReset();
    mocks.saveFact.mockResolvedValue(undefined);
    mocks.getConsentedContracts.mockReset().mockResolvedValue([]);
    mocks.sharedUri.mockReset().mockResolvedValue('shared-uri');
    mocks.syncContract.mockReset().mockResolvedValue(true);
    mocks.upload.mockResolvedValue('encrypted-uri');
    mocks.read.mockResolvedValue(credential);
    mocks.receipt.mockResolvedValue(null);
    mocks.verify.mockResolvedValue({ checks: ['proof'], errors: [], warnings: [] });
    mocks.get.mockImplementation(async (query: Record<string, string>) =>
        records.filter(record =>
            Object.entries(query).every(
                ([key, value]) => record[key as keyof typeof record] === value
            )
        )
    );
    mocks.add.mockImplementation(async record => {
        records.push(record);
        return true;
    });
});

it('does not reopen a wallet or refresh AI Passport when deleting explicit primary credentials', async () => {
    const primaryWallet = mocks.wallet as Parameters<
        ReturnType<typeof useWallet>['removeAllVCsFromWallet']
    >[0];
    mocks.wallet = null;

    await expect(useWallet().removeAllVCsFromWallet(primaryWallet)).resolves.toBe(true);
    expect(mocks.removeAll).toHaveBeenCalledOnce();
    expect(mocks.getBespoke).not.toHaveBeenCalled();
    expect(mocks.refreshAiPassport).not.toHaveBeenCalled();
});

it('still queues AI Passport refresh for normal bulk credential removal', async () => {
    await expect(useWallet().removeAllVCsFromWallet()).resolves.toBe(true);
    expect(mocks.removeAll).toHaveBeenCalledOnce();
    expect(mocks.refreshAiPassport).toHaveBeenCalledWith({
        wallet: mocks.wallet,
        queryClient: mocks.queryClient,
    });
});

it('does not read or save a staged claim under a different active account', async () => {
    await expect(
        useWallet().addVCtoWallet({
            uri: 'existing-uri',
            expectedDid: 'did:example:original-account',
            deferRefresh: true,
        })
    ).rejects.toThrow();
    expect(records).toEqual([]);
    expect(mocks.read).not.toHaveBeenCalled();
});

it('keeps a staged collection save successful when later sharing refresh fails', async () => {
    const hooks = useWallet();
    const saved = await hooks.addVCtoWallet({
        uri: 'existing-uri',
        expectedDid: 'did:example:claiming-account',
        deferRefresh: true,
    });
    expect(saved).toBe(true);
    const refreshError = new Error('sharing unavailable');
    mocks.getConsentedContracts.mockRejectedValueOnce(refreshError);
    await expect(
        hooks.syncCredentialToContracts({
            record: { id: records[0]!.id, uri: 'existing-uri', category: 'Achievement' },
            category: 'Achievement',
        })
    ).resolves.toBe(false);
    expect(Object.values(pendingContractSyncStore.get.jobs())).toEqual([
        expect.objectContaining({
            profileDid: 'did:example:claiming-account',
            record: expect.objectContaining({ uri: 'existing-uri', category: 'Achievement' }),
            status: 'queued',
        }),
    ]);
    expect(records).toEqual([expect.objectContaining({ uri: 'existing-uri' })]);
});

it('persists an independently validated managed baseline with the index record', async () => {
    const baseline = {
        refreshId: 'refresh-1',
        credentialId: 'urn:uuid:managed-1',
        issuerDid: 'did:key:issuer',
        holderDid: 'did:key:holder',
        encryptionMode: 'network',
        refreshService: {
            id: 'https://network.example/refresh/1',
            type: 'LearnCardCredentialRefresh2026',
            authorization: { type: 'LearnCardDIDAuth' },
        },
    };
    mocks.receipt.mockResolvedValue(baseline);
    mocks.read.mockResolvedValue({
        ...credential,
        id: baseline.credentialId,
        credentialSubject: { id: baseline.holderDid },
        refreshService: baseline.refreshService,
        proof: { ...credentialProof, proofValue: 'z123' },
    });
    await useWallet().addVCtoWallet({ uri: 'lc:network:network.example/trpc:credential:root' });
    expect(mocks.add).toHaveBeenCalledWith(
        expect.objectContaining({
            refresh: expect.objectContaining({ baseline, history: [] }),
        })
    );
});

it('does not write a managed delivery when its signed binding differs from the receipt', async () => {
    mocks.receipt.mockResolvedValue({
        refreshId: 'refresh-1',
        credentialId: 'urn:uuid:other',
        issuerDid: 'did:key:issuer',
        holderDid: 'did:key:holder',
        encryptionMode: 'network',
        refreshService: {
            id: 'https://network.example/refresh/1',
            type: 'LearnCardCredentialRefresh2026',
        },
    });
    await expect(
        useWallet().addVCtoWallet({ uri: 'lc:network:network.example/trpc:credential:root' })
    ).rejects.toThrow();
    expect(mocks.add).not.toHaveBeenCalled();
});

it('updates on-device targeting facts and emits the claim trigger after saving', async () => {
    await useWallet().storeAndAddVCToWallet(credential);

    expect(await loadCredentialFacts('did:example:claiming-account')).toEqual([
        expect.objectContaining({
            uri: 'encrypted-uri',
            issuer: 'did:key:issuer',
            category: 'Achievement',
        }),
    ]);
    expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([
        expect.objectContaining({
            event: 'credential.claimed',
            accountDid: 'did:example:claiming-account',
            credential: expect.objectContaining({ uri: 'encrypted-uri' }),
        }),
    ]);
});

it.each([
    [
        'storeAndAddVCToWallet without a network account',
        () => useWallet().storeAndAddVCToWallet(credential, {}, 'LearnCloud', true),
        'encrypted-uri',
    ],
    [
        'storeAndAddVCToWallet with a network account',
        () => useWallet().storeAndAddVCToWallet(credential),
        'encrypted-uri',
    ],
    [
        'storeAndAddVCToWallet with deferred contract sync',
        () => useWallet().storeAndAddVCToWallet(credential, { deferContractSync: true }),
        'encrypted-uri',
    ],
    ['addVCtoWallet', () => useWallet().addVCtoWallet({ uri: 'existing-uri' }), 'existing-uri'],
] as const)('%s completes while facts persistence is pending', async (_name, claim, uri) => {
    let releaseWrite = (): void => undefined;
    const blockedWrite = new Promise<void>(resolve => {
        releaseWrite = resolve;
    });
    mocks.saveFact.mockReturnValueOnce(blockedWrite);
    const backfill = addCredentialSummary(
        'did:example:claiming-account',
        'backfill-uri',
        credential
    );
    let claimFinished = false;
    const claimed = claim().then(result => {
        expect(typeof result === 'boolean' ? result : result.result).toBe(true);
        claimFinished = true;
    });

    try {
        await vi.waitFor(() => expect(claimFinished).toBe(true));
        expect(mocks.saveFact).toHaveBeenCalledOnce();
        expect(records).toEqual([expect.objectContaining({ uri })]);
        expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([]);
    } finally {
        releaseWrite();
        await backfill;
        await claimed;
        await loadCredentialFacts('did:example:claiming-account');
    }

    await vi.waitFor(() =>
        expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([
            expect.objectContaining({
                event: 'credential.claimed',
                credential: expect.objectContaining({ uri }),
            }),
        ])
    );
    expect(mocks.saveFact).toHaveBeenCalledTimes(2);
    expect(mocks.saveFact.mock.calls[1][1]).toEqual(expect.objectContaining({ uri }));
});

it('does not summarize or emit a claim when the index write fails', async () => {
    mocks.add.mockResolvedValueOnce(false);
    const result = await useWallet().storeAndAddVCToWallet(credential);

    expect(result.result).toBe(false);
    expect(await loadCredentialFacts('did:example:claiming-account')).toEqual([]);
    expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([]);
});

it.each([
    ['storeAndAddVCToWallet', () => useWallet().storeAndAddVCToWallet(credential)],
    ['addVCtoWallet', () => useWallet().addVCtoWallet({ uri: 'existing-uri' })],
] as const)(
    'records a successful %s claim even if downstream contract sync fails',
    async (_name, claim) => {
        mocks.getConsentedContracts.mockRejectedValueOnce(new Error('sync failed'));

        await expect(claim()).resolves.toBeTruthy();
        expect(Object.values(pendingContractSyncStore.get.jobs())).toEqual([
            expect.objectContaining({
                profileDid: 'did:example:claiming-account',
                status: 'queued',
            }),
        ]);

        expect(await loadCredentialFacts('did:example:claiming-account')).toEqual([
            expect.objectContaining({ issuer: 'did:key:issuer', category: 'Achievement' }),
        ]);
        expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([
            expect.objectContaining({
                event: 'credential.claimed',
                accountDid: 'did:example:claiming-account',
            }),
        ]);
    }
);

it.each([true, false])(
    'persists a stable inbox marker for an id-less claim (skipLCNUser=%s)',
    async skipLCNUser => {
        const { storeAndAddVCToWallet } = useWallet();
        await storeAndAddVCToWallet(
            credential,
            { inboxDeliveryId: 'delivery-1' },
            'LearnCloud',
            skipLCNUser
        );
        expect(records).toEqual([
            expect.objectContaining({ id: 'inbox:delivery-1', inboxDeliveryId: 'delivery-1' }),
        ]);
        await storeAndAddVCToWallet(
            credential,
            { inboxDeliveryId: 'delivery-1' },
            'LearnCloud',
            skipLCNUser
        );
        expect(mocks.upload).toHaveBeenCalledOnce();
        expect(records).toHaveLength(1);
    }
);

it('reuses an id-less credential already saved by the recovery sweep', async () => {
    records.push({ id: 'inbox:delivery-1', uri: 'recovered-uri', inboxDeliveryId: 'delivery-1' });
    const result = await useWallet().storeAndAddVCToWallet(credential, {
        inboxDeliveryId: 'delivery-1',
    });
    expect(result).toMatchObject({ result: true, credentialUri: 'recovered-uri' });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.add).not.toHaveBeenCalled();
});

it('finishes confirmed batch storage without waiting for sharing', async () => {
    const sharingStarted = Promise.withResolvers<void>();
    const finishSharing = Promise.withResolvers<[]>();
    mocks.getConsentedContracts.mockImplementationOnce(async () => {
        sharingStarted.resolve();
        return finishSharing.promise;
    });
    const saving = useWallet().storeAndAddVCToWallet(
        { ...credential, id: 'batch-credential' },
        { deferContractSync: true }
    );
    try {
        const first = await Promise.race([
            saving.then(result => ({ phase: 'stored', result })),
            sharingStarted.promise.then(() => ({ phase: 'sharing' })),
        ]);
        expect(first).toEqual({
            phase: 'stored',
            result: { result: true, credentialUri: 'encrypted-uri', category: 'Achievement' },
        });
        expect(records).toEqual([
            { id: 'batch-credential', uri: 'encrypted-uri', category: 'Achievement' },
        ]);
        expect(mocks.getConsentedContracts).not.toHaveBeenCalled();
        await vi.waitFor(() =>
            expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([
                expect.objectContaining({
                    event: 'credential.claimed',
                    credential: expect.objectContaining({ uri: 'encrypted-uri' }),
                }),
            ])
        );
    } finally {
        finishSharing.resolve([]);
        await saving;
    }
});

it('still waits for sharing on a normal credential save', async () => {
    const sharingStarted = Promise.withResolvers<void>();
    const finishSharing = Promise.withResolvers<[]>();
    mocks.getConsentedContracts.mockImplementationOnce(async () => {
        sharingStarted.resolve();
        return finishSharing.promise;
    });
    const saving = useWallet().storeAndAddVCToWallet({ ...credential, id: 'normal-credential' });
    try {
        const first = await Promise.race([
            saving.then(() => 'stored'),
            sharingStarted.promise.then(() => 'sharing'),
        ]);
        expect(first).toBe('sharing');
        expect(records).toEqual([
            { id: 'normal-credential', uri: 'encrypted-uri', category: 'Achievement' },
        ]);
    } finally {
        finishSharing.resolve([]);
        await saving;
    }
});

it('does not complete a deferred-sharing save when indexing fails', async () => {
    mocks.add.mockRejectedValueOnce(new Error('Index unavailable'));
    await expect(
        useWallet().storeAndAddVCToWallet(credential, { deferContractSync: true })
    ).rejects.toThrow('Index unavailable');
    expect(records).toEqual([]);
    expect(mocks.getConsentedContracts).not.toHaveBeenCalled();
});

it('retries a CHAPI credential without an issuer ID using a stable caller index ID', async () => {
    const { storeAndAddVCToWallet } = useWallet();
    await storeAndAddVCToWallet(credential, { id: 'chapi-event-item-1' });
    const result = await storeAndAddVCToWallet(credential, { id: 'chapi-event-item-1' });
    expect(result).toMatchObject({ result: true, credentialUri: 'encrypted-uri' });
    expect(mocks.upload).toHaveBeenCalledOnce();
    expect(mocks.add).toHaveBeenCalledOnce();
    expect(records[0].id).toBe('chapi-event-item-1');
});

it('does not index or report success when an upload returns no URI', async () => {
    mocks.upload.mockResolvedValue(undefined);
    await expect(
        useWallet().storeAndAddVCToWallet(credential, { id: 'chapi-item' })
    ).rejects.toThrow('credential.upload.failed');
    expect(mocks.add).not.toHaveBeenCalled();
});

it('queries the caller record ID only once before uploading', async () => {
    await useWallet().storeAndAddVCToWallet(credential, { id: 'chapi-item' });
    expect(mocks.get).toHaveBeenCalledExactlyOnceWith({ id: 'chapi-item' });
});

it('logs the failed operation and safe error type without private error text', async () => {
    const cause = new TypeError('PRIVATE_CLAIM https://example.test/capability?secret=canary');
    mocks.upload.mockRejectedValue(cause);
    await expect(useWallet().storeAndAddVCToWallet(credential)).rejects.toBe(cause);
    expect(mocks.logError).toHaveBeenCalledExactlyOnceWith('credential.save.failed', {
        stage: 'upload',
        errorType: 'TypeError',
    });
    expect(JSON.stringify(mocks.logError.mock.calls)).not.toContain('canary');
});

afterEach(() => vi.unstubAllGlobals());

it('persists same-ID revisions and deduplicates only identical signed payload retries', async () => {
    const first = {
        ...credential,
        id: 'urn:uuid:revision-id',
        credentialSubject: { award: 'A' },
        proof: { ...credentialProof, proofValue: 'proof-A' },
    } satisfies VC;
    const revision = {
        ...first,
        credentialSubject: { award: 'B' },
        proof: { ...first.proof, proofValue: 'proof-B' },
    } satisfies VC;
    const firstId = await getCredentialPayloadRecordId(first, 'did:key:recipient');
    const revisionId = await getCredentialPayloadRecordId(revision, 'did:key:recipient');
    const { storeAndAddVCToWallet } = useWallet();
    mocks.upload.mockResolvedValueOnce('uri-A').mockResolvedValueOnce('uri-B');
    await storeAndAddVCToWallet(first, { id: firstId });
    await storeAndAddVCToWallet(revision, { id: revisionId });
    const retried = await storeAndAddVCToWallet(JSON.parse(JSON.stringify(revision)), {
        id: revisionId,
    });
    expect(retried).toMatchObject({ result: true, credentialUri: 'uri-B' });
    expect(mocks.upload.mock.calls.map(call => call[0])).toEqual([first, revision]);
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(records).toEqual([
        expect.objectContaining({ id: firstId, uri: 'uri-A' }),
        expect.objectContaining({ id: revisionId, uri: 'uri-B' }),
    ]);
});

it('scopes payload fingerprints to the account and includes signed extensions and proofs', async () => {
    const offered = {
        ...credential,
        id: 'same-id',
        proof: { ...credentialProof, proofValue: 'A' },
        extension: { field: 'private' },
    } satisfies VC;
    const original = JSON.stringify(offered);
    const first = await getCredentialPayloadRecordId(offered, 'did:key:recipient');
    expect(
        await getCredentialPayloadRecordId(
            {
                ...credential,
                extension: offered.extension,
                proof: offered.proof,
                id: offered.id,
            } satisfies VC,
            'did:key:recipient'
        )
    ).toBe(first);
    expect(await getCredentialPayloadRecordId(offered, 'did:key:other')).not.toBe(first);
    expect(
        await getCredentialPayloadRecordId(
            { ...offered, proof: { ...offered.proof, proofValue: 'B' } } satisfies VC,
            'did:key:recipient'
        )
    ).not.toBe(first);
    expect(
        await getCredentialPayloadRecordId(
            { ...offered, extension: { field: 'different' } } satisfies VC,
            'did:key:recipient'
        )
    ).not.toBe(first);
    expect(JSON.stringify(offered)).toBe(original);
    expect(first).toMatch(/^chapi:sha256:[a-f0-9]{64}$/);
    expect(first).not.toContain('private');
});

it('defers facts and claim events until staged acceptance is finalized', async () => {
    const wallet = useWallet();
    await wallet.addVCtoWallet({ uri: 'pending-uri', skipSync: true, deferClaim: true });
    expect(await loadCredentialFacts('did:example:claiming-account')).toEqual([]);
    expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([]);
    await wallet.recordAcceptedCredentialClaim(await wallet.initWallet(), 'pending-uri');
    expect(await loadCredentialFacts('did:example:claiming-account')).toEqual([
        expect.objectContaining({ uri: 'pending-uri' }),
    ]);
    expect(getRecentInAppMessageEvents('did:example:claiming-account')).toEqual([
        expect.objectContaining({
            event: 'credential.claimed',
            credential: expect.objectContaining({ uri: 'pending-uri' }),
        }),
    ]);
});
it.each([
    ['storeAndAddVCToWallet', () => useWallet().storeAndAddVCToWallet(credential), false],
    ['addVCtoWallet', () => useWallet().addVCtoWallet({ uri: 'existing-uri' }), false],
    [
        'storeAndAddManyVCsToWallet',
        () => useWallet().storeAndAddManyVCsToWallet([credential]),
        false,
    ],
    [
        'a claim whose background scan fails',
        () => useWallet().storeAndAddVCToWallet(credential),
        true,
    ],
] as const)('%s finishes before a complete-list rescan settles', async (_name, claim, failScan) => {
    const client = mocks.queryClient!;
    const reader = 'did:example:claiming-account';
    const scanStarted = Promise.withResolvers<void>();
    const scan = Promise.withResolvers<void>();
    const pages: unknown[] = [];
    const observer = new InfiniteQueryObserver(client, {
        queryKey: ['useGetCredentialList', '', '', reader],
        initialPageParam: undefined as string | undefined,
        initialData: {
            pages: [
                { records: [{ uri: 'old-one' }], cursor: 'second', hasMore: true },
                { records: [{ uri: 'old-two' }], cursor: undefined, hasMore: false },
            ],
            pageParams: [undefined, 'second'],
        },
        staleTime: Infinity,
        getNextPageParam: page => page.cursor,
        queryFn: async ({ pageParam }) => {
            pages.push(pageParam);
            scanStarted.resolve();
            await scan.promise;
            return pageParam
                ? { records: [{ uri: 'old-two' }], cursor: undefined, hasMore: false }
                : {
                      records: [{ uri: 'old-one' }],
                      cursor: 'second',
                      hasMore: true,
                  };
        },
    });
    const unsubscribe = observer.subscribe(() => undefined);
    let completed = false;
    const saving = claim().then(() => {
        completed = true;
    });
    try {
        await scanStarted.promise;
        await vi.waitFor(() => expect(completed).toBe(true));
        expect(observer.getCurrentResult().isFetching).toBe(true);
        expect(pages).toEqual([undefined]);
        expect(mocks.getConsentedContracts).toHaveBeenCalled();
        // No count was fetched, so the claim must not invent one (goblincore r4617931433).
        expect(
            client.getQueryData(['useGetCredentialCount', '', 'Achievement', reader])
        ).toBeUndefined();
        expect(
            client.getQueryData(['useGetCredentialList', '', 'Achievement', reader])
        ).toMatchObject({
            pages: [{ records: [expect.objectContaining({ category: 'Achievement' })] }],
        });
        expect(records).toEqual([expect.objectContaining({ category: 'Achievement' })]);
    } finally {
        if (failScan) scan.reject(new Error('list temporarily unavailable'));
        else scan.resolve();
        await saving;
        await vi.waitFor(() => expect(observer.getCurrentResult().isFetching).toBe(false));
        unsubscribe();
    }
    if (failScan) {
        expect(observer.getCurrentResult().isError).toBe(true);
        expect(observer.getCurrentResult().data?.pages[0].records).toEqual([{ uri: 'old-one' }]);
    } else {
        expect(pages).toEqual([undefined, 'second']);
    }
});

it('refreshes only the originating reader scope and batches successful bulk refreshes', async () => {
    const client = mocks.queryClient!;
    const calls = new Map<string, number>();
    const subscriptions: (() => void)[] = [];
    const observe = (key: readonly unknown[], name: string) => {
        const observer = new QueryObserver(client, {
            queryKey: key,
            queryFn: async () => {
                calls.set(name, (calls.get(name) ?? 0) + 1);
                return key[0] === 'useGetCredentialList'
                    ? { pages: [{ hasMore: false, records: [] }], pageParams: [undefined] }
                    : 0;
            },
        });
        subscriptions.push(observer.subscribe(() => undefined));
        return observer.refetch();
    };

    await Promise.all([
        observe(
            ['useGetCredentialList', '', 'Achievement', 'did:example:claiming-account'],
            'category'
        ),
        observe(['useGetCredentialList', '', '', 'did:example:claiming-account'], 'global'),
        observe(
            ['useGetCredentialList', '', 'Study', 'did:example:claiming-account'],
            'other-category'
        ),
        observe(
            ['useGetCredentialList', '', 'Achievement', 'did:example:other-account'],
            'other-reader'
        ),
        observe(
            ['useGetCredentialCount', '', 'Achievement', 'did:example:claiming-account'],
            'count'
        ),
        observe(
            ['useGetCredentialCount', '', 'Achievement', 'did:example:other-account'],
            'other-count'
        ),
    ]);
    calls.clear();

    await useWallet().storeAndAddVCToWallet(credential);
    expect(calls.get('category')).toBe(1);
    expect(calls.get('global')).toBe(1);
    expect(calls.has('other-category')).toBe(false);
    expect(calls.has('other-reader')).toBe(false);
    expect(calls.has('other-count')).toBe(false);
    expect(calls.get('count')).toBe(1);

    calls.clear();
    mocks.upload
        .mockResolvedValueOnce('bulk-one')
        .mockRejectedValueOnce(new Error('upload failed'))
        .mockResolvedValueOnce('bulk-three');
    await expect(
        useWallet().storeAndAddManyVCsToWallet([
            { ...credential, id: 'urn:bulk:one' },
            { ...credential, id: 'urn:bulk:failed' },
            { ...credential, id: 'urn:bulk:three' },
        ])
    ).rejects.toThrow('upload failed');
    expect(calls.get('category')).toBe(1);
    expect(calls.get('global')).toBe(1);
    expect(calls.has('other-count')).toBe(false);
    expect(calls.get('count')).toBe(1);
    expect(records.map(record => record.uri).filter(uri => uri === 'encrypted-uri')).toHaveLength(
        1
    );
    expect(records.map(record => record.uri)).toContain('bulk-one');
    expect(records.map(record => record.uri)).toContain('bulk-three');
    subscriptions.forEach(unsubscribe => unsubscribe());
});
it('refreshes persisted bulk writes when contract sync fails and the reader initializes lazily', async () => {
    const wallet = mocks.wallet;
    mocks.wallet = null;
    mocks.getBespoke.mockResolvedValueOnce(wallet);
    const client = mocks.queryClient!;
    const calls = new Map<string, number>();
    const subscriptions: (() => void)[] = [];
    const observe = (key: readonly unknown[], name: string) => {
        const observer = new QueryObserver(client, {
            queryKey: key,
            queryFn: async () => {
                calls.set(name, (calls.get(name) ?? 0) + 1);
                return key[0] === 'useGetCredentialList'
                    ? { pages: [{ hasMore: false, records: [] }], pageParams: [undefined] }
                    : 0;
            },
        });
        subscriptions.push(observer.subscribe(() => undefined));
        return observer.refetch();
    };
    await Promise.all([
        observe(
            ['useGetCredentialList', '', 'Achievement', 'did:example:claiming-account'],
            'category'
        ),
        observe(['useGetCredentialList', '', '', 'did:example:claiming-account'], 'global'),
        observe(
            ['useGetCredentialCount', '', 'Achievement', 'did:example:claiming-account'],
            'count'
        ),
    ]);
    calls.clear();
    mocks.getConsentedContracts.mockRejectedValueOnce(new Error('contract sync failed'));

    await expect(
        useWallet().storeAndAddManyVCsToWallet([
            { ...credential, id: 'urn:sync-failure:one' },
            { ...credential, id: 'urn:sync-failure:two' },
        ])
    ).resolves.toEqual([true, true]);

    expect(records).toHaveLength(2);
    expect(calls.get('category')).toBe(1);
    expect(calls.get('global')).toBe(1);
    expect(calls.get('count')).toBe(1);
    subscriptions.forEach(unsubscribe => unsubscribe());
});

it('invalidates credential-index observers so skills refetch after addVCtoWallet', async () => {
    const queryFn = vi.fn().mockResolvedValue([]);
    const observer = new QueryObserver(mocks.queryClient!, {
        queryKey: ['useGetSkills', ''],
        queryFn,
        staleTime: 5 * 60 * 1000,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    try {
        await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
        await useWallet().addVCtoWallet({ uri: 'existing-uri', skipSync: true });
        await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    } finally {
        unsubscribe();
        observer.destroy();
    }
});

it('invalidates primary-profile useGetCredentials after addVCtoWallet', async () => {
    const queryFn = vi.fn().mockResolvedValue([]);
    const observer = new QueryObserver(mocks.queryClient!, {
        queryKey: ['useGetCredentials', '', 'Achievement', undefined],
        queryFn,
        staleTime: 5 * 60 * 1000,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    try {
        await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(1));
        await useWallet().addVCtoWallet({ uri: 'existing-uri', skipSync: true });
        await vi.waitFor(() => expect(queryFn).toHaveBeenCalledTimes(2));
    } finally {
        unsubscribe();
        observer.destroy();
    }
});

it('refreshes the unfiltered credential count for the claiming reader after addVCtoWallet', async () => {
    // goblincore r4574770685: useProfileSnapshot reads useGetCredentialCount(undefined).
    const total = vi.fn().mockResolvedValue(0);
    const otherReaderTotal = vi.fn().mockResolvedValue(0);
    const observers = [
        new QueryObserver(mocks.queryClient!, {
            queryKey: ['useGetCredentialCount', '', undefined, 'did:example:claiming-account'],
            queryFn: total,
            staleTime: 5 * 60 * 1000,
        }),
        new QueryObserver(mocks.queryClient!, {
            queryKey: ['useGetCredentialCount', '', undefined, 'did:example:other-account'],
            queryFn: otherReaderTotal,
            staleTime: 5 * 60 * 1000,
        }),
    ];
    const unsubscribes = observers.map(observer => observer.subscribe(() => undefined));
    try {
        await vi.waitFor(() => expect(total).toHaveBeenCalledTimes(1));
        await vi.waitFor(() => expect(otherReaderTotal).toHaveBeenCalledTimes(1));
        await useWallet().addVCtoWallet({ uri: 'existing-uri', skipSync: true });
        await vi.waitFor(() => expect(total).toHaveBeenCalledTimes(2));
        expect(otherReaderTotal).toHaveBeenCalledTimes(1);
    } finally {
        unsubscribes.forEach(unsubscribe => unsubscribe());
        observers.forEach(observer => observer.destroy());
    }
});

const claimingCategoryCountKey = [
    'useGetCredentialCount',
    '',
    'Achievement',
    'did:example:claiming-account',
] as const;
const observeCategoryCount = (queryFn: () => Promise<number>) => {
    const observer = new QueryObserver(mocks.queryClient!, {
        queryKey: claimingCategoryCountKey,
        queryFn,
        staleTime: CREDENTIAL_INDEX_STALE_TIME,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    return { observer, stop: () => (unsubscribe(), observer.destroy()) };
};

it('does not invent a category count when the count was never fetched before a claim', async () => {
    // goblincore r4617931433: 20 existing records, category count unmounted during the claim.
    await useWallet().storeAndAddVCToWallet(credential);
    expect(mocks.queryClient!.getQueryData(claimingCategoryCountKey)).toBeUndefined();

    const serverCount = vi.fn().mockResolvedValue(21);
    const { observer, stop } = observeCategoryCount(serverCount);
    try {
        await vi.waitFor(() => expect(observer.getCurrentResult().data).toBe(21));
        expect(serverCount).toHaveBeenCalledTimes(1);
    } finally {
        stop();
    }
});

it('bumps an unmounted cached category count but lets the next observer refetch the real total', async () => {
    const serverCount = vi.fn().mockResolvedValueOnce(20).mockResolvedValue(21);
    const first = observeCategoryCount(serverCount);
    await vi.waitFor(() => expect(first.observer.getCurrentResult().data).toBe(20));
    first.stop();

    await useWallet().storeAndAddVCToWallet(credential);
    expect(mocks.queryClient!.getQueryData(claimingCategoryCountKey)).toBe(21);
    expect(serverCount).toHaveBeenCalledTimes(1);

    const next = observeCategoryCount(serverCount);
    try {
        await vi.waitFor(() => expect(serverCount).toHaveBeenCalledTimes(2));
        await vi.waitFor(() => expect(next.observer.getCurrentResult().isFetching).toBe(false));
        expect(next.observer.getCurrentResult().data).toBe(21);
    } finally {
        next.stop();
    }
});

it('refreshes profile-scoped caches after a Partner Connect (skipLCNUser) save', async () => {
    // goblincore r4646873435: savePartnerCredential saves with skipLCNUser: true.
    const reader = 'did:example:claiming-account';
    const countFn = vi.fn().mockResolvedValueOnce(20).mockResolvedValue(21);
    const skillsFn = vi.fn().mockResolvedValue([]);
    const idsFn = vi.fn().mockResolvedValue([]);
    const listFn = vi.fn().mockResolvedValue({ hasMore: false, records: [] });
    const observers = [
        new QueryObserver(mocks.queryClient!, {
            queryKey: claimingCategoryCountKey,
            queryFn: countFn,
            staleTime: CREDENTIAL_INDEX_STALE_TIME,
        }),
        new QueryObserver(mocks.queryClient!, {
            queryKey: ['useGetSkills', ''],
            queryFn: skillsFn,
            staleTime: CREDENTIAL_INDEX_STALE_TIME,
        }),
        new QueryObserver(mocks.queryClient!, {
            queryKey: ['useGetIDs', ''],
            queryFn: idsFn,
            staleTime: CREDENTIAL_INDEX_STALE_TIME,
        }),
    ];
    const list = new InfiniteQueryObserver(mocks.queryClient!, {
        queryKey: ['useGetCredentialList', '', 'Achievement', reader],
        queryFn: listFn,
        initialPageParam: undefined,
        getNextPageParam: () => undefined,
        staleTime: CREDENTIAL_INDEX_STALE_TIME,
    });
    const unsubscribes = [...observers, list].map(observer => observer.subscribe(() => undefined));
    try {
        await vi.waitFor(() => {
            expect(countFn).toHaveBeenCalledTimes(1);
            expect(skillsFn).toHaveBeenCalledTimes(1);
            expect(idsFn).toHaveBeenCalledTimes(1);
            expect(listFn).toHaveBeenCalledTimes(1);
        });

        const saved = await useWallet().storeAndAddVCToWallet(
            credential,
            { title: 'Partner badge' },
            'LearnCloud',
            true
        );
        expect(saved).toMatchObject({ result: true, credentialUri: 'encrypted-uri' });

        await vi.waitFor(() => {
            expect(countFn).toHaveBeenCalledTimes(2);
            expect(skillsFn).toHaveBeenCalledTimes(2);
            expect(idsFn).toHaveBeenCalledTimes(2);
            expect(listFn).toHaveBeenCalledTimes(2);
        });
        await vi.waitFor(() => expect(observers[0].getCurrentResult().data).toBe(21));
    } finally {
        unsubscribes.forEach(unsubscribe => unsubscribe());
        [...observers, list].forEach(observer => observer.destroy());
        await Promise.all(
            Object.keys(pendingContractSyncStore.get.jobs()).map(clearPendingContractSyncJob)
        );
    }
});

it('persists Partner Connect sharing before refreshing a malformed cached page', async () => {
    mocks.queryClient!.setQueryData(
        ['useGetCredentialList', '', 'Achievement', 'did:example:claiming-account'],
        { pages: [{ hasMore: false }], pageParams: [undefined] }
    );

    await expect(
        useWallet().storeAndAddVCToWallet(credential, {}, 'LearnCloud', true)
    ).rejects.toThrow();

    expect(records).toEqual([expect.objectContaining({ uri: 'encrypted-uri' })]);
    expect(Object.values(pendingContractSyncStore.get.jobs())).toEqual([
        expect.objectContaining({
            profileDid: 'did:example:claiming-account',
            record: expect.objectContaining({ uri: 'encrypted-uri', category: 'Achievement' }),
        }),
    ]);
});

it('does not refresh caches when a Partner Connect (skipLCNUser) index write fails', async () => {
    const skillsFn = vi.fn().mockResolvedValue([]);
    const observer = new QueryObserver(mocks.queryClient!, {
        queryKey: ['useGetSkills', ''],
        queryFn: skillsFn,
        staleTime: CREDENTIAL_INDEX_STALE_TIME,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    try {
        await vi.waitFor(() => expect(skillsFn).toHaveBeenCalledTimes(1));
        mocks.add.mockResolvedValueOnce(false);
        await expect(
            useWallet().storeAndAddVCToWallet(credential, {}, 'LearnCloud', true)
        ).resolves.toMatchObject({ result: false });
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(skillsFn).toHaveBeenCalledTimes(1);
    } finally {
        unsubscribe();
        observer.destroy();
    }
});

it('retries failed contracts without repeating acknowledged contract mutations', async () => {
    const contracts = ['terms-a', 'terms-b'].map(uri => ({
        uri,
        status: 'live',
        contract: { uri: `contract-${uri}`, owner: { did: 'did:key:owner' } },
        terms: {
            read: {
                credentials: { categories: { Achievement: { shareAll: true, sharing: true } } },
            },
        },
    }));
    mocks.getConsentedContracts.mockResolvedValue(contracts);
    mocks.syncContract.mockImplementation(async (termsUri: string) => {
        if (termsUri === 'terms-b') throw new Error('temporarily unavailable');
        return true;
    });
    const hooks = useWallet();
    const input: Parameters<typeof hooks.syncCredentialToContracts>[0] = {
        record: { id: 'record', uri: 'credential', category: 'Achievement' },
        category: 'Achievement',
    };
    await expect(hooks.syncCredentialToContracts(input)).resolves.toBe(false);
    const [job] = Object.values(pendingContractSyncStore.get.jobs());
    expect(job.kind).toBe('credential');
    if (job.kind !== 'credential') throw new Error('Expected a credential retry');
    expect(job.syncedTermsUris).toEqual(['terms-a']);
    expect(job.failedContractUris).toEqual(['contract-terms-b']);
    const completed = new Set(job.syncedTermsUris);
    expect(mocks.syncContract).toHaveBeenCalledTimes(2);
    expect(mocks.syncContract.mock.calls.every(call => call[3] === true)).toBe(true);
    mocks.syncContract.mockResolvedValue(true);
    const failedDestinations = vi.fn();
    await expect(
        hooks.syncCredentialToContracts(input, undefined, completed, {
            onContractsFailed: failedDestinations,
        })
    ).resolves.toBe(true);
    expect(failedDestinations).toHaveBeenCalledWith([]);
    expect(completed).toEqual(new Set(['terms-a', 'terms-b']));
    expect(mocks.syncContract.mock.calls.map(([uri]) => uri)).toEqual([
        'terms-a',
        'terms-b',
        'terms-b',
    ]);
    await hooks.syncCredentialToContracts(input, undefined, completed);
    expect(mocks.syncContract).toHaveBeenCalledTimes(3);
});

it('does not mark unavailable shared credentials as successfully synced', async () => {
    mocks.getConsentedContracts.mockResolvedValue([
        {
            uri: 'terms-a',
            status: 'live',
            contract: { uri: 'contract-a', owner: { did: 'did:key:owner' } },
            terms: {
                read: {
                    credentials: { categories: { Achievement: { shareAll: true, sharing: true } } },
                },
            },
        },
    ]);
    mocks.sharedUri.mockResolvedValueOnce(false);
    const hooks = useWallet();
    const completed = new Set<string>();
    const input: Parameters<typeof hooks.syncCredentialToContracts>[0] = {
        record: { id: 'record', uri: 'credential', category: 'Achievement' },
        category: 'Achievement',
    };
    await expect(hooks.syncCredentialToContracts(input, undefined, completed)).rejects.toThrow();
    expect(completed.size).toBe(0);
    expect(mocks.syncContract).not.toHaveBeenCalled();
    await expect(hooks.syncCredentialToContracts(input, undefined, completed)).resolves.toBe(true);

    expect(completed).toEqual(new Set(['terms-a']));
});

it('rechecks the staged lease after audience materialization before network mutation', async () => {
    mocks.getConsentedContracts.mockResolvedValue([
        {
            uri: 'terms-a',
            status: 'live',
            contract: { uri: 'contract-a', owner: { did: 'did:key:owner' } },
            terms: {
                read: {
                    credentials: { categories: { Achievement: { shareAll: true, sharing: true } } },
                },
            },
        },
    ]);
    const hooks = useWallet();
    const beforeSync = vi
        .fn()
        .mockImplementationOnce(() => undefined)
        .mockImplementationOnce(() => {
            throw new Error('lease lost');
        });
    await expect(
        hooks.syncCredentialToContracts(
            {
                record: { id: 'record', uri: 'credential', category: 'Achievement' },
                category: 'Achievement',
            },
            undefined,
            new Set(),
            { beforeSync }
        )
    ).rejects.toMatchObject({
        errors: [expect.objectContaining({ message: 'lease lost' })],
    });
    expect(mocks.sharedUri).toHaveBeenCalledOnce();
    expect(mocks.syncContract).not.toHaveBeenCalled();
});

it('queues Partner Connect sharing after the index write without waiting for network delivery', async () => {
    mocks.getConsentedContracts.mockImplementationOnce(() => new Promise(() => {}));
    const saved = await useWallet().storeAndAddVCToWallet(
        credential,
        {
            title: 'Partner badge',
            imgUrl: 'https://example.com/badge.png',
            networkUri: 'network-vc',
        },
        'LearnCloud',
        true
    );
    expect(saved).toMatchObject({ result: true, credentialUri: 'encrypted-uri' });
    expect(mocks.getConsentedContracts).not.toHaveBeenCalled();
    expect(Object.values(pendingContractSyncStore.get.jobs())).toEqual([
        expect.objectContaining({
            profileDid: 'did:example:claiming-account',
            record: {
                id: expect.any(String),
                uri: saved.credentialUri,
                category: 'Achievement',
            },
        }),
    ]);
    await Promise.all(
        Object.keys(pendingContractSyncStore.get.jobs()).map(clearPendingContractSyncJob)
    );
    mocks.getConsentedContracts.mockClear();
    mocks.add.mockResolvedValueOnce(false);
    expect(
        await useWallet().storeAndAddVCToWallet(credential, {}, 'LearnCloud', true)
    ).toMatchObject({
        result: false,
    });
    expect(mocks.getConsentedContracts).not.toHaveBeenCalled();
    expect(pendingContractSyncStore.get.jobs()).toEqual({});
});

it('keeps a Partner Connect save successful when durable queue persistence rejects', async () => {
    vi.spyOn(pendingContractSyncStore.set, 'enqueueContractSyncJob').mockRejectedValueOnce(
        new Error('queue unavailable')
    );
    const saved = await useWallet().storeAndAddVCToWallet(
        credential,
        { title: 'Partner badge' },
        'LearnCloud',
        true
    );
    expect(saved).toMatchObject({ result: true, credentialUri: 'encrypted-uri' });
    expect(mocks.add).toHaveBeenCalledOnce();
});

it('keeps direct-sync fallback successful when retry persistence rejects', async () => {
    mocks.getConsentedContracts.mockRejectedValueOnce(new Error('contract lookup unavailable'));
    vi.spyOn(pendingContractSyncStore.set, 'enqueueContractSyncJob').mockRejectedValueOnce(
        new Error('queue unavailable')
    );
    await expect(
        useWallet().syncCredentialToContracts({
            record: { id: 'record', uri: 'credential', category: 'Achievement' },
            category: 'Achievement',
        })
    ).resolves.toBe(false);
});
it('does not queue automatic sharing when a caller explicitly defers it', async () => {
    const saved = await useWallet().storeAndAddVCToWallet(
        credential,
        { deferContractSync: true },
        'LearnCloud',
        true
    );
    expect(saved).toMatchObject({ result: true });
    expect(pendingContractSyncStore.get.jobs()).toEqual({});
    expect(mocks.getConsentedContracts).not.toHaveBeenCalled();
});

it('queues an unavailable shared copy without expanding beyond live category-wide consent', async () => {
    const contracts = [
        ['eligible', 'live', { shareAll: true, sharing: true }],
        ['once', 'live', { shareAll: false, sharing: true }],
        ['denied', 'live', { shareAll: true, sharing: false }],
        ['withdrawn', 'withdrawn', { shareAll: true, sharing: true }],
        ['expired', 'live', { shareAll: true, sharing: true, shareUntil: '2000-01-01' }],
    ].map(([uri, status, config]) => ({
        uri,
        status,
        contract: { uri: `contract-${uri}`, owner: { did: 'did:key:owner' } },
        terms: { read: { credentials: { categories: { Achievement: config } } } },
    }));
    mocks.getConsentedContracts.mockResolvedValue(contracts);
    mocks.sharedUri.mockResolvedValueOnce(false);
    expect(
        await useWallet().syncCredentialToContracts({
            record: { id: 'saved', uri: 'credential', category: 'Achievement' },
            category: 'Achievement',
        })
    ).toBe(false);
    expect(mocks.sharedUri).toHaveBeenCalledTimes(1);
    expect(mocks.syncContract).not.toHaveBeenCalled();
    expect(Object.values(pendingContractSyncStore.get.jobs())).toEqual([
        expect.objectContaining({ record: expect.objectContaining({ uri: 'credential' }) }),
    ]);
});

it.each(['', '   '])(
    'shares with category-wide consent when legacy expiry is %j',
    async shareUntil => {
        mocks.getConsentedContracts.mockResolvedValue([
            {
                uri: 'terms-legacy-expiry',
                status: 'live',
                contract: { uri: 'contract-legacy-expiry', owner: { did: 'did:key:owner' } },
                terms: {
                    read: {
                        credentials: {
                            categories: {
                                Achievement: { shareAll: true, sharing: true, shareUntil },
                            },
                        },
                    },
                },
            },
        ]);
        await expect(
            useWallet().syncCredentialToContracts({
                record: { id: 'saved', uri: 'credential', category: 'Achievement' },
                category: 'Achievement',
            })
        ).resolves.toBe(true);
        expect(mocks.syncContract).toHaveBeenCalledWith(
            'terms-legacy-expiry',
            { Achievement: ['shared-uri'] },
            expect.any(Number),
            true
        );
    }
);

it('delivers a changed profile answer only to an existing live grant for that exact field', async () => {
    const { saveVerifiableData } = await import('./useVerifiableData');
    const category = 'VerifiableData:demo:profile:branch';
    const id = `__verifiable_data_${category}__`;
    const wallet = {
        id: { did: () => 'did:example:claiming-account' },
        invoke: {
            reserveProfileFieldRevision: vi.fn().mockResolvedValue(2),
            learnCloudCompareAndSwapIndexRecord: vi.fn().mockResolvedValue(true),
            learnCloudGetIndexRecordForUpdate: async () => [{ id, uri: 'old-answer' }],
            issueCredential: vi.fn(async credential => credential),
        },
        index: { LearnCloud: { get: async () => [{ id, uri: 'old-answer' }], update: vi.fn() } },
        store: { LearnCloud: { uploadEncrypted: async () => 'updated-answer' } },
    };
    await saveVerifiableData(wallet as never, category, { branch: 'North' }, { category });
    const jobs = Object.values(pendingContractSyncStore.get.jobs());
    expect(jobs).toHaveLength(1);
    const job = jobs[0]!;
    if (job.kind !== 'credential') throw new Error('Expected a credential sync job');
    expect(job.record).toEqual({ id, uri: 'updated-answer', category });

    const grant = (uri: string, key = category, shareAll = true) => ({
        uri,
        status: 'live',
        contract: { uri: 'contract-' + uri, owner: { did: 'did:key:owner' } },
        terms: { read: { credentials: { categories: { [key]: { sharing: true, shareAll } } } } },
    });
    mocks.getConsentedContracts.mockResolvedValue([
        grant('keep-updated'),
        grant('once', category, false),
        grant('another-field', 'VerifiableData:demo:profile:gender'),
        { ...grant('one-time-contract'), oneTime: true },
        { ...grant('expired'), expiresAt: '2000-01-01T00:00:00Z' },
        { ...grant('withdrawn'), status: 'withdrawn' },
    ]);
    Object.assign((mocks.wallet as { invoke: object }).invoke, {
        learnCloudGetIndexRecordForUpdate: async () => [{ ...job.record, profileFieldRevision: 2 }],
    });
    await useWallet().syncCredentialToContracts(job);
    expect(mocks.sharedUri).toHaveBeenCalledTimes(1);
    expect(mocks.syncContract).toHaveBeenCalledExactlyOnceWith(
        'keep-updated',
        { [category]: ['shared-uri'] },
        1,
        true,
        { [category]: expect.stringMatching(/^r:0{15}2:[a-f0-9]{64}$/) }
    );
});
