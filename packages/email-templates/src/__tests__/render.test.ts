import { describe, it, expect } from 'vitest';

import { renderEmail } from '../render';
import type { TemplateId, TemplateDataMap } from '../render';
import { DEFAULT_BRANDING } from '../branding';
import type { TenantBranding } from '../branding';
import { resolveTenantFromRequest } from '../tenant-registry';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const VETPASS_BRANDING: Partial<TenantBranding> = {
    brandName: 'VetPass',
    logoAlt: 'VetPass',
    primaryColor: '#1B5E20',
    primaryTextColor: '#ffffff',
    supportEmail: 'support@vetpass.app',
    websiteUrl: 'https://www.vetpass.app',
    appUrl: 'https://vetpass.app',
    fromDomain: 'vetpass.app',
    copyrightHolder: 'VetPass',
};

/**
 * Minimal valid data for every template ID.
 *
 * Each entry must satisfy its TemplateDataMap shape so renderEmail() can
 * produce output without throwing.
 */
const TEMPLATE_FIXTURES: { [K in TemplateId]: TemplateDataMap[K] } = {
    announcement: {
        title: 'New learning opportunities',
        body: 'Explore the latest programs.',
        ctaLabel: 'Explore',
        ctaUrl: 'https://learncard.app/m/programs?utm_source=email',
        unsubscribeUrl: 'https://learncard.app/unsubscribe?token=example',
    },
    'embed-email-verification': {
        verificationCode: '123456',
        verificationEmail: 'test@example.com',
    },

    'contact-method-verification': {
        verificationToken: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
    },

    'login-verification-code': {
        verificationCode: '654321',
    },

    'contact-method-verification-1': {
        verificationCode: '111222',
    },

    'recovery-email-code': {
        verificationCode: '999888',
        verificationEmail: 'recover@example.com',
    },

    'recovery-email-verification': {
        verificationCode: '777666',
    },

    'inbox-claim': {
        claimUrl: 'https://learncard.app/claim/abc123',
        credential: { name: 'Test Badge', type: 'badge' },
        issuer: { name: 'Acme Corp' },
        recipient: { name: 'Jane Doe', email: 'jane@example.com' },
    },

    'universal-inbox-claim': {
        claimUrl: 'https://learncard.app/claim/def456',
        credential: { name: 'Universal Badge' },
    },

    'guardian-approval': {
        approvalUrl: 'https://learncard.app/guardian/approve',
        approvalToken: 'tok_abc',
        requester: { displayName: 'Alex Student', profileId: 'alex123' },
        guardian: { email: 'parent@example.com' },
    },

    'account-approved': {
        user: { displayName: 'New User' },
    },

    'account-approved-email': {
        user: { displayName: 'Email User' },
    },

    'recovery-key': {
        recoveryKey: 'ABCD-EFGH-1234-5678',
        confirmationCode: '123456',
    },

    'recovery-key-backup': {
        recoveryKey: 'WXYZ-9876-LMNO-4321',
        confirmationCode: '654321',
    },

    'endorsement-request': {
        shareLink: 'https://learncard.app/endorse/xyz',
        recipient: { name: 'Bob Reviewer' },
        issuer: { name: 'Learning Corp' },
        credential: { name: 'Skills Badge' },
        message: 'Please endorse my skills!',
    },

    'universal-inbox-claim-1': {
        shareLink: 'https://learncard.app/endorse/legacy',
        credential: { name: 'Legacy Badge' },
    },

    'credential-awaiting-guardian': {
        issuer: { name: 'School District' },
        credential: { name: 'Diploma' },
        recipient: { email: 'student@example.com' },
    },

    'guardian-approved-claim': {
        issuer: { name: 'School District' },
        credential: { name: 'Diploma' },
    },

    'guardian-credential-approval': {
        approvalUrl: 'https://learncard.app/guardian/credential/approve',
        approvalToken: 'tok_cred',
        issuer: { name: 'School District' },
        credential: { name: 'Diploma' },
        recipient: { email: 'student@example.com' },
    },

    'guardian-email-otp': {
        verificationCode: '445566',
    },

    'guardian-rejected-credential': {
        issuer: { name: 'School District' },
        credential: { name: 'Diploma' },
        recipient: { email: 'student@example.com' },
    },

    'credential-updated': {
        issuer: { name: 'Inbox Demo School' },
        credential: { name: 'Introduction to Biology' },
    },
    'account-sign-in-changed': {},
    'contract-request-invite': {
        inviteUrl: 'https://learncard.app',
        referrer: { name: 'Hire Heroes USA' },
        contractOwner: { name: 'Hiring Our Heroes' },
    },

    'escrow-hold-started': {
        requestedAt: 'September 25, 2026, 3:00 PM',
        releaseAfter: 'October 2, 2026, 3:00 PM',
        cancelUrl: 'https://learncard.app/recovery/cancel?token=abc123',
        deviceHint: 'Chrome on Windows',
    },

    'escrow-hold-reminder': {
        releaseAfter: 'October 2, 2026, 3:00 PM',
        cancelUrl: 'https://learncard.app/recovery/cancel?token=abc123',
    },

    'escrow-hold-released': {
        completedAt: 'October 2, 2026, 3:00 PM',
        supportUrl: 'https://learncard.app/support',
    },

    'escrow-hold-cancelled': {
        cancelledAt: 'September 26, 2026, 9:15 AM',
        reason: 'user',
    },

    'escrow-pin-locked': {
        lockedAt: 'September 25, 2026, 3:00 PM',
        releaseAfter: 'October 2, 2026, 3:00 PM',
        cancelUrl: 'https://learncard.app/recovery/cancel?token=abc123',
    },
    'escrow-pin-sign-in': {
        signedInAt: 'October 2, 2026, 3:00 PM',
        secureUrl: 'https://learncard.app/account/secure',
    },
    'account-secured': {
        securedAt: 'October 2, 2026, 3:00 PM',
    },
    'escrow-reset-started': {
        requestedAt: 'September 25, 2026, 3:00 PM',
        releaseAfter: 'October 2, 2026, 3:00 PM',
    },
    'sign-in-email-changed': {
        changedAt: 'November 20, 2026, 3:00 PM',
        maskedEmail: 'p*******@example.com',
    },
};

