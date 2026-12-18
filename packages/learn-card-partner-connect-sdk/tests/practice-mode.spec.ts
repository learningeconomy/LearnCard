import { resolve } from 'node:path';
import { expect, test, type Locator } from '@playwright/test';

const origin = 'http://localhost';
const pageHtml = `<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Partner app preview</title>
<main style="display:grid;place-content:center;gap:8px;height:100dvh">
    <h1>Partner app preview</h1>
    <button id="identity">Request identity</button>
    <button id="counter">Add a practice notice</button>
    <button id="launch">Open wallet</button>
</main>
<script type="module">
    import { createPartnerConnect } from '/partner-connect.esm.js';
    const sdk = createPartnerConnect({ mock: 'standalone' });
    let count = 0;
    document.querySelector('#identity').onclick = () => sdk.requestIdentity();
    document.querySelector('#counter').onclick = () => sdk.incrementCounter('points-' + ++count, 1);
    document.querySelector('#launch').onclick = () => sdk.launchFeature('/wallet');
</script>`;

const bounds = async (
    locator: Locator
): Promise<NonNullable<Awaited<ReturnType<Locator['boundingBox']>>>> => {
    await expect(locator).toBeVisible();
    // The HUD can re-render after it first becomes visible. Retry the measurement
    // itself so a briefly detached element does not produce a null bounding box.
    let box: Awaited<ReturnType<Locator['boundingBox']>> = null;
    await expect
        .poll(async () => {
            box = await locator.boundingBox();
            return box;
        })
        .not.toBeNull();
    return box!;
};

test.use({ viewport: { width: 1024, height: 600 } });

test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route(origin + '/', route =>
        route.fulfill({ contentType: 'text/html', body: pageHtml })
    );
    await page.route(origin + '/partner-connect.esm.js', route =>
        route.fulfill({ path: resolve(__dirname, '../dist/partner-connect.esm.js') })
    );
    await page.goto(origin);
    await page.getByRole('button', { name: 'Request identity' }).click();
});

