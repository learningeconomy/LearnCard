import { describe, expect, it } from 'vitest';

import {
    resolvePostOnboardingRedirect,
    resolveRecognitionConsentAfterOnboarding,
} from './postOnboardingRedirect';

describe('resolvePostOnboardingRedirect', () => {
    it('resumes a preserved in-app claim redirect after onboarding', () => {
        const claimPath = '/request?vc_request_url=https%3A%2F%2Fexample.com%2Fexchange';

        expect(resolvePostOnboardingRedirect(claimPath)).toBe(claimPath);
    });

    it('returns null when nothing is pending', () => {
        expect(resolvePostOnboardingRedirect(null)).toBeNull();
        expect(resolvePostOnboardingRedirect(undefined)).toBeNull();
        expect(resolvePostOnboardingRedirect('')).toBeNull();
        expect(resolvePostOnboardingRedirect('   ')).toBeNull();
    });

    it('rejects external, protocol-relative, and non-path values', () => {
        expect(resolvePostOnboardingRedirect('https://evil.example.com')).toBeNull();
        expect(resolvePostOnboardingRedirect('//evil.example.com')).toBeNull();
        expect(resolvePostOnboardingRedirect('javascript:alert(1)')).toBeNull();
        expect(resolvePostOnboardingRedirect('dashboard')).toBeNull();
        expect(resolvePostOnboardingRedirect('/\\evil.example.com')).toBeNull();
    });

    it('trims surrounding whitespace from a valid path', () => {
        expect(resolvePostOnboardingRedirect('  /request?vc_request_url=x  ')).toBe(
            '/request?vc_request_url=x'
        );
    });
});

describe('resolveRecognitionConsentAfterOnboarding', () => {
    const ticket = 'q'.repeat(43);
    const consent = `/recognition/connect?request=${ticket}`;
    const loginSearch = (destination: string) =>
        '?' + new URLSearchParams({ redirectTo: destination });

    it('returns the exact consent request from the login URL', () => {
        expect(resolveRecognitionConsentAfterOnboarding('/login', loginSearch(consent))).toBe(
            consent
        );
    });

    it.each([
        '',
        '/dashboard',
        'https://learncard.example' + consent,
        '//learncard.example' + consent,
        '/recognition/claim/29cb50f1-7b3f-4bfd-9089-9934909ea024',
        '/recognition/connect?request=short',
        '/recognition/connect?request=' + ticket + 'a',
        consent + '&request=' + ticket,
        consent + '#fragment',
    ])('ignores an unsupported login destination', destination => {
        expect(
            resolveRecognitionConsentAfterOnboarding('/login', loginSearch(destination))
        ).toBeNull();
    });

    it('ignores ambiguous destinations and requests on other pages', () => {
        const search = loginSearch(consent);
        expect(resolveRecognitionConsentAfterOnboarding('/wallet', search)).toBeNull();
        expect(
            resolveRecognitionConsentAfterOnboarding(
                '/login',
                search + '&redirectTo=' + encodeURIComponent(consent)
            )
        ).toBeNull();
    });
});