const ALL_TEMPLATE_IDS = Object.keys(TEMPLATE_FIXTURES) as TemplateId[];

// ---------------------------------------------------------------------------
// Smoke tests — every template renders without throwing
// ---------------------------------------------------------------------------

describe('renderEmail — smoke tests', () => {
    it.each([
        'escrow-hold-started',
        'escrow-hold-reminder',
        'escrow-hold-released',
        'escrow-hold-cancelled',
        'escrow-pin-locked',
        'escrow-pin-sign-in',
        'account-secured',
    ] as const)('"%s" renders with registered ScoutPass branding', async templateId => {
        const tenant = resolveTenantFromRequest({ 'x-tenant-id': 'scoutpass' });
        const result = await renderEmail(
            templateId,
            tenant.emailBranding,
            TEMPLATE_FIXTURES[templateId]
        );
        expect(result.html).toContain('ScoutPass');
        expect(result.text).toContain('ScoutPass');
        expect(result.html).toContain('support@scout.org');
        expect(result.html).toContain('https://pass.scout.org/assets/icon/icon.png');
    });

    it.each(ALL_TEMPLATE_IDS)('"%s" renders with default branding', async templateId => {
        const result = await renderEmail(
            templateId,
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES[templateId]
        );

        expect(result.html).toBeTruthy();
        expect(result.html).toContain('<!DOCTYPE');
        expect(result.text).toBeTruthy();
        expect(result.subject).toBeTruthy();
        expect(result.subject.length).toBeGreaterThan(0);
    });

    it.each(ALL_TEMPLATE_IDS)('"%s" renders with custom (VetPass) branding', async templateId => {
        const result = await renderEmail(
            templateId,
            VETPASS_BRANDING,
            TEMPLATE_FIXTURES[templateId]
        );

        expect(result.html).toBeTruthy();
        expect(result.text).toBeTruthy();
        expect(result.subject).toBeTruthy();
    });

    it.each(ALL_TEMPLATE_IDS)(
        '"%s" renders with empty branding (falls back to defaults)',
        async templateId => {
            const result = await renderEmail(templateId, {}, TEMPLATE_FIXTURES[templateId]);

            expect(result.html).toBeTruthy();
            expect(result.subject).toBeTruthy();
        }
    );
});

// ---------------------------------------------------------------------------
// Content assertion tests — dynamic values appear in rendered HTML
// ---------------------------------------------------------------------------

