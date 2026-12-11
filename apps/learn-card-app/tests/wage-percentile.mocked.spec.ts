import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Render the real chart against entirely invented synthetic wages, without
// signing in, requesting provider data, or starting any backend services.
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

for (const scenario of ['annual', 'hourly', 'tied', 'partial']) {
    test(`percentile touch/focus/layout sequence: ${scenario} @mocked`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/node_modules/@ionic/react/css/*.css', async route => {
            const file = new URL(route.request().url()).pathname.split('/').pop();
            const css = await readFile(require.resolve(`@ionic/react/css/${file}`), 'utf8');
            await route.fulfill({
                contentType: 'application/javascript',
                body: `const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style);`,
            });
        });
        await page.route('**/src/i18n/index.tsx*', route =>
            route.fulfill({
                contentType: 'application/javascript',
                body: 'export const useLocale = () => "en";',
            })
        );
        await page.route('**/__wage_percentile_test__', route =>
            route.fulfill({
                contentType: 'text/html',
                body: `<!doctype html><html lang="en"><head>
                    <meta name="viewport" content="width=device-width,initial-scale=1">
                    <script type="module">
                        import RefreshRuntime from '/@react-refresh';
                        RefreshRuntime.injectIntoGlobalHook(window);
                        window.$RefreshReg$ = () => {};
                        window.$RefreshSig$ = () => type => type;
                        window.__vite_plugin_react_preamble_installed__ = true;
                    </script>
                    <script type="module" src="/@vite/client"></script>
                </head><body style="margin:0"><main id="root" style="padding:20px"></main>
                    <script type="module">
                        import React from '/node_modules/.vite/deps/react.js';
                        import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                        import * as Ionic from '/node_modules/.vite/deps/@ionic_react.js';
                        import '/node_modules/@ionic/react/css/core.css';
                        import '/node_modules/@ionic/react/css/structure.css';
                        import '/src/tailwind.css';
                        import '/src/index.scss';
                        import { AiPathwayWagePercentileChart } from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayWagePercentileChart.tsx';
                        import { buildWagePresentation } from '/src/pages/ai-pathways/ai-pathway-careers/wage-presentation.helpers.ts';
                        import { SYNTHETIC_WAGE_OCCUPATION as fixture } from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                        const source = { ...fixture.Wages.NationalWagesList['${scenario}' === 'hourly' ? 1 : 0] };
                        if ('${scenario}' === 'tied') source.Pct25 = source.Pct75 = source.Median;
                        if ('${scenario}' === 'partial') delete source.Pct10;
                        const presentation = buildWagePresentation({ origin: 'supplied', source, referenceYear: fixture.Wages.WageYear });
                        const ionic = Ionic.default ?? Ionic; ionic.setupIonicReact();
                        ReactDOM.createRoot(document.getElementById('root')).render(
                            React.createElement(ionic.IonApp, null,
                                React.createElement(ionic.IonContent, null,
                                    React.createElement('main', {id:'app-router', style:{padding:'140px 20px 20px'}},
                                        React.createElement('div', {'data-testid':'chart-scroller', style:{height:220,overflow:'auto'}},
                                            React.createElement(AiPathwayWagePercentileChart, { presentation, occupation: fixture.OnetTitle }),
                                            React.createElement('div', {style:{height:600}})),
                                        React.createElement('div', {style:{height:1200}}))))
                        );
                    </script>
                </body></html>`,
            })
        );
        await page.goto('/__wage_percentile_test__');
        const plot = page.getByTestId('percentile-plot');
        await expect(plot)
            .toBeVisible()
            .catch(error => {
                throw new Error(errors.join('\n') || String(error));
            });
        const tapHead = async (percentile: number): Promise<void> => {
            const point = await page
                .locator(`[data-percentile="${percentile}"] > span`)
                .nth(1)
                .evaluate(element => {
                    const rect = element.getBoundingClientRect();
                    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
                });
            await page.touchscreen.tap(point.x, point.y);
        };
        const tooltip = page.getByRole('tooltip');
        const focusPaint = (percentile: number) =>
            page.locator(`[data-percentile="${percentile}"]`).evaluate(element => {
                const style = getComputedStyle(element);
                return { outline: style.outlineStyle, shadow: style.boxShadow };
            });
        const expectPointerFocus = async (percentile: number): Promise<void> => {
            await expect(page.locator(`[data-percentile="${percentile}"]`)).toBeFocused();
            await expect
                .poll(() => focusPaint(percentile))
                .toEqual({ outline: 'none', shadow: 'none' });
        };
        // Native taps dispatch pointer, focus and click events with real layout;
        // separate fireEvent.click calls do not expose the React update replay.
        await tapHead(50);
        expect(errors).toEqual([]);
        await expectPointerFocus(50);
        await expect(tooltip).toContainText('Median');
        await expect(tooltip).toContainText(
            scenario === 'hourly' ? '31.75 per hour' : '85,000 per year'
        );
        await expect(plot).toBeVisible();
        const bubble = await tooltip.boundingBox();
        expect(bubble).not.toBeNull();
        expect(bubble!.x).toBeGreaterThanOrEqual(12);
        expect(bubble!.x + bubble!.width).toBeLessThanOrEqual(363);
        await tapHead(50);
        await expect(tooltip).toHaveCount(0);
        await tapHead(25);
        await expect(tooltip).toContainText('25th percentile');
        await expectPointerFocus(25);
        await tapHead(75);
        await expect(tooltip).toContainText('75th percentile');
        await expectPointerFocus(75);
        await tapHead(75);
        await expect(tooltip).toHaveCount(0);
        await tapHead(50);
        await page.keyboard.press('Escape');
        await expect.poll(() => focusPaint(50)).not.toEqual({ outline: 'none', shadow: 'none' });
        await expect(tooltip).toHaveCount(0);
        await expect(page.locator('[data-percentile="50"]')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('[data-percentile="75"]')).toBeFocused();
        await expect.poll(() => focusPaint(75)).not.toEqual({ outline: 'none', shadow: 'none' });
        await expect(tooltip).toContainText('75th percentile');
        await page.keyboard.press('Escape');
        await page.keyboard.press('Enter');
        await expect(tooltip).toContainText('75th percentile');
        await page.keyboard.press('Enter');
        await expect(tooltip).toHaveCount(0);
        await tapHead(50);
        await page.touchscreen.tap(2, 2);
        await expect(tooltip).toHaveCount(0);
        const median = page.locator('[data-percentile="50"]');
        const medianHead = median.locator('span').nth(1);
        // The head is still inside the viewport, but a nested scrollport clips it.
        await tapHead(50);
        const scroller = page.getByTestId('chart-scroller');
        await scroller.evaluate(element => {
            element.scrollTop = 100;
        });
        await expect
            .poll(async () => {
                const markerRect = await medianHead.boundingBox();
                const scrollRect = await scroller.boundingBox();
                return markerRect!.y + markerRect!.height < scrollRect!.y;
            })
            .toBe(true);
        expect((await medianHead.boundingBox())!.y).toBeGreaterThan(0);
        await expect(tooltip).toHaveCount(0);
        await scroller.evaluate(element => {
            element.scrollTop = 0;
        });
        await tapHead(50);
        await expect(tooltip).toBeVisible();

        // Ionic's actual shadow-DOM scroll container must dismiss the portal too.
        await page.locator('ion-content').evaluate(async element => {
            const scroll = await (
                element as HTMLElement & { getScrollElement(): Promise<HTMLElement> }
            ).getScrollElement();
            scroll.scrollTop = 500;
        });
        await expect(tooltip).toHaveCount(0);
        await page.locator('ion-content').evaluate(async element => {
            const scroll = await (
                element as HTMLElement & { getScrollElement(): Promise<HTMLElement> }
            ).getScrollElement();
            scroll.scrollTop = 0;
        });
        await medianHead.click();
        await expectPointerFocus(50);
        const head = await medianHead.boundingBox();
        await page.mouse.move(head!.x + head!.width / 2 + 1, head!.y + head!.height / 2);
        await medianHead.click();
        await expect(tooltip).toHaveCount(0);
        await medianHead.click();
        await page.mouse.move(2, 2);
        await medianHead.hover();
        await medianHead.click();
        await expect(tooltip).toHaveCount(0);

        // End the focused/pinned sequence before testing standalone mouse hover.
        await page.touchscreen.tap(2, 2);
        await median.locator('span').nth(1).hover();
        await expect(tooltip).toContainText('Median');
        await expect.poll(() => focusPaint(50)).toEqual({ outline: 'none', shadow: 'none' });
        if (scenario !== 'tied') {
            await median.locator('span').first().hover();
            await expect(tooltip).toContainText('Median');
        }
        await tooltip.hover();
        await expect(tooltip).toBeVisible();
        await page.mouse.move(2, 2);
        await expect(tooltip).toHaveCount(0);
        await page.getByText('View all percentiles').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('details')).toHaveAttribute('open');
        await expect(page.getByRole('term')).toHaveCount(scenario === 'partial' ? 4 : 5);
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('[data-percentile="90"]')).toBeFocused();
        await expect.poll(() => focusPaint(90)).not.toEqual({ outline: 'none', shadow: 'none' });
        await expect(plot).toBeVisible();
        expect(errors).toEqual([]);
    });
}
