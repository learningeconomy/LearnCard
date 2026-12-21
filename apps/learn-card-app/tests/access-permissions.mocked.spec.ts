import en from '../public/locales/en/translation.json';
import ar from '../public/locales/ar/translation.json';
import fr from '../public/locales/fr/translation.json';
import type { ConsentFlowTerms } from '@learncard/types';
import { test, expect } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import { waitForAuthenticatedState } from './test.helpers';
import { TEST_USER_PROFILE_ID } from './constants';
import type { BrainOutputs } from './mocks/trpc';
import type { Page } from '@playwright/test';

const categories = [
    'Achievement',
    'Course',
    'Portfolio',
    'Assistance',
    'WorkHistory',
    'Membership',
    'Professional development and continuing education credentials',
    'SehrLangeZusammengesetzteBezeichnungFürBeruflicheWeiterbildungsnachweise',
];
const uri = 'lc:network:localhost%3A4000/trpc:contract:layout-fixture';
const termsUri = 'lc:network:localhost%3A4000/trpc:terms:layout-fixture';

const translations = { en, ar, fr };

const setup = async (page: Page, locale: keyof typeof translations) => {
    // No live remote services, including production, are permitted in this fixture.
    await page.route('**/*', route => {
        const host = new URL(route.request().url()).hostname;
        return ['localhost', '127.0.0.1'].includes(host) ? route.continue() : route.abort();
    });
    const mock = await installNetwork(page);
    const profile = {
        profileId: TEST_USER_PROFILE_ID,
        displayName: 'Layout Learner',
        did: `did:web:localhost%3A4000:users:${TEST_USER_PROFILE_ID}`,
        bio: '',
        shortBio: '',
    };
    const owner = {
        ...profile,
        profileId: 'layout-partner',
        displayName: 'Layout Partner',
        did: 'did:web:localhost%3A4000:users:layout-partner',
    };
    const contract = {
        uri,
        owner,
        name: 'Credential permissions layout fixture',
        image: '',
        description: 'Local credential permission layout testing.',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        recipients: [],
        audienceVersion: 0,
        contract: {
            read: { personal: {}, credentials: { categories: {} } },
            write: {
                personal: {},
                credentials: {
                    categories: Object.fromEntries(
                        categories.map(category => [category, { required: false, canWrite: true }])
                    ),
                },
            },
        },
    } satisfies BrainOutputs['contracts']['getConsentFlowContract'];
    let terms: ConsentFlowTerms = {
        read: { personal: {}, credentials: { categories: {}, sharing: false, shareAll: false } },
        write: {
            personal: {},
            credentials: {
                categories: Object.fromEntries(categories.map(category => [category, true])),
                canWrite: Object.fromEntries(categories.map(category => [category, true])),
            },
        },
    };
    const submissions: unknown[] = [];
    mock.on('profile.getProfile', () => profile);
    mock.on('profile.createProfile', () => profile.did);
    mock.on('profile.getOtherProfile', () => owner);
    mock.on('profile.pendingConnectionPrompts', () => []);
    mock.on('user.getDids', () => [profile.did]);
    mock.on('user.addDid', () => true);
    mock.on('utilities.getDid', () => 'did:key:z6Mkv1o2GEgtXjFdEMfLtupcKhGRydM8V7VHzjiN7Uh4AHoqH');
    mock.on('utilities.getEncryptionKey', () => 'a'.repeat(64));
    mock.on('index.get', () => ({ records: [], hasMore: false }));
    mock.on('index.count', () => 0);
    mock.on('inbox.finalize', () => ({
        processed: 0,
        claimed: 0,
        errors: 0,
        guardianPending: 0,
        verifiableCredentials: [],
        deliveries: [],
    }));
    for (const procedure of [
        'inbox.getMyInboxDeliveries',
        'activity.getMyActivities',
        'contracts.getAllCredentialsForTerms',
        'boost.getPaginatedBoosts',
        'skillFrameworks.getAllAvailableFrameworks',
        'contracts.getConsentFlowCredentials',
    ]) {
        mock.on(procedure, () => ({ records: [], hasMore: false }));
    }
    mock.on('campaigns.getAnnouncementPreferences', () => ({
        announcementEmailOptOut: false,
        announcementPushOptOut: false,
    }));
    mock.on('contracts.getAllContractRequestsForProfile', () => []);
    mock.on('presentation.receivedPresentations', () => []);
    mock.on('contracts.getConsentFlowContract', () => contract);
    mock.on('contracts.getConsentedContracts', () => ({
        hasMore: false,
        records: [
            {
                uri: termsUri,
                contract,
                consenter: profile,
                status: 'live',
                terms,
            },
        ],
    }));
    mock.on('contracts.updateConsentedContractTerms', input => {
        const submission = input as { terms: ConsentFlowTerms };
        submissions.push(submission);
        terms = submission.terms;
        return true;
    });
    await waitForAuthenticatedState(
        page,
        {
            path: '/privacy-and-data',
            nextPath: '/privacy-and-data',
            profileId: TEST_USER_PROFILE_ID,
            waitUntil: 'commit',
        },
        60_000
    );
    if (locale !== 'en') {
        await page
            .context()
            .addCookies([
                { name: 'PARAGLIDE_LOCALE', value: locale, url: new URL(page.url()).origin },
            ]);
        await page.evaluate(value => localStorage.setItem('i18n.language', value), locale);
        await page.reload({ waitUntil: 'domcontentloaded' });
    }
    // The Data Sharing drawer lists connected apps inside the collapsed
    // "Apps & AI Access" accordion; open it before picking the app.
    const appsToggle = page.getByTestId('apps-ai-access-toggle');
    await expect(appsToggle).toBeVisible({ timeout: 60_000 });
    if ((await appsToggle.getAttribute('aria-expanded')) !== 'true') await appsToggle.click();
    await page.getByText(contract.name, { exact: true }).click({ timeout: 60_000 });
    const edit = async () => {
        await page
            .getByRole('button', { name: translations[locale].dataSharing.editAccess, exact: true })
            .click();
        const editor = page.getByTestId('consent-privacy-and-data');
        await expect(editor).toBeVisible();
        // Credential write modes live on the editor's Write tab.
        await editor.getByTestId('permissions-tab-write').click();
    };
    await edit();
    return { submissions, edit };
};

