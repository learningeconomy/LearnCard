import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.use({ hasTouch: true });

// Real wage components with synthetic inputs and service hooks stubbed at the
// module boundary. Never boot the guarded AI Insights route or request provider data.
for (const scenario of ['annual', 'hourly', 'partial', 'missing-hourly'] as const) {
    test(`AI Insights supplied wages: ${scenario} @mocked`, async ({ page }) => {
        const pageErrors: string[] = [];
        const failedRequests = new Map<string, string>();
        const loadedUrls = new Set<string>();
        page.on('pageerror', error => pageErrors.push(error.message));
        page.on('requestfailed', request =>
            failedRequests.set(
                request.url(),
                `Request failed: ${new URL(request.url()).pathname} (${
                    request.failure()?.errorText ?? 'unknown'
                })`
            )
        );
        page.on('response', response => {
            if (response.status() < 400) loadedUrls.add(response.url());
        });
        // On a cold dev server, Firefox cancels slow first-time module fetches
        // (NS_BINDING_ABORTED) and immediately re-requests them; the page then loads
        // normally. Only a request that never later succeeded is a real load failure.
        const errors = (): string[] => [
            ...pageErrors,
            ...[...failedRequests]
                .filter(([url]) => !loadedUrls.has(url))
                .map(([, message]) => message),
        ];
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
            if (url.pathname === '/src/theme/hooks/useTheme.tsx')
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: 'export default () => ({getIconSet:()=>({skill:()=>null})});',
                });
            if (url.pathname === '/src/helpers/globalSkillFrameworks.helpers.ts')
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: 'export const useGlobalSkillFrameworks=()=>[]; export const useGlobalSemanticSearchSkills=()=>({data:{records:[]}});',
                });
            if (url.pathname.endsWith('/AiPathwaysCareerDetails.tsx'))
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: `export {default} from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayCareerSalaries.tsx';`,
                });
            if (url.pathname.endsWith('/packages/learn-card-base/src/index.ts')) {
                return route.fulfill({
                    contentType: 'application/javascript',
                    body: `
                    import React from '/node_modules/.vite/deps/react.js';
                    import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                    export const ModalTypes = {None: 'none', BottomSheet: 'sheet', Right: 'right'}; export const CredentialCategoryEnum = {skill:'skill'};
                    export const useDeviceTypeByWidth = () => ({isMobile: innerWidth < 768});
                    const close = () => { window.__sheetRoot?.unmount(); document.getElementById('role-sheet')?.remove(); window.__drawerRoot?.unmount(); document.getElementById('salary-drawer')?.remove(); };
                    export const useModal = () => ({ closeModal: close, newModal: (node, options, layout) => {
                        if(layout?.desktop === 'right') {
                            const host=document.createElement('div');host.id='salary-drawer';host.setAttribute('role','dialog');host.setAttribute('aria-label','Synthetic career salary drawer');
                            host.style.cssText='position:fixed;inset:0 0 0 auto;width:min(600px,100vw);z-index:10000;background:white;overflow:auto;padding:20px';document.body.append(host);
                            window.__drawerRoot=ReactDOM.createRoot(host);window.__drawerRoot.render(node);return;
                        }
                        const host = document.createElement('div'); host.id = 'role-sheet'; host.setAttribute('role', 'dialog'); host.setAttribute('aria-label', 'Synthetic role sheet');
                        host.style.cssText = 'position:fixed;inset:20% 8px auto;z-index:10000;background:white;border-radius:20px;padding:12px;max-height:75vh;overflow:auto';
                        document.body.append(host); window.__sheetRoot = ReactDOM.createRoot(host); window.__sheetRoot.render(node);
                    }});
                    export const toTitleCase = value => value;
                    export const useSalariesForKeyword = () => ({data: {LocationsList: window.__wageLocations, Metadata: window.__wageLocationMetadata}, isLoading:false});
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
                <script type="module" src="/@id/__x00__virtual:react-router/inject-hmr-runtime"></script>
                <script type="module" src="/@vite/client"></script>
                </head><body><div id="root"></div><script type="module">
                import React from '/node_modules/.vite/deps/react.js';
                import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                import { AppRoot } from '/@id/learn-card-base/ui/app-shell/AppRoot.tsx';
                        import { AppContent } from '/@id/learn-card-base/ui/chrome/AppContent.tsx';
                        import { initAppPlatform } from '/@id/learn-card-base/ui/app-shell/appPlatform.ts';
                import '/@id/learn-card-base/ui/global/core.css';
                import '/@id/learn-card-base/ui/global/normalize.css';
                import '/@id/learn-card-base/ui/global/structure.css';
                import '/@id/learn-card-base/ui/global/typography.css';
                import '/src/theme/variables.css'; import '/src/tailwind.css'; import '/src/index.scss';
                import {setLocale} from '/src/paraglide/runtime.js';
                import Widget from '/src/pages/ai-insights/AiInsightsAverageSalaryBox.tsx';
                import Market from '/src/pages/ai-insights/AiInsightsMarketComparisonBox.tsx';
                import Locations from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayTopPayLocations.tsx';
                import CareerItem from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwayCareerItem.tsx';
                import {SYNTHETIC_WAGE_OCCUPATION as fixture, SYNTHETIC_WAGE_METADATA as metadata} from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                setLocale('${locale}', {reload:false});
                initAppPlatform();
                const rows = fixture.Wages.NationalWagesList.map(row=>({...row}));
                if ('${scenario}' === 'partial') rows[0].Pct25 = '';
                if ('${scenario}' === 'missing-hourly') rows.pop();
                const occupation = {...fixture,Wages:{...fixture.Wages,WageYear:'2001',Metadata:metadata,NationalWagesList:rows}};
                const other = {...occupation,OnetCode:'synthetic-other',OnetTitle:'Other synthetic role with a deliberately long multidisciplinary specialty name'};
                window.__wageRoles = [occupation,other];
                window.__wageLocationMetadata = {...metadata,source:{...metadata.source,DataSourceName:'Synthetic regional wage survey',DataSourceUrl:'https://regional.example.test/',DataVintageOrVersion:'May 1999'},currency:undefined};
                window.__wageLocations = ['Synthetic high location','Synthetic low location'].map((LocationName,index)=>({LocationName,OccupationList:[{WageInfo:rows.map(row=>({...row,AreaName:LocationName,Pct90:index===0?row.Pct90:row.Median}))}]}));
                const salaryType = '${scenario}'.includes('hourly') ? 'per_hour' : 'per_year';
                function MarketFixture() {
                    const [variant,setVariant] = React.useState('default');
                    window.__setMarketCase = setVariant;
                    let marketOccupation = occupation;
                    if (variant.startsWith('currency-')) {
                        const currency = variant === 'currency-missing' ? undefined : {
                            ...metadata.currency,
                            ...(variant === 'currency-unverified' ? {origin:'guessed'} : {code:'EUR'})
                        };
                        marketOccupation = {...occupation,Wages:{...occupation.Wages,Metadata:{...metadata,currency}}};
                    } else if (variant === 'tied') {
                        marketOccupation = {...occupation,Wages:{...occupation.Wages,NationalWagesList:rows.map(row=>row.RateType==='Annual'?{...row,Pct25:row.Median,Pct75:row.Median}:row)}};
                    } else if (variant.startsWith('group-')) {
                        marketOccupation = {...occupation,Wages:{...occupation.Wages,SocData:'Yes',SocWageInfo:{SocTitle:variant==='group-known'?'Synthetic broader wage group':'   ',SocCode:'synthetic-group'}}};
                    }
                    return React.createElement(Market,{professionalTitle:fixture.OnetTitle,occupation:marketOccupation,salaryType,salaryData:{salary:salaryType==='per_hour'?'31.75':'85000',salaryType}});
                }
                const section=(id,child)=>React.createElement('section',{'data-testid':id,className:'w-full min-w-0 bg-white rounded-[20px] p-3'},child);
                ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(AppRoot,null,React.createElement(AppContent,null,
                    React.createElement('main',{className:'w-full max-w-[600px] mx-auto p-3 space-y-5 font-poppins',style:{background:'#EFF0F5'}},
                        React.createElement('h1',{className:'text-sm text-grayscale-700'},'Synthetic wage verification'),
                        section('salary-widget',React.createElement(Widget,{professionalTitle:fixture.OnetTitle,occupation,suggestedOccupations:window.__wageRoles,salaryType})),
                        section('market',React.createElement(MarketFixture)),
                        section('locations',React.createElement(Locations,{occupation,salaryType,compact:true})),
                        section('career-cards',React.createElement('div',{className:'space-y-5'},React.createElement(CareerItem,{occupation,variant:'list'}),React.createElement(CareerItem,{occupation,variant:'card'})))
                    ))));
                </script></body></html>`,
            });
        });
        await page.goto('/__ai_insights_wages__');
        const widget = page.getByTestId('salary-widget');
        await expect(widget)
            .toBeVisible()
            .catch(error => {
                throw new Error(errors().join('\n') || String(error));
            });
        const capture = async (surface: string): Promise<void> => {
            if (scenario !== 'annual' || !process.env.LC_WAGE_REVIEW_DIR) return;
            await page.screenshot({
                path: `${process.env.LC_WAGE_REVIEW_DIR}/${test.info().project.name}-${surface}.png`,
            });
        };
        if (scenario !== 'missing-hourly') {
            await expect(widget.locator('a[href="https://www.bls.gov/oes/"]')).toBeVisible();
            await expect(widget).toContainText(
                locale === 'ar' ? 'بيانات الأجور: 2001' : 'Wage data: 2001'
            );
            await expect(widget).toContainText('USD');
            await expect(widget).toContainText(
                locale === 'ar'
                    ? 'تمثل قيمتا طرفي النطاق الأجور المنشورة عند المئينين العاشر والتسعين لهذه المهنة.'
                    : 'The lower and upper values represent the reported 10th- and 90th-percentile wages for this occupation.'
            );
        }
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
            await expect(page.getByRole('tooltip')).toHaveAccessibleName(/USD/);
            await expect(page.getByRole('tooltip')).not.toContainText('USD');
            await expect(page.getByRole('tooltip')).toContainText('$');
            await capture('wage-tooltip');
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
            await expect(page.locator('.app-popover')).toBeVisible();
            await expect(page.locator('.app-popover')).toContainText(
                locale === 'ar'
                    ? 'يتقاضى نصف العاملين على الأقل'
                    : 'At least half of workers earn at or below the median'
            );
            const popover = page.locator('.app-popover');
            // Check the settled surface: entrance opacity affects measured contrast.
            await popover.evaluate(async element => {
                await Promise.all(
                    element.getAnimations({ subtree: true }).map(animation => animation.finished)
                );
            });
            await expect(popover).toHaveAttribute('role', 'dialog');
            const controlledId = await help.getAttribute('aria-controls');
            expect(controlledId).toBeTruthy();
            await expect(popover.locator(`[id="${controlledId}"]`)).toBeVisible();
            expect(
                (await new AxeBuilder({ page }).include('.app-popover').analyze()).violations
            ).toEqual([]);
            const bounds = await popover.locator('.app-popover-content').boundingBox();
            expect(bounds).not.toBeNull();
            expect(bounds!.x).toBeGreaterThanOrEqual(0);
            expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
            await page.keyboard.press('Escape');
            await expect(popover).not.toBeVisible();
            await expect(help).toBeFocused();
            // Keyboard and native touch activate the same controlled help surface.
            await page.keyboard.press('Enter');
            await expect(popover).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(help).toBeFocused();
            await help.tap();
            await expect(popover).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(popover).not.toBeVisible();
            await expect(help).toBeFocused();
            const percentileList = widget.locator('details');
            await percentileList.locator('summary').click();
            await expect(percentileList).toContainText('$');
            await capture('percentile-list');
            await percentileList.locator('summary').click();
            if (scenario === 'partial')
                await expect(page.getByTestId('market-comparison-scale')).toHaveCount(0);
            else await expect(page.getByTestId('market-comparison-scale')).toBeVisible();
        }
        await widget.locator('button[aria-expanded]').first().click();
        const role = page.getByRole('button', { name: /Other synthetic role/ });
        await expect(role).toBeVisible();
        const roleTitle = role.locator('p').first();
        expect(
            await roleTitle.evaluate(element => {
                const style = getComputedStyle(element);
                return (
                    element.getBoundingClientRect().height > parseFloat(style.lineHeight) &&
                    element.scrollWidth <= element.clientWidth &&
                    style.whiteSpace === 'normal'
                );
            })
        ).toBe(true);
        await expect(role).not.toContainText('BLS OEWS');
        await expect(role).not.toContainText('2001');
        if (scenario !== 'missing-hourly') await expect(role).toHaveAccessibleName(/USD/);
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
        await expect(
            widget.getByText(
                'Other synthetic role with a deliberately long multidisciplinary specialty name',
                { exact: true }
            )
        ).toBeVisible();
        if (scenario !== 'missing-hourly')
            expect(
                await widget.getByRole('figure').evaluate(element => (element as HTMLElement).inert)
            ).toBe(false);
        await page.getByTestId('market').scrollIntoViewIfNeeded();
        await capture('market-comparison');
        if (scenario === 'annual') {
            const market = page.getByTestId('market');
            const setMarketCase = async (variant: string): Promise<void> => {
                await page.evaluate(value => {
                    (window as unknown as { __setMarketCase(value: string): void }).__setMarketCase(
                        value
                    );
                }, variant);
            };
            await expect(market).toContainText(
                locale === 'ar'
                    ? 'يطابق أجرك الأجر المنشور'
                    : 'matches the reported 50th-percentile wage'
            );
            for (const variant of [
                'currency-missing',
                'currency-unverified',
                'currency-incompatible',
            ]) {
                await setMarketCase(variant);
                await expect(market.getByTestId('market-pay-marker')).toHaveCount(0);
                await expect(market).toContainText(
                    locale === 'ar'
                        ? 'المقارنة الشخصية غير متاحة'
                        : 'personalized comparison is unavailable'
                );
                await expect(market.locator('dd')).toHaveCount(3);
                await expect(market).not.toContainText('$');
            }
            await setMarketCase('tied');
            await expect(market).toContainText(
                locale === 'ar'
                    ? 'يطابق أجرك الأجور المتساوية'
                    : 'matches the tied wages reported at the 25th–75th percentiles'
            );
            await expect(market.getByTestId('market-pay-marker')).toBeVisible();
            expect(
                await market
                    .getByTestId('market-pay-marker')
                    .evaluate(element => element.style.left)
            ).toBe('53.125%');
            await setMarketCase('group-known');
            await expect(market.getByRole('img')).toHaveAccessibleName(
                /for Synthetic broader wage group|لمهنة Synthetic broader wage group/
            );
            await expect(market).toContainText(
                locale === 'ar'
                    ? 'المهنة المختارة: Synthetic wage occupation'
                    : 'Selected role: Synthetic wage occupation'
            );
            await setMarketCase('group-unknown');
            await expect(market).toContainText(
                locale === 'ar'
                    ? 'اسم المجموعة المهنية'
                    : 'reported wage-group title is unavailable'
            );
            await expect(market.getByRole('img')).toHaveAccessibleName(
                /reported occupation group|المجموعة المهنية الواردة في البيانات/
            );
            expect(
                (await new AxeBuilder({ page }).include('[data-testid="market"]').analyze())
                    .violations
            ).toEqual([]);
            expect(
                await market.evaluate(element => element.scrollWidth <= element.clientWidth)
            ).toBe(true);
            await setMarketCase('default');
            await expect(market).toContainText(
                locale === 'ar'
                    ? 'يطابق أجرك الأجر المنشور'
                    : 'matches the reported 50th-percentile wage'
            );
        }
        await page.getByTestId('locations').scrollIntoViewIfNeeded();
        await capture('top-pay-locations');
        await expect(page.getByTestId('locations').locator('a')).toHaveCount(0);
        await expect(page.getByTestId('locations')).not.toContainText(
            locale === 'ar' ? 'ولا تتنبأ بأجرك' : 'not a prediction of your pay'
        );
        await expect(page.getByTestId('locations')).not.toContainText('USD');
        await expect(page.getByTestId('locations')).not.toContainText('2001');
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
        if (scenario === 'missing-hourly')
            expect(await page.getByTestId('market').innerText()).not.toContain('$');
        else expect(await page.getByTestId('market').innerText()).toContain('$');
        expect(await page.getByTestId('locations').innerText()).not.toContain('$');
        const cards = page.getByTestId('career-cards');
        await cards.scrollIntoViewIfNeeded();
        await expect(cards).toContainText('BLS OEWS');
        await expect(cards).toContainText(locale === 'ar' ? '85,000 US$' : '$85,000');
        await expect(cards.locator('a')).toHaveCount(0);
        await capture('career-cards');
        await cards.getByRole('button').first().click();
        const drawer = page.getByRole('dialog', { name: 'Synthetic career salary drawer' });
        await expect(drawer.locator('a[href="https://www.bls.gov/oes/"]')).toBeVisible();
        await expect(drawer).toContainText(
            locale === 'ar' ? 'ولا تتنبأ بأجرك' : 'not a prediction of your pay'
        );
        expect(
            (await new AxeBuilder({ page }).include('#salary-drawer').analyze()).violations
        ).toEqual([]);
        await capture('salary-drawer');
        expect(await drawer.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(
            true
        );
        expect(errors()).toEqual([]);
    });
}
