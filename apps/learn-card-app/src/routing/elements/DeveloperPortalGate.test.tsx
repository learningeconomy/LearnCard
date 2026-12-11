import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestHistory, TestRouter } from 'learn-card-base/test-utils/testRouter';

const session = vi.hoisted(() => ({ loggedIn: false }));

vi.mock('learn-card-base/stores/currentUserStore', () => ({
    useIsLoggedIn: () => session.loggedIn,
}));
vi.mock('learn-card-base/helpers/lazyWithRetry', () => ({
    lazyWithRetry: (load: () => Promise<{ default: React.ComponentType }>) =>
        Object.assign(React.lazy(load), { preload: async () => undefined }),
}));
vi.mock('../../pages/appStoreDeveloper/DeveloperPortalRoutes', () => ({ default: () => null }));
vi.mock('../../pages/appStoreDeveloper/submit/PublishSignInGate', () => ({ default: () => null }));

import { DeveloperPortalGate } from './DeveloperPortalGate';

describe('DeveloperPortalGate sign-in redirect', () => {
    afterEach(cleanup);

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
                    <Routes>
                        <Route path="/app-store/developer/*" element={<DeveloperPortalGate />} />
                    </Routes>
                </TestRouter>
            );

            await vi.waitFor(() => expect(history.location.pathname).toBe('/login'));
            expect(new URLSearchParams(history.location.search).get('redirectTo')).toBe(returnTo);
            expect(history.location.hash).toBe('');
        }
    );
});