test.describe('Credential permission layout @mocked', () => {
    test.describe.configure({ timeout: 180_000 });
    for (const { width, locale } of [
        ...[320, 375, 768, 1440].map(width => ({ width, locale: 'en' as const })),
        { width: 320, locale: 'fr' as const },
        { width: 375, locale: 'ar' as const },
    ]) {
        test(`labels and controls fit at ${width}px (${locale}); Save and Cancel preserve choices`, async ({
            page,
        }, testInfo) => {
            await page.setViewportSize({ width, height: 900 });
            const state = await setup(page, locale);
            const copy = translations[locale];
            const editor = page.getByTestId('consent-privacy-and-data');
            const groups = editor.getByRole('radiogroup');
            await expect(groups).toHaveCount(categories.length);
            await groups.first().scrollIntoViewIfNeeded();
            await page.screenshot({ path: testInfo.outputPath('permissions.png') });
            for (const group of await groups.all()) {
                await group.scrollIntoViewIfNeeded();
                const geometry = await group.evaluate(element => {
                    const row = element.closest('li')!;
                    const title = row.querySelector('h4')!;
                    const label = title.getBoundingClientRect();
                    const control = element.getBoundingClientRect();
                    const range = document.createRange();
                    range.selectNodeContents(title);
                    const text = range.getBoundingClientRect();
                    return {
                        overlaps:
                            label.left < control.right &&
                            label.right > control.left &&
                            label.top < control.bottom &&
                            label.bottom > control.top,
                        titleFits: text.right <= label.right + 1 && text.bottom <= label.bottom + 1,
                        rowFits: row.scrollWidth <= row.clientWidth,
                        controlsFit: element.scrollWidth <= element.clientWidth,
                    };
                });
                expect(geometry).toEqual({
                    overlaps: false,
                    titleFits: true,
                    rowFits: true,
                    controlsFit: true,
                });
                await expect(group.getByRole('radio')).toHaveCount(3);
                for (const radio of await group.getByRole('radio').all()) {
                    await expect(radio).toBeInViewport();
                    expect(
                        await radio.evaluate(
                            button =>
                                button.scrollWidth <= button.clientWidth &&
                                button.scrollHeight <= button.clientHeight
                        )
                    ).toBe(true);
                }
                await group
                    .getByRole('radio', { name: copy.consentFlow.addDirectly, exact: true })
                    .click();
                await expect(
                    group.getByRole('radio', { name: copy.consentFlow.addDirectly, exact: true })
                ).toHaveAttribute('aria-checked', 'true');
            }
            const first = groups.first();
            await first
                .getByRole('radio', { name: copy.consentFlow.writeOff, exact: true })
                .focus();
            await first
                .getByRole('radio', { name: copy.consentFlow.writeOff, exact: true })
                .press('Space');
            await expect(
                first.getByRole('radio', { name: copy.consentFlow.writeOff, exact: true })
            ).toHaveAttribute('aria-checked', 'true');
            await first
                .getByRole('radio', { name: copy.consentFlow.suggestOnly, exact: true })
                .click();
            await expect(
                first.getByRole('radio', { name: copy.consentFlow.suggestOnly, exact: true })
            ).toHaveAttribute('aria-checked', 'true');
            await editor.getByRole('button', { name: copy.common.cancel, exact: true }).click();
            expect(state.submissions).toHaveLength(0);
            await state.edit();
            await expect(
                groups
                    .first()
                    .getByRole('radio', { name: copy.consentFlow.addDirectly, exact: true })
            ).toHaveAttribute('aria-checked', 'true');
            await groups
                .first()
                .getByRole('radio', { name: copy.consentFlow.suggestOnly, exact: true })
                .click();
            await editor.getByRole('button', { name: copy.common.save, exact: true }).click();
            await expect.poll(() => state.submissions.length).toBe(1);
            await expect(
                page.getByRole('button', { name: copy.dataSharing.editAccess, exact: true })
            ).toBeVisible();
            await state.edit();
            await expect(
                groups
                    .first()
                    .getByRole('radio', { name: copy.consentFlow.suggestOnly, exact: true })
            ).toHaveAttribute('aria-checked', 'true');
            await expect(groups.first().getByRole('radio')).toHaveCount(2);
            if (process.env.PW_PAUSE_PERMISSIONS === 'true') await page.pause();
        });
    }
});
