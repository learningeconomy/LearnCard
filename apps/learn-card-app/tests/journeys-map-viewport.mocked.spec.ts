import { expect, test, type Page } from '@playwright/test';

const fixture = '/tests/fixtures/journeys-map/index.html';

const offsetFromCanvasCenter = async (page: Page, nodeId: string) => {
    const canvas = await page.locator('#canvas').boundingBox();
    const node = await page.locator(`.react-flow__node[data-id="${nodeId}"]`).boundingBox();
    if (!canvas || !node) return null;
    return {
        x: node.x + node.width / 2 - (canvas.x + canvas.width / 2),
        y: node.y + node.height / 2 - (canvas.y + canvas.height / 2),
    };
};

const expectCentered = async (page: Page, nodeId: string) => {
    await expect
        .poll(async () => {
            const offset = await offsetFromCanvasCenter(page, nodeId);
            return offset !== null && Math.abs(offset.x) < 2 && Math.abs(offset.y) < 2;
        })
        .toBe(true);
};

for (const width of [1000, 375]) {
    test(`@mocked Journeys map waits for real ${width}px canvas dimensions`, async ({ page }) => {
        // Older browsers/WebViews without checkVisibility trigger React Flow's
        // 500x500 fallback when the hidden map is first measured.
        await page.addInitScript(() => {
            Object.defineProperty(Element.prototype, 'checkVisibility', {
                configurable: true,
                value: undefined,
            });
        });
        await page.goto(`${fixture}?hidden&width=${width}`);
        const state = page.getByTestId('flow-state');
        await expect(state).toHaveAttribute('data-ready', 'true');
        await expect(state).toHaveAttribute('data-width', '500');
        await expect(state).toHaveAttribute('data-height', '500');

        await page.locator('#toggle').click();
        await expect(state).toHaveAttribute('data-width', String(width));
        await expect(state).toHaveAttribute('data-height', '600');
        await expectCentered(page, 'first');

        // Move the map through the same drag gesture as a learner, then hide
        // and reveal it. Its viewport should not snap back to the focus node.
        const canvas = await page.locator('#canvas').boundingBox();
        if (!canvas) throw new Error('Map canvas is not visible');
        await page.mouse.move(canvas.x + 40, canvas.y + 40);
        await page.mouse.down();
        await page.mouse.move(canvas.x + 100, canvas.y + 90, { steps: 5 });
        await page.mouse.up();
        const viewport = page.locator('.react-flow__viewport');
        const pannedTransform = await viewport.evaluate(element => element.style.transform);
        const pannedOffset = await offsetFromCanvasCenter(page, 'first');
        expect(pannedOffset && Math.abs(pannedOffset.x)).toBeGreaterThan(20);
        await page.locator('#toggle').click();
        await expect(state).toHaveAttribute('data-width', '500');
        await expect(state).toHaveAttribute('data-height', '500');
        await page.locator('#toggle').click();
        await expect(state).toHaveAttribute('data-width', String(width));
        // Sample through the animation window so a delayed recenter cannot
        // pass just because React has not processed the reveal yet.
        const transforms = await viewport.evaluate(async element => {
            const values = new Set<string>();
            const start = performance.now();
            await new Promise<void>(resolve => {
                const sample = () => {
                    values.add((element as HTMLElement).style.transform);
                    if (performance.now() - start >= 800) resolve();
                    else requestAnimationFrame(sample);
                };
                requestAnimationFrame(sample);
            });
            return Array.from(values);
        });
        expect(transforms).toEqual([pannedTransform]);
        await expect
            .poll(async () => (await offsetFromCanvasCenter(page, 'first'))?.x)
            .toBeCloseTo(pannedOffset!.x, 0);

        // A genuinely new focus must still center after a hidden interval.
        await page.locator('#toggle').click();
        await expect(state).toHaveAttribute('data-width', '500');
        await page.locator('#focus').click();
        await page.locator('#toggle').click();
        await expectCentered(page, 'second');
    });
}
