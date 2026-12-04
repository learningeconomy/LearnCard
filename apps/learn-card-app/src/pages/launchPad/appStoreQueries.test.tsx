import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';

import { installCountQuery, installedAppsQuery, publicListingQuery } from './appStoreQueries';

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
    client.setQueryData(['appStore', 'installed', 50, undefined], installed, {
        updatedAt: Date.now() - 60_000,
    });

    renderInstalled(client, getInstalledApps);

    await waitFor(() => expect(getInstalledApps).toHaveBeenCalledTimes(1));
});
