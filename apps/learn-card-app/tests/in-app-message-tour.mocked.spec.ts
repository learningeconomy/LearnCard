import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/mocked-test';
import { TEST_USER_PROFILE_ID } from './constants';
import { installNetwork } from './mocks/network';
import { waitForAuthenticatedState } from './test.helpers';

// Compare the rendered cutout with the active DOM, including the final frame of its transition.
const expectSpotlight = async (page: Page, anchor: string): Promise<void> => {
    await expect
        .poll(() =>
            page.evaluate(id => {
                const cutout = document.querySelector<SVGRectElement>(
                    '[data-iam-tour] mask rect[rx]'
                );
                const svg = cutout?.ownerSVGElement;
                const matrix = svg?.getScreenCTM();
                if (!cutout || !matrix) return false;
                // A rect inside <defs>/<mask> is not a rendered viewport element.
                // Firefox doesn't reliably expose its screen CTM. The mask uses
                // userSpaceOnUse, so map its animated geometry and Motion's CSS
                // translation through the rendered root SVG instead.
                const transform = getComputedStyle(cutout).transform;
                const translation =
                    transform === 'none'
                        ? new DOMMatrixReadOnly()
                        : new DOMMatrixReadOnly(transform);
                const x = cutout.x.baseVal.value;
                const y = cutout.y.baseVal.value;
                const width = cutout.width.baseVal.value;
                const height = cutout.height.baseVal.value;
                const start = new DOMPoint(x, y)
                    .matrixTransform(translation)
                    .matrixTransform(matrix);
                const end = new DOMPoint(x + width, y + height)
                    .matrixTransform(translation)
                    .matrixTransform(matrix);
                return Array.from(document.querySelectorAll(`[data-iam-anchor="${id}"]`)).some(
                    el => {
                        const r = el.getBoundingClientRect();
                        return (
                            r.width > 0 &&
                            r.height > 0 &&
                            Math.abs(start.x - r.left + 8) < 2 &&
                            Math.abs(start.y - r.top + 8) < 2 &&
                            Math.abs(end.x - r.right - 8) < 2 &&
                            Math.abs(end.y - r.bottom - 8) < 2
                        );
                    }
                );
            }, anchor)
        )
        .toBe(true);
};

test.describe('Guided spotlight tour @mocked', () => {
    test.use({
        featureFlags: {
            inAppMessagesV2: {
                value: {
                    messages: [
                        {
                            id: 'passport-tour',
                            presentation: 'tour',
                            title: 'Explore your Passport',
                            tour: {
                                steps: [
                                    {
                                        anchor: 'wallet.category.achievement',
                                        route: '/passport',
                                        title: 'Your achievements',
                                    },
                                    {
                                        anchor: 'nav.apps',
                                        route: '/launchpad',
                                        title: 'Find your apps',
                                    },
                                    {
                                        anchor: 'wallet.category.learning-history',
                                        route: '/passport',
                                        title: 'Open your learning history',
                                    },
                                ],
                            },
                        },
                    ],
                },
            },
        },
    });
    for (const [name, width, height] of [
        ['desktop', 1280, 800],
        ['mobile', 390, 844],
    ] as const) {
        test(`highlights real controls across routes on ${name}`, async ({ page }, testInfo) => {
            await page.setViewportSize({ width, height });
            await page.emulateMedia({
                reducedMotion: name === 'mobile' ? 'reduce' : 'no-preference',
            });
            await installNetwork(page);
            await waitForAuthenticatedState(page, {
                path: '/passport',
                nextPath: '/passport',
                waitUntil: 'commit',
                profileId: TEST_USER_PROFILE_ID,
            });
            const tour = page.getByRole('dialog');
            await expect(tour.getByRole('heading', { name: 'Your achievements' })).toBeVisible({
                timeout: 30000,
            });
            await expectSpotlight(page, 'wallet.category.achievement');
            const screenshot = testInfo.outputPath('passport-spotlight.png');
            await page.screenshot({ path: screenshot });
            await testInfo.attach('Passport spotlight', {
                path: screenshot,
                contentType: 'image/png',
            });
            const first = page
                .locator('[data-iam-anchor="wallet.category.achievement"]:visible')
                .first();
            const box = await first.boundingBox();
            expect(box).toBeTruthy();
            await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
            await expect(page).toHaveURL(/\/passport$/);
            await tour.getByRole('button', { name: 'Next' }).click();
            await expect(page).toHaveURL(/\/launchpad$/);
            await expect(tour.getByRole('heading', { name: 'Find your apps' })).toBeVisible();
            await expectSpotlight(page, 'nav.apps');
            await page.setViewportSize({ width: height, height: width });
            await expectSpotlight(page, 'nav.apps');
            await expect(tour.getByRole('button', { name: 'Skip' })).toBeInViewport();
            await tour.getByRole('button', { name: 'Next' }).click();
            await expect(tour.getByText('3 of 3')).toBeVisible();
            await expectSpotlight(page, 'wallet.category.learning-history');
            await expect(tour.getByRole('button', { name: 'Done' })).toBeInViewport();
            await page
                .locator('[data-iam-anchor="wallet.category.learning-history"]:visible')
                .first()
                .click();
            await expect(page).toHaveURL(/\/learninghistory$/);
            await expect(tour).toHaveCount(0);
        });
    }
});
