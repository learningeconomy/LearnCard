import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import ConnectPage from './ConnectPage';

const mocks = vi.hoisted(() => ({
    authSettled: false,
    isLoggedIn: false,
    initWallet: vi.fn(),
    walletGetProfile: vi.fn(),
    anonymousGetProfile: vi.fn(),
    profileId: 'ai-passport',
    uid: 'parent-uid',
    switchedDid: undefined as string | undefined,
}));

vi.mock('react-router', () => ({
    useParams: () => ({ profileId: mocks.profileId }),
    useNavigate: () => vi.fn(),
}));
vi.mock('learn-card-base', () => ({
    getLogger: () => ({ info: vi.fn() }),
    useWallet: () => ({ initWallet: mocks.initWallet }),
    usePathQuery: () => new URLSearchParams(),
    useIsLoggedIn: () => mocks.isLoggedIn,
    switchedProfileStore: { use: { switchedDid: () => mocks.switchedDid } },
}));
vi.mock('learn-card-base/stores/currentUserStore', () => ({
    default: { use: { currentUser: () => (mocks.uid ? { uid: mocks.uid } : null) } },
}));
vi.mock('learn-card-base/helpers/anonymousNetworkClient', () => ({
    getAnonymousNetworkClient: () => ({
        profile: { getOtherProfile: { query: mocks.anonymousGetProfile } },
    }),
}));
vi.mock('../../providers/useAuthSettled', () => ({ useAuthSettled: () => mocks.authSettled }));
vi.mock('../../components/main-header/MainHeader', () => ({ default: () => null }));
vi.mock('learn-card-base/ui/chrome', () => ({
    AppPage: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
    AppContent: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('learn-card-base/ui/feedback/AppSpinner', () => ({ AppSpinner: () => null }));
vi.mock('../addressBook/addContactView/AddContactView', () => ({
    AddContactViewMode: { requestConnection: 'requestConnection' },
    default: function AddContactView({
        user,
        actionsPending,
    }: {
        user: { displayName: string };
        actionsPending: boolean;
    }) {
        // Local state like the real view's connectionRequested flag.
        const [requested, setRequested] = React.useState(false);
        return (
            <div>
                <p>{user.displayName}</p>
                <p>{actionsPending ? 'actions pending' : 'actions ready'}</p>
                <button onClick={() => setRequested(true)}>
                    {requested ? 'Pending request' : 'Request connection'}
                </button>
            </div>
        );
    },
}));

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const renderPage = (client = newClient()) => {
    const view = render(
        <QueryClientProvider client={client}>
            <ConnectPage />
        </QueryClientProvider>
    );
    return {
        ...view,
        rerenderPage: () =>
            view.rerender(
                <QueryClientProvider client={client}>
                    <ConnectPage />
                </QueryClientProvider>
            ),
    };
};

describe('ConnectPage before sign-in settles', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authSettled = false;
        mocks.isLoggedIn = false;
        mocks.profileId = 'ai-passport';
        mocks.uid = 'parent-uid';
        mocks.switchedDid = undefined;
        mocks.anonymousGetProfile.mockResolvedValue({
            profileId: 'ai-passport',
            displayName: 'AI Passport',
        });
        mocks.walletGetProfile.mockResolvedValue({
            profileId: 'ai-passport',
            displayName: 'AI Passport (signed in)',
        });
        mocks.initWallet.mockResolvedValue({ invoke: { getProfile: mocks.walletGetProfile } });
    });

    it('shows the public profile without a wallet and holds the actions', async () => {
        renderPage();

        expect(await screen.findByText('AI Passport')).toBeTruthy();
        expect(screen.getByText('actions pending')).toBeTruthy();
        expect(mocks.initWallet).not.toHaveBeenCalled();
    });

    it('re-reads the profile through the wallet once a signed-in user is known', async () => {
        const { rerenderPage } = renderPage();
        await screen.findByText('AI Passport');

        mocks.authSettled = true;
        mocks.isLoggedIn = true;
        rerenderPage();

        expect(await screen.findByText('AI Passport (signed in)')).toBeTruthy();
        expect(screen.getByText('actions ready')).toBeTruthy();
        expect(mocks.walletGetProfile).toHaveBeenCalledWith('ai-passport');
    });

    it('never builds a wallet for a signed-out visitor', async () => {
        const { rerenderPage } = renderPage();
        await screen.findByText('AI Passport');

        mocks.authSettled = true;
        rerenderPage();

        await waitFor(() => expect(screen.getByText('actions ready')).toBeTruthy());
        expect(mocks.initWallet).not.toHaveBeenCalled();
    });

    it('keeps loading instead of showing "not found" until sign-in settles', async () => {
        mocks.anonymousGetProfile.mockResolvedValue({});
        renderPage();

        await waitFor(() => expect(mocks.anonymousGetProfile).toHaveBeenCalled());
        expect(screen.queryByText('Unable to find user')).toBeNull();
    });
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => {
        resolve = r;
    });
    return { promise, resolve };
};

