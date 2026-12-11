import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, normalize, relative, sep } from 'node:path';
import type { Connect, Plugin, ViteDevServer } from 'vite';

/**
 * Playwright mock specs and the keyboard focus check load these as plain Vite pages. React Router's dev middleware owns
 * every HTML request and would otherwise send the app shell (`src/root.tsx`) instead.
 */
export const STATIC_DEV_HTML_PAGES = [
    'keep-account-harness.html',
    'recovery-prompt-harness.html',
    'school-connect-harness.html',
    'transcript-arrival-harness.html',
    'transcript-flow-harness.html',
    'tests/fixtures/classlink-switch-harness.html',
    'tests/fixtures/journeys-map/index.html',
    // tests/keyboard-focus/check.mjs
    'tests/keyboard-focus/form.html',
    'tests/keyboard-focus/resume.html',
] as const;

/** Resolves a request path to an allowlisted file under `root`, or `undefined`. */
export const staticDevHtmlFile = (root: string, pathname: string): string | undefined => {
    const decoded = decodeURIComponent(pathname);
    if (!decoded.startsWith('/') || decoded.includes('\\') || decoded.includes('\0'))
        return undefined;
    const relativePath = decoded.slice(1);
    if (!(STATIC_DEV_HTML_PAGES as readonly string[]).includes(relativePath)) return undefined;
    const file = normalize(join(root, relativePath));
    const fromRoot = relative(root, file);
    if (!fromRoot || fromRoot.startsWith('..') || fromRoot.split(sep).includes('..'))
        return undefined;
    return existsSync(file) ? file : undefined;
};

/**
 * React Router wraps non-node_modules modules with a refresh runtime that throws unless
 * `window.__vite_plugin_react_preamble_installed__` is set. `transformIndexHtml` only
 * injects `/@vite/client` on these standalone pages, not `inject-hmr-runtime`.
 */
export const REACT_ROUTER_HMR_PREAMBLE_IMPORT = 'virtual:react-router/inject-hmr-runtime';
const PREAMBLE_SCRIPT = `<script type="module">import "${REACT_ROUTER_HMR_PREAMBLE_IMPORT}";</script>`;

export const ensureReactRouterHmrPreamble = (html: string): string => {
    if (
        html.includes(REACT_ROUTER_HMR_PREAMBLE_IMPORT) ||
        html.includes('__vite_plugin_react_preamble_installed__')
    ) {
        return html;
    }
    const withHead = html.match(/<head[^>]*>/i);
    if (withHead?.index === undefined) return `${PREAMBLE_SCRIPT}\n${html}`;
    const insertAt = withHead.index + withHead[0].length;
    return `${html.slice(0, insertAt)}\n    ${PREAMBLE_SCRIPT}${html.slice(insertAt)}`;
};

type StaticDevHtmlServer = Pick<ViteDevServer, 'transformIndexHtml'>;

/**
 * Connect middleware for the allowlisted pages. URL parsing and file lookup stay inside the
 * try: `decodeURIComponent` throws on bad percent-encoding (`/%E0%A4%A`), and a throw from
 * this async handler would otherwise be an unhandled rejection instead of `next(error)`.
 */
export const staticDevHtmlMiddleware =
    (root: string, server: StaticDevHtmlServer): Connect.NextHandleFunction =>
    async (request, response, next) => {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            next();
            return;
        }
        try {
            const url = new URL(request.url ?? '/', 'http://localhost');
            const { pathname } = url;
            // Vite serves the page's inline module scripts from `page.html?html-proxy&index=N.js`.
            const file = url.searchParams.has('html-proxy')
                ? undefined
                : staticDevHtmlFile(root, pathname);
            if (!file) {
                next();
                return;
            }
            // Add the preamble first so Vite's transform resolves its `virtual:` import.
            const html = await server.transformIndexHtml(
                pathname,
                ensureReactRouterHmrPreamble(await readFile(file, 'utf8')),
                request.originalUrl
            );
            response.setHeader('Content-Type', 'text/html; charset=utf-8');
            response.setHeader('Cache-Control', 'no-store');
            response.end(request.method === 'HEAD' ? undefined : html);
        } catch (error) {
            next(error);
        }
    };

/** Serves the allowlisted HTML files through Vite's HTML transform before React Router. */
export const serveStaticDevHtml = (root: string): Plugin => ({
    name: 'learncard-serve-static-dev-html',
    apply: 'serve',
    enforce: 'pre',
    configureServer(server) {
        server.middlewares.use(staticDevHtmlMiddleware(root, server));
    },
});
