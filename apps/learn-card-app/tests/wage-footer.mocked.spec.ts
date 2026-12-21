import { expect, test } from '@playwright/test';

test.use({ hasTouch: true });

// Real career drawer, salary section and AppFooter with invented wages.
// Substitute unrelated career panels and the modal coordinator callback only.
for (const width of [1180, 375, 320]) {
    test(`career chart scrolls behind Close footer: ${width} @mocked`, async ({
        page,
    }, testInfo) => {
        const errors: string[] = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
            if (message.type() === 'error') errors.push(message.text());
        });
        await page.setViewportSize({ width, height: 812 });
        await page.route('**/src/i18n/index.tsx*', route =>
            route.fulfill({
                contentType: 'application/javascript',
                body: 'export const useLocale = () => "en";',
            })
        );
        await page.route('**/AiPathwaysCareerDetails.tsx*', async route => {
            const response = await route.fetch();
            const source = await response.text();
            const modalImport = /import \{ useModal \} from [^;]+;/;
            expect(source).toMatch(modalImport);
            const body = source.replace(
                modalImport,
                'const useModal = () => ({ closeModal: () => document.getElementById("root").hidden = true });'
            );
            await route.fulfill({ response, body });
        });
        for (const panel of [
            'AiPathwayCareerHeader',
            'AiPathwayCareerSkills',
            'AiPathwayTopPayLocations',
            'AiPathwayCareersJobGrowthInfo',
            'AiPathwayCareerQualifications',
        ]) {
            await page.route(`**/${panel}.tsx*`, route =>
                route.fulfill({
                    contentType: 'application/javascript',
                    body: `import React from '/node_modules/.vite/deps/react.js';
                        export default () => React.createElement('div', {style:{height:600,flexShrink:0}}, 'Synthetic career panel');`,
                })
            );
        }
        await page.route('**/__wage_footer_test__', route =>
            route.fulfill({
                contentType: 'text/html',
                body: `<!doctype html><html lang="en"><head>
                    <meta name="viewport" content="width=device-width,initial-scale=1">
                    <script type="module" src="/@id/__x00__virtual:react-router/inject-hmr-runtime"></script>
                    <script type="module" src="/@vite/client"></script>
                </head><body style="margin:0"><div id="root" style="position:relative;height:100dvh"></div>
                    <script type="module">
                        import React from '/node_modules/.vite/deps/react.js';
                        import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
                        import '/@id/learn-card-base/ui/global/core.css';
                        import '/@id/learn-card-base/ui/global/structure.css';
                        import '/src/tailwind.css';
                        import '/src/index.scss';
                        import CareerDetails from '/src/pages/ai-pathways/ai-pathway-careers/AiPathwaysCareerDetails.tsx';
                        import { SYNTHETIC_WAGE_OCCUPATION as occupation } from '/src/pages/ai-pathways/ai-pathway-careers/__fixtures__/synthetic-wage-occupation.ts';
                        ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(CareerDetails, {occupation}));
                    </script>
                </body></html>`,
            })
        );
        await page.goto('/__wage_footer_test__');
        const close = page.getByRole('button', { name: 'Close', exact: true });
        const footer = page.getByRole('contentinfo');
        const markers = page.locator('[data-percentile]');
        await expect(markers)
            .toHaveCount(5)
            .catch(error => {
                throw new Error(errors.join('\n') || String(error));
            });
        const scroller = page.locator('.overflow-y-auto.pb-\\[150px\\]');
        const median = page.locator('[data-percentile="50"] > span').nth(1);
        const footerBox = (await footer.boundingBox())!;
        const closeBox = (await close.boundingBox())!;
        const medianBox = (await median.boundingBox())!;
        // Put the diamond in the middle of Close: this must fail before the fix.
        const overlapScroll =
            medianBox.y + medianBox.height / 2 - (closeBox.y + closeBox.height / 2);
        await scroller.evaluate((element, top) => {
            element.scrollTop = top;
        }, overlapScroll);
        const coveredMedian = (await median.boundingBox())!;
        expect(
            Math.abs(
                coveredMedian.y + coveredMedian.height / 2 - (closeBox.y + closeBox.height / 2)
            )
        ).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath('footer-overlap.png') });
        const coveredPoints = async (): Promise<number> =>
            markers.evaluateAll(elements => {
                const footer = document.querySelector('[data-app-footer]')!;
                const bounds = footer.getBoundingClientRect();
                let failures = 0;
                for (const marker of elements) {
                    for (const part of marker.children) {
                        const rect = part.getBoundingClientRect();
                        const x = rect.x + rect.width / 2;
                        for (
                            let y = Math.max(rect.top, bounds.top);
                            y < Math.min(rect.bottom, bounds.bottom);
                            y += 1
                        ) {
                            if (!footer.contains(document.elementFromPoint(x, y))) failures++;
                        }
                    }
                }
                return failures;
            });
        await expect.poll(coveredPoints).toBe(0);
        // Sweep heads and complete stems through the footer in both directions.
        for (const direction of [1, -1]) {
            for (let step = 0; step <= 12; step++) {
                const top =
                    overlapScroll + direction * ((step * (footerBox.height + 80)) / 12 - 80);
                await scroller.evaluate((element, top) => {
                    element.scrollTop = top;
                }, top);
                await expect.poll(coveredPoints).toBe(0);
                await expect(close).toBeVisible();
            }
        }

        const percentile = page.locator('[data-percentile="75"]');
        const head = percentile.locator('span').nth(1);
        const tooltip = page.getByRole('tooltip');
        const moveHeadTo = async (y: number): Promise<void> => {
            const rect = (await head.boundingBox())!;
            await scroller.evaluate((element, delta) => {
                element.scrollTop += delta;
            }, rect.y - y);
            await expect
                .poll(async () => Math.abs((await head.boundingBox())!.y - y))
                .toBeLessThanOrEqual(1);
        };
        const expectClearFooter = async (): Promise<void> => {
            await expect(tooltip).toBeVisible();
            await expect
                .poll(async () => {
                    const box = (await tooltip.boundingBox())!;
                    return box.y + box.height;
                })
                .toBeLessThanOrEqual(footerBox.y - 8);
            expect(
                await close.evaluate(element => {
                    const rect = element.getBoundingClientRect();
                    return element.contains(
                        document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
                    );
                })
            ).toBe(true);
        };
        await moveHeadTo(footerBox.y - 100);
        await head.click();
        await expectClearFooter();
        // Movement and re-entry must not turn a pinned selection into a hover.
        await head.hover();
        const point = (await head.boundingBox())!;
        await page.mouse.move(point.x + point.width / 2 + 1, point.y + point.height / 2);
        await page.mouse.move(2, 20);
        await head.hover();
        await head.click();
        await expect(tooltip).toHaveCount(0);
        await head.click();
        for (const y of [footerBox.y - 80, footerBox.y - 110, footerBox.y - 90]) {
            await moveHeadTo(y);
            await expectClearFooter();
        }
        // Partial footer coverage keeps the pin; full coverage must dismiss it.
        await moveHeadTo(footerBox.y - 2);
        await expectClearFooter();
        await moveHeadTo(footerBox.y + 60);
        await page.screenshot({ path: testInfo.outputPath('tooltip-footer-covered.png') });
        await expect(tooltip).toHaveCount(0);

        // Touch and keyboard selections also persist through visible scrolling.
        for (const interaction of ['touch', 'keyboard']) {
            await moveHeadTo(footerBox.y - 100);
            if (interaction === 'touch') {
                const rect = (await head.boundingBox())!;
                await page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
            } else {
                await percentile.focus();
                await page.keyboard.press('Enter');
            }
            await expectClearFooter();
            for (const y of [footerBox.y - 80, footerBox.y - 110]) {
                await moveHeadTo(y);
                await expectClearFooter();
            }
            // In the other direction, the actual scrollport clips the head.
            await moveHeadTo(-2);
            await expectClearFooter();
            await moveHeadTo(-20);
            await expect(tooltip).toHaveCount(0);
        }
        await moveHeadTo(footerBox.y - 2);
        await percentile.focus();
        await page.keyboard.press('Enter');
        await expectClearFooter();
        await page.screenshot({ path: testInfo.outputPath('tooltip-footer-visible.png') });
        await page.keyboard.press('Escape');
        await scroller.evaluate(element => {
            element.scrollTop = element.scrollHeight;
        });
        await expect(close).toBeVisible();
        await scroller.evaluate(element => {
            element.scrollTop = 0;
        });
        await expect(close).toBeVisible();
        await moveHeadTo(footerBox.y - 2);
        await percentile.focus();
        await page.keyboard.press('Enter');
        await expectClearFooter();
        await close.click();
        await expect(page.locator('#root')).toBeHidden();
    });
}