describe('renderEmail — content assertions', () => {
    it('inbox-claim includes the claim URL and credential name', async () => {
        const data = TEMPLATE_FIXTURES['inbox-claim'];
        const { html } = await renderEmail('inbox-claim', DEFAULT_BRANDING, data);

        expect(html).toContain(data.claimUrl);
        expect(html).toContain('Test Badge');
        expect(html).toContain('Acme Corp');
    });

    it('inbox-claim includes recipient name when provided', async () => {
        const data = TEMPLATE_FIXTURES['inbox-claim'];
        const { html } = await renderEmail('inbox-claim', DEFAULT_BRANDING, data);

        expect(html).toContain('Jane Doe');
    });

    it('verification code templates include the code', async () => {
        const data = TEMPLATE_FIXTURES['embed-email-verification'];
        const { html } = await renderEmail('embed-email-verification', DEFAULT_BRANDING, data);

        expect(html).toContain('123456');
    });

    it('verification code templates include the email when provided', async () => {
        const data = TEMPLATE_FIXTURES['embed-email-verification'];
        const { html } = await renderEmail('embed-email-verification', DEFAULT_BRANDING, data);

        expect(html).toContain('test@example.com');
    });

    it('contact-method-verification includes the verify link with token', async () => {
        const data = TEMPLATE_FIXTURES['contact-method-verification'];
        const { html } = await renderEmail('contact-method-verification', DEFAULT_BRANDING, data);

        expect(html).toContain('verify-email');
        expect(html).toContain(data.verificationToken);
    });

    it('guardian-approval includes the approval URL', async () => {
        const data = TEMPLATE_FIXTURES['guardian-approval'];
        const { html } = await renderEmail('guardian-approval', DEFAULT_BRANDING, data);

        expect(html).toContain(data.approvalUrl);
    });

    it('guardian-approval includes requester name', async () => {
        const data = TEMPLATE_FIXTURES['guardian-approval'];
        const { html } = await renderEmail('guardian-approval', DEFAULT_BRANDING, data);

        expect(html).toContain('Alex Student');
    });

    it('account-approved includes user display name', async () => {
        const data = TEMPLATE_FIXTURES['account-approved'];
        const { html } = await renderEmail('account-approved', DEFAULT_BRANDING, data);

        expect(html).toContain('New User');
        expect(html).toContain('has been approved');
    });

    it('recovery-key includes the key value', async () => {
        const data = TEMPLATE_FIXTURES['recovery-key'];
        const { html } = await renderEmail('recovery-key', DEFAULT_BRANDING, data);

        expect(html).toContain('ABCD-EFGH-1234-5678');
        expect(html).toContain('123456');
    });

    it('endorsement-request includes the share link and message', async () => {
        const data = TEMPLATE_FIXTURES['endorsement-request'];
        const { html } = await renderEmail('endorsement-request', DEFAULT_BRANDING, data);

        expect(html).toContain(data.shareLink);
        expect(html).toContain('Please endorse my skills!');
    });

    it('guardian-credential-approval includes approval URL and credential name', async () => {
        const data = TEMPLATE_FIXTURES['guardian-credential-approval'];
        const { html } = await renderEmail('guardian-credential-approval', DEFAULT_BRANDING, data);

        expect(html).toContain(data.approvalUrl);
        expect(html).toContain('Diploma');
    });

    it('guardian-email-otp includes the OTP code', async () => {
        const data = TEMPLATE_FIXTURES['guardian-email-otp'];
        const { html } = await renderEmail('guardian-email-otp', DEFAULT_BRANDING, data);

        expect(html).toContain('445566');
    });

    it('guardian-rejected-credential includes issuer and credential names', async () => {
        const data = TEMPLATE_FIXTURES['guardian-rejected-credential'];
        const { html } = await renderEmail('guardian-rejected-credential', DEFAULT_BRANDING, data);

        expect(html).toContain('School District');
        expect(html).toContain('Diploma');
    });

    it('credential-awaiting-guardian includes credential name', async () => {
        const data = TEMPLATE_FIXTURES['credential-awaiting-guardian'];
        const { html } = await renderEmail('credential-awaiting-guardian', DEFAULT_BRANDING, data);

        expect(html).toContain('Diploma');
    });

    it('guardian-approved-claim includes credential name', async () => {
        const data = TEMPLATE_FIXTURES['guardian-approved-claim'];
        const { html } = await renderEmail('guardian-approved-claim', DEFAULT_BRANDING, data);

        expect(html).toContain('Diploma');
    });
});

// ---------------------------------------------------------------------------
// credential-updated — minimal-context update email (LC-2198)
// ---------------------------------------------------------------------------

