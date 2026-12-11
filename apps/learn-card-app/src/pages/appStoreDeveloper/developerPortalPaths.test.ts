import { describe, expect, it } from 'vitest';
import { matchRoutes } from 'react-router';

import { DEVELOPER_SUBMIT_PATH, isPublishLinkPath } from './developerPortalPaths';

// Same shape as routing/routeTable.ts (`/app-store/developer/*`) + DeveloperPortalRoutes (`submit`).
const routes = [
    {
        path: '/app-store/developer/*',
        children: [
            { path: DEVELOPER_SUBMIT_PATH, id: 'submit' },
            { path: '*', id: 'other' },
        ],
    },
];
const submitRouteMatches = (pathname: string): boolean =>
    matchRoutes(routes, pathname)?.some(match => match.route.id === 'submit') ?? false;

describe('isPublishLinkPath', () => {
    it.each([
        '/app-store/developer/submit',
        '/app-store/developer/submit/',
        '/app-store/developer/Submit',
        '/App-Store/Developer/SUBMIT',
        // The router decodes the pathname first, so encoded unreserved characters still match.
        '/app-store/developer/%73ubmit',
        '/app%2Dstore/developer/sub%6Dit/',
    ])('accepts %s, like the submit route', pathname => {
        expect(submitRouteMatches(pathname)).toBe(true);
        expect(isPublishLinkPath(pathname)).toBe(true);
    });

    it.each([
        '/app-store/developer',
        '/app-store/developer/submitx',
        '/app-store/developer/submit/extra',
        '/app-store/developer/apps/submit',
        '/app-store/developer%2Fsubmit',
        '/app-store/developer/%E0%A4%A',
    ])('rejects %s, like the submit route', pathname => {
        expect(submitRouteMatches(pathname)).toBe(false);
        expect(isPublishLinkPath(pathname)).toBe(false);
    });
});
