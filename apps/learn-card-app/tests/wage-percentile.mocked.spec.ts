import { expect, test } from '@playwright/test';

// Render the real chart against entirely invented synthetic wages, without
// signing in, requesting provider data, or starting any backend services.
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

for (const scenario of ['annual', 'hourly', 'tied', 'partial']) {
    test(`percentile touch/focus/layout sequence: ${scenario} @mocked`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        await page.route('**/src/i18n/index.tsx', route =>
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
                        import '/src/tailwind.css';
                        import { AiPathwayWagePercentileChart } from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayWagePercentileChart.tsx';
                        import { buildWagePresentation } from '/src/pages/ai-pathways/ai-pathway-careers/wage-presentation.helpers.ts';
                        import { SYNTHETIC_WAGE_OCCUPATION as fixture } from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                        const source = { ...fixture.Wages.NationalWagesList['${scenario}' === 'hourly' ? 1 : 0] };
                        if ('${scenario}' === 'tied') source.Pct25 = source.Pct75 = source.Median;
                        if ('${scenario}' === 'partial') delete source.Pct10;
                        const presentation = buildWagePresentation({ origin: 'supplied', source, referenceYear: fixture.Wages.WageYear });
                        ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(AiPathwayWagePercentileChart, { presentation, occupation: fixture.OnetTitle }));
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
        // Native taps dispatch pointer, focus and click events with real layout;
        // separate fireEvent.click calls do not expose the React update replay.
        await tapHead(50);
        expect(errors).toEqual([]);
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
        await tapHead(75);
        await expect(tooltip).toContainText('75th percentile');
        await tapHead(75);
        await expect(tooltip).toHaveCount(0);
        await tapHead(50);
        await page.keyboard.press('Escape');
        await expect(tooltip).toHaveCount(0);
        await expect(page.locator('[data-percentile="50"]')).toBeFocused();
        await page.keyboard.press('Tab');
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
        await median.locator('span').nth(1).hover();
        await expect(tooltip).toContainText('Median');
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
        await expect(plot).toBeVisible();
        expect(errors).toEqual([]);
    });
}
