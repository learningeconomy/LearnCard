import { test, expect } from './fixtures/mocked-test';
import { installNetwork } from './mocks/network';

import { waitForAuthenticatedState } from './test.helpers';
import { TEST_USER_PROFILE_ID } from './constants';

const SIGN_IN_WITH_CUSTOM_TOKEN =
    /identitytoolkit\.googleapis\.com\/v1\/accounts:signInWithCustomToken/;

test.describe('ClassLink full-screen progress @mocked', () => {
    for (const scenario of [
        { name: 'signed-out launch', width: 1280, previousSession: false, callback: false },
        { name: 'desktop account switch', width: 1280, previousSession: true, callback: true },
        { name: 'mobile account switch', width: 390, previousSession: true, callback: true },
    ]) {
        test(scenario.name, async ({ page }, testInfo) => {
            await page.setViewportSize({ width: scenario.width, height: 800 });
            await installNetwork(page);
            if (scenario.previousSession) {
                await waitForAuthenticatedState(page, { profileId: TEST_USER_PROFILE_ID });
                await expect(
                    page
                        .locator(scenario.width === 390 ? '[data-app-tab-bar]' : '[data-app-menu]')
                        .first()
                ).toBeVisible();
            }

            // Pause the lazy handler so we can inspect the mounted app layout before it redirects.
            const handler = scenario.callback ? 'ClassLinkCallback' : 'ClassLinkStart';
            const handlerUrl = new RegExp('/pages/auth/' + handler + '\\.tsx(?:\\?|$)');
            const requested = page.waitForRequest(handlerUrl);
            const release = Promise.withResolvers<void>();
            await page.route(handlerUrl, async route => {
                await release.promise;
                await route.continue();
            });
            try {
                const target = scenario.callback
                    ? '/auth/classlink/callback?error=access_denied'
                    : '/auth/classlink/start?code=launch';
                await page.goto(target, { waitUntil: 'commit' });
                await requested;
                await expect(
                    page.getByRole('status').filter({
                        hasText:
                            /Signing you in with ClassLink…|Hang tight, we're still signing you in…|This is taking a little longer than usual/,
                    })
                ).toBeVisible();
                await expect(page.locator('[data-app-menu], [data-app-tab-bar]')).toHaveCount(0);
                // Keep the signed-in desktop case on the real handoff route while
                // the wait copy advances; the ordinary application shell stays out.
                if (scenario.name === 'desktop account switch') {
                    await expect(page.getByRole('status')).toContainText(
                        'This is taking a little longer than usual. Thanks for your patience!',
                        { timeout: 10_000 }
                    );
                    await expect(page.locator('[data-app-menu], [data-app-tab-bar]')).toHaveCount(
                        0
                    );
                }
                await testInfo.attach('ClassLink sign-in progress', {
                    body: await page.screenshot(),
                    contentType: 'image/png',
                });
            } finally {
                release.resolve();
            }
            if (scenario.callback) {
                await page.waitForURL(/\/login/);
                await expect(page.getByText(/ClassLink sign-in was cancelled/)).toBeVisible();
                await expect(page.getByText('Signing you in with ClassLink…')).toHaveCount(0);
            }
        });
    }
});

test.describe('ClassLink successful switch presentation @mocked', () => {
    test('keeps the loader through a successful synthetic callback and delayed wallet boot', async ({
        page,
    }) => {
        // Browser presentation only; no backend or provider is involved. The
        // actual success callback ordering is tested with the unit-test adapter.
        await page.route('**/*', route => {
            const url = new URL(route.request().url());
            return url.origin === `http://localhost:${process.env.PW_MOCK_PORT ?? 3010}`
                ? route.fallback()
                : route.abort();
        });
        await page.goto('/tests/fixtures/classlink-switch-harness.html', { waitUntil: 'commit' });
        const navigation = page.getByRole('navigation', { name: 'Fixture wallet navigation' });
        await expect(navigation).toContainText('Previous wallet', { timeout: 30_000 });
        await page.getByRole('button', { name: 'Select managed profile' }).click();
        await expect(navigation).toContainText('Managed profile selected');
        await page.getByRole('button', { name: 'Begin test account switch' }).click();
        await expect(page.getByRole('status')).toContainText('Signing you in with ClassLink…');
        await expect(navigation).toHaveCount(0);
        await page.getByRole('button', { name: 'Complete synthetic callback' }).click();
        const finish = page.getByRole('button', { name: 'Complete synthetic wallet boot' });
        await expect(finish).toBeVisible({ timeout: 30_000 });
        await expect(navigation).toHaveCount(0);
        await expect(page.getByRole('status')).toContainText(
            "Hang tight, we're still signing you in…",
            { timeout: 10_000 }
        );
        await expect(navigation).toHaveCount(0);
        await expect(page.getByRole('status')).toContainText(
            'This is taking a little longer than usual. Thanks for your patience!',
            { timeout: 10_000 }
        );
        await expect(navigation).toHaveCount(0);
        await finish.click();
        await expect(navigation).toContainText('School wallet');
        await expect(navigation).toContainText('Primary profile selected');
        await expect(page.getByRole('status')).toHaveCount(0);
    });
});

