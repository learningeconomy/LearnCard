import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';

// LoginContent's own redirect effect, generation hook, and redirect commit are real.
// Only its environment is stubbed: auth state, stores, and the dashboard prime, which
// each test settles by hand to control the order of `ready`, identity, and prime.
const auth = vi.hoisted(() => ({
    user: { uid: 'user-a' } as { uid: string } | null,
    status: { tag: 'ready', profile: { tag: 'present' } } as {
        tag: string;
        profile?: { tag: string };
    },
}));

const primes = vi.hoisted(() => {
    const pending: Array<{ path: string; resolve: () => void }> = [];
    return {
        pending,
        prime: (path: string) =>
            new Promise<void>(resolve => {
                pending.push({ path, resolve });
            }),
    };
});

const stable = vi.hoisted(() => ({
    query: new URLSearchParams(''),
    pin: async () => ({ token: undefined, tokenExpire: undefined }),
    noop: () => undefined,
    adapter: { providerType: 'firebase', capabilities: { emailOtp: true } },
    coordinator: { state: { status: 'ready' }, beginIdentityRecovery: () => undefined },
}));

const pinCalls = vi.hoisted(() => ({ count: 0 }));

// Saved post-login redirect (e.g. a claim link). Null means the default /dashboard landing.
const saved = vi.hoisted(() => ({ lcnRedirect: null as string | null }));