describe('ConnectPage for a signed-in viewer', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.authSettled = true;
        mocks.isLoggedIn = true;
        mocks.profileId = 'ai-passport';
        mocks.uid = 'parent-uid';
        mocks.switchedDid = undefined;
        mocks.anonymousGetProfile.mockResolvedValue({
            profileId: 'ai-passport',
            displayName: 'AI Passport',
        });
        mocks.initWallet.mockResolvedValue({ invoke: { getProfile: mocks.walletGetProfile } });
    });

    it("drops the parent's copy after switching to a managed profile", async () => {
        mocks.walletGetProfile.mockResolvedValueOnce({
            profileId: 'ai-passport',
            displayName: 'Private contact (parent view)',
        });
        const { rerenderPage } = renderPage();
        expect(await screen.findByText('Private contact (parent view)')).toBeTruthy();

        const childRead = deferred<object>();
        mocks.walletGetProfile.mockReturnValueOnce(childRead.promise);
        mocks.switchedDid = 'did:web:network:users:child';
        rerenderPage();

        // The parent-filtered profile must not stay on screen for the child.
        await waitFor(() => expect(screen.queryByText('Private contact (parent view)')).toBeNull());
        expect(mocks.walletGetProfile).toHaveBeenCalledTimes(2);

        childRead.resolve({});
        expect(await screen.findByText('Unable to find user')).toBeTruthy();
    });

    it('does not offer the previous person while the next profile loads', async () => {
        mocks.walletGetProfile.mockResolvedValueOnce({
            profileId: 'ai-passport',
            displayName: 'Ada',
        });
        const { rerenderPage } = renderPage();
        expect(await screen.findByText('Ada')).toBeTruthy();
        expect(screen.getByText('actions ready')).toBeTruthy();

        const nextRead = deferred<object>();
        mocks.walletGetProfile.mockReturnValueOnce(nextRead.promise);
        mocks.profileId = 'grace';
        rerenderPage();

        await waitFor(() => expect(mocks.walletGetProfile).toHaveBeenCalledWith('grace'));
        expect(screen.queryByText('Ada')).toBeNull();
        expect(screen.queryByText('actions ready')).toBeNull();

        nextRead.resolve({ profileId: 'grace', displayName: 'Grace' });
        expect(await screen.findByText('Grace')).toBeTruthy();
        expect(screen.getByText('actions ready')).toBeTruthy();
    });

    it("doesn't carry a pending request from one contact to the next", async () => {
        const profiles: Record<string, object> = {
            ada: { profileId: 'ada', displayName: 'Ada' },
            grace: { profileId: 'grace', displayName: 'Grace' },
        };
        mocks.walletGetProfile.mockImplementation(async (id: string) => profiles[id]);
        mocks.profileId = 'ada';
        const { rerenderPage } = renderPage();
        expect(await screen.findByText('Ada')).toBeTruthy();

        mocks.profileId = 'grace';
        rerenderPage();
        expect(await screen.findByText('Grace')).toBeTruthy();
        fireEvent.click(screen.getByText('Request connection'));
        expect(screen.getByText('Pending request')).toBeTruthy();

        // Ada's profile renders again (once re-checked), in the same tree position.
        mocks.profileId = 'ada';
        rerenderPage();
        expect(await screen.findByText('Ada')).toBeTruthy();
        expect(screen.getByText('Request connection')).toBeTruthy();
        expect(screen.queryByText('Pending request')).toBeNull();
    });

    it('holds the actions on the public placeholder until the signed-in read resolves', async () => {
        mocks.authSettled = false;
        mocks.isLoggedIn = false;
        const { rerenderPage } = renderPage();
        expect(await screen.findByText('AI Passport')).toBeTruthy();

        const signedInRead = deferred<object>();
        mocks.walletGetProfile.mockReturnValueOnce(signedInRead.promise);
        mocks.authSettled = true;
        mocks.isLoggedIn = true;
        rerenderPage();

        await waitFor(() => expect(mocks.walletGetProfile).toHaveBeenCalled());
        expect(screen.getByText('AI Passport')).toBeTruthy();
        expect(screen.getByText('actions pending')).toBeTruthy();

        signedInRead.resolve({ profileId: 'ai-passport', displayName: 'AI Passport (signed in)' });
        expect(await screen.findByText('AI Passport (signed in)')).toBeTruthy();
        expect(screen.getByText('actions ready')).toBeTruthy();
    });

    it('re-checks a cached private profile before showing it or enabling its actions', async () => {
        const client = newClient();
        mocks.walletGetProfile.mockResolvedValueOnce({
            profileId: 'ai-passport',
            displayName: 'Private contact',
        });
        const firstVisit = renderPage(client);
        expect(await screen.findByText('Private contact')).toBeTruthy();
        firstVisit.unmount();

        // The contact blocked this viewer since: the next visit's read comes back empty.
        const recheck = deferred<object>();
        mocks.walletGetProfile.mockReturnValueOnce(recheck.promise);
        renderPage(client);

        await waitFor(() => expect(mocks.walletGetProfile).toHaveBeenCalledTimes(2));
        expect(screen.queryByText('Private contact')).toBeNull();
        expect(screen.queryByText('Request connection')).toBeNull();

        recheck.resolve({});
        expect(await screen.findByText('Unable to find user')).toBeTruthy();
        expect(screen.queryByText('Private contact')).toBeNull();
    });

    it('keeps a cached private profile hidden while offline', async () => {
        const client = newClient();
        mocks.walletGetProfile.mockResolvedValue({
            profileId: 'ai-passport',
            displayName: 'Private contact',
        });
        const firstVisit = renderPage(client);
        expect(await screen.findByText('Private contact')).toBeTruthy();
        firstVisit.unmount();

        onlineManager.setOnline(false);
        try {
            renderPage(client);
            await new Promise(resolve => setTimeout(resolve, 20));
            expect(screen.queryByText('Private contact')).toBeNull();
            expect(screen.queryByText('Request connection')).toBeNull();
        } finally {
            onlineManager.setOnline(true);
        }

        expect(await screen.findByText('Private contact')).toBeTruthy();
        expect(screen.getByText('actions ready')).toBeTruthy();
        expect(mocks.walletGetProfile).toHaveBeenCalledTimes(2);
    });
});
