// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    init: vi.fn(),
    switched: undefined as string | undefined,
    walletDid: 'did:key:zMe',
}));
vi.mock('../hooks/useWallet', () => ({ useWallet: () => ({ initWallet: host.init }) }));
vi.mock('../stores/walletStore', () => ({
    switchedProfileStore: {
        use: { switchedDid: () => host.switched },
        get: { switchedDid: () => host.switched },
    },
    walletStore: {
        use: { wallet: () => ({ id: { did: () => host.walletDid } }) },
        get: { wallet: () => ({ id: { did: () => host.walletDid } }) },
    },
}));

import { forgetHcpCredentials } from './forgetHcpCredentials';
import { setHcpHeldCredentialsEnabled } from './hcpHeldCredentialsGate';
import {
    heldCredentialCountForMyInfo,
    holdCredentialForMyInfo,
    releaseCredentialForMyInfo,
    releaseCredentialsForMyInfo,
    useHcpCredentialChange,
    useHcpCredentialStatus,
    useHcpCredentialSuggestions,
} from './useHcpCredentials';

const ME = 'did:key:zMe';
const PROFILE_DID = 'did:web:network.example:users:me';

/** A signed credential the wallet holds; `description` stands in for private claims. */
const signed = (
    uri: string,
    {
        achievementType = 'Course',
        subject = ME,
    }: { achievementType?: string; subject?: string } = {}
) => ({
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: `urn:uuid:${uri}`,
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: subject,
        achievement: {
            achievementType,
            name: `Credential ${uri}`,
            description: `private-claim-${uri}`,
        },
    },
    proof: { type: 'Ed25519Signature2020', jws: `proof-${uri}` },
});

const CREDENTIALS: Record<string, ReturnType<typeof signed> | Record<string, unknown>> = {
    'lc:new': signed('lc:new'),
    'lc:added': signed('lc:added'),
    'lc:social': signed('lc:social', { achievementType: 'Badge' }),
    'lc:theirs': signed('lc:theirs', { subject: 'did:key:zSomeoneElse' }),
    'lc:unsigned': { id: 'urn:uuid:lc:unsigned', type: ['VerifiableCredential'] },
};

const setup = () => {
    const hcp = {
        credentials: {
            lookup: {
                mutate: vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
                    items: sourceKeys.map(sourceKey =>
                        sourceKey === 'urn:uuid:lc:added'
                            ? { sourceKey, state: 'added', entryId: 'urn:uuid:e1' }
                            : { sourceKey, state: 'new' }
                    ),
                })),
            },
            add: { mutate: vi.fn().mockResolvedValue({ status: 'added', entryId: 'urn:uuid:e2' }) },
            dismiss: { mutate: vi.fn().mockResolvedValue({ status: 'dismissed' }) },
            status: {
                mutate: vi.fn().mockResolvedValue({ withdrawn: [], suspended: ['urn:uuid:e1'] }),
            },
            forget: { mutate: vi.fn().mockResolvedValue({ withdrawn: [] }) },
        },
    };
    const records: Record<string, { uri: string }[]> = {
        Achievement: [{ uri: 'lc:new' }, { uri: 'lc:added' }, { uri: 'lc:unsigned' }],
        'Work History': [{ uri: 'lc:social' }, { uri: 'lc:theirs' }, { uri: 'lc:new' }],
    };
    const wallet = {
        id: { did: () => ME },
        invoke: {
            getHcpClient: vi.fn().mockResolvedValue(hcp),
            getProfile: vi.fn().mockResolvedValue({ did: PROFILE_DID }),
        },
        index: {
            LearnCloud: {
                getPage: vi.fn(async ({ category }: { category: string }) => ({
                    records: records[category] ?? [],
                })),
                get: vi.fn(),
            },
        },
        read: { get: vi.fn(async (uri: string) => CREDENTIALS[uri]) },
    };
    host.init.mockResolvedValue(wallet);
    const client = new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    return { hcp, wallet, wrapper, client };
};

setHcpHeldCredentialsEnabled(true);

afterEach(() => {
    cleanup();
    host.init.mockReset();
    host.switched = undefined;
    onlineManager.setOnline(true);
});

