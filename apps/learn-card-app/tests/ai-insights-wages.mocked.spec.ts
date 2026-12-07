import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

test.use({ hasTouch: true });

// Real wage components with synthetic inputs and service hooks stubbed at the
// module boundary. Never boot the guarded AI Insights route or request provider data.
for (const scenario of ['annual', 'hourly', 'partial', 'missing-hourly'] as const) {
    test(`AI Insights supplied wages: ${scenario} @mocked`, async ({ page }) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('requestfailed', request =>
            errors.push(`Request failed: ${new URL(request.url()).pathname}`)
        );
        const locale = test.info().project.name.includes('rtl') ? 'ar' : 'en';
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (
                url.protocol.startsWith('http') &&
                url.origin !==
                    new URL(
                        page.url() === 'about:blank' ? test.info().project.use.baseURL! : page.url()
                    ).origin
            )
                return route.abort();
            // These package styles live in the workspace dependency directory,
            // not the app's node_modules URL. Inject the installed CSS unchanged.
            if (url.pathname.startsWith('/node_modules/@ionic/react/css/')) {
                const css = await readFile(
                    require.resolve(`@ionic/react/css/${url.pathname.split('/').pop()}`),
                    'utf8'
                );
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: `const style = document.createElement('style'); style.textContent = ${JSON.stringify(css)}; document.head.append(style);`,
                });
            }
            if (url.pathname.endsWith('/packages/learn-card-base/src/index.ts')) {
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: `
                    import React from '/node_modules/.vite/deps/react.js';
                    import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                    export const ModalTypes = {None: 'none', BottomSheet: 'sheet'};
                    export const useDeviceTypeByWidth = () => ({isMobile: innerWidth < 768});
                    const close = () => { window.__sheetRoot?.unmount(); document.getElementById('role-sheet')?.remove(); };
                    export const useModal = () => ({ closeModal: close, newModal: node => {
                        const host = document.createElement('div'); host.id = 'role-sheet'; host.setAttribute('role', 'dialog'); host.setAttribute('aria-label', 'Synthetic role sheet');
                        host.style.cssText = 'position:fixed;inset:20% 8px auto;z-index:10000;background:white;border-radius:20px;padding:12px;max-height:75vh;overflow:auto';
                        document.body.append(host); window.__sheetRoot = ReactDOM.createRoot(host); window.__sheetRoot.render(node);
                    }});
                    export const toTitleCase = value => value;
                    export const useSalariesForKeyword = () => ({data: {LocationsList: window.__wageLocations}, isLoading:false});
                    export const useOccupationDetailsForKeyword = () => ({data:window.__wageRoles,isLoading:false,isFetching:false});
                    export const fetchOccupationDetailsForKeyword = async () => window.__wageRoles;
                    export const SearchInput = ({value,onChange,placeholder}) => React.createElement('input', {value, 'aria-label':placeholder, placeholder,onChange:e=>onChange(e.target.value),style:{width:'100%',padding:'8px',color:'#18224E',background:'white'}});
                `,
                });
            }
            if (url.pathname.includes('/@tanstack_react-query.js'))
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: 'export const useQueries = () => [];',
                });
            if (url.pathname === '/src/i18n/index.tsx')
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: `export const useLocale = () => '${locale}';`,
                });
            if (url.pathname !== '/__ai_insights_wages__') return route.continue();
            return route.fulfill({
                contentType: 'text/html',
                body: `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head>
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <script type="module">import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;</script>
                <script type="module" src="/@vite/client"></script>
                </head><body><div id="root"></div><script type="module">
                import React from '/node_modules/.vite/deps/react.js';
                import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                import * as Ionic from '/node_modules/.vite/deps/@ionic_react.js';
                import '/node_modules/@ionic/react/css/core.css';
                import '/node_modules/@ionic/react/css/normalize.css';
                import '/node_modules/@ionic/react/css/structure.css';
                import '/node_modules/@ionic/react/css/typography.css';
                import '/src/theme/variables.css'; import '/src/tailwind.css'; import '/src/index.scss';
                import {setLocale} from '/src/paraglide/runtime.js';
                import Widget from '/src/pages/ai-insights/AiInsightsAverageSalaryBox.tsx';
                import Market from '/src/pages/ai-insights/AiInsightsMarketComparisonBox.tsx';
                import Locations from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayTopPayLocations.tsx';
                import {SYNTHETIC_WAGE_OCCUPATION as fixture} from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                setLocale('${locale}', {reload:false});
                const ionic = Ionic.default ?? Ionic; ionic.setupIonicReact();
                const rows = fixture.Wages.NationalWagesList.map(row=>({...row}));
                if ('${scenario}' === 'partial') rows[0].Pct25 = '';
                if ('${scenario}' === 'missing-hourly') rows.pop();
                const occupation = {...fixture,Wages:{...fixture.Wages,NationalWagesList:rows}};
                const other = {...occupation,OnetCode:'synthetic-other',OnetTitle:'Other synthetic role'};
                window.__wageRoles = [occupation,other];
                window.__wageLocations = ['Synthetic high location','Synthetic low location'].map((LocationName,index)=>({LocationName,OccupationList:[{WageInfo:rows.map(row=>({...row,Pct90:index===0?row.Pct90:row.Median}))}]}));
                const salaryType = '${scenario}'.includes('hourly') ? 'per_hour' : 'per_year';
                const section=(id,child)=>React.createElement('section',{'data-testid':id,className:'w-full min-w-0 bg-white rounded-[20px] p-3'},child);
                ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(ionic.IonApp,null,React.createElement(ionic.IonContent,null,
                    React.createElement('main',{className:'w-full max-w-[600px] mx-auto p-3 space-y-5 font-poppins',style:{background:'#EFF0F5'}},
                        React.createElement('h1',{className:'text-sm text-grayscale-700'},'Synthetic wage verification'),
                        section('salary-widget',React.createElement(Widget,{professionalTitle:fixture.OnetTitle,occupation,suggestedOccupations:window.__wageRoles,salaryType})),
                        section('market',React.createElement(Market,{professionalTitle:fixture.OnetTitle,occupation,salaryType,salaryData:{salary:salaryType==='per_hour'?'31.75':'85000',salaryType}})),
                        section('locations',React.createElement(Locations,{occupation,salaryType,compact:true}))
                    ))));
                </script></body></html>`,
            });
        });
        await page.goto('/__ai_insights_wages__');
        const widget = page.getByTestId('salary-widget');
        await expect(widget)
            .toBeVisible()
            .catch(error => {
                throw new Error(errors.join('\n') || String(error));
            });
        const capture = async (surface: string): Promise<void> => {
            if (scenario !== 'annual' || !process.env.LC_WAGE_REVIEW_DIR) return;
            await page.screenshot({
                path: `${process.env.LC_WAGE_REVIEW_DIR}/${test.info().project.name}-${surface}.png`,
            });
        };
        await capture('salary-widget');
        if (scenario === 'missing-hourly') {
            await expect(widget.getByTestId('percentile-plot')).toHaveCount(0);
            await expect(
                page.getByTestId('market').getByTestId('market-comparison-scale')
            ).toHaveCount(0);
        } else {
            const median = widget.locator('[data-percentile="50"]');
            await median.scrollIntoViewIfNeeded();
            const point = await median
                .locator('span')
                .nth(1)
                .evaluate(element => {
                    const r = element.getBoundingClientRect();
                    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
                });
            await page.touchscreen.tap(point.x, point.y);
            await expect(page.getByRole('tooltip')).toBeVisible();
            expect(
                (
                    await new AxeBuilder({ page })
                        .include('[data-testid="salary-widget"]')
                        .include('[role="tooltip"]')
                        .analyze()
                ).violations
            ).toEqual([]);
            await page.keyboard.press('Escape');
            await expect(page.getByRole('tooltip')).toHaveCount(0);
            await expect(median).toBeFocused();
            const help = widget.locator('button[aria-haspopup="dialog"]');
            await help.click();
            await expect(page.locator('ion-popover')).toBeVisible();
            await expect(page.locator('ion-popover')).toContainText(
                locale === 'ar'
                    ? 'يتقاضى نصف العاملين على الأقل'
                    : 'At least half of workers earn at or below the median'
            );
            await page.keyboard.press('Escape');
            await expect(page.locator('ion-popover')).not.toBeVisible();
            await expect(help).toBeFocused();
            if (scenario === 'partial')
                await expect(page.getByTestId('market-comparison-scale')).toHaveCount(0);
            else await expect(page.getByTestId('market-comparison-scale')).toBeVisible();
        }
        await widget.locator('button[aria-expanded]').first().click();
        const role = page.getByRole('button', { name: /Other synthetic role/ });
        await expect(role).toBeVisible();
        if (scenario !== 'missing-hourly') {
            const figure = widget.locator('figure');
            const menu =
                page.viewportSize()!.width < 768
                    ? page.locator('#role-sheet')
                    : widget.locator('.absolute.top-full');
            await menu.getByRole('textbox').click();
            const covered = await menu.evaluate(element => {
                const bounds = element.getBoundingClientRect();
                const chart = document.querySelector('[data-testid="salary-widget"] figure')!;
                const points = [...chart.querySelectorAll('[data-percentile]')]
                    .flatMap(button => {
                        const spans = button.querySelectorAll('span');
                        return [spans[0], spans[1], button].map(node => {
                            const r = node.getBoundingClientRect();
                            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
                        });
                    })
                    .filter(
                        point =>
                            point.x >= bounds.left &&
                            point.x <= bounds.right &&
                            point.y >= bounds.top &&
                            point.y <= bounds.bottom &&
                            point.y >= 0 &&
                            point.y < innerHeight
                    );
                return {
                    count: points.length,
                    blocked: points.every(point =>
                        element.contains(document.elementFromPoint(point.x, point.y))
                    ),
                };
            });
            // Require actual overlap: this catches painting AND interactive hit-area leaks.
            expect(covered.count).toBeGreaterThan(0);
            expect(covered.blocked).toBe(true);
            const menuBox = (await menu.boundingBox())!;
            const chartBox = (await figure.boundingBox())!;
            const x = Math.max(menuBox.x + 12, chartBox.x, 0);
            const y = Math.max(menuBox.y + 12, chartBox.y, 0);
            const right = Math.min(
                menuBox.x + menuBox.width - 12,
                chartBox.x + chartBox.width,
                page.viewportSize()!.width
            );
            const bottom = Math.min(
                menuBox.y + menuBox.height - 12,
                chartBox.y + chartBox.height,
                page.viewportSize()!.height
            );
            expect(right - x).toBeGreaterThan(0);
            expect(bottom - y).toBeGreaterThan(0);
            const clip = { x, y, width: right - x, height: bottom - y };
            // An opaque menu must paint identically with the covered chart hidden.
            // This catches visual leaks even when inert already prevents hit-testing.
            const painted = await page.screenshot({ clip, animations: 'disabled' });
            await figure.evaluate(element => (element.style.visibility = 'hidden'));
            const coveredPaint = await page.screenshot({ clip, animations: 'disabled' });
            await figure.evaluate(element => (element.style.visibility = ''));
            expect(painted.equals(coveredPaint)).toBe(true);
            await expect(page.getByRole('tooltip')).toHaveCount(0);
            expect(await figure.evaluate(element => (element as HTMLElement).inert)).toBe(true);
        }
        expect(
            (
                await new AxeBuilder({ page })
                    .include('[data-testid="salary-widget"]')
                    .include('#role-sheet')
                    .analyze()
            ).violations
        ).toEqual([]);
        await capture('role-menu');
        await role.focus();
        await page.keyboard.press('Enter');
        await expect(widget.getByText('Other synthetic role', { exact: true })).toBeVisible();
        if (scenario !== 'missing-hourly')
            expect(
                await widget.getByRole('figure').evaluate(element => (element as HTMLElement).inert)
            ).toBe(false);
        await page.getByTestId('market').scrollIntoViewIfNeeded();
        await capture('market-comparison');
        await page.getByTestId('locations').scrollIntoViewIfNeeded();
        await capture('top-pay-locations');
        expect(
            (
                await new AxeBuilder({ page })
                    .include('[data-testid="market"]')
                    .include('[data-testid="locations"]')
                    .analyze()
            ).violations
        ).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
            true
        );
        expect(await page.getByTestId('market').innerText()).not.toContain('$');
        expect(await page.getByTestId('locations').innerText()).not.toContain('$');
        expect(errors).toEqual([]);
    });
}
