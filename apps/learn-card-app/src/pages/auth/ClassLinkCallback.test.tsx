// @vitest-environment jsdom
import React from 'react';
import { getClassLinkDisplayName } from '../../auth/classlink/classlinkDisplayName';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    requestRedirect: null as { requestId: string; destination: string } | null,
    clearRequestRedirect: vi.fn(),
    search: '',
    currentUser: null as { id: string } | null,
    authStatus: 'ready',
    walletReady: true,
    replace: vi.fn(),
    presentToast: vi.fn(),
    exchangeCode: vi.fn(),
    exchangeLaunchCode: vi.fn(),
    connect: vi.fn(),
    signIn: vi.fn(),
    logout: vi.fn(),
    consume: vi.fn(),
    applyPrivate: vi.fn(async () => true),
    wallet: { invoke: {} },
}));

vi.mock('react-router', async () => {
    const { navigateFromHistory } = await import('learn-card-base/test-utils/navigateFromHistory');
    return { useNavigate: () => navigateFromHistory({ replace: mocks.replace }) };
});
vi.mock('@tanstack/react-query', () => ({
    useQueryClient: () => ({ invalidateQueries: vi.fn(async () => undefined) }),
}));
vi.mock('learn-card-base', () => ({
    lazyWithRetry: React.lazy,
    usePathQuery: () => new URLSearchParams(mocks.search),
    useToast: () => ({ presentToast: mocks.presentToast }),
    ToastTypeEnum: { Error: 'error', Success: 'success' },
    authUserStore: { get: { currentUser: () => mocks.currentUser } },
    SocialLoginTypes: { classlink: 'classlink' },
    redirectStore: {
        get: {
            requestRedirect: () => mocks.requestRedirect,
            lcnRedirect: () => mocks.requestRedirect?.destination ?? null,
        },
        set: { clearRequestRedirect: mocks.clearRequestRedirect },
    },
    getLogger: () => ({ error: vi.fn(), warn: vi.fn() }),
    useWallet: () => ({ initWallet: async () => mocks.wallet }),
    SCHOOL_CONNECTION_QUERY_KEY: 'schoolConnection',
}));
vi.mock('learn-card-base/react-query/mutations/firebase', () => ({
    useClassLinkExchangeCode: () => ({ mutateAsync: mocks.exchangeCode }),
    useClassLinkExchangeLaunchCode: () => ({ mutateAsync: mocks.exchangeLaunchCode }),
    useClassLinkConnect: () => ({ mutateAsync: mocks.connect }),
}));
vi.mock('../../config/brandingAssets', () => ({
    useTenantBrandingAssets: () => ({ brandMark: '/brand-mark.png' }),
}));
vi.mock('../../hooks/useFirebase', () => ({
    useFirebase: () => ({ signInWithCustomFirebaseToken: mocks.signIn }),
}));
vi.mock('../../providers/AuthCoordinatorProvider', () => ({
    useAuthCoordinator: () => ({
        logout: mocks.logout,
        state: { status: mocks.authStatus },
        walletReady: mocks.walletReady,
    }),
    useAppAuth: () => ({ state: { status: mocks.authStatus }, walletReady: mocks.walletReady }),
}));
vi.mock('../../auth/classlink/classlinkPkce', () => ({
    CLASSLINK_START_PATH: '/auth/classlink/start',
    CLASSLINK_LAUNCH_PARAM: 'launch',
    consumeClassLinkAttempt: mocks.consume,
}));
vi.mock('../../auth/classlink/classlinkProfileDefaults', () => ({
    applyClassLinkPrivateProfile: mocks.applyPrivate,
}));
vi.mock('../../auth/classlink/startClassLinkLogin', () => ({
    CLASSLINK_TIMEOUT_ERROR: 'login_timeout',
}));

import ClassLinkCallback from './ClassLinkCallback';
import { ClassLinkHandoff, ClassLinkRouteGate } from './ClassLinkHandoff';
import { useClassLinkDestinationProgress } from './useClassLinkDestinationProgress';
import type { ClassLinkPage } from '../../auth/classlink/classlinkPkce';
import { isWalletReadyForAccount } from '../../providers/authCoordinator.helpers';
import type { UnifiedAuthState } from 'learn-card-base';
import ClassLinkConnectCallback from './ClassLinkConnectCallback';
import { resetClassLinkCallbackClaims } from '../../auth/classlink/classlinkCallbackGuard';
import * as m from '../../paraglide/messages.js';

