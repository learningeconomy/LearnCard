import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectPage from './ConnectPage';

// The real MainHeader, ProfileAlertsIsland, and NotificationButton render here: a cold
// /connect/:profileId load with a persisted login must not start wallet init from the header.
const mocks = vi.hoisted(() => ({
    authSettled: false,
    initWallet: vi.fn(),
    anonymousGetProfile: vi.fn(),
}));

vi.mock('learn-card-base', async importOriginal => ({
    ...(await importOriginal<typeof import('learn-card-base')>()),
    useWallet: () => ({ initWallet: mocks.initWallet }),
    useIsLoggedIn: () => true,
}));
vi.mock('learn-card-base/helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({
        profile: { getOtherProfile: { query: mocks.anonymousGetProfile } },
    }),
}));
// Tenant branding only; not part of the account controls under test.
vi.mock('../../components/headerBranding/HeaderBranding', () => ({ default: () => null }));
// The contact card has its own tests (ConnectPage.test.tsx); this file is about the header.
vi.mock('../addressBook/addContactView/AddContactView', () => ({
    AddContactViewMode: { requestConnection: 'requestConnection' },
    default: ({ user }: { user: { displayName: string } }) => <p>{user.displayName}</p>,
}));
// Modal openers need the modal provider; NotificationButton and its query stay real.
vi.mock('../../components/learncard/useOpenMyLearnCard', () => ({ default: () => vi.fn() }));
vi.mock('../../components/notifications/useOpenNotifications', () => ({ default: () => vi.fn() }));
vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => mocks.authSettled }));

const renderPage = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const tree = () => (
        <QueryClientProvider client={client}>
            <MemoryRouter initialEntries={['/connect/ada']}>
                <Routes>
                    <Route path="/connect/:profileId" element={<ConnectPage />} />
                </Routes>
            </MemoryRouter>
        </QueryClientProvider>
    );
    const view = render(tree());
    return { rerenderPage: () => view.rerender(tree()) };
};

describe('ConnectPage header during session restore', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authSettled = false;
        mocks.anonymousGetProfile.mockResolvedValue({ profileId: 'ada', displayName: 'Ada' });
        mocks.initWallet.mockReturnValue(new Promise(() => {}));
    });

    it('shows the public profile and holds the account controls until auth settles', async () => {
        const { rerenderPage } = renderPage();

        expect(await screen.findByText('Ada')).toBeTruthy();
        expect(screen.queryByLabelText('Open profile')).toBeNull();
        expect(mocks.initWallet).not.toHaveBeenCalled();

        mocks.authSettled = true;
        rerenderPage();

        expect(await screen.findByLabelText('Open profile')).toBeTruthy();
        await waitFor(() => expect(mocks.initWallet).toHaveBeenCalled());
    });
});
