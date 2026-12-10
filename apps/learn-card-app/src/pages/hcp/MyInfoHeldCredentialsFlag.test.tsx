// @vitest-environment happy-dom
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({
    init: vi.fn(),
    flags: {} as Record<string, unknown>,
    dev: false,
    entries: [] as unknown[],
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => host.flags }));
vi.mock('../../config/environment', () => ({
    environment: {
        get DEV() {
            return host.dev;
        },
    },
}));
vi.mock('learn-card-base/hooks/useWallet', () => ({
    useWallet: () => ({ initWallet: host.init }),
}));
vi.mock('learn-card-base/stores/walletStore', () => ({
    switchedProfileStore: {
        use: { switchedDid: () => undefined },
        get: { switchedDid: () => undefined },
    },
    walletStore: {
        use: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
        get: { wallet: () => ({ id: { did: () => 'did:key:zMe' } }) },
    },
}));
vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpChange: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
    useHcpEntries: () => ({
        isPending: false,
        isError: false,
        isSuccess: true,
        data: { subject: { id: 'did:key:zMe' }, entries: host.entries, truncated: false },
        refetch: vi.fn(),
    }),
}));

import type { HcpEntry } from 'learn-card-base/hcp/useHcp';
import { setHcpHeldCredentialsEnabled } from 'learn-card-base/hcp/hcpHeldCredentialsGate';
import MyInfoSection from './MyInfoSection';

const ME = 'did:key:zMe';

const course = {
    '@context': ['https://www.w3.org/ns/credentials/v2'],
    id: 'urn:uuid:python',
    type: ['VerifiableCredential', 'OpenBadgeCredential'],
    issuer: { id: 'did:web:school.example', name: 'Example School' },
    validFrom: '2025-03-01T00:00:00Z',
    credentialSubject: {
        id: ME,
        achievement: { achievementType: 'Course', name: 'Intro to Python' },
    },
    proof: { type: 'Ed25519Signature2020', jws: 'proof-value-python' },
};

const hcp = {
    credentials: {
        lookup: {
            mutate: vi.fn(async ({ sourceKeys }: { sourceKeys: string[] }) => ({
                items: sourceKeys.map(sourceKey => ({ sourceKey, state: 'new' })),
            })),
        },
        status: { mutate: vi.fn(async () => ({ withdrawn: [], suspended: [] })) },
    },
};

const wallet = {
    id: { did: () => ME },
    index: {
        LearnCloud: {
            getPage: vi.fn(async ({ category }: { category: string }) => ({
                records: category === 'Achievement' ? [{ uri: 'lc:python' }] : [],
            })),
        },
    },
    read: { get: vi.fn(async () => course) },
    invoke: {
        getHcpClient: vi.fn(async () => hcp),
        getProfile: async () => ({ did: 'did:web:network.example:users:me' }),
    },
};

/** An entry the person added from a credential. */
const fromCredentialEntry = {
    id: 'e1',
    content: {
        profile: 'https://hcp.example/spec/profiles/general-context/2.0',
        value: 'Earned "Intro to Python"',
    },
    classification: { categories: ['education_learner_profile'] },
    record: { version: 1, status: 'active', provenance: { source: 'learncard-credential' } },
} as unknown as HcpEntry;

/** Opens My info over a cache that already holds suggestions (a restored saved cache). */
const openMyInfo = () => {
    host.init.mockResolvedValue(wallet);
    host.entries = [fromCredentialEntry];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(
        ['hcp', '', 'credential-suggestions'],
        {
            suggestions: [
                {
                    uri: 'lc:cached',
                    sourceKey: 'urn:uuid:cached',
                    name: 'Cached course',
                    issuer: 'Example School',
                    category: 'education_learner_profile',
                    statement: 'Earned "Cached course"',
                    sensitive: false,
                },
            ],
            added: [
                { entryId: 'e1', uri: 'lc:python', sourceKey: 'urn:uuid:python', name: 'Intro' },
            ],
        },
        // Saved long ago, so it is stale and would be fetched again if allowed.
        { updatedAt: 0 }
    );
    return render(
        <QueryClientProvider client={client}>
            <MyInfoSection />
        </QueryClientProvider>
    );
};

const nothingAsked = () => {
    expect(hcp.credentials.lookup.mutate).not.toHaveBeenCalled();
    expect(hcp.credentials.status.mutate).not.toHaveBeenCalled();
    expect(wallet.index.LearnCloud.getPage).not.toHaveBeenCalled();
};

afterEach(() => {
    cleanup();
    host.flags = {};
    host.dev = false;
    setHcpHeldCredentialsEnabled(false);
    vi.clearAllMocks();
});

describe('My info with enableHcpHeldCredentials off (LC-2419)', () => {
    it.each([
        ['missing', { enableHcp: true }],
        ['undefined', { enableHcp: true, enableHcpHeldCredentials: undefined }],
        ['false', { enableHcp: true, enableHcpHeldCredentials: false }],
        ['on without enableHcp', { enableHcpHeldCredentials: true }],
    ])(
        'shows no suggestions or credential labels and makes no lookups when %s',
        async (_, flags) => {
            host.flags = flags;
            openMyInfo();
            // The entry itself still shows; only the credential features go away.
            expect(await screen.findByText('Earned "Intro to Python"')).toBeTruthy();
            // Let any query that was going to start do so.
            await new Promise(resolve => setTimeout(resolve, 50));

            expect(screen.queryByText(/your credentials? could go in My info/)).toBeNull();
            expect(screen.queryByRole('button', { name: 'Review' })).toBeNull();
            expect(screen.queryByText(/From your credential/)).toBeNull();
            nothingAsked();
        }
    );

    it('shows the suggestions banner and the credential label, and looks them up, when on', async () => {
        host.flags = { enableHcp: true, enableHcpHeldCredentials: true };
        openMyInfo();
        expect(await screen.findByText(/your credentials? could go in My info/)).toBeTruthy();
        expect(screen.getByText(/From your credential/)).toBeTruthy();
        await waitFor(() => expect(hcp.credentials.lookup.mutate).toHaveBeenCalled());
        expect(hcp.credentials.status.mutate).toHaveBeenCalled();
    });

    it('is on in a dev build with enableHcp unset, like enableHcp itself', async () => {
        host.dev = true;
        openMyInfo();
        expect(await screen.findByText(/your credentials? could go in My info/)).toBeTruthy();
    });
});
