import { expect } from '@playwright/test';
import { test } from './fixtures/isolated-test';
import {
    issueBadgeToSelf,
    openBoostAFriendBadgePicker,
    personalizeTestBadge,
    TEST_CREDENTIAL_TITLE,
    waitForAuthenticatedState,
} from './test.helpers';
import { mockDidKitWasmForContext } from './route.helpers';

import { getLogger } from 'learn-card-base/src/logging/logger';
const log = getLogger('wallet-credentials.spec');

test.describe('Wallet Credentials', () => {
    test.beforeEach(async ({ page, actors }) => {
        // Create a network profile so the LCN gate lets the boost flow open
        // instead of OnboardingContainer.
        await waitForAuthenticatedState(page, actors.learner);
    });

    test('Issue a badge to yourself', async ({ page }) => {
        await issueBadgeToSelf(page);

        await expect(page.getByText(TEST_CREDENTIAL_TITLE).first()).toBeVisible({
            timeout: 30_000,
        });
    });

    test('Issue a badge to someone else', async ({ page, browser, actors }) => {
        // Capture console errors for debugging
        const consoleErrors: string[] = [];
        page.on('console', msg => {
            if (msg.type() === 'error') consoleErrors.push(msg.text());
        });

        // User 1 is already authenticated with a network profile by beforeEach.

        // User 2: Authenticate and join the network
        const context2 = await browser.newContext({ ignoreHTTPSErrors: true });
        await mockDidKitWasmForContext(context2);
        const page2 = await context2.newPage();
        await waitForAuthenticatedState(page2, {
            seed: actors.recipient.seed,
            profileId: actors.recipient.profileId,
        });

        // User 1: Create a peer badge and send it to user 2.
        await openBoostAFriendBadgePicker(page);
        await personalizeTestBadge(page);

        await page.getByPlaceholder('Search people...').fill(actors.recipient.profileId);
        const recipientResult = page
            .getByRole('button')
            .filter({ hasText: actors.recipient.profileId })
            .first();
        await expect(recipientResult).toBeVisible({ timeout: 30_000 });
        await recipientResult.click();

        const sendBadgeButton = page.getByRole('button', { name: 'Send Badge', exact: true });
        await expect(sendBadgeButton).toBeEnabled();
        await sendBadgeButton.click();
        await expect(page.getByRole('heading', { name: 'Badge sent!' })).toBeVisible({
            timeout: 60_000,
        });

        // Log any console errors for debugging if the test fails later
        if (consoleErrors.length > 0) {
            log.info('Console errors during badge issuance:', consoleErrors);
        }

        // User 2: Navigate to notifications and claim the peer badge. The LC-1921
        // nav redesign removed the "Alerts" nav link — notifications now live at
        // the /notifications route (reached via the NotificationButton icon).
        await page2.goto('/notifications');

        // Claim the badge
        await page2.getByRole('button', { name: /claim/i }).click({ timeout: 30_000 });

        // The claim modal opens with the credential card, the details sidebar and
        // the Close/Accept footer all rendered, so assert the right credential is
        // on screen and then accept it — which is what a recipient actually does.
        //
        // LC-2071 exposes the card as a labeled group rather than a role="button":
        // a clickable card must not also contain focusable controls (the issuer
        // badge), which axe reports as a serious `nested-interactive` violation.
        //
        // Deliberately no card click and no "Details" click before accepting.
        // Both were no-ops that only introduced flake:
        //   - the card's centre point is the "Unknown Issuer" badge, so clicking
        //     the card opens CredentialIssuerPopover — an aria-modal overlay that
        //     then intercepts every later click;
        //   - the "Details" tab is already aria-selected, and it sits directly
        //     under the "Boost Received" toast that fires as the badge arrives.
        const credentialCard = page2.getByRole('group', {
            name: new RegExp(TEST_CREDENTIAL_TITLE),
        });
        await expect(credentialCard).toBeVisible({ timeout: 30_000 });

        const acceptButton = page2.getByRole('button', { name: 'Accept' });
        await expect(acceptButton).toBeEnabled({ timeout: 30_000 });
        await acceptButton.click({ timeout: 30_000 });

        // LC-2088 presents the recipient's connection nudge immediately after the claim modal
        // closes. It supersedes the short-lived success toast and must be resolved before the
        // recipient can continue interacting with the wallet.
        const connectionPromptHeading = page2.getByRole('heading', {
            name: /^Connect with .+\?$/i,
        });
        await expect(connectionPromptHeading).toBeVisible({ timeout: 30_000 });

        await page2.getByRole('button', { name: 'Skip for Now', exact: true }).click();
        await expect(connectionPromptHeading).toBeHidden({ timeout: 30_000 });

        // User 2: Navigate to wallet and verify the badge via category
        await page2.goto('/wallet');
        await page2.waitForURL(/\/wallet/, { timeout: 30_000 });

        // Verify the Badges (social badge) category exists on User 2's wallet
        // (the LC-1919 Passport reorg renamed "Boosts" → "Badges").
        //
        // Resolve by role, not by a '[role="button"]' attribute selector: LC-2071
        // turned the category tile into a native <button>, which carries the
        // button role implicitly and so matches no such attribute.
        const badgesCategory = page2.getByRole('button', { name: /Badges/i });
        await expect(badgesCategory).toBeVisible({ timeout: 30_000 });

        // Click into the Badges category
        await badgesCategory.click();
        await page2.waitForURL(/\/socialBadges/, { timeout: 30_000 });

        // Verify the badge appears in User 2's Badges list
        await expect(page2.getByText(TEST_CREDENTIAL_TITLE).first()).toBeVisible({
            timeout: 30_000,
        });

        // Click the badge to open its detail view
        await page2
            .locator('.boost-generic-card-wrapper')
            .filter({ has: page2.getByText(TEST_CREDENTIAL_TITLE, { exact: true }) })
            .getByRole('button', { name: TEST_CREDENTIAL_TITLE })
            .click();

        // Assert on the active detail dialog, not hidden card faces or cached pages.
        const detailCard = page2.getByRole('dialog').getByRole('group', {
            name: TEST_CREDENTIAL_TITLE,
            exact: true,
        });
        await expect(detailCard).toBeVisible({ timeout: 30_000 });
        await expect(
            detailCard.getByRole('heading', { name: new RegExp(TEST_CREDENTIAL_TITLE) })
        ).toBeVisible({ timeout: 30_000 });
        await expect(detailCard.locator('.issued-by')).toBeVisible({ timeout: 30_000 });

        await context2.close();
    });
});
