import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveRecognitionConsentAfterOnboarding } from '../../../components/onboarding/v2/postOnboardingRedirect';
import EmailForm from './EmailForm';

vi.mock('learn-card-base', () => ({
    EMAIL_REGEX: /^[^@]+@[^@]+$/,
    EmailFormStepsEnum: { email: 'email', verification: 'verification' },
    getLogger: () => ({}),
    redirectStore: { get: { email: () => null }, set: { email: vi.fn() } },
    useSQLiteStorage: () => ({}),
    useSignInAdapter: () => ({ capabilities: {} }),
}));
vi.mock('learn-card-base/hooks/useWallet', () => ({ default: () => ({}) }));
vi.mock('learn-card-base/react-query/mutations/firebase', () => ({
    useSendLoginVerificationCode: () => ({}),
    useVerifyLoginVerificationCode: () => ({}),
}));
vi.mock('../../../theme/hooks/useTheme', () => ({
    useTheme: () => ({ theme: { colors: { defaults: {} } } }),
}));
vi.mock('../../../hooks/useFirebase', () => ({ useFirebase: () => ({}) }));
vi.mock('../../../auth/exchangeEmailCode', () => ({ exchangeEmailCode: vi.fn() }));
vi.mock('../../../i18n', async importOriginal => ({
    ...(await importOriginal<typeof import('../../../i18n')>()),
    useLocale: () => 'en',
}));
vi.mock('../../../components/auth/KeycloakSignInOverlay', () => ({
    KeycloakSignInOverlay: () => null,
}));
vi.mock('launchdarkly-react-client-sdk', () => ({ useFlags: () => ({}) }));
vi.mock('@analytics', () => ({ useAnalytics: () => ({}) }));
vi.mock('../appStoreButtons/AppStoreDownloadButtons', () => ({ default: () => null }));

const LoginLocation = () => {
    const { pathname, search } = useLocation();
    return (
        <div>
            <output aria-label="Login location">{pathname + search}</output>
            <output aria-label="Pending Recognition consent">
                {resolveRecognitionConsentAfterOnboarding(pathname, search)}
            </output>
        </div>
    );
};

const consent = `/recognition/connect?request=${'q'.repeat(43)}`;

describe('email verification restart', () => {
    afterEach(cleanup);

    it.each([
        { destination: consent, expected: consent },
        { destination: '/recognition/connect?request=invalid', expected: '' },
    ])('preserves only a valid Recognition consent request', async ({ destination, expected }) => {
        const search = new URLSearchParams({ verifyCode: 'true', redirectTo: destination });
        render(
            <MemoryRouter initialEntries={[`/login?${search}`]}>
                <EmailForm showSocialLogins setShowSocialLogins={vi.fn()} />
                <LoginLocation />
            </MemoryRouter>
        );

        fireEvent.click(await screen.findByRole('button', { name: 'Start over' }));
        expect(screen.getByRole('textbox', { name: /email/i })).toBeVisible();
        expect(screen.getByLabelText('Pending Recognition consent').textContent).toBe(expected);
        expect(screen.getByLabelText('Login location').textContent).toBe(
            expected ? `/login?redirectTo=${encodeURIComponent(expected)}` : '/login'
        );
    });
});