vi.mock('learn-card-base', () => ({
    LoginTypesEnum: { email: 'email', phone: 'phone' },
    SocialLoginTypes: { apple: 'apple', google: 'google', classlink: 'classlink' },
    ModalTypes: { FullScreen: 'FullScreen' },
    ToastTypeEnum: { Error: 'error' },
    usePathQuery: () => stable.query,
    redirectStore: {
        get: {
            authRedirect: () => null,
            lcnRedirect: () => saved.lcnRedirect,
            isOnboardingOpen: () => false,
        },
        set: {
            authRedirect: () => undefined,
            lcnRedirect: (value: string | null) => {
                saved.lcnRedirect = value;
            },
            isOnboardingOpen: () => undefined,
        },
        use: { installIntent: () => null },
    },
    chapiStore: { set: { isChapiInteraction: () => undefined } },
    confirmationStore: {
        use: { showConfirmation: () => false },
        set: { showConfirmation: () => undefined },
    },
    authStore: { set: { pinToken: () => undefined, pinTokenExpire: () => undefined } },
    useCurrentUser: () => auth.user,
    useIsLoggedIn: () => auth.user !== null,
    useAuthStatus: () => auth.status,
    useGeneratePinUpdateToken: () => ({
        mutateAsync: () => {
            pinCalls.count += 1;
            return stable.pin();
        },
    }),
    useWallet: () => ({ initWallet: async () => undefined }),
    useModal: () => ({ newModal: stable.noop, closeModal: stable.noop }),
    useDeviceTypeByWidth: () => ({ isDesktop: true, isMobile: false }),
    useFeatureConfig: () => ({}),
    useToast: () => ({ presentToast: stable.noop }),
    useSignInAdapter: () => stable.adapter,
    getAuthConfig: () => ({}),
    getSSSConfig: () => ({}),
    resumeAuthRedirect: (navigate: (to: string) => void, to: string) => navigate(to),
    getLogger: () => ({ error: () => undefined, warn: () => undefined, info: () => undefined }),
    DeleteUserSuccessConfirmation: () => null,
    QrLoginRequester: () => null,
}));
vi.mock('learn-card-base/config/authConfig', () => ({ getConfigCapabilities: () => ({}) }));
vi.mock('learn-card-base/react-query/mutations/firebase', () => ({
    useClassLinkAuthorizeUrl: () => ({ mutateAsync: async () => '' }),
}));
vi.mock('learn-card-base/ui/layout', () => ({ AppGrid: () => null, AppRow: () => null }));
vi.mock('learn-card-base/ui/chrome', () => ({ AppContent: () => null, AppPage: () => null }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }));
vi.mock('@analytics', () => ({
    useAnalytics: () => ({ track: stable.noop }),
    AnalyticsEvents: {},
    LAST_LOGIN_METHOD_KEY: 'last-login-method',
    getOrCreateSignupFlow: () => ({ flowId: 'flow', isNew: false }),
}));
vi.mock('../../providers/AuthCoordinatorProvider', () => ({
    useAppAuth: () => stable.coordinator,
}));
vi.mock('../../hooks/useFirebase', () => ({ useFirebase: () => ({}) }));
vi.mock('../../hooks/useLogout', () => ({
    default: () => ({ handleLogout: stable.noop }),
}));
vi.mock('../../auth/classlink/startClassLinkLogin', () => ({ runClassLinkLogin: vi.fn() }));
vi.mock('../../auth/signInPersistence', () => ({
    changeSignInPersistence: vi.fn(),
    useSignInPersistence: () => ({ isPublicMode: false, isUpdating: false, error: null }),
}));
vi.mock('../../auth/keycloakReauth', () => ({ readKeycloakReauth: () => null }));
vi.mock('../../config/brandingAssets', () => ({ useTenantBrandingAssets: () => ({}) }));
vi.mock('../../theme/hooks/useTheme', () => ({
    useTheme: () => ({ theme: { colors: { defaults: { loaders: [] } } } }),
}));
vi.mock('./personalEmailSignIn', () => ({
    consumePersonalEmailSignIn: () => false,
    shouldShowPersonalEmailHint: () => false,
    subscribePersonalEmailSignIn: () => () => undefined,
}));
vi.mock('../dashboard/hooks/primeDashboardPage', () => ({
    primeDashboardIfDestination: primes.prime,
}));
vi.mock('./SignInPersistenceError', () => ({ SignInPersistenceError: () => null }));
vi.mock('./forms/EmailForm', () => ({ default: () => null }));
vi.mock('./forms/PhoneForm', () => ({ default: () => null }));
vi.mock('./LoginFooter', () => ({ default: () => null }));
vi.mock('./SocialLogins/SocialLoginsButtons', () => ({ default: () => null }));
vi.mock('./LoginWelcomePanel', () => ({ default: () => null }));
vi.mock('./DesktopLoginBackground', () => ({ default: () => null }));
vi.mock('../../components/sidemenu/LanguagePicker', () => ({ LanguagePickerCompact: () => null }));
vi.mock('../../components/onboarding/v2/OnboardingFlow', () => ({ default: () => null }));
vi.mock(
    '../../components/onboarding/onboardingNetworkForm/components/EUParentalConsentModalContent',
    () => ({ default: () => null })
);
vi.mock('../../components/generic/GenericErrorBoundary', () => ({
    default: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock(
    '../../components/boost-endorsements/EndorsementRequestModal/EndorsementSuccessfullRequestModal',
    () => ({ default: () => null })
);
vi.mock('../../stores/endorsementsRequestStore', () => ({
    default: { use: {}, get: {}, set: {} },
}));

import { LoginContent } from './LoginPage';

const flush = () => act(async () => undefined);

/** Settle the oldest still-pending dashboard prime, then let its continuation run. */
const settleNextPrime = async () => {
    const next = primes.pending.shift();
    if (!next) throw new Error('no pending dashboard prime');
    await act(async () => next.resolve());
};

const renderLogin = () => {
    const history = createTestHistory({ initialEntries: ['/login'] });
    const view = render(
        <TestRouter history={history}>
            <LoginContent />
        </TestRouter>
    );
    const rerender = () =>
        view.rerender(
            <TestRouter history={history}>
                <LoginContent />
            </TestRouter>
        );
    return { history, rerender };
};

const signedIn = (uid: string) => {
    auth.user = { uid };
    auth.status = { tag: 'ready', profile: { tag: 'present' } };
};

beforeEach(() => {
    primes.pending.length = 0;
    pinCalls.count = 0;
    saved.lcnRedirect = null;
    signedIn('user-a');
});

afterEach(cleanup);

describe('LoginContent post-sign-in redirect across a deferred dashboard prime', () => {
    it('redirects once the prime settles', async () => {
        const { history } = renderLogin();
        await flush();
        expect(history.location.pathname).toBe('/login');

        await settleNextPrime();
        expect(history.location.pathname).toBe('/dashboard');
        expect(pinCalls.count).toBe(1);
    });

    it('still redirects when a new identity is ready before the stale prime settles', async () => {
        const { history, rerender } = renderLogin();
        await flush();

        // A different user is already `ready` while user-a's prime is in flight.
        signedIn('user-b');
        rerender();
        await flush();

        // Settle every prime the component started, oldest (stale) first.
        while (primes.pending.length > 0) await settleNextPrime();

        expect(history.location.pathname).toBe('/dashboard');
        expect(pinCalls.count).toBe(1);
    });

    it('keeps one redirect when a stale prime settles after a newer attempt started', async () => {
        const { history, rerender } = renderLogin();
        await flush();

        // Sign-out, then user-b ready: the newer attempt starts while user-a's prime pends.
        auth.user = null;
        auth.status = { tag: 'unauthenticated' };
        rerender();
        await flush();
        signedIn('user-b');
        rerender();
        await flush();
        const startedBeforeStaleSettles = primes.pending.length;

        // The stale attempt settles first and must not re-arm the redirect.
        await settleNextPrime();
        auth.status = { tag: 'ready', profile: { tag: 'present' } };
        rerender();
        await flush();
        expect(primes.pending.length).toBe(startedBeforeStaleSettles - 1);

        while (primes.pending.length > 0) await settleNextPrime();

        expect(history.location.pathname).toBe('/dashboard');
        expect(history.entries.filter(entry => entry.endsWith(' /dashboard'))).toHaveLength(1);
        expect(pinCalls.count).toBe(1);
    });

    it.each(['recovering', 'resolving'])(
        'does not redirect while the same user is %s mid-prime, then redirects once when ready again',
        async tag => {
            saved.lcnRedirect = '/claim/abc';
            const { history, rerender } = renderLogin();
            await flush();
            expect(primes.pending.length).toBe(1);

            // Same signed-in user; the recovery overlay owns navigation now.
            auth.status = { tag };
            rerender();
            await flush();

            // The stale attempt's prime settles during recovery.
            await settleNextPrime();
            expect(history.location.pathname).toBe('/login');
            expect(saved.lcnRedirect).toBe('/claim/abc');
            expect(pinCalls.count).toBe(0);

            // Ready again: the redirect retries for the saved destination.
            signedIn('user-a');
            rerender();
            await flush();
            while (primes.pending.length > 0) await settleNextPrime();

            expect(history.location.pathname).toBe('/claim/abc');
            expect(saved.lcnRedirect).toBeNull();
            expect(history.entries.filter(entry => entry.endsWith(' /claim/abc'))).toHaveLength(1);
            expect(pinCalls.count).toBe(1);
        }
    );
});