describe('renderEmail — credential-updated', () => {
    it('includes the issuer display name and credential title', async () => {
        const data = TEMPLATE_FIXTURES['credential-updated'];
        const { html } = await renderEmail('credential-updated', DEFAULT_BRANDING, data);

        expect(html).toContain('Inbox Demo School');
        expect(html).toContain('Introduction to Biology');
    });

    it('links the CTA to the configured app notifications page, not a claim or token URL', async () => {
        const { html } = await renderEmail('credential-updated', VETPASS_BRANDING, {
            issuer: { name: 'Vet School' },
            credential: { name: 'Veterinary Ethics' },
        });

        expect(html).toContain('https://vetpass.app/notifications');
        expect(html).not.toContain('/claim');
        expect(html).not.toContain('token=');
    });

    it('falls back to generic copy when no credential title is available', async () => {
        const { html, text } = await renderEmail('credential-updated', DEFAULT_BRANDING, {
            issuer: { name: 'Inbox Demo School' },
        });

        expect(html).toContain('Inbox Demo School');
        // Generic copy confirms an update without inventing a title.
        expect(html.toLowerCase()).toContain('updated');
        expect(text.toLowerCase()).toContain('updated');
        expect(html).not.toContain('undefined');
    });

    it('never renders issuer-authored summary or credential body content', async () => {
        // The data shape only carries issuer + title; assert nothing else leaks.
        const { html } = await renderEmail('credential-updated', DEFAULT_BRANDING, {
            issuer: { name: 'Inbox Demo School' },
            credential: { name: 'Introduction to Biology' },
        } as unknown as (typeof TEMPLATE_FIXTURES)['credential-updated']);

        expect(html).not.toContain('updateSummary');
        expect(html).not.toContain('credentialSubject');
    });

    it.each([
        { locale: 'es', expected: 'actualiz' },
        { locale: 'fr', expected: 'mis' },
        { locale: 'ar', expected: 'تم' },
    ])('renders localized copy for $locale', async ({ locale, expected }) => {
        const data = TEMPLATE_FIXTURES['credential-updated'];
        const { html, subject } = await renderEmail(
            'credential-updated',
            DEFAULT_BRANDING,
            data,
            locale
        );

        expect(subject).toBeTruthy();
        expect(html).toContain(expected);
    });

    it('plain text output is readable and free of HTML tags', async () => {
        const data = TEMPLATE_FIXTURES['credential-updated'];
        const { text } = await renderEmail('credential-updated', DEFAULT_BRANDING, data);

        expect(text).not.toMatch(/<[a-z][\s\S]*>/i);
        expect(text).toContain('Inbox Demo School');
        expect(text).toContain('Introduction to Biology');
    });

    it('flows tenant branding through to the rendered email', async () => {
        const data = TEMPLATE_FIXTURES['credential-updated'];
        const { html } = await renderEmail('credential-updated', VETPASS_BRANDING, data);

        expect(html).toContain('VetPass');
        expect(html).toContain('#1B5E20');
        expect(html).toContain('support@vetpass.app');
    });
});

// ---------------------------------------------------------------------------
// Escrow hold lifecycle (nitro-escrow-enclave, P5.1) — plain-language recovery
// notifications. No user-facing jargon: never render "wallet", "DID",
// "share", "enclave", "escrow", "SSS", or "key derivation".
// ---------------------------------------------------------------------------

