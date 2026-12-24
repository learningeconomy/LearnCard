import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { useIsLoggedIn } from 'learn-card-base/stores/currentUserStore';
import { getInAppMessageEntryPath } from 'learn-card-base/in-app-messages/authRedirectHistory';

// Private paths that come back to the visitor's destination after login. React Router matches
// paths case-insensitively, so these do too.
const RESUMABLE_PATHS = new Set([
    '/notifications',
    '/account/secure',
    '/hcp',
    '/hcp/connect',
    '/privacy-and-data/my-info',
    '/connect-app',
    '/recognition/connect',
]);

/** Where a signed-out visitor to a private path goes. Most paths don't come back after login. */
export const loginRedirectFor = (pathname: string, search = '', hash = ''): string => {
    const path = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).toLowerCase();
    // Recognition review and claim links carry their state in the fragment. Approval
    // settings comes back to the same page after sign-in.
    if (
        /^\/recognition\/(?:review|claim)\/[^/]+$/.test(path) ||
        path === '/recognition/approval-settings'
    )
        return `/login?redirectTo=${encodeURIComponent(pathname + hash)}`;
    // In-app message links keep their original (case-preserved, still-encoded) message ID.
    if (/^\/m\/[^/]+$/.test(path))
        return `/login?redirectTo=${encodeURIComponent(getInAppMessageEntryPath(pathname) + search)}`;
    if (RESUMABLE_PATHS.has(path))
        return `/login?redirectTo=${encodeURIComponent(pathname + search)}`;
    return '/login';
};

/** Layout for the routes marked `private` in routing/routeTable.ts. */
export default function PrivateRoutes() {
    const isLoggedIn = useIsLoggedIn();
    const location = useLocation();
    return isLoggedIn ? (
        <Outlet />
    ) : (
        <Navigate
            replace
            to={loginRedirectFor(location.pathname, location.search, location.hash)}
        />
    );
}