describe('HCP credential hooks (LC-2419)', () => {
    it('builds suggestions on the device and sends the brain only source keys', async () => {
        const { hcp, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialSuggestions(), { wrapper });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));

        // Signed, mine, mapped: new, added and the badge. Not unsigned, not someone else's.
        expect(hcp.credentials.lookup.mutate).toHaveBeenCalledTimes(1);
        expect(hcp.credentials.lookup.mutate).toHaveBeenCalledWith({
            sourceKeys: ['urn:uuid:lc:new', 'urn:uuid:lc:added', 'urn:uuid:lc:social'],
        });
        const sent = JSON.stringify(hcp.credentials.lookup.mutate.mock.calls);
        expect(sent).not.toContain('proof');
        expect(sent).not.toContain('private-claim');

        expect(result.current.data?.suggestions).toEqual([
            {
                uri: 'lc:new',
                sourceKey: 'urn:uuid:lc:new',
                name: 'Credential lc:new',
                issuer: 'Example School',
                category: 'education_learner_profile',
                statement: expect.stringContaining('Earned "Credential lc:new" (Course)'),
                sensitive: false,
            },
        ]);
        expect(result.current.data?.addedFrom.get('urn:uuid:e1')).toEqual({
            entryId: 'urn:uuid:e1',
            uri: 'lc:added',
            sourceKey: 'urn:uuid:lc:added',
            name: 'Credential lc:added',
        });
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
    });

    it("accepts credentials naming the profile's did:web", async () => {
        const { hcp, wallet, wrapper } = setup();
        wallet.read.get.mockImplementation(async (uri: string) =>
            uri === 'lc:theirs' ? signed('lc:theirs', { subject: PROFILE_DID }) : CREDENTIALS[uri]
        );
        const { result } = renderHook(() => useHcpCredentialSuggestions(), { wrapper });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(hcp.credentials.lookup.mutate.mock.calls[0]?.[0].sourceKeys).toContain(
            'urn:uuid:lc:theirs'
        );
    });

    it('reports suspended entries from status', async () => {
        const { wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialStatus(), { wrapper });
        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect([...(result.current.data?.suspended ?? [])]).toEqual(['urn:uuid:e1']);
    });

    it('resolves a suggestion from the wallet on Add and sends just that credential', async () => {
        const { hcp, wallet, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        await act(() => result.current.mutateAsync({ kind: 'add', uri: 'lc:new' }));
        expect(wallet.read.get).toHaveBeenCalledWith('lc:new');
        expect(hcp.credentials.add.mutate).toHaveBeenCalledWith({
            uri: 'lc:new',
            credential: signed('lc:new'),
        });

        await expect(
            result.current.mutateAsync({ kind: 'add', uri: 'lc:unsigned' })
        ).rejects.toThrow();
        expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1);
    });

    it('adds with health confirmation only when asked, and dismisses', async () => {
        const { hcp, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        const credential = signed('lc:new');
        await act(() => result.current.mutateAsync({ kind: 'add', uri: 'lc:new' }));
        await act(() =>
            result.current.mutateAsync({ kind: 'add', uri: 'lc:new', confirmSensitive: true })
        );
        await act(() =>
            result.current.mutateAsync({ kind: 'dismiss', sourceKey: 'k', uri: 'lc:new' })
        );
        expect(hcp.credentials.add.mutate).toHaveBeenNthCalledWith(1, {
            uri: 'lc:new',
            credential,
        });
        expect(hcp.credentials.add.mutate).toHaveBeenNthCalledWith(2, {
            uri: 'lc:new',
            credential,
            confirmSensitive: true,
        });
        expect(hcp.credentials.dismiss.mutate).toHaveBeenCalledWith({
            sourceKey: 'k',
            uri: 'lc:new',
        });
    });

    it('checks one credential on the device, sending only its source key', async () => {
        const { hcp, wrapper } = setup();
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        const check = async (uri: string, credential: Record<string, unknown>) => {
            holdCredentialForMyInfo(ME, uri, credential);
            try {
                return (
                    (await result.current.mutateAsync({ kind: 'check', uri })) as {
                        result: unknown;
                    }
                ).result;
            } finally {
                releaseCredentialForMyInfo(ME, uri);
            }
        };

        await expect(check('lc:new', signed('lc:new'))).resolves.toEqual({
            kind: 'new',
            sensitive: false,
            sourceKey: 'urn:uuid:lc:new',
        });
        await expect(check('lc:added', signed('lc:added'))).resolves.toMatchObject({
            kind: 'added',
        });
        await expect(
            check('lc:acc', signed('lc:acc', { achievementType: 'ext:ExamAdjustments' }))
        ).resolves.toMatchObject({ kind: 'new', sensitive: true });
        await expect(
            check('lc:other', signed('lc:other', { subject: 'did:key:zOther' }))
        ).resolves.toEqual({ kind: 'cant-add' });
        // Not held in memory: read from the wallet; an unsigned one can't be added.
        await expect(
            result.current.mutateAsync({ kind: 'check', uri: 'lc:new' })
        ).resolves.toMatchObject({ result: { kind: 'new' } });
        await expect(
            result.current.mutateAsync({ kind: 'check', uri: 'lc:unsigned' })
        ).resolves.toMatchObject({ result: { kind: 'cant-add' } });
        const sent = JSON.stringify(hcp.credentials.lookup.mutate.mock.calls);
        expect(sent).not.toContain('proof');
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
    });
});

