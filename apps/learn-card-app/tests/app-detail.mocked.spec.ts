import { test, expect } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import type { BrainOutputs, CloudOutputs } from './mocks/trpc';
import { waitForAuthenticatedState } from './test.helpers';
import { TEST_USER_PROFILE_ID } from './constants';
import type { Page } from '@playwright/test';

/**
 * LC-2462: a connected app opens its own detail page from Privacy & Data, and every
 * change there saves the person's terms right away. Screenshots land in the test output.
 */
const contractUri = 'lc:network:localhost%3A4000/trpc:contract:hcp-oauth-claude';
const termsUri = 'lc:network:localhost%3A4000/trpc:terms:hcp-oauth-claude';
const profile = (profileId: string, displayName: string) => ({
    profileId,
    displayName,
    did: `did:web:localhost%3A4000:users:${profileId}`,
    shortBio: '',
    bio: '',
});
const owner = profile('claude-code', 'Claude Code');
const baseContract = {
    uri: contractUri,
    owner,
    name: 'Claude Code',
    image: '',
    description: 'Claude Code signs in to use your info.',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    contract: {
        read: { personal: {}, credentials: { categories: {} } },
        write: { personal: {}, credentials: { categories: { Achievement: { required: false } } } },
        hcp: {
            agents: ['did:web:localhost%3A4000:users:claude-code'],
            categories: [
                'general_preferences',
                'education_learner_profile',
                'goals_and_constraints',
                'health_context',
            ],
            actions: ['read', 'write'],
            purposes: [
                {
                    id: 'https://learncard.com/hcp/purposes/app-access',
                    description: 'Use your info in Claude Code',
                },
            ],
            duration: 'PT4H',
        },
    },
};

type Terms = {
    read: {
        personal: Record<string, string>;
        credentials: { categories: Record<string, unknown> };
    };
    write: {
        personal: Record<string, boolean>;
        credentials: { categories: Record<string, boolean>; canWrite?: Record<string, boolean> };
    };
    hcp: { categories: string[] };
};

const setup = async (page: Page, { recipients = false } = {}) => {
    // With a referral recipient the page shows its "Shared with" audience.
    const contract = recipients
        ? {
              ...baseContract,
              recipients: [profile('partner-org', 'Partner Org')],
              audienceVersion: 1,
          }
        : baseContract;
    let terms: Terms = {
        read: { personal: {}, credentials: { categories: {} } },
        write: { personal: {}, credentials: { categories: { Achievement: false } } },
        hcp: { categories: ['general_preferences', 'education_learner_profile'] },
    };
    const saved: Terms[] = [];
    const durations: unknown[] = [];
    const mock = await installNetwork(page);
    mock.on(
        'user.getDids',
        () =>
            [
                profile(TEST_USER_PROFILE_ID, 'Learner').did,
                'did:key:z6Mkv1o2GEgtXjFdEMfLtupcKhGRydM8V7VHzjiN7Uh4AHoqH',
            ] satisfies CloudOutputs['user']['getDids']
    );
    mock.on('user.addDid', () => true satisfies CloudOutputs['user']['addDid']);
    mock.on(
        'index.get',
        () => ({ records: [], hasMore: false }) satisfies CloudOutputs['index']['get']
    );
    mock.on('index.count', () => 0 satisfies CloudOutputs['index']['count']);
    mock.on('utilities.getEncryptionKey', () => 'a'.repeat(64));
    mock.on(
        'inbox.finalize',
        () =>
            ({
                processed: 0,
                claimed: 0,
                errors: 0,
                guardianPending: 0,
                verifiableCredentials: [],
                deliveries: [],
            }) satisfies BrainOutputs['inbox']['finalize']
    );
    mock.on(
        'inbox.getMyInboxDeliveries',
        () =>
            ({
                records: [],
                hasMore: false,
            }) satisfies BrainOutputs['inbox']['getMyInboxDeliveries']
    );
    mock.on('utilities.getDid', () => 'did:key:z6Mkv1o2GEgtXjFdEMfLtupcKhGRydM8V7VHzjiN7Uh4AHoqH');
    mock.on('profile.getProfile', () => profile(TEST_USER_PROFILE_ID, 'Learner'));
    mock.on('profile.createProfile', () => profile(TEST_USER_PROFILE_ID, 'Learner').did);
    mock.on('profile.getOtherProfile', () => owner);
    mock.on(
        'profile.pendingConnectionPrompts',
        () => [] satisfies BrainOutputs['profile']['pendingConnectionPrompts']
    );
    mock.on(
        'activity.getMyActivities',
        () =>
            ({ records: [], hasMore: false }) satisfies BrainOutputs['activity']['getMyActivities']
    );
    mock.on('contracts.getConsentFlowContract', () => contract as never);
    mock.on('contracts.getAllContractRequestsForProfile', () => []);
    mock.on('contracts.getConsentFlowCredentials', () => ({ hasMore: false, records: [] }));
    mock.on('contracts.getAllCredentialsForTerms', () => ({ records: [], hasMore: false }));
    mock.on('boost.getPaginatedBoosts', () => ({ records: [], hasMore: false }));
    mock.on('skillFrameworks.getAllAvailableFrameworks', () => ({ records: [], hasMore: false }));
    mock.on(
        'contracts.getConsentedContracts',
        () =>
            ({
                hasMore: false,
                records: [
                    {
                        uri: termsUri,
                        contract,
                        consenter: profile(TEST_USER_PROFILE_ID, 'Learner'),
                        status: 'live',
                        consentedVersion: 1,
                        expiresAt: '2026-12-15T04:00:00.000Z',
                        terms,
                    },
                ],
            }) as never
    );
    // No HCP grant from this contract, so For how long shows the consent's end.
    mock.on('hcp.v1.grants.list', () => []);
    mock.on('hcp.v1.audit.list', () => ({ events: [], nextCursor: null }));
    mock.on('contracts.updateConsentedContractTerms', input => {
        const update = input as { terms: Terms; expiresAt?: string; oneTime?: boolean };
        terms = update.terms;
        saved.push(terms);
        durations.push(update.expiresAt ?? update.oneTime);
        return true as never;
    });
    const notifications = () => ({ hasMore: false, notifications: [] });
    mock.on('notifications.notifications', notifications as never);
    mock.on('notifications.queryNotifications', notifications as never);
    await waitForAuthenticatedState(page, {
        path: '/privacy-and-data',
        nextPath: '/privacy-and-data',
        profileId: TEST_USER_PROFILE_ID,
        waitUntil: 'commit',
    });
    return { saved, durations };
};