const ATTEMPT = {
    state: 'state-1',
    nonce: 'nonce-1',
    codeVerifier: 'v'.repeat(64),
    redirectUri: 'https://app.example/auth/classlink/callback',
    createdAt: Date.now(),
};

describe('ClassLinkCallback (sign-in)', () => {
    afterEach(() => {
        mocks.requestRedirect = null;
        mocks.currentUser = null;
    });
    it('returns to the activity-local Android request after successful sign-in, without persisting it in PKCE', async () => {
        mocks.requestRedirect = {
            requestId: 'selected-request',
            destination: '/native-digital-credentials',
        };
        mocks.search = '?code=code-1&state=state-1';
        mocks.consume.mockResolvedValue(ATTEMPT);
        mocks.exchangeCode.mockResolvedValue({ token: 'test-token' });
        render(<ClassLinkCallback />);
        await waitFor(() =>
            expect(mocks.replace).toHaveBeenCalledWith('/native-digital-credentials')
        );
        expect(mocks.clearRequestRedirect).toHaveBeenCalledWith('selected-request');
        expect(ATTEMPT).not.toHaveProperty('redirectTo');
    });
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.replace.mockReset();
        resetClassLinkCallbackClaims();
        mocks.authStatus = 'idle';
        mocks.walletReady = false;
        sessionStorage.clear();
        mocks.search = '?code=code-1&state=state-1';
        // Real single-use behaviour: the second consume finds nothing.
        let stored: typeof ATTEMPT | null = ATTEMPT;
        mocks.consume.mockImplementation(async () => {
            const attempt = stored;
            stored = null;
            return attempt;
        });
        mocks.exchangeCode.mockResolvedValue({
            token: 'custom-token',
            displayName: 'Example Learner',
        });
        mocks.signIn.mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('signs in once and records the ClassLink login method', async () => {
        const onSignInComplete = vi.fn();
        render(<ClassLinkCallback onSignInComplete={onSignInComplete} />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/wallet'));
        expect(onSignInComplete).toHaveBeenCalledOnce();
        expect(getClassLinkDisplayName()).toBe('Example Learner');
        expect(mocks.signIn).toHaveBeenCalledWith('custom-token', {
            loginMethod: 'classlink',
            throwOnError: true,
        });
    });

    it('waits for the previous session to sign out before signing in and leaving the callback', async () => {
        mocks.currentUser = { id: 'previous-user' };
        mocks.authStatus = 'ready';
        mocks.walletReady = true;
        const logout = Promise.withResolvers<void>();
        const signIn = Promise.withResolvers<void>();
        mocks.logout.mockReturnValueOnce(logout.promise);
        mocks.signIn.mockReturnValueOnce(signIn.promise);
        const { rerender } = render(<ClassLinkHandoff page="signIn" initializing />);
        const status = screen.getByRole('status');
        expect(status).toHaveTextContent(m['login.classlink.signingIn']());
        expect(mocks.exchangeCode).not.toHaveBeenCalled();

        rerender(<ClassLinkHandoff page="signIn" initializing={false} />);
        await waitFor(() => expect(mocks.logout).toHaveBeenCalledOnce());
        expect(mocks.signIn).not.toHaveBeenCalled();
        rerender(<ClassLinkHandoff page="signIn" initializing />);
        expect(screen.getByRole('status')).toBe(status);
        logout.resolve();
        await waitFor(() => expect(mocks.signIn).toHaveBeenCalledOnce());
        expect(mocks.replace).not.toHaveBeenCalled();
        signIn.resolve();
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/wallet'));
    });

    it('routes a successful account switch without mounting navigation until the replacement wallet is ready', async () => {
        // Integrated presentation regression: the callback uses the existing test
        // auth adapter; no Firebase network, real credentials or live ClassLink.
        mocks.currentUser = { id: 'previous-user' };
        mocks.authStatus = 'ready';
        mocks.walletReady = true;
        const logout = Promise.withResolvers<void>();
        const signIn = Promise.withResolvers<void>();
        mocks.logout.mockReturnValueOnce(logout.promise);
        mocks.signIn.mockReturnValueOnce(signIn.promise);

        const ready = (did: string): UnifiedAuthState => ({
            status: 'ready',
            did,
            privateKey: 'test-only',
            authSessionValid: true,
        });
        const previous = ready('did:example:previous-account');
        const school = ready('did:example:school-account');
        let transition: (state: UnifiedAuthState, ownerDid?: string) => void;
        const Harness = () => {
            const [page, setPage] = React.useState<ClassLinkPage | null>('signIn');
            const [session, setSession] = React.useState({
                state: previous,
                ownerDid: 'did:example:previous-account' as string | undefined,
            });
            transition = (state, ownerDid) => setSession({ state, ownerDid });
            mocks.replace.mockImplementation(() => setPage(null));
            const initializing = !isWalletReadyForAccount(session.state, session.ownerDid);
            const progress = useClassLinkDestinationProgress(
                page,
                initializing,
                session.state.status === 'idle'
            );
            return (
                <ClassLinkRouteGate
                    page={page}
                    initializing={false}
                    showDestinationProgress={progress.showDestinationProgress}
                    onSignInComplete={progress.onSignInComplete}
                >
                    <nav aria-label="Wallet navigation">{session.ownerDid}</nav>
                </ClassLinkRouteGate>
            );
        };
        render(<Harness />);
        const visibleProgress = screen.getByRole('status');
        expect(screen.queryByRole('navigation')).toBeNull();
        await waitFor(() => expect(mocks.logout).toHaveBeenCalledOnce());
        await act(async () => {
            transition({ status: 'idle' });
            logout.resolve();
        });
        await waitFor(() => expect(mocks.signIn).toHaveBeenCalledOnce());
        await act(async () => signIn.resolve());
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/wallet'));
        expect(screen.getByRole('status')).toBe(visibleProgress);
        expect(screen.queryByRole('navigation')).toBeNull();
        act(() => transition(school));
        expect(screen.getByRole('status')).toBe(visibleProgress);
        expect(screen.queryByRole('navigation')).toBeNull();
        act(() => transition(school, 'did:example:school-account'));
        expect(screen.queryByRole('status')).toBeNull();
        expect(screen.getByRole('navigation')).toHaveTextContent('did:example:school-account');
    });

    it('exchanges the code only once when the callback renders twice', async () => {
        render(
            <>
                <ClassLinkCallback />
                <ClassLinkCallback />
            </>
        );
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/wallet'));
        expect(mocks.exchangeCode).toHaveBeenCalledTimes(1);
        expect(mocks.replace).toHaveBeenCalledTimes(1);
        expect(mocks.presentToast).not.toHaveBeenCalled();
    });

    it('shows the error and returns to /login when the Firebase sign-in fails', async () => {
        mocks.signIn.mockRejectedValue(Object.assign(new Error('x'), { code: 'auth/network' }));
        const onSignInComplete = vi.fn();
        render(<ClassLinkCallback onSignInComplete={onSignInComplete} />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
        expect(getClassLinkDisplayName()).toBe('');
        expect(onSignInComplete).not.toHaveBeenCalled();
        expect(mocks.replace).not.toHaveBeenCalledWith('/wallet');
        expect(mocks.presentToast).toHaveBeenCalledWith(
            m['login.classlink.failed'](),
            expect.objectContaining({ type: 'error' })
        );
    });

    it('reports a timed-out native sheet as too slow, not cancelled', async () => {
        mocks.search = '?error=login_timeout&state=state-1';
        render(<ClassLinkCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
        expect(mocks.presentToast).toHaveBeenCalledWith(
            m['login.classlink.timedOut'](),
            expect.anything()
        );
        expect(mocks.consume).toHaveBeenCalledWith('state-1');
        expect(mocks.exchangeCode).not.toHaveBeenCalled();
    });

    it('shows a translated outage message when ClassLink is unavailable', async () => {
        mocks.exchangeCode.mockRejectedValue(
            Object.assign(new Error('School sign-in is temporarily unavailable.'), {
                data: { code: 'SERVICE_UNAVAILABLE' },
            })
        );
        render(<ClassLinkCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
        expect(mocks.presentToast).toHaveBeenCalledWith(
            m['login.classlink.unavailable'](),
            expect.objectContaining({ type: 'error' })
        );
    });

    it('shows the server conflict message for a CONFLICT', async () => {
        const message = 'You already have a LearnCard account with this email.';
        mocks.exchangeCode.mockRejectedValue(
            Object.assign(new Error(message), { data: { code: 'CONFLICT' } })
        );
        render(<ClassLinkCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
        expect(mocks.presentToast).toHaveBeenCalledWith(message, expect.anything());
    });

    it('relaunches a state-less LaunchPad code through sign-in', async () => {
        mocks.search = '?code=launch-code';
        render(<ClassLinkCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/auth/classlink/start'));
        expect(mocks.exchangeCode).not.toHaveBeenCalled();
    });

    it('redeems a forwarded LaunchPad code only after the student confirms the account', async () => {
        mocks.search = '?code=launch-code&launch=1';
        mocks.exchangeLaunchCode.mockResolvedValue({
            token: 'launch-token',
            displayName: 'Example Learner',
        });
        render(<ClassLinkCallback />);
        const confirm = await screen.findByRole('button', {
            name: m['login.classlink.launchConfirm.continue'](),
        });
        expect(
            screen.getByText(m['login.classlink.launchConfirm.title']({ name: 'Example Learner' }))
        ).toBeTruthy();
        expect(mocks.exchangeLaunchCode).toHaveBeenCalledWith({ code: 'launch-code' });
        expect(mocks.exchangeCode).not.toHaveBeenCalled();
        expect(mocks.consume).not.toHaveBeenCalled();
        expect(mocks.signIn).not.toHaveBeenCalled();

        await act(async () => confirm.click());
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/wallet'));
        expect(mocks.signIn).toHaveBeenCalledWith('launch-token', expect.anything());
    });

    it('does not sign in when the student says the LaunchPad account is not theirs', async () => {
        mocks.search = '?code=launch-code&launch=1';
        mocks.exchangeLaunchCode.mockResolvedValue({ token: 'launch-token' });
        render(<ClassLinkCallback />);
        const notMe = await screen.findByRole('button', {
            name: m['login.classlink.launchConfirm.cancel'](),
        });
        expect(screen.getByText(m['login.classlink.launchConfirm.titleNoName']())).toBeTruthy();

        await act(async () => notMe.click());
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/login'));
        expect(mocks.signIn).not.toHaveBeenCalled();
        expect(mocks.logout).not.toHaveBeenCalled();
    });

    it('reports a closed sheet as cancelled', async () => {
        mocks.search = '?error=access_denied';
        render(<ClassLinkCallback />);
        await waitFor(() =>
            expect(mocks.presentToast).toHaveBeenCalledWith(
                m['login.classlink.cancelled'](),
                expect.anything()
            )
        );
    });
});

describe('ClassLinkCallback (School Connect)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetClassLinkCallbackClaims();
        mocks.authStatus = 'ready';
        mocks.walletReady = true;
        mocks.search = '?code=code-2&state=state-1';
        let stored: (typeof ATTEMPT & { redirectTo?: string }) | null = {
            ...ATTEMPT,
            redirectTo: '/school-connect',
        };
        mocks.consume.mockImplementation(async () => {
            const attempt = stored;
            stored = null;
            return attempt;
        });
    });
    afterEach(cleanup);

    it('connects once and makes a student profile private', async () => {
        mocks.connect.mockResolvedValue({ isStudent: true, schoolName: 'Test High' });
        render(
            <>
                <ClassLinkConnectCallback />
                <ClassLinkConnectCallback />
            </>
        );
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/school-connect'));
        expect(mocks.connect).toHaveBeenCalledTimes(1);
        expect(mocks.applyPrivate).toHaveBeenCalledWith(mocks.wallet);
        expect(mocks.presentToast).toHaveBeenCalledTimes(1);
    });

    it('waits for wallet initialization before starting School Connect', async () => {
        mocks.walletReady = false;
        mocks.connect.mockResolvedValue({ isStudent: false });
        const { rerender } = render(<ClassLinkConnectCallback />);
        expect(mocks.connect).not.toHaveBeenCalled();
        expect(mocks.consume).not.toHaveBeenCalled();

        mocks.walletReady = true;
        rerender(<ClassLinkConnectCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/school-connect'));
        expect(mocks.connect).toHaveBeenCalledTimes(1);
    });

    it('shows a translated outage message when ClassLink is unavailable', async () => {
        mocks.connect.mockRejectedValue(
            Object.assign(new Error('unavailable'), { data: { code: 'SERVICE_UNAVAILABLE' } })
        );
        render(<ClassLinkConnectCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/school-connect'));
        expect(mocks.presentToast).toHaveBeenCalledWith(
            m['login.classlink.unavailable'](),
            expect.objectContaining({ type: 'error' })
        );
    });

    it('leaves a non-student profile unchanged', async () => {
        mocks.connect.mockResolvedValue({ isStudent: false });
        render(<ClassLinkConnectCallback />);
        await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith('/school-connect'));
        expect(mocks.applyPrivate).not.toHaveBeenCalled();
    });

    it('clears the pending attempt when the user never becomes ready', async () => {
        vi.useFakeTimers();
        try {
            mocks.authStatus = 'loading';
            render(<ClassLinkConnectCallback />);
            await vi.advanceTimersByTimeAsync(30_000);
            expect(mocks.consume).toHaveBeenCalledWith('state-1');
            expect(mocks.replace).toHaveBeenCalledWith('/login');
            expect(mocks.connect).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});