describe('a pending Add is bound to the profile that confirmed it (LC-2419)', () => {
    const A = 'did:web:network.example:users:a';
    const B = 'did:web:network.example:users:b';
    const holdFor = (profile: string) =>
        holdCredentialForMyInfo(profile, 'lc:new', signed('lc:new'));

    it('sends exactly one credential for a normal Add on the confirming profile', async () => {
        const { hcp, wrapper } = setup();
        host.switched = A;
        holdFor(A);
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        await act(() => result.current.mutateAsync({ kind: 'add', uri: 'lc:new' }));
        expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1);
        expect(hcp.credentials.add.mutate).toHaveBeenCalledWith({
            uri: 'lc:new',
            credential: signed('lc:new'),
        });
        expect(heldCredentialCountForMyInfo()).toBe(0);
    });

    it('sends nothing, and keeps no reference, when an Add paused across a profile switch resumes', async () => {
        const { hcp, wallet, wrapper, client } = setup();
        host.switched = A;
        holdFor(A);
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });

        // A confirms offline: the mutation pauses.
        onlineManager.setOnline(false);
        const outcome = result.current.mutateAsync({ kind: 'add', uri: 'lc:new' }).then(
            () => 'sent' as const,
            () => 'aborted' as const
        );
        await waitFor(() =>
            expect(
                client
                    .getMutationCache()
                    .getAll()
                    .some(m => m.state.isPaused)
            ).toBe(true)
        );
        expect(heldCredentialCountForMyInfo()).toBe(1);

        // The person switches to B; the wallet is now B's. Back online, the mutation resumes.
        host.switched = B;
        onlineManager.setOnline(true);
        await act(async () => {
            await client.resumePausedMutations();
        });

        expect(await outcome).toBe('aborted');
        expect(hcp.credentials.add.mutate).not.toHaveBeenCalled();
        expect(wallet.read.get).not.toHaveBeenCalledWith('lc:new');
        expect(heldCredentialCountForMyInfo()).toBe(0);
    });

    it("never reads another profile's held copy", async () => {
        const { hcp, wrapper } = setup();
        host.switched = B;
        holdFor(A);
        const { result } = renderHook(() => useHcpCredentialChange(), { wrapper });
        // B's Add finds nothing held for B and reads B's wallet, not A's decrypted copy.
        await act(() => result.current.mutateAsync({ kind: 'add', uri: 'lc:new' }));
        expect(hcp.credentials.add.mutate).toHaveBeenCalledTimes(1);
        const sent = hcp.credentials.add.mutate.mock.calls[0]![0] as { credential: unknown };
        expect(sent.credential).toEqual(signed('lc:new'));
        expect(heldCredentialCountForMyInfo()).toBe(1);
        releaseCredentialsForMyInfo(A);
        expect(heldCredentialCountForMyInfo()).toBe(0);
    });
});

describe('forgetHcpCredentials', () => {
    it('withdraws entries for the deleted URIs, deduped', async () => {
        const { hcp, wallet } = setup();
        await forgetHcpCredentials(wallet, ['lc:a', 'lc:a', undefined, 'lc:b']);
        expect(hcp.credentials.forget.mutate).toHaveBeenCalledWith({ uris: ['lc:a', 'lc:b'] });
    });

    it('never throws: no client, or the brain fails', async () => {
        await expect(forgetHcpCredentials(undefined, ['lc:a'])).resolves.toBeUndefined();
        await expect(forgetHcpCredentials({ invoke: {} }, ['lc:a'])).resolves.toBeUndefined();
        const { hcp, wallet } = setup();
        hcp.credentials.forget.mutate.mockRejectedValue(new Error('offline'));
        await expect(forgetHcpCredentials(wallet, ['lc:a'])).resolves.toBeUndefined();
    });
});
