import { test, expect } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';
import type { BrainOutputs, CloudOutputs } from './mocks/trpc';
import { waitForAuthenticatedState } from './test.helpers';
import { TEST_USER_PROFILE_ID } from './constants';
import type { Page } from '@playwright/test';

const uri = 'lc:network:localhost%3A4000/trpc:contract:update-return-mock';
const profile = (profileId: string, displayName: string) => ({
    profileId,
    displayName,
    did: `did:web:localhost%3A4000:users:${profileId}`,
    shortBio: '',
    bio: '',
});
const owner = profile('partner-org', 'Partner Org');
const scope = { area: 'read', type: 'personal', key: 'email', required: true } as const;
const diff = { added: [scope], removed: [], changed: [] };
const contract = {
    uri,
    owner,
    name: 'Partner services',
    image: '',
    description: 'Career support and resources.',
    reasonForAccessing: 'To provide career services',
    createdAt: '2026-09-30T00:00:00.000Z',
    updatedAt: '2026-10-30T00:00:00.000Z',
    version: 2,
    contract: {
        read: { personal: { email: { required: true } }, credentials: { categories: {} } },
        write: { personal: {}, credentials: { categories: {} } },
    },
};
const update = {
    fromVersion: 1,
    toVersion: 2,
    kind: 'requires_consent' as const,
    diff,
    createdAt: '2026-10-30T00:00:00.000Z',
    preview: {
        headline: 'Partner services needs your review',
        subhead: 'They now ask for your email.',
        rows: [{ scope, change: 'added' as const, label: 'Email', subtitle: 'Required' }],
        primaryLabel: 'Review and accept',
    },
};

const setup = async (page: Page) => {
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
    mock.on('contracts.getConsentStatus', () => ({
        status: 'live',
        consentedVersion: 1,
        currentVersion: 2,
        needsReconsent: true,
    }));
    mock.on(
        'contracts.getConsentedContracts',
        () =>
            ({
                hasMore: false,
                records: [
                    {
                        uri: 'lc:network:localhost%3A4000/trpc:terms:update-return-mock',
                        contract,
                        consenter: profile(TEST_USER_PROFILE_ID, 'Learner'),
                        status: 'live',
                        consentedVersion: 1,
                        cumulativeUpdate: update,
                        terms: {
                            read: {
                                personal: {},
                                credentials: { categories: {}, sharing: false, shareAll: false },
                            },
                            write: { personal: {}, credentials: { categories: {} } },
                        },
                    },
                ],
            }) as never
    );
    const notifications = () => ({
        hasMore: false,
        notifications: [
            {
                _id: 'contract-update-alert',
                type: 'CONSENT_FLOW_CONTRACT_UPDATED',
                from: owner,
                to: { profileId: TEST_USER_PROFILE_ID },
                sent: '2026-10-30T00:00:00.000Z',
                message: { title: 'Partner services updated', body: 'Review the change.' },
                data: {
                    contractUri: uri,
                    contractName: 'Partner services',
                    kind: 'requires_consent',
                    diff,
                },
            },
        ],
    });
    mock.on('notifications.notifications', notifications as never);
    mock.on('notifications.queryNotifications', notifications as never);
    mock.on('notifications.updateNotification', () => true);
    mock.on('notifications.markAllNotificationsRead', () => true);
    await waitForAuthenticatedState(page, {
        path: '/notifications',
        nextPath: '/notifications',
        profileId: TEST_USER_PROFILE_ID,
        waitUntil: 'commit',
    });
};

test.use({ screenshot: 'only-on-failure' });

test.describe('Contract update review return path @mocked', () => {
    test('Close returns to Notifications, not the /wallet direct-entry fallback', async ({
        page,
    }, testInfo) => {
        await setup(page);
        const review = page.getByRole('button', { name: 'Review this update' });
        await expect(review).toBeVisible({ timeout: 60_000 });
        await review.click();
        await expect(page).toHaveURL(/\/consent-flow\/review\?uri=/);
        const close = page.getByRole('button', { name: 'Close', exact: true });
        await expect(close).toBeVisible({ timeout: 30_000 });
        await page.screenshot({ path: testInfo.outputPath('contract-update-review.png') });
        // Keyboard activation: on a 1280px desktop the fullscreen review currently lays
        // out offset by the side menu (fixed inside a transformed pane), so a pointer
        // click lands outside the viewport. This spec is about the route, not that layout.
        await close.press('Enter');
        await expect(page).toHaveURL(/\/notifications$/, { timeout: 15_000 });
        await expect(page.getByRole('button', { name: 'Review this update' })).toBeVisible();
        await page.screenshot({ path: testInfo.outputPath('returned-to-notifications.png') });
    });
});
