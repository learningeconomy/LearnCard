import React, { act } from 'react';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { installCountQuery, installedAppsQuery, publicListingQuery } from './appStoreQueries';
import { useAppStore } from './useAppStore';

vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => true }));

const initWalletMock = vi.hoisted(() => vi.fn());
vi.mock('learn-card-base', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base')>()),
    useWallet: () => ({ initWallet: initWalletMock }),
    useIsLoggedIn: () => true,
}));

const mocks = vi.hoisted(() => ({
    getPublicListing: vi.fn(),
    getListingInstallCount: vi.fn(),
}));

vi.mock('learn-card-base/helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({
        appStore: {
            getPublicListing: { query: mocks.getPublicListing },
            getListingInstallCount: { query: mocks.getListingInstallCount },
        },
    }),
}));

beforeEach(() => {
    vi.clearAllMocks();
    mocks.getPublicListing.mockResolvedValue({ listing_id: 'library' });
    mocks.getListingInstallCount.mockResolvedValue(3);
});

it('reuses a route loader’s finished listing and install count when the page mounts', async () => {
    const client = new QueryClient();
    // What the route clientLoader does before the page chunk arrives.
    await Promise.all([
        client.ensureQueryData(publicListingQuery('library')),
        client.ensureQueryData(installCountQuery('library')),
    ]);

    const Page = () => {
        const listing = useQuery(publicListingQuery('library'));
        const count = useQuery(installCountQuery('library'));
        return (
            <p>
                {listing.isFetching || count.isFetching ? 'fetching' : 'idle'} {count.data ?? ''}
            </p>
        );
    };
    const view = render(
        <QueryClientProvider client={client}>
            <Page />
        </QueryClientProvider>
    );

    await waitFor(() => expect(view.container.textContent).toBe('idle 3'));
    expect(mocks.getPublicListing).toHaveBeenCalledTimes(1);
    expect(mocks.getListingInstallCount).toHaveBeenCalledTimes(1);
});

const installed = { records: [{ listing_id: 'library' }], hasMore: false };

const renderInstalled = (client: QueryClient, getInstalledApps: ReturnType<typeof vi.fn>) => {
    const query = installedAppsQuery(async () => ({ invoke: { getInstalledApps } }) as never, {
        limit: 50,
    });
    const Page = () => <p>{useQuery(query).isFetching ? 'fetching' : 'idle'}</p>;
    return {
        query,
        view: render(
            <QueryClientProvider client={client}>
                <Page />
            </QueryClientProvider>
        ),
    };
};

it("reuses the route loader's fresh installed apps on mount", async () => {
    const client = new QueryClient();
    const getInstalledApps = vi.fn().mockResolvedValue(installed);
    // What the /launchpad clientLoader does before the page mounts.
    await client.prefetchQuery(
        installedAppsQuery(async () => ({ invoke: { getInstalledApps } }) as never, { limit: 50 })
    );

    const { view } = renderInstalled(client, getInstalledApps);

    await waitFor(() => expect(view.container.textContent).toBe('idle'));
    expect(getInstalledApps).toHaveBeenCalledTimes(1);
});

it('revalidates installed apps restored from disk on mount', async () => {
    const client = new QueryClient();
    const getInstalledApps = vi.fn().mockResolvedValue(installed);
    // A persisted snapshot from an earlier session, restored within its staleTime.
    client.setQueryData(
        installedAppsQuery(async () => ({}) as never, { limit: 50 }).queryKey,
        installed as never,
        {
            updatedAt: Date.now() - 60_000,
        }
    );

    renderInstalled(client, getInstalledApps);

    await waitFor(() => expect(getInstalledApps).toHaveBeenCalledTimes(1));
});

// Profile scoping: the installed-apps key must follow the active account and switched profile.
let scopeStores: {
    currentUserStore: typeof import('learn-card-base/stores/currentUserStore').currentUserStore;
    switchedProfileStore: typeof import('learn-card-base/stores/walletStore').switchedProfileStore;
};

describe('installed apps are scoped to the active profile', () => {
    type Apps = { records: { listing_id: string }[]; hasMore: boolean };
    const parentApps: Apps = { records: [{ listing_id: 'parent-app' }], hasMore: false };
    const childApps: Apps = { records: [{ listing_id: 'child-app' }], hasMore: false };
    const walletFor = (getInstalledApps: ReturnType<typeof vi.fn>) =>
        (async () => ({ invoke: { getInstalledApps } })) as never;

    beforeEach(async () => {
        const { currentUserStore } = await import('learn-card-base/stores/currentUserStore');
        const { switchedProfileStore } = await import('learn-card-base/stores/walletStore');
        scopeStores = { currentUserStore, switchedProfileStore };
        currentUserStore.set.currentUser({ uid: 'parent-uid' } as never);
        switchedProfileStore.set.switchedDid(undefined);
    });

    // The My Apps grid reads installed apps through the page hook.
    const MyApps = () => {
        const { data } = useAppStore().useInstalledApps({ limit: 50 });
        return <p>{data?.records.map(r => r.listing_id).join(',') ?? 'loading'}</p>;
    };

    const renderMyApps = (client: QueryClient) =>
        render(
            <QueryClientProvider client={client}>
                <MyApps />
            </QueryClientProvider>
        );

    it('fetches the child profile’s apps after a switch inside the freshness window', async () => {
        const client = new QueryClient();
        const parentWallet = vi.fn().mockResolvedValue(parentApps);
        const childWallet = vi.fn().mockResolvedValue(childApps);
        initWalletMock.mockImplementation(walletFor(parentWallet));
        // The /launchpad loader prefetches the parent's installed apps.
        await client.prefetchQuery(installedAppsQuery(walletFor(parentWallet), { limit: 50 }));
        const parentView = renderMyApps(client);
        await waitFor(() => expect(parentView.container.textContent).toBe('parent-app'));
        parentView.unmount();

        // Switch to a managed profile and return to My Apps within the two-minute window.
        scopeStores.switchedProfileStore.set.switchedDid('did:web:child');
        initWalletMock.mockImplementation(walletFor(childWallet));
        const childView = renderMyApps(client);
        await waitFor(() => expect(childWallet).toHaveBeenCalledTimes(1));
        await waitFor(() => expect(childView.container.textContent).toBe('child-app'));
        expect(childView.container.textContent).not.toContain('parent-app');
    });

    it('refetches when the profile changes while My Apps stays mounted', async () => {
        const client = new QueryClient();
        const parentWallet = vi.fn().mockResolvedValue(parentApps);
        const childWallet = vi.fn().mockResolvedValue(childApps);
        initWalletMock.mockImplementation(walletFor(parentWallet));
        const view = renderMyApps(client);
        await waitFor(() => expect(view.container.textContent).toBe('parent-app'));

        initWalletMock.mockImplementation(walletFor(childWallet));
        act(() => scopeStores.switchedProfileStore.set.switchedDid('did:web:child'));
        await waitFor(() => expect(view.container.textContent).toBe('child-app'));
    });

    it('keeps another account’s apps apart', async () => {
        const client = new QueryClient();
        const first = vi.fn().mockResolvedValue(parentApps);
        await client.prefetchQuery(installedAppsQuery(walletFor(first), { limit: 50 }));
        const before = installedAppsQuery(walletFor(first), { limit: 50 }).queryKey;
        expect(client.getQueryData(before)).toEqual(parentApps);
        scopeStores.currentUserStore.set.currentUser({ uid: 'other-uid' } as never);
        const after = installedAppsQuery(walletFor(first), { limit: 50 }).queryKey;
        expect(client.getQueryData(after)).toBeUndefined();
    });
});
