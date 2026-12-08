import { matchPath } from 'react-router';

/** Mount point of DeveloperPortalRoutes in AppRoutes.tsx (`/app-store/developer/*`). */
export const DEVELOPER_PORTAL_BASE = '/app-store/developer';

/** Child path of the publish-from-manifest route inside DeveloperPortalRoutes. */
export const DEVELOPER_SUBMIT_PATH = 'submit';

/**
 * True for exactly the URLs the submit route renders: the router matches route paths
 * case-insensitively and ignores a trailing slash, so `/app-store/developer/Submit/` counts.
 */
export const isPublishLinkPath = (pathname: string): boolean =>
    matchPath(
        {
            path: `${DEVELOPER_PORTAL_BASE}/${DEVELOPER_SUBMIT_PATH}`,
            caseSensitive: false,
            end: true,
        },
        pathname
    ) !== null;
