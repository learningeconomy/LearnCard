import { test, expect } from './helpers/fixtures';
import {
    allowAndRedeem,
    expectConsentFlow,
    openConsent,
    prepareOAuthSignIn,
} from './helpers/flows';
import { authorizeRequest, exchangeCode, oauthClientDid } from './helpers/oauth';
import { agentDid, grantsOf, newContract, newPerson, signIn } from './helpers/person';
import { ISSUER_URL } from './stack';

const HOUR = 60 * 60 * 1000;

const directLink = (client: string, extra: Record<string, string> = {}) =>
    `/hcp/connect?${new URLSearchParams({
        client,
        name: 'E2E Tutor',
        categories: 'goals_and_constraints,education_learner_profile',
        purpose: 'Help you study',
        purposeCode: 'https://hcp-e2e.example/purposes/study-help',
        duration: '1h',
        ...extra,
    })}`;

const allowButton = (page: import('@playwright/test').Page) =>
    page.getByRole('button', { name: 'Allow', exact: true });

const expectExpiresInAbout = (expiresAt: string | null, hours: number) => {
    expect(expiresAt).not.toBeNull();
    const left = new Date(expiresAt!).getTime() - Date.now();
    expect(left).toBeGreaterThan((hours * 60 - 10) * 60 * 1000);
    expect(left).toBeLessThanOrEqual((hours * 60 + 60) * 60 * 1000);
};