test.describe('ClassLink callback handling @mocked', () => {
    test.beforeEach(async ({ page }) => {
        // MUST run before any navigation so boot calls are served.
        await installNetwork(page);
    });

    test('an unknown callback state restarts sign-in once (dashboard launch)', async ({ page }) => {
        const restarted = page.waitForURL(/\/auth\/classlink\/start/);
        await page.goto('/auth/classlink/callback?code=test-code&state=unknown-state');

        await restarted;
    });

    test('a repeated unknown callback state redirects to /login with an expired message', async ({
        page,
    }) => {
        // A restart already happened moments ago, so this callback must not loop.
        await page.addInitScript(() => {
            sessionStorage.setItem('classlink-relaunch-at', String(Date.now()));
        });
        await page.goto('/auth/classlink/callback?code=test-code&state=unknown-state');

        await page.waitForURL(/\/login/);
        await expect(page.getByText(/expired/i)).toBeVisible();
    });

    test('error=access_denied redirects to /login with a cancelled message', async ({ page }) => {
        await page.goto('/auth/classlink/callback?error=access_denied');

        await page.waitForURL(/\/login/);
        await expect(page.getByText(/cancel/i)).toBeVisible();
    });

    test('error=login_timeout (native sheet timed out) says it took too long, not cancelled', async ({
        page,
    }) => {
        await page.goto('/auth/classlink/callback?error=login_timeout&state=unknown-state');

        await page.waitForURL(/\/login/);
        await expect(page.getByText(/took too long/i)).toBeVisible();
        await expect(page.getByText(/cancel/i)).toHaveCount(0);
    });
});

test.describe('ClassLink sign-in hand-off @mocked', () => {
    // fixme reason: the sign-in helpers call lca-api through a throwaway account
    // (initWallet('aaa')), and no mocked-tier test exercises that path yet: its lca-api
    // plugin boot batches utilities.getEncryptionKey with the ClassLink call and then
    // fails in DIDKit (\"Key mismatch\") against the recorded network. The Firebase
    // hand-off is UNVERIFIED in the browser; verify it on staging.
    test.fixme('hands the exchanged code off to Firebase custom-token sign-in', async ({
        page,
    }) => {
        const mock = await installNetwork(page);

        // The local tenant config defaults `classlinkSso` to false; force it on for
        // this test only by patching the baked config response rather than every field.
        await page.route('**/tenant-config.json', async route => {
            const response = await route.fetch();
            const json = await response.json();
            await route.fulfill({
                status: response.status(),
                headers: response.headers(),
                contentType: 'application/json',
                body: JSON.stringify({
                    ...json,
                    features: { ...json.features, classlinkSso: true },
                }),
            });
        });

        let exchangeInput: { code?: string; codeVerifier?: string } = {};

        // `input.state`/`redirectUri` are generated client-side (PKCE) and sent to
        // the authorize-url call; echo them back so the callback's state check passes.
        mock.on('classlink.getAuthorizeUrl', raw => {
            const input = raw as { redirectUri: string; state: string };
            return {
                url: `${input.redirectUri}?code=stub-auth-code&state=${encodeURIComponent(
                    input.state
                )}`,
            };
        });
        mock.on('classlink.exchangeCode', raw => {
            exchangeInput = raw as { code: string; codeVerifier: string };
            return { token: 'stub-custom-token' };
        });

        // Simulate Firebase rejecting the custom token so the flow resolves without
        // a real Firebase project (see plan "Browser auth strategy").
        await page.route(SIGN_IN_WITH_CUSTOM_TOKEN, route =>
            route.fulfill({
                status: 400,
                contentType: 'application/json',
                body: JSON.stringify({
                    error: {
                        code: 400,
                        message: 'INVALID_CUSTOM_TOKEN',
                        status: 'INVALID_ARGUMENT',
                    },
                }),
            })
        );

        await page.goto('/login');
        const classlinkButton = page.getByTestId('social-login-classlink');
        await expect(classlinkButton).toBeVisible();

        const signInRequestPromise = page.waitForRequest(SIGN_IN_WITH_CUSTOM_TOKEN);

        await classlinkButton.click();

        const signInRequest = await signInRequestPromise;
        expect(signInRequest.postDataJSON()?.token).toBe('stub-custom-token');

        // The Firebase rejection sends the user back to /login with a friendly error.
        await page.waitForURL(/\/login/);

        expect(exchangeInput.code).toBe('stub-auth-code');
        expect(exchangeInput.codeVerifier?.length ?? 0).toBeGreaterThanOrEqual(43);
        expect(exchangeInput.codeVerifier?.length ?? 0).toBeLessThanOrEqual(128);
    });
});

