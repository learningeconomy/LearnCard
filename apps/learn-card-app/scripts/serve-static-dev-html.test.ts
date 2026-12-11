import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';

import type { Connect } from 'vite';

import {
    STATIC_DEV_HTML_PAGES,
    staticDevHtmlFile,
    staticDevHtmlMiddleware,
    ensureReactRouterHmrPreamble,
    REACT_ROUTER_HMR_PREAMBLE_IMPORT,
} from './serve-static-dev-html';

describe('staticDevHtmlFile', () => {
    it('resolves only the allowlisted harness pages under the app root', () => {
        const root = mkdtempSync(join(tmpdir(), 'lc-static-html-'));
        mkdirSync(join(root, 'tests/keyboard-focus'), { recursive: true });
        mkdirSync(join(root, 'tests/fixtures/journeys-map'), { recursive: true });
        for (const name of STATIC_DEV_HTML_PAGES)
            writeFileSync(join(root, name), '<!doctype html>');
        writeFileSync(join(root, 'secret.html'), '<!doctype html>');
        writeFileSync(join(root, 'tests/keyboard-focus/README.md'), '# private');
        expect(staticDevHtmlFile(root, '/recovery-prompt-harness.html')).toBe(
            join(root, 'recovery-prompt-harness.html')
        );
        expect(staticDevHtmlFile(root, '/keep-account-harness.html')).toBe(
            join(root, 'keep-account-harness.html')
        );
        expect(staticDevHtmlFile(root, '/tests/keyboard-focus/form.html')).toBe(
            join(root, 'tests/keyboard-focus/form.html')
        );
        expect(staticDevHtmlFile(root, '/tests/keyboard-focus/resume.html')).toBe(
            join(root, 'tests/keyboard-focus/resume.html')
        );
        expect(staticDevHtmlFile(root, '/tests/fixtures/classlink-switch-harness.html')).toBe(
            join(root, 'tests/fixtures/classlink-switch-harness.html')
        );
        expect(staticDevHtmlFile(root, '/tests/fixtures/journeys-map/index.html')).toBe(
            join(root, 'tests/fixtures/journeys-map/index.html')
        );
        expect(staticDevHtmlFile(root, '/tests/keyboard-focus/README.md')).toBeUndefined();
        expect(staticDevHtmlFile(root, '/tests/keyboard-focus/../../secret.html')).toBeUndefined();
        expect(staticDevHtmlFile(root, '/secret.html')).toBeUndefined();
        expect(
            staticDevHtmlFile(root, '/recovery-prompt-harness.html/../secret.html')
        ).toBeUndefined();
        expect(staticDevHtmlFile(root, '/%2e%2e/secret.html')).toBeUndefined();
        expect(staticDevHtmlFile(root, '/')).toBeUndefined();
    });
});

describe('ensureReactRouterHmrPreamble', () => {
    it('injects the React Router HMR runtime after <head> when missing', () => {
        const html = ensureReactRouterHmrPreamble(
            '<!doctype html><html><head><title>Dashboard recovery prompt harness</title></head><body></body></html>'
        );
        expect(html).toContain(`import "${REACT_ROUTER_HMR_PREAMBLE_IMPORT}"`);
        expect(html.indexOf(REACT_ROUTER_HMR_PREAMBLE_IMPORT)).toBeGreaterThan(
            html.indexOf('<head>')
        );
        expect(html.indexOf(REACT_ROUTER_HMR_PREAMBLE_IMPORT)).toBeLessThan(
            html.indexOf('</head>')
        );
    });

    it('does not duplicate the preamble when transform or a prior pass already added it', () => {
        const once = ensureReactRouterHmrPreamble('<head></head>');
        expect(ensureReactRouterHmrPreamble(once)).toBe(once);
    });
});

describe('staticDevHtmlMiddleware', () => {
    const run = async (url: string, root = mkdtempSync(join(tmpdir(), 'lc-static-html-'))) => {
        const transformed: string[] = [];
        const headers: Record<string, string> = {};
        let body: unknown;
        const response = {
            setHeader: (name: string, value: string) => {
                headers[name] = value;
            },
            end: (chunk?: unknown) => {
                body = chunk;
            },
        };
        const nextCalls: unknown[][] = [];
        const middleware = staticDevHtmlMiddleware(root, {
            transformIndexHtml: async (_url: string, html: string) => {
                transformed.push(html);
                return html;
            },
        });
        await middleware(
            { method: 'GET', url, originalUrl: url } as Connect.IncomingMessage,
            response as never,
            ((...args: unknown[]) => {
                nextCalls.push(args);
            }) as Connect.NextFunction
        );
        return { headers, body, nextCalls, transformed };
    };

    it('passes a bad percent-encoded path to next(error) instead of rejecting', async () => {
        const { nextCalls, body } = await run('/%E0%A4%A');
        expect(nextCalls).toHaveLength(1);
        expect(nextCalls[0]?.[0]).toBeInstanceOf(URIError);
        expect(body).toBeUndefined();
    });

    it('serves an allowlisted page and passes other paths through', async () => {
        const root = mkdtempSync(join(tmpdir(), 'lc-static-html-'));
        writeFileSync(join(root, 'recovery-prompt-harness.html'), '<head></head>');
        writeFileSync(join(root, 'keep-account-harness.html'), '<head></head>');
        const served = await run('/recovery-prompt-harness.html', root);
        expect(served.nextCalls).toHaveLength(0);
        expect(String(served.body)).toContain(REACT_ROUTER_HMR_PREAMBLE_IMPORT);
        const keepAccount = await run('/keep-account-harness.html?step=email', root);
        expect(keepAccount.nextCalls).toHaveLength(0);
        expect(String(keepAccount.body)).toContain(REACT_ROUTER_HMR_PREAMBLE_IMPORT);
        const other = await run('/wallet', root);
        expect(other.nextCalls).toEqual([[]]);
    });

    it('adds the preamble before Vite transforms the page, so Vite resolves its import', async () => {
        const root = mkdtempSync(join(tmpdir(), 'lc-static-html-'));
        writeFileSync(join(root, 'recovery-prompt-harness.html'), '<head></head>');
        const { transformed } = await run('/recovery-prompt-harness.html', root);
        expect(transformed).toHaveLength(1);
        expect(transformed[0]).toContain(REACT_ROUTER_HMR_PREAMBLE_IMPORT);
    });

    it("leaves Vite's inline-script proxy requests to Vite", async () => {
        const root = mkdtempSync(join(tmpdir(), 'lc-static-html-'));
        writeFileSync(join(root, 'recovery-prompt-harness.html'), '<head></head>');
        const proxy = await run('/recovery-prompt-harness.html?html-proxy&index=0.js', root);
        expect(proxy.nextCalls).toEqual([[]]);
        expect(proxy.body).toBeUndefined();
    });
});