test.describe('HCP connect and consent', () => {
    test('a broken link explains itself and offers no Allow', async ({ page }) => {
        const person = await newPerson();
        await signIn(page, person);

        for (const link of [
            '/hcp/connect?oauth_request=not-a-ticket',
            directLink('not-a-did'),
            directLink(await agentDid(), { duration: 'forever' }),
        ]) {
            await page.goto(link);
            await expect(page.getByRole('alert')).toContainText("This link doesn't work", {
                timeout: 60_000,
            });
            await expect(allowButton(page)).toHaveCount(0);
        }
        expect(await grantsOf(person)).toHaveLength(0);
    });

    test('Allow on a direct link grants read-only access to exactly what was asked', async ({
        page,
    }) => {
        const person = await newPerson();
        const agent = await agentDid();
        await signIn(page, person);
        await page.goto(directLink(agent));

        await expect(
            page.getByRole('heading', { name: 'E2E Tutor would like to see some of your info' })
        ).toBeVisible({ timeout: 60_000 });
        await expect(page.getByText("It can only look. It can't change anything.")).toBeVisible();
        await expect(page.getByText('Help you study')).toBeVisible();
        await expect(page.getByText('1 hour')).toBeVisible();
        await expect(page.getByText("LearnCard can't confirm who made this link.")).toBeVisible();

        await allowButton(page).click();
        await page.waitForURL(/\/hcp\?tab=apps$/);
        await expect(page.getByText('E2E Tutor', { exact: true })).toBeVisible({ timeout: 30_000 });

        const grants = await grantsOf(person);
        expect(grants).toHaveLength(1);
        const [grant] = grants;
        expect(grant!.client).toEqual({ id: agent, name: 'E2E Tutor' });
        expect(grant!.access).toHaveLength(1);
        expect(grant!.access[0]!.actions).toEqual(['read']);
        expect([...grant!.access[0]!.categories].sort()).toEqual([
            'education_learner_profile',
            'goals_and_constraints',
        ]);
        expect(grant!.grantType).toBe('temporary');
        expectExpiresInAbout(grant!.expiresAt, 1);
    });

    test("Don't Allow on a direct link changes nothing", async ({ page }) => {
        const person = await newPerson();
        await signIn(page, person);
        await page.goto(directLink(await agentDid()));
        await expect(allowButton(page)).toBeVisible({ timeout: 60_000 });

        await page.getByRole('button', { name: "Don't Allow", exact: true }).click();
        await page.waitForURL(/\/hcp$/);
        expect(await grantsOf(person)).toHaveLength(0);
    });

    test('Allow on a contract link grants under the contract version shown', async ({ page }) => {
        const person = await newPerson();
        const agent = await agentDid();
        const { uri } = await newContract(agent, 'E2E Study Buddy');
        await signIn(page, person);
        await page.goto(`/hcp/connect?${new URLSearchParams({ contract: uri })}`);

        // ConsentFlow confirmation, not the old HCP consent screen.
        await expect(
            page.locator('header').getByText('E2E Study Buddy', { exact: true })
        ).toBeVisible({
            timeout: 60_000,
        });
        await expect(page.getByRole('heading', { name: 'Your info', exact: true })).toBeVisible();
        await expect(page.getByText("LearnCard can't confirm who made this link.")).toHaveCount(0);

        await page.getByRole('button', { name: 'Accept', exact: true }).click();
        await page.waitForURL(/\/hcp\?tab=apps$/);

        const grants = await grantsOf(person);
        expect(grants).toHaveLength(1);
        expect(grants[0]!.client.id).toBe(agent);
        expect(grants[0]!.source).toMatchObject({ type: 'consentflow', contractUri: uri });
        expect(
            grants[0]!.source.type === 'consentflow' && grants[0]!.source.contractVersion
        ).toBeGreaterThanOrEqual(1);
    });

    test('OAuth sign-in goes through ConsentFlow, and the token follows the terms (LC-2461)', async ({
        page,
    }) => {
        const person = await newPerson();
        await signIn(page, person);
        const scopes = ['hcp:education_learner_profile:read', 'hcp:general_preferences:read'];
        const oauth = await prepareOAuthSignIn('E2E MCP Host', scopes.join(' '));
        try {
            await openConsent(page, oauth);
            const clientDid = oauthClientDid(oauth.clientId);
            // The ConsentFlow confirmation, with a toggle per category, why and how long.
            await expect(page.getByRole('switch', { name: 'Learning' })).toBeChecked();
            await expect(page.getByRole('switch', { name: 'Preferences' })).toBeChecked();
            await expect(page.getByText('Use your info in E2E MCP Host').first()).toBeVisible();
            // LC-2462: the person picks how long, starting on 1 hour, and picks 24 hours.
            const howLong = page.getByRole('radiogroup', { name: 'For how long' });
            await expect(howLong.getByRole('radio')).toHaveText([
                '1 hour',
                '4 hours',
                '24 hours',
                'Until you stop sharing',
            ]);
            await expect(howLong.getByRole('radio', { name: '1 hour' })).toHaveAttribute(
                'aria-checked',
                'true'
            );
            await howLong.getByRole('radio', { name: '24 hours' }).click();
            await expect(howLong.getByRole('radio', { name: '24 hours' })).toHaveAttribute(
                'aria-checked',
                'true'
            );

            // The person turns Learning off before accepting.
            await page.getByRole('switch', { name: 'Learning' }).uncheck();
            const { hit, token } = await allowAndRedeem(page, oauth);
            expect(hit.searchParams.get('state')).toBe(oauth.state);
            expect(hit.searchParams.get('iss')).toBe(ISSUER_URL);
            // The token's scope is the ceiling the host asked for. The grant below is what the
            // person left on, and that is what every call is checked against.
            expect(token.scope?.split(' ').sort()).toEqual([...scopes].sort());

            const grants = await grantsOf(person);
            expect(grants).toHaveLength(1);
            expect(grants[0]!.client.id).toBe(clientDid);
            expect(grants[0]!.source).toMatchObject({ type: 'consentflow' });
            expect(grants[0]!.access.flatMap(detail => detail.categories)).toEqual([
                'general_preferences',
            ]);
            expect(grants[0]!.grantType).toBe('temporary');
            expectExpiresInAbout(grants[0]!.expiresAt, 24);

            // Privacy & data lists it like any other ConsentFlow consent.
            const consented = await person.wallet.invoke.getConsentedContracts();
            expect(consented.records.map(record => record.contract.name)).toContain(
                'E2E MCP Host (unverified)'
            );
        } finally {
            await oauth.callback.close();
        }
    });

    test('OAuth sign-in again with saved terms: Continue picks how long anew (LC-2462)', async ({
        page,
    }) => {
        const person = await newPerson();
        await signIn(page, person);
        const scope = 'hcp:general_preferences:read';
        const oauth = await prepareOAuthSignIn('E2E Returning Host', scope);
        try {
            // First sign-in: Accept on the default, 1 hour.
            await openConsent(page, oauth);
            await allowAndRedeem(page, oauth);
            const first = await grantsOf(person);
            expect(first).toHaveLength(1);
            expect(first[0]!.grantType).toBe('temporary');
            expectExpiresInAbout(first[0]!.expiresAt, 1);

            // The same host signs in again. The saved terms give Continue, with the picker.
            const again = authorizeRequest({
                clientId: oauth.clientId,
                redirectUri: oauth.redirectUri,
                scope,
            });
            await page.goto(again.url);
            await page.waitForURL(/\/connect-app\?oauth_request=/, { timeout: 30_000 });
            const howLong = page.getByRole('radiogroup', { name: 'For how long' });
            await expect(howLong.getByRole('radio', { name: '1 hour' })).toHaveAttribute(
                'aria-checked',
                'true',
                { timeout: 60_000 }
            );
            await howLong.getByRole('radio', { name: 'Until you stop sharing' }).click();
            await page.getByRole('button', { name: 'Continue', exact: true }).click();

            const hit = await oauth.callback.next();
            await page.waitForURL(url => url.href.startsWith(oauth.redirectUri));
            const token = await exchangeCode({
                code: hit.searchParams.get('code')!,
                clientId: oauth.clientId,
                redirectUri: oauth.redirectUri,
                verifier: again.verifier,
            });
            expect(token.status).toBe(200);

            // The exchange retired the first grant; the new one lasts until they stop sharing.
            const second = await grantsOf(person);
            expect(second).toHaveLength(1);
            expect(second[0]!.grantId).not.toBe(first[0]!.grantId);
            expect(second[0]!.grantType).toBe('persistent');
            expect(second[0]!.expiresAt).toBeNull();
        } finally {
            await oauth.callback.close();
        }
    });

    test("OAuth sign-in: Don't Allow answers the client access_denied and grants nothing", async ({
        page,
    }) => {
        const person = await newPerson();
        await signIn(page, person);
        const oauth = await prepareOAuthSignIn('E2E Denied Host', 'hcp:general_preferences:read');
        try {
            await openConsent(page, oauth);
            // Close the confirmation; the page behind it offers Don't Allow.
            await page.getByRole('button', { name: 'Cancel', exact: true }).click();
            await page.getByRole('button', { name: "Don't Allow", exact: true }).click();

            const hit = await oauth.callback.next();
            expect(hit.searchParams.get('error')).toBe('access_denied');
            expect(hit.searchParams.get('state')).toBe(oauth.state);
            expect(hit.searchParams.get('code')).toBeNull();
            expect(await grantsOf(person)).toHaveLength(0);

            const guessed = await exchangeCode({
                code: 'no-such-code',
                clientId: oauth.clientId,
                redirectUri: oauth.redirectUri,
                verifier: oauth.verifier,
            });
            expect(guessed.status).toBe(400);
        } finally {
            await oauth.callback.close();
        }
    });

    test('OAuth sign-in while signed out comes back to the same consent after sign-in', async ({
        page,
    }) => {
        const person = await newPerson();
        const oauth = await prepareOAuthSignIn('E2E Later Host', 'hcp:general_preferences:read');
        try {
            await page.goto(oauth.authorizeUrl);
            await page.waitForURL(/\/login\?redirectTo=/, { timeout: 60_000 });
            const loginUrl = page.url();
            const redirectTo = new URL(loginUrl).searchParams.get('redirectTo') ?? '';
            expect(redirectTo).toMatch(/^\/connect-app\?oauth_request=[\w-]+\.[\w-]+\.[\w-]+$/);

            await signIn(page, person);
            // The login page resumes the saved redirect once the person is signed in.
            await page.goto(loginUrl);
            await page.waitForURL(url => `${url.pathname}${url.search}` === redirectTo, {
                timeout: 60_000,
            });
            await expectConsentFlow(page, 'E2E Later Host');

            await allowAndRedeem(page, oauth);
            expect(await grantsOf(person)).toHaveLength(1);
        } finally {
            await oauth.callback.close();
        }
    });

    test('without a LearnCard profile the link asks for setup and offers no Allow', async ({
        page,
    }) => {
        const person = await newPerson({ profile: false });
        await signIn(page, person);
        await page.goto(directLink(await agentDid()));

        await expect(page.getByText('Set up your profile first')).toBeVisible({ timeout: 60_000 });
        await expect(page.getByRole('button', { name: 'Set up profile' })).toBeVisible();
        await expect(allowButton(page)).toHaveCount(0);
    });
});