test.describe('ClassLink login hint @mocked', () => {
    // The first paint of /login can take well over 5 s on a cold CI runner (Firefox).
    const FIRST_PAINT_MS = 30_000;
    const keepAccountFlags = (on: boolean) => ({
        classlinkPersonalEmail: on,
        classlinkKeepAccount: on,
    });
    const withClassLinkSso = async (
        page: import('@playwright/test').Page,
        on: boolean,
        // The hint is only for tenants where students can add a personal email.
        keepAccount = true
    ) => {
        await page.route('**/tenant-config.json', async route => {
            const response = await route.fetch();
            const json = await response.json();
            await route.fulfill({
                status: response.status(),
                headers: response.headers(),
                contentType: 'application/json',
                body: JSON.stringify({
                    ...json,
                    features: {
                        ...json.features,
                        classlinkSso: on,
                        ...keepAccountFlags(keepAccount),
                    },
                }),
            });
        });
    };

    test('a ClassLink tenant points people who left school to their personal email', async ({
        page,
    }) => {
        await installNetwork(page);
        await withClassLinkSso(page, true);
        await page.goto('/login');
        const hint = page.getByTestId('login-classlink-personal-email-hint');
        await expect(hint).toHaveText('Left your school? Sign in with your personal email.', {
            timeout: FIRST_PAINT_MS,
        });
        await hint.click();
        await expect(page.locator('input[type="email"]').first()).toBeFocused();
    });

    test('no hint while the email form asks for its code', async ({ page }) => {
        await installNetwork(page);
        await withClassLinkSso(page, true);
        // The email form opens on its code step; the social buttons (and the hint) are hidden.
        await page.goto('/login?verifyCode=1');
        await expect(page.getByLabel(/digit 1/i).first()).toBeVisible({ timeout: FIRST_PAINT_MS });
        await expect(page.getByTestId('login-classlink-personal-email-hint')).toHaveCount(0);
    });

    test('"Sign in with Email" in the lost-login sheet opens the email form', async ({ page }) => {
        await installNetwork(page);
        await withClassLinkSso(page, true);
        await page.goto('/login');
        await page
            .getByText('I lost access to my school email or login')
            .click({ timeout: FIRST_PAINT_MS });
        await page.getByTestId('recovery-identity-sign-in-with-email').click();
        await expect(page.getByTestId('recovery-identity-sign-in-with-email')).toHaveCount(0);
        await expect(page.locator('input[type="email"]').first()).toBeFocused();
    });

    test('denied school sign-in offers the linked personal email alternative', async ({ page }) => {
        await installNetwork(page);
        await withClassLinkSso(page, true);
        // Simulate the provider refusing school access, with no existing browser session.
        await page.goto('/auth/classlink/callback?error=access_denied');
        await page.waitForURL(/\/login/);
        await expect(page.getByText(/cancel/i)).toBeVisible({ timeout: FIRST_PAINT_MS });
        await page.getByTestId('login-classlink-personal-email-hint').click();
        const email = page.locator('input[type="email"]').first();
        await expect(email).toBeFocused();
        await email.fill('personal@example.com');
        await expect(email).toHaveValue('personal@example.com');
    });

    test('no hint on a ClassLink tenant without the keep-account flags', async ({ page }) => {
        await installNetwork(page);
        await withClassLinkSso(page, true, false);
        await page.goto('/login');
        await expect(page.locator('input[type="email"]').first()).toBeVisible({
            timeout: FIRST_PAINT_MS,
        });
        await expect(page.getByTestId('login-classlink-personal-email-hint')).toHaveCount(0);
    });

    test('no hint without ClassLink', async ({ page }) => {
        await installNetwork(page);
        await withClassLinkSso(page, false);
        await page.goto('/login');
        await expect(page.locator('input[type="email"]').first()).toBeVisible({
            timeout: FIRST_PAINT_MS,
        });
        await expect(page.getByTestId('login-classlink-personal-email-hint')).toHaveCount(0);
    });
});

test.describe('ClassLink signed-in states @mocked', () => {
    // The mocked tier has no signed-in boot for a ClassLink account, so the rendered transcript
    // card and personal-email prompt states are UNVERIFIED here; verify them on staging.
    test.fixme('transcript card states and personal email prompt (needs a ClassLink signed-in mocked boot)', async () =>
        undefined);
});
