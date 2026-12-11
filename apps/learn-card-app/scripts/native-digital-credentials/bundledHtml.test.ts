import { describe, expect, it } from 'bun:test';

import { isBundledHtml, moduleEntries } from './bundledHtml';

// Shape of <Scripts /> in a `react-router build` SPA page.
const FRAMEWORK_BUILD = `<html><head><link rel="modulepreload" href="/assets/manifest-1.js"/></head><body>
<script>window.__reactRouterContext = {};</script>
<script type="module" async="">import "/assets/manifest-1.js";
import * as route0 from "/assets/root-2.js";
import * as route1 from "/assets/catchAll-3.js";
window.__reactRouterRouteModules = {"root":route0,"routes/catchAll":route1};
import("/assets/entry.client-4.js");</script></body></html>`;

// Shape of <Scripts /> from the Vite dev server.
const FRAMEWORK_DEV = `<script type="module" src="/@vite/client"></script>
<script type="module" async="">import "/@id/__x00__virtual:react-router/inject-hmr-runtime";
import * as route0 from "/src/root.tsx";
import("/src/entry.client.tsx");</script>`;

describe('bundled index.html check', () => {
    it('reads the inline module imports React Router emits', () => {
        expect(moduleEntries(FRAMEWORK_BUILD)).toEqual([
            '/assets/manifest-1.js',
            '/assets/root-2.js',
            '/assets/catchAll-3.js',
            '/assets/entry.client-4.js',
        ]);
        expect(isBundledHtml(FRAMEWORK_BUILD)).toBe(true);
    });

    it('still accepts a plain Vite asset script tag', () => {
        expect(
            isBundledHtml('<script type="module" crossorigin src="/assets/index-1.js"></script>')
        ).toBe(true);
    });

    it('rejects dev-server pages and pages with no module entry', () => {
        expect(isBundledHtml(FRAMEWORK_DEV)).toBe(false);
        expect(isBundledHtml('<script type="module" src="/src/index.tsx"></script>')).toBe(false);
        expect(
            isBundledHtml('<html><body>Start the local LearnCard development server.</body></html>')
        ).toBe(false);
    });
});
