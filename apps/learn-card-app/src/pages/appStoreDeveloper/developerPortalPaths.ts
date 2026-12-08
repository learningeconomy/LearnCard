import { matchPath } from 'react-router';

/** Mount point of DeveloperPortalRoutes in routing/routeTable.ts (`/app-store/developer/*`). */
export const DEVELOPER_PORTAL_BASE = '/app-store/developer';

/** Child path of the publish-from-manifest route inside DeveloperPortalRoutes. */
export const DEVELOPER_SUBMIT_PATH = 'submit';

/** Decodes each segment the way the router does before matching; `%2F` stays encoded. */
const decodePath = (pathname: string): string => {
    try {
        return pathname
            .split('/')
            .map(segment => decodeURIComponent(segment).replace(/\//g, '%2F'))
            .join('/');
    } catch {
        return pathname;
    }
};

/**
 * True for exactly the URLs the submit route renders: the router decodes the pathname, matches
 * route paths case-insensitively and ignores a trailing slash, so `/app-store/developer/%53ubmit/`
 * counts.
 */
export const isPublishLinkPath = (pathname: string): boolean =>
    matchPath(
        {
            path: `${DEVELOPER_PORTAL_BASE}/${DEVELOPER_SUBMIT_PATH}`,
            caseSensitive: false,
            end: true,
        },
        decodePath(pathname)
    ) !== null;