test('keeps the Practice mode panel and notices in separate lanes across a resize', async ({
    page,
}, testInfo) => {
    const pill = page.getByRole('button', { name: /Show details/ });
    const panel = page.locator('.lc-mock-hud-card');
    const notices = page.getByRole('status');
    const visibleToasts = notices.locator('.lc-mock-toast:not(.lc-mock-toast--publish)').filter({
        visible: true,
    });
    const addNotice = page.getByRole('button', { name: 'Add a practice notice' });
    await addNotice.click();
    await addNotice.click();
    await expect(visibleToasts).toHaveCount(3);
    await page.setViewportSize({ width: 640, height: 480 });
    await expect(visibleToasts).toHaveCount(1);
    await page.setViewportSize({ width: 1024, height: 600 });
    await page.getByRole('button', { name: 'Open wallet' }).click();
    await expect(notices.getByText('Publish to LearnCard', { exact: true })).toBeVisible();
    await pill.click();
    await expect(panel).toHaveCSS('animation-name', 'none');
    expect((await bounds(panel)).x).toBe(20);
    const defaultNotice = await bounds(notices);
    expect(defaultNotice.x + defaultNotice.width).toBe(1004);

    const move = page.getByRole('button', { name: /Move Practice mode to/ });
    await move.focus();
    await move.press('Space'); // top-left
    await move.press('Enter'); // top-right
    await move.press('Space'); // bottom-right
    await expect(move).toBeFocused();
    const movedPanel = await bounds(panel);
    expect(movedPanel.x + movedPanel.width).toBe(1004);
    expect((await bounds(notices)).x).toBe(20);
    await page.screenshot({ path: testInfo.outputPath('desktop-bottom-right.png') });

    await page.setViewportSize({ width: 641, height: 250 });
    const narrowDesktop = await bounds(panel);
    const desktopNotices = await bounds(notices);
    const header = panel.locator('.lc-mock-hud-header');
    expect(await header.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(move).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Minimize' })).toBeInViewport({ ratio: 1 });
    expect(narrowDesktop.x).toBeGreaterThan(desktopNotices.x + desktopNotices.width);
    expect(narrowDesktop.y + narrowDesktop.height).toBeLessThanOrEqual(230);
    expect(desktopNotices.y).toBeGreaterThanOrEqual(20);

    await page.setViewportSize({ width: 390, height: 480 });
    const bottom = await bounds(panel);
    const topNotice = await bounds(notices);
    expect(topNotice.y + topNotice.height).toBeLessThan(bottom.y);
    expect(bottom.y + bottom.height).toBe(468);
    await page.screenshot({ path: testInfo.outputPath('mobile-bottom-right.png') });

    await move.press('Space'); // bottom-left
    await move.press('Enter'); // top-left
    await page.setViewportSize({ width: 320, height: 240 });
    const top = await bounds(panel);
    const bottomNotice = await bounds(notices);
    expect(top.x).toBe(12);
    expect(top.x + top.width).toBeLessThanOrEqual(308);
    expect(top.y).toBe(12);
    expect(top.y + top.height).toBeLessThan(bottomNotice.y);
    expect(bottomNotice.y + bottomNotice.height).toBe(228);

    await page.getByRole('button', { name: 'Minimize' }).click();
    await page.reload();
    expect((await bounds(pill)).y).toBe(12);
});

test('matches the announced physical corners without changing RTL text direction', async ({
    page,
}) => {
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    const pill = page.getByRole('button', { name: /Show details/ });
    const notices = page.getByRole('status');
    expect((await bounds(pill)).x).toBe(20);
    const initial = await bounds(notices);
    expect(initial.x + initial.width).toBe(1004);
    await pill.click();
    const panel = page.locator('.lc-mock-hud-card');
    await expect(panel).toHaveCSS('direction', 'rtl');
    await expect(notices).toHaveCSS('direction', 'rtl');

    for (const corner of ['top left', 'top right', 'bottom right', 'bottom left']) {
        await page.getByRole('button', { name: `Move Practice mode to ${corner}` }).press('Enter');
        const card = await bounds(panel);
        const stack = await bounds(notices);
        const left = corner.endsWith('left');
        expect(card.x).toBe(left ? 20 : 1004 - card.width);
        expect(card.y).toBe(corner.startsWith('top') ? 20 : 580 - card.height);
        expect(stack.x).toBe(left ? 1004 - stack.width : 20);
    }

    await page.setViewportSize({ width: 390, height: 480 });
    await page.getByRole('button', { name: 'Minimize' }).click();
    expect((await bounds(pill)).x).toBe(12);
});

for (const edge of ['top', 'bottom']) {
    test(`dismisses notices instead of replaying the entrance at the ${edge} of a phone`, async ({
        page,
    }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        if (edge === 'bottom') {
            await page.getByRole('button', { name: /Show details/ }).click();
            await page.getByRole('button', { name: /Move Practice mode to/ }).press('Enter');
        }
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.getByRole('button', { name: 'Open wallet' }).press('Enter');
        const prompt = page.getByRole('status').locator('.lc-mock-toast--publish');
        await expect(prompt).toHaveCSS(
            'animation-name',
            edge === 'top' ? 'lc-mock-in-top' : 'lc-mock-in'
        );

        // Read the exit style synchronously before the dismissal timer removes the prompt.
        const exit = await prompt.evaluate(el => {
            el.querySelector('button')!.click();
            return getComputedStyle(el).animationName;
        });
        expect(exit).toBe('lc-mock-out');
        await expect(prompt).toHaveCount(0);
    });
}

test('keeps the live region accessible between notices without taking space', async ({ page }) => {
    await page.clock.install();
    await page.reload();
    await page.getByRole('button', { name: 'Request identity' }).click();
    const status = page.getByRole('status');
    await expect(status).toContainText('practice profile');
    await page.clock.fastForward(10_000);
    await page.clock.fastForward(250);
    await expect(status).toBeEmpty();
    await expect(status).toHaveCSS('height', '0px');

    await page.getByRole('button', { name: 'Add a practice notice' }).click();
    await expect(status.getByText('points-1')).toBeInViewport();
});

test('keeps the latest notice in view past the publish prompt on either edge', async ({ page }) => {
    const notices = page.getByRole('status');
    const add = page.getByRole('button', { name: 'Add a practice notice' });
    await page.getByRole('button', { name: 'Open wallet' }).click();
    await expect(notices.getByText('Ready to publish')).toBeVisible();
    await page.getByRole('button', { name: /Show details/ }).click();
    await page.setViewportSize({ width: 390, height: 340 });

    for (const [key, delta] of [
        ['points-1', 300],
        ['points-2', -300],
    ] as const) {
        const latest = notices.locator('.lc-mock-toast').filter({ hasText: key });
        await add.press('Enter');
        await expect(latest).toBeInViewport({ ratio: 1 });
        await latest.hover();
        await page.mouse.wheel(0, delta);
        await expect(notices.getByText('Ready to publish')).toBeInViewport();
        await expect(latest).not.toBeInViewport({ ratio: 1 });
        await page.getByRole('button', { name: 'Request identity' }).press('Enter');
        await expect(notices.getByText(/using a practice profile/i)).toBeInViewport({ ratio: 1 });
        await page.getByRole('button', { name: /Move Practice mode to/ }).press('Enter');
    }

    await page.setViewportSize({ width: 1024, height: 200 });
    await add.press('Enter');
    await expect(notices.getByText('points-3')).toBeInViewport({ ratio: 1 });
});

test('lets the partner page receive clicks between notices and in the gutter', async ({ page }) => {
    await page.getByRole('button', { name: 'Add a practice notice' }).click();
    const notices = page.getByRole('status');
    const toast = await bounds(notices.locator('.lc-mock-toast').filter({ hasText: 'points-1' }));
    const x = toast.x + toast.width / 2;
    for (const y of [toast.y - 5, toast.y + toast.height + 4]) {
        expect(
            await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.tagName, { x, y })
        ).toBe('MAIN');
    }
});

test('keeps all four corners inside device safe areas', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Safe area override uses Chromium CDP');
    await page.getByRole('button', { name: 'Open wallet' }).click();
    await page.setViewportSize({ width: 393, height: 400 });
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setSafeAreaInsetsOverride', {
        insets: { top: 47, right: 29, bottom: 34, left: 31 },
    });
    await page.getByRole('button', { name: /Show details/ }).click();
    const panel = page.locator('.lc-mock-hud-card');
    const move = page.getByRole('button', { name: /Move Practice mode to/ });
    for (const edge of ['bottom', 'top', 'top', 'bottom']) {
        const card = await bounds(panel);
        const toast = await bounds(page.getByRole('status'));
        for (const box of [card, toast]) {
            expect(box.x).toBeGreaterThanOrEqual(31);
            expect(box.x + box.width).toBeLessThanOrEqual(393 - 29);
            expect(box.y).toBeGreaterThanOrEqual(47);
            expect(box.y + box.height).toBeLessThanOrEqual(400 - 34);
        }
        if (edge === 'top') expect(card.y + card.height).toBeLessThan(toast.y);
        else expect(toast.y + toast.height).toBeLessThan(card.y);
        await move.press('Enter');
    }
});
