import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useNavigate, useNavigationType } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';

// AppRoutes.tsx is the only thing under test: its top-level <Routes location={...}> decides
// what navigation type the matched page sees. Every page and heavy dependency is a stub.
const session = vi.hoisted(() => ({ loggedIn: true }));

vi.mock('learn-card-base', () => ({
    useIsLoggedIn: () => session.loggedIn,
    lazyWithRetry: (load: () => Promise<{ default: React.ComponentType }>) =>
        Object.assign(React.lazy(load), { preload: async () => undefined }),
    ChunkBoundary: ({ children }: React.PropsWithChildren) => <>{children}</>,
    DIDAuthModal: () => null,
    VCClaimModalController: () => null,
    InAppMessageDeepLinkRoute: () => null,
    getInAppMessageEntryPath: (path: string) => path,
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('@sentry/react', () => ({
    withSentryReactRouterV6Routing: <T,>(component: T) => component,
}));
vi.mock('./config/environment', () => ({ environment: { DEV: false } }));
vi.mock('./pages/pathways/hooks/usePathwaysEnabled', () => ({ usePathwaysEnabled: () => false }));
vi.mock('./pages/dashboard/hooks/useDashboardAsHome', () => ({ useDashboardAsHome: () => false }));
vi.mock('./pages/dashboard/DashboardPageRoute', () => ({
    DashboardPageRoute: () => null,
    preloadDashboardPage: async () => undefined,
}));
vi.mock('./pages/recognition/RecognitionBatchReviewPage', () => ({
    default: () => <p>Recognition review</p>,
}));
vi.mock('./pages/recognition/RecognitionScheduleApprovalSettings', () => ({
    RecognitionScheduleApprovalSettingsPage: () => <p>Scheduled approval settings</p>,
}));
vi.mock('./pages/login/LoginPage', () => ({ default: () => null }));
vi.mock('./pages/unsubscribe/UnsubscribePage', () => ({ default: () => null }));
vi.mock('./pages/loadingPage/LoadingPage', () => ({ LoadingPage2: () => null }));
vi.mock('./components/generic/GenericErrorBoundary', () => ({
    default: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock('./components/generic/DelayedFallback', () => ({ default: () => null }));
vi.mock('./components/generic/RouteTransitionLoader', () => ({ default: () => null }));
vi.mock('./helpers/dashboardPathMarks', () => ({
    FallbackMarker: ({ children }: React.PropsWithChildren) => <>{children}</>,
    markDashboardPath: () => undefined,
    useDashboardPathMark: () => undefined,
}));

vi.mock('./pages/notificationsPage/NotificationsPage', () => {
    const NotificationsStub: React.FC = () => {
        const navigate = useNavigate();
        return (
            <button type="button" onClick={() => navigate('/consent-flow/review?uri=contract-uri')}>
                Review update
            </button>
        );
    };
    return { default: NotificationsStub };
});
// Same Close decision as ContractUpdateReviewRoute (covered by its own test): a POP entry
// is treated as direct entry and falls back to /wallet, anything else goes back.
vi.mock('./pages/consentFlow/ContractUpdateReviewRoute', () => {
    const ContractUpdateReviewStub: React.FC = () => {
        const navigate = useNavigate();
        const navigationType = useNavigationType();
        return (
            <div>
                <p data-testid="review-navigation-type">{navigationType}</p>
                <button
                    type="button"
                    onClick={() =>
                        navigationType === 'POP'
                            ? navigate('/wallet', { replace: true })
                            : navigate(-1)
                    }
                >
                    Close
                </button>
            </div>
        );
    };
    return { default: ContractUpdateReviewStub };
});

import { Routes } from './AppRoutes';

afterEach(() => {
    cleanup();
    session.loggedIn = true;
});

describe('Routes navigation type', () => {
    it('returns from a contract update opened in Notifications back to Notifications', async () => {
        const history = createTestHistory({ initialEntries: ['/notifications'] });
        render(
            <TestRouter history={history}>
                <Routes />
            </TestRouter>
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Review update' }));
        expect(await screen.findByTestId('review-navigation-type')).toHaveProperty(
            'textContent',
            'PUSH'
        );
        expect(history.location.pathname).toBe('/consent-flow/review');

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        });
        expect(history.location.pathname).toBe('/notifications');
        expect(await screen.findByRole('button', { name: 'Review update' })).toBeTruthy();
    });

    it('still treats a direct entry to the review as POP', async () => {
        const history = createTestHistory({
            initialEntries: ['/consent-flow/review?uri=contract-uri'],
        });
        render(
            <TestRouter history={history}>
                <Routes />
            </TestRouter>
        );

        expect(await screen.findByTestId('review-navigation-type')).toHaveProperty(
            'textContent',
            'POP'
        );
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        });
        expect(history.location.pathname).toBe('/wallet');
    });

    it.each([
        `/recognition/review/${'a'.repeat(64)}#selected=one,two`,
        '/recognition/approval-settings',
    ])('keeps the Recognition return target through sign-in for %s', async path => {
        session.loggedIn = false;
        const history = createTestHistory({ initialEntries: [path] });
        render(
            <TestRouter history={history}>
                <Routes />
            </TestRouter>
        );

        await vi.waitFor(() => expect(history.location.pathname).toBe('/login'));
        expect(history.location.search).toBe(`?redirectTo=${encodeURIComponent(path)}`);
    });

    it.each([
        [
            '/app-store/developer/guides/referrals?unused=true#referral-promotion=private',
            '/app-store/developer/guides/referrals',
        ],
        ['/app-store/developer/build?guide=referrals', null],
    ])(
        'keeps only the canonical referral guide as a sign-in return target for %s',
        async (path, returnTo) => {
            session.loggedIn = false;
            const history = createTestHistory({ initialEntries: [path] });
            render(
                <TestRouter history={history}>
                    <Routes />
                </TestRouter>
            );

            await vi.waitFor(() => expect(history.location.pathname).toBe('/login'));
            expect(new URLSearchParams(history.location.search).get('redirectTo')).toBe(returnTo);
            expect(history.location.hash).toBe('');
        }
    );

    it.each([
        [`/recognition/review/${'a'.repeat(64)}`, 'Recognition review'],
        ['/recognition/approval-settings', 'Scheduled approval settings'],
    ])('opens %s when signed in', async (path, title) => {
        const history = createTestHistory({ initialEntries: [path] });
        render(
            <TestRouter history={history}>
                <Routes />
            </TestRouter>
        );

        expect(await screen.findByText(title)).toBeTruthy();
    });
});