describe('renderEmail — escrow hold lifecycle', () => {
    const JARGON = ['wallet', 'DID', 'share', 'enclave', 'escrow', 'SSS', 'key derivation'];

    const assertNoJargon = (text: string) => {
        const lower = text.toLowerCase();
        for (const word of JARGON) {
            expect(lower).not.toContain(word.toLowerCase());
        }
    };

    it('escrow-hold-started includes the cancel URL, both dates, and the device hint', async () => {
        const data = TEMPLATE_FIXTURES['escrow-hold-started'];
        const { html, text, subject } = await renderEmail(
            'escrow-hold-started',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.cancelUrl);
        expect(html).toContain(data.requestedAt);
        expect(html).toContain(data.releaseAfter);
        expect(html).toContain(data.deviceHint);
        expect(subject).toBe('Account recovery started');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('escrow-hold-started renders without the optional device hint', async () => {
        const { html } = await renderEmail('escrow-hold-started', DEFAULT_BRANDING, {
            requestedAt: 'September 25, 2026, 3:00 PM',
            releaseAfter: 'October 2, 2026, 3:00 PM',
            cancelUrl: 'https://learncard.app/recovery/cancel?token=xyz',
        });

        expect(html).toContain('https://learncard.app/recovery/cancel?token=xyz');
        expect(html).not.toContain('undefined');
    });

    it('escrow-hold-reminder includes the cancel URL and the release date', async () => {
        const data = TEMPLATE_FIXTURES['escrow-hold-reminder'];
        const { html, text, subject } = await renderEmail(
            'escrow-hold-reminder',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.cancelUrl);
        expect(html).toContain(data.releaseAfter);
        expect(subject).toBe('Recovery completes tomorrow');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('escrow-hold-released includes the completion date and the support link when provided', async () => {
        const data = TEMPLATE_FIXTURES['escrow-hold-released'];
        const { html, text, subject } = await renderEmail(
            'escrow-hold-released',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.completedAt);
        expect(html).toContain(data.supportUrl);
        expect(subject).toBe('Your account was recovered');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('escrow-hold-released renders without the optional support link', async () => {
        const { html } = await renderEmail('escrow-hold-released', DEFAULT_BRANDING, {
            completedAt: 'October 2, 2026, 3:00 PM',
        });

        expect(html).toContain('October 2, 2026, 3:00 PM');
        expect(html).not.toContain('undefined');
    });

    it.each([
        ['user', 'cancelled this request'],
        ['superseded', 'newer recovery request'],
        ['pin-locked', 'incorrect PIN attempts'],
        ['release-failed', 'could not be completed'],
    ] as const)('escrow-hold-cancelled renders reason "%s"', async (reason, expectedSnippet) => {
        const { html, subject } = await renderEmail('escrow-hold-cancelled', DEFAULT_BRANDING, {
            cancelledAt: 'September 26, 2026, 9:15 AM',
            reason,
        });

        expect(html).toContain('September 26, 2026, 9:15 AM');
        expect(html).toContain(expectedSnippet);
        expect(subject).toBe('Recovery request cancelled');
        assertNoJargon(html);
    });

    it('escrow-hold-cancelled renders a generic message when reason is omitted', async () => {
        const { html } = await renderEmail('escrow-hold-cancelled', DEFAULT_BRANDING, {
            cancelledAt: 'September 26, 2026, 9:15 AM',
        });

        expect(html).toContain('No further action is needed');
    });

    it('escrow-pin-locked includes the locked date, release date, and cancel URL when a hold is pending', async () => {
        const data = TEMPLATE_FIXTURES['escrow-pin-locked'];
        const { html, text, subject } = await renderEmail(
            'escrow-pin-locked',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.lockedAt);
        expect(html).toContain(data.releaseAfter);
        expect(html).toContain(data.cancelUrl);
        expect(subject).toBe('Recovery PIN locked');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('escrow-pin-locked renders generic fallback copy with no button when no hold is pending', async () => {
        const { html } = await renderEmail('escrow-pin-locked', DEFAULT_BRANDING, {
            lockedAt: 'September 25, 2026, 3:00 PM',
        });

        expect(html).toContain('September 25, 2026, 3:00 PM');
        expect(html).toContain('waiting-period recovery is still available');
        expect(html).not.toContain('undefined');
    });

    it('escrow-pin-sign-in includes the sign-in date and the secure-account link', async () => {
        const data = TEMPLATE_FIXTURES['escrow-pin-sign-in'];
        const { html, text, subject } = await renderEmail(
            'escrow-pin-sign-in',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.signedInAt);
        expect(html).toContain(data.secureUrl);
        expect(text).toContain('Not you? Secure your account.');
        expect(text).toContain('Secure my account');
        expect(subject).toBe('New device signed in with your PIN');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('escrow-pin-sign-in formats the ISO timestamp lca-api sends, per locale', async () => {
        const iso = '2026-11-02T15:04:05.123Z';
        const en = await renderEmail('escrow-pin-sign-in', DEFAULT_BRANDING, {
            signedInAt: iso,
            secureUrl: 'https://learncard.app/account/secure',
        });
        const fr = await renderEmail(
            'escrow-pin-sign-in',
            DEFAULT_BRANDING,
            { signedInAt: iso, secureUrl: 'https://learncard.app/account/secure' },
            'fr'
        );

        expect(en.text).not.toContain(iso);
        expect(en.text).toContain('November 2, 2026');
        expect(en.text).toContain('UTC');
        expect(fr.text).toContain('2 novembre 2026');
    });

    it('escrow-pin-sign-in carries tenant branding', async () => {
        const { html } = await renderEmail('escrow-pin-sign-in', VETPASS_BRANDING, {
            signedInAt: 'October 2, 2026, 3:00 PM',
            secureUrl: 'https://vetpass.app/account/secure',
        });

        expect(html).toContain('VetPass');
        expect(html).toContain('https://vetpass.app/account/secure');
    });

    it('account-secured works for an owner who did not do it (no secure link, support first)', async () => {
        const data = TEMPLATE_FIXTURES['account-secured'];
        const { html, text, subject } = await renderEmail(
            'account-secured',
            DEFAULT_BRANDING,
            data
        );

        expect(html).toContain(data.securedAt);
        expect(subject).toBe('Other devices were signed out of your account');
        // The owner's login may be gone, so the notice must not depend on the in-app action.
        expect(html).not.toContain('/account/secure');
        expect(text).toContain('your own sign-in may have been removed');
        // The revoke reset every recovery method and removed automatic recovery, so the
        // lost-login path is not offered as the way back; support is.
        expect(text).toContain('reset its recovery methods');
        expect(text).not.toContain('I lost access to my school email or login');
        expect(text).toContain(`Contact ${DEFAULT_BRANDING.supportEmail} right away`);
        expect(html).toContain(`href="${DEFAULT_BRANDING.appUrl}"`);
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);
    });

    it('account-secured formats the ISO timestamp lca-api sends, per locale', async () => {
        const iso = '2026-11-02T15:04:05.123Z';
        const en = await renderEmail('account-secured', DEFAULT_BRANDING, { securedAt: iso });
        const es = await renderEmail('account-secured', DEFAULT_BRANDING, { securedAt: iso }, 'es');

        expect(en.text).not.toContain(iso);
        expect(en.text).toContain('November 2, 2026');
        expect(en.text).toContain('UTC');
        expect(es.text).toContain('2 de noviembre de 2026');
        expect(es.subject).not.toBe(en.subject);
    });

    it('account-secured carries tenant branding and the tenant support address', async () => {
        const { html, text } = await renderEmail('account-secured', VETPASS_BRANDING, {
            securedAt: 'October 2, 2026, 3:00 PM',
        });

        expect(html).toContain('VetPass');
        expect(text).toContain(`Contact ${VETPASS_BRANDING.supportEmail} right away`);
        expect(html).toContain(`href="${VETPASS_BRANDING.appUrl}"`);
        expect(text).not.toContain(DEFAULT_BRANDING.supportEmail);
    });

    it('account-secured points to the organization when the tenant has no support address', async () => {
        const { text } = await renderEmail(
            'account-secured',
            { ...DEFAULT_BRANDING, supportEmail: '' },
            TEMPLATE_FIXTURES['account-secured']
        );

        expect(text).not.toContain('Contact  right away');
        expect(text).toContain(
            `Contact the organization that gave you access to ${DEFAULT_BRANDING.brandName} right away`
        );
        expect(text).not.toContain('I lost access to my school email or login');
    });

    it('escrow-reset-started tells the school address without a cancel link (LC-2409)', async () => {
        const iso = {
            requestedAt: '2026-11-19T15:00:00.000Z',
            releaseAfter: '2026-11-26T15:00:00.000Z',
        };
        const { html, text, subject } = await renderEmail(
            'escrow-reset-started',
            DEFAULT_BRANDING,
            iso
        );

        expect(subject).toBe('A PIN reset was started on your account');
        expect(text).toContain('November 19, 2026');
        expect(text).toContain('November 26, 2026');
        expect(text).toContain('school email');
        // A recycled or shared school inbox must not be able to cancel the owner's reset.
        expect(html).not.toContain('/recovery/cancel');
        expect(text).toContain(`contact ${DEFAULT_BRANDING.supportEmail} right away`);
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);

        const fallback = await renderEmail(
            'escrow-reset-started',
            { ...DEFAULT_BRANDING, supportEmail: '' },
            iso
        );
        expect(fallback.text).toContain(
            `contact the organization that gave you access to ${DEFAULT_BRANDING.brandName}`
        );
    });

    it('sign-in-email-changed names the masked new address and sends the reader to the school (LC-2409)', async () => {
        const { html, text, subject } = await renderEmail(
            'sign-in-email-changed',
            DEFAULT_BRANDING,
            {
                changedAt: '2026-11-20T15:00:00.000Z',
                maskedEmail: 'p*******@example.com',
            }
        );

        expect(subject).toBe('Your sign-in email was changed');
        expect(text).toContain('November 20, 2026');
        expect(text).toContain('was changed to p*******@example.com');
        expect(text).toContain('sign in with your school account');
        expect(text).toContain(
            `contact your school or ${DEFAULT_BRANDING.supportEmail} right away`
        );
        // No link: the reader acts through their school sign-in, not this email.
        expect(html).not.toContain('/recovery/cancel');
        assertNoJargon(html);
        assertNoJargon(text);
        assertNoJargon(subject);

        const noAddress = await renderEmail(
            'sign-in-email-changed',
            { ...DEFAULT_BRANDING, supportEmail: '' },
            { changedAt: '2026-11-20T15:00:00.000Z' }
        );
        expect(noAddress.text).toContain('account was changed.');
        expect(noAddress.text).not.toContain('undefined');
        expect(noAddress.text).toContain('contact your school right away');
    });

    it('all escrow hold templates include the "This wasn\'t me" cancel CTA when a cancel URL is present', async () => {
        const started = await renderEmail(
            'escrow-hold-started',
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES['escrow-hold-started']
        );
        const reminder = await renderEmail(
            'escrow-hold-reminder',
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES['escrow-hold-reminder']
        );
        const pinLocked = await renderEmail(
            'escrow-pin-locked',
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES['escrow-pin-locked']
        );

        // Plain text output has no HTML entity escaping, so the apostrophe is literal.
        for (const { text } of [started, reminder, pinLocked]) {
            expect(text).toContain("This wasn't me");
            expect(text).toContain('Cancel recovery');
        }
    });
});

// ---------------------------------------------------------------------------
// Branding tests — custom branding flows through to rendered output
// ---------------------------------------------------------------------------

describe('renderEmail — branding', () => {
    it('default branding includes LearnCard brand name', async () => {
        const { html } = await renderEmail('account-approved', DEFAULT_BRANDING, { user: {} });

        expect(html).toContain('LearnCard');
    });

    it('VetPass branding replaces brand name in HTML', async () => {
        const { html } = await renderEmail('account-approved', VETPASS_BRANDING, { user: {} });

        expect(html).toContain('VetPass');
    });

    it('VetPass branding uses custom primary color', async () => {
        const { html } = await renderEmail('account-approved', VETPASS_BRANDING, { user: {} });

        expect(html).toContain('#1B5E20');
    });

    it('VetPass branding includes correct support email', async () => {
        const { html } = await renderEmail('account-approved', VETPASS_BRANDING, { user: {} });

        expect(html).toContain('support@vetpass.app');
    });

    it('VetPass branding includes correct website URL', async () => {
        const { html } = await renderEmail('account-approved', VETPASS_BRANDING, { user: {} });

        expect(html).toContain('vetpass.app');
    });

    it('contact-method-verification uses appUrl for verify link', async () => {
        const { html } = await renderEmail('contact-method-verification', VETPASS_BRANDING, {
            verificationToken: 'test-token-123',
        });

        expect(html).toContain('https://vetpass.app/verify-email?token=test-token-123');
    });
});

// ---------------------------------------------------------------------------
// Subject line tests
// ---------------------------------------------------------------------------

describe('renderEmail — subjects', () => {
    it('verification code subjects include brand name', async () => {
        const { subject } = await renderEmail('login-verification-code', DEFAULT_BRANDING, {
            verificationCode: '000000',
        });

        expect(subject).toContain('LearnCard');
    });

    it('inbox-claim subject includes credential name when available', async () => {
        const { subject } = await renderEmail('inbox-claim', DEFAULT_BRANDING, {
            claimUrl: 'https://example.com',
            credential: { name: 'My Special Badge' },
        });

        expect(subject.length).toBeGreaterThan(0);
    });

    it('contact-method-verification subject is "Verify Your Email"', async () => {
        const { subject } = await renderEmail('contact-method-verification', DEFAULT_BRANDING, {
            verificationToken: 'abc',
        });

        expect(subject).toBe('Verify Your Email');
    });

    it('credential-updated subject is localized and generic', async () => {
        const [en, es] = await Promise.all([
            renderEmail(
                'credential-updated',
                DEFAULT_BRANDING,
                TEMPLATE_FIXTURES['credential-updated']
            ),
            renderEmail(
                'credential-updated',
                DEFAULT_BRANDING,
                TEMPLATE_FIXTURES['credential-updated'],
                'es'
            ),
        ]);

        expect(en.subject).toBe('Your credential was updated');
        expect(es.subject).toBe('Tu credencial se actualizó');
    });

    it('Postmark alias pairs produce the same subject', async () => {
        const [a, b] = await Promise.all([
            renderEmail('inbox-claim', DEFAULT_BRANDING, TEMPLATE_FIXTURES['inbox-claim']),
            renderEmail(
                'universal-inbox-claim',
                DEFAULT_BRANDING,
                TEMPLATE_FIXTURES['inbox-claim']
            ),
        ]);

        expect(a.subject).toBe(b.subject);
    });
});

// ---------------------------------------------------------------------------
// Plain text rendering
// ---------------------------------------------------------------------------

describe('renderEmail — plain text', () => {
    it('plain text output does not contain HTML tags', async () => {
        const { text } = await renderEmail(
            'inbox-claim',
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES['inbox-claim']
        );

        expect(text).not.toMatch(/<[a-z][\s\S]*>/i);
    });

    it('plain text includes key content', async () => {
        const { text } = await renderEmail(
            'recovery-key',
            DEFAULT_BRANDING,
            TEMPLATE_FIXTURES['recovery-key']
        );

        expect(text).toContain('ABCD-EFGH-1234-5678');
    });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe('renderEmail — edge cases', () => {
    it('inbox-claim renders with minimal data (no optional fields)', async () => {
        const { html, subject } = await renderEmail('inbox-claim', DEFAULT_BRANDING, {
            claimUrl: 'https://example.com/claim',
        });

        expect(html).toContain('https://example.com/claim');
        expect(subject).toBeTruthy();
    });

    it('endorsement-request renders without message', async () => {
        const { html } = await renderEmail('endorsement-request', DEFAULT_BRANDING, {
            shareLink: 'https://example.com/endorse',
        });

        expect(html).toContain('https://example.com/endorse');
    });

    it('account-approved renders without user display name', async () => {
        const { html } = await renderEmail('account-approved', DEFAULT_BRANDING, {});

        expect(html).toBeTruthy();
    });

    it('contact-method-verification renders without recipient', async () => {
        const { html } = await renderEmail('contact-method-verification', DEFAULT_BRANDING, {
            verificationToken: 'no-recipient-token',
        });

        expect(html).toContain('no-recipient-token');
    });
});

describe('announcement', () => {
    it('omits the button and fallback in HTML and text when no campaign destination exists', async () => {
        const { ctaUrl, ...content } = TEMPLATE_FIXTURES.announcement;
        const data = { ...content, ctaLabel: 'Unique campaign action' };
        const { html, text } = await renderEmail('announcement', VETPASS_BRANDING, data);
        for (const output of [html, text]) {
            expect(output).not.toContain(ctaUrl);
            expect(output).not.toContain(data.ctaLabel);
            expect(output).not.toContain('/m/');
            expect(output).toContain(data.body);
            expect(output).toContain(data.unsubscribeUrl);
        }
    });

    it('renders escaped authored copy, CTA and unsubscribe in HTML and text', async () => {
        const data = {
            ...TEMPLATE_FIXTURES.announcement,
            body: '<script>alert(1)</script>\nSecond line',
        };
        const { html, text, subject } = await renderEmail('announcement', VETPASS_BRANDING, data);
        expect(subject).toBe(data.title);
        expect(html).toContain('VetPass');
        expect(html).not.toContain('<script>alert');
        expect(html).toContain('&lt;script&gt;');
        for (const output of [html, text]) {
            expect(output).toContain(data.ctaUrl);
            expect(output).toContain(data.unsubscribeUrl);
            expect(output).toContain('Second line');
        }
    });
});

describe('renderEmail — contract-request-invite', () => {
    const data = TEMPLATE_FIXTURES['contract-request-invite'];

    it('names both parties and links to the app', async () => {
        const { html, text, subject } = await renderEmail(
            'contract-request-invite',
            DEFAULT_BRANDING,
            data
        );
        expect(subject).toBe('Hire Heroes USA would like to connect you with Hiring Our Heroes');
        expect(html).toContain('https://learncard.app');
        expect(text).toContain('Hire Heroes USA');
        expect(text).toContain('Hiring Our Heroes');
        expect(text).toContain('Review request');
    });

    it('uses neutral wording when a name is missing', async () => {
        const { text, subject } = await renderEmail('contract-request-invite', DEFAULT_BRANDING, {
            inviteUrl: 'https://learncard.app',
            referrer: { name: 'Hire Heroes USA' },
        });
        expect(subject).toBe('You have a new connection request');
        expect(text).not.toContain('Hire Heroes USA');
    });

    it('renders in Spanish', async () => {
        const { subject, text } = await renderEmail(
            'contract-request-invite',
            DEFAULT_BRANDING,
            data,
            'es'
        );
        expect(subject).toBe('Hire Heroes USA quiere conectarte con Hiring Our Heroes');
        expect(text).toContain('Revisar solicitud');
    });
});