test.use({ screenshot: 'only-on-failure' });

test.describe('App detail page @mocked', () => {
    test('opens from Privacy & Data and saves area and access level changes', async ({
        page,
    }, testInfo) => {
        // Tall enough to show the whole page: the app scrolls inside its own container,
        // so a full-page screenshot would stop at the viewport.
        const tall = { width: 390, height: 2000 };
        await page.setViewportSize(tall);
        const { saved, durations } = await setup(page);
        const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(name) });

        const row = page.getByRole('button', { name: /Claude Code/ });
        await expect(row).toBeVisible({ timeout: 60_000 });
        await row.click();
        await expect(page).toHaveURL(/\/privacy-and-data\/apps\/lc%3Anetwork/);
        await expect(page.getByRole('heading', { name: 'Claude Code', level: 1 })).toBeVisible({
            timeout: 30_000,
        });

        const area = (name: string) => page.getByRole('switch', { name: new RegExp(`^${name}`) });
        await expect(area('How I like to talk')).toHaveAttribute('aria-checked', 'true');
        await expect(area('My work')).toHaveAttribute('aria-disabled', 'true');
        await expect(page.getByText(/shopping/i)).toHaveCount(0);
        await expect(page.getByText('Claude Code signs in to use your info.')).toBeVisible();
        await page.waitForTimeout(800); // the cards fade in
        await shot('app-detail-default-390.png');

        await area('How I learn').click();
        await expect.poll(() => saved.length).toBe(1);
        expect(saved[0].hcp.categories).toEqual(['general_preferences']);
        await expect(page.getByText('Updated what Claude Code can see')).toBeVisible();
        await expect(area('How I learn')).toHaveAttribute('aria-checked', 'false');
        await shot('app-detail-area-off-390.png');

        const achievements = page.getByRole('radiogroup', {
            name: 'How this app can add Achievement',
        });
        await expect(achievements.getByRole('radio')).toHaveText(['Off', 'Suggest only']);
        await achievements.getByRole('radio', { name: 'Suggest only' }).click();
        await expect.poll(() => saved.length).toBe(2);
        expect(saved[1].write.credentials.categories.Achievement).toBe(true);
        expect(saved[1].write.credentials.canWrite?.Achievement).toBe(false);
        await expect(achievements.getByRole('radio', { name: 'Suggest only' })).toHaveAttribute(
            'aria-checked',
            'true'
        );
        // Neither change touched the grant's duration.
        expect(durations).toEqual([undefined, undefined]);
        await expect(page.getByTestId('app-detail-duration')).toContainText('Until Dec');
        await shot('app-detail-access-level-390.png');

        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByRole('button', { name: 'Stop sharing' }).click();
        const confirm = page.getByRole('alertdialog');
        await expect(confirm).toBeVisible();
        await expect(confirm).toContainText('Stop sharing with Claude Code?');
        await page.waitForTimeout(500); // let the sheet finish sliding in for the screenshot
        await shot('app-detail-stop-390.png');
        await confirm.getByRole('button', { name: 'Cancel' }).click();
        await expect(confirm).toBeHidden();
        expect(saved).toHaveLength(2);

        await page.setViewportSize({ width: 1440, height: 1700 });
        await expect(page.getByRole('heading', { name: 'Claude Code', level: 1 })).toBeVisible();
        await page.waitForTimeout(500);
        await shot('app-detail-desktop-1440.png');
    });
    test('shows the description and who the app shares with', async ({ page }, testInfo) => {
        await page.setViewportSize({ width: 390, height: 2000 });
        await setup(page, { recipients: true });
        const shot = (name: string) => page.screenshot({ path: testInfo.outputPath(name) });
        await page.getByRole('button', { name: /Claude Code/ }).click({ timeout: 60_000 });
        await expect(page.getByRole('heading', { name: 'Claude Code', level: 1 })).toBeVisible({
            timeout: 30_000,
        });
        await expect(page.getByText('Claude Code signs in to use your info.')).toBeVisible();
        const audience = page.getByTestId('contract-shared-with');
        await expect(audience).toContainText('Claude Code');
        await expect(audience).toContainText('Partner Org');
        await page.waitForTimeout(800); // the cards fade in
        await shot('app-detail-header-390.png');
        await page.setViewportSize({ width: 1440, height: 1800 });
        await page.waitForTimeout(500);
        await shot('app-detail-header-desktop-1440.png');
    });
});
