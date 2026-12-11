import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// Render the real chart against entirely invented synthetic wages, without
// signing in, requesting provider data, or starting any backend services.
test.use({ viewport: { width: 375, height: 812 }, hasTouch: true });

for (const locale of ['en', 'ar']) {
    for (const width of [1180, 375, 320]) {
        test(`career salary persistence and alignment: ${locale} ${width} @mocked`, async ({
            page,
        }) => {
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
                    body: `export const useLocale = () => '${locale}';`,
                })
            );
            await page.route('**/__wage_percentile_test__', route =>
                route.fulfill({
                    contentType: 'text/html',
                    body: `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head>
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
                        import { AiPathwayCareerSalaries } from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayCareerSalaries.tsx';
                        import { setLocale } from '/src/paraglide/runtime.js';
                        setLocale('${locale}', {reload:false});
                        import { buildWagePresentation } from '/src/pages/ai-pathways/ai-pathway-careers/wage-presentation.helpers.ts';
                        import { SYNTHETIC_WAGE_OCCUPATION as fixture } from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                        const Parent = () => {
                            const [data, setData] = React.useState(fixture);
                            const [tick, setTick] = React.useState(0);
                            React.useEffect(() => {
                                const update = event => {
                                    setTick(n => n + 1);
                                    if (event.detail !== 'parent') setData(current => {
                                        const next = structuredClone(current);
                                        if (event.detail === 'changed') next.Wages.NationalWagesList[0].Median = '90000';
                                        return next;
                                    });
                                };
                                window.addEventListener('synthetic-wage-update', update);
                                return () => window.removeEventListener('synthetic-wage-update', update);
                            }, []);
                            return React.createElement('div', {'data-tick':tick},
                                React.createElement(AiPathwayCareerSalaries, {occupation:data}));
                        };
                        const ionic = Ionic.default ?? Ionic; ionic.setupIonicReact();
                        ReactDOM.createRoot(document.getElementById('root')).render(
                            React.createElement(ionic.IonApp, null,
                                React.createElement(ionic.IonContent, null,
                                    React.createElement('main', {id:'app-router', style:{padding:'140px 20px 20px'}},
                                        React.createElement(Parent))))
                        );
                    </script>
                </body></html>`,
                })
            );
            await page.setViewportSize({ width, height: 812 });
            await page.goto('/__wage_percentile_test__');
            const plot = page.getByTestId('percentile-plot');
            await expect(plot)
                .toBeVisible()
                .catch(error => {
                    throw new Error(errors.join('\n') || String(error));
                });
            const median = page.locator('[data-percentile="50"]');
            await median.locator('span').nth(1).click();
            const tooltip = page.getByRole('tooltip');
            await expect(tooltip).toBeVisible();
            const original = await tooltip.textContent();
            for (const mode of ['parent', 'refetch']) {
                await page.evaluate(
                    mode =>
                        window.dispatchEvent(
                            new CustomEvent('synthetic-wage-update', { detail: mode })
                        ),
                    mode
                );
                await expect(page.locator('[data-tick]')).toHaveAttribute(
                    'data-tick',
                    mode === 'parent' ? '1' : '2'
                );
                await expect(tooltip).toBeVisible();
                await expect(tooltip).toHaveText(original!);
            }
            await page.evaluate(() =>
                window.dispatchEvent(
                    new CustomEvent('synthetic-wage-update', { detail: 'changed' })
                )
            );
            await expect(tooltip).toHaveCount(0);
            await median.locator('span').nth(1).click();
            await expect(tooltip).toBeVisible();
            expect(await tooltip.textContent()).not.toBe(original);
            const summary = page.locator('.items-start.text-start.font-poppins');
            await expect(summary).toHaveCount(1);
            expect(await summary.evaluate(element => getComputedStyle(element).textAlign)).toBe(
                'start'
            );
            expect(await summary.evaluate(element => getComputedStyle(element).direction)).toBe(
                locale === 'ar' ? 'rtl' : 'ltr'
            );
            await expect(page.getByTestId('percentile-plot')).toHaveAttribute('dir', 'ltr');
            await expect(summary.locator('bdi').first()).toBeVisible();
            const overflow = await summary.evaluate(
                element => element.scrollWidth > element.clientWidth + 1
            );
            expect(overflow).toBe(false);
            expect(errors).toEqual([]);
        });
    }
}
