import { afterEach, describe, expect, it } from 'vitest';

import { loginRedirectFor } from './_private';

const redirectTarget = (url: string) => new URLSearchParams(url.split('?')[1]).get('redirectTo');

describe('loginRedirectFor', () => {
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('keeps mixed-case in-app message links, their ID, and their query string', () => {
        window.history.replaceState(null, '', '/M/Abc%2FDef?from=email');
        expect(redirectTarget(loginRedirectFor('/M/Abc%2FDef', '?from=email'))).toBe(
            '/M/Abc%2FDef?from=email'
        );
    });

    it('keeps mixed-case resumable paths and their query string', () => {
        expect(redirectTarget(loginRedirectFor('/Notifications', '?tab=all'))).toBe(
            '/Notifications?tab=all'
        );
        expect(redirectTarget(loginRedirectFor('/Account/Secure/'))).toBe('/Account/Secure/');
        expect(redirectTarget(loginRedirectFor('/HCP/Connect', '?client=x'))).toBe(
            '/HCP/Connect?client=x'
        );
    });

    it('keeps the selected grants in a recognition review link', () => {
        const batch = `/recognition/review/${'a'.repeat(64)}`;
        expect(redirectTarget(loginRedirectFor(batch, '', '#selected=one,two'))).toBe(
            `${batch}#selected=one,two`
        );
    });

    it('keeps the fragment of a recognition claim link and the query of a recognition connect link', () => {
        expect(redirectTarget(loginRedirectFor('/recognition/claim/d1', '', '#k=v'))).toBe(
            '/recognition/claim/d1#k=v'
        );
        expect(redirectTarget(loginRedirectFor('/recognition/connect', '?client=x'))).toBe(
            '/recognition/connect?client=x'
        );
    });

    it('keeps the recognition approval settings page as the sign-in return target', () => {
        expect(redirectTarget(loginRedirectFor('/recognition/approval-settings'))).toBe(
            '/recognition/approval-settings'
        );
    });

    it('sends other private paths to plain /login', () => {
        expect(loginRedirectFor('/Wallet', '?x=1')).toBe('/login');
        expect(loginRedirectFor('/m/a/b')).toBe('/login');
    });
});
