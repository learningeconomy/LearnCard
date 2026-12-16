import { expect, type Page } from '@playwright/test';

import {
    authorizeRequest,
    callbackServer,
    exchangeCode,
    registerClient,
    type Callback,
} from './oauth';

export type OAuthSignIn = {
    callback: Callback;
    clientId: string;
    clientName: string;
    redirectUri: string;
    verifier: string;
    state: string;
    authorizeUrl: string;
};

/** Registers an MCP-host-like client and builds its authorize request; does not navigate. */
export const prepareOAuthSignIn = async (
    clientName: string,
    scope?: string
): Promise<OAuthSignIn> => {
    const callback = await callbackServer();
    const client = await registerClient(callback.redirectUri, clientName);
    const request = authorizeRequest({
        clientId: client.client_id,
        redirectUri: callback.redirectUri,
        scope,
    });
    return {
        callback,
        clientId: client.client_id,
        clientName,
        redirectUri: callback.redirectUri,
        verifier: request.verifier,
        state: request.state,
        authorizeUrl: request.url,
    };
};

/**
 * LC-2461: the client's ConsentFlow confirmation is open: the client's name in the
 * header, and its HCP categories as toggles under "Your info".
 */
export const expectConsentFlow = async (page: Page, clientName: string) => {
    // A registered (DCR) client's name is self-asserted: the contract marks it, and what
    // the AS did check (where it sends the person back) shows before Accept.
    await expect(
        page.locator('header').getByText(`${clientName} (unverified)`, { exact: true })
    ).toBeVisible({ timeout: 60_000 });
    const client = page.getByTestId('consent-oauth-client');
    await expect(client.getByText('Calls itself', { exact: true })).toBeVisible();
    await expect(client.getByText(clientName, { exact: true })).toBeVisible();
    await expect(client.getByText('Sends you back to', { exact: true })).toBeVisible();
    await expect(client.getByRole('note')).toContainText('This app runs on this device.');
    await expect(page.getByRole('heading', { name: 'Your info', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
};

/** The browser opens the AS authorize URL and the AS hands it to the app's ConsentFlow. */
export const openConsent = async (page: Page, signIn: OAuthSignIn) => {
    await page.goto(signIn.authorizeUrl);
    await page.waitForURL(/\/connect-app\?oauth_request=/, { timeout: 30_000 });
    await expectConsentFlow(page, signIn.clientName);
};

/** Accept the ConsentFlow confirmation, then redeem the code the browser brings back. */
export const allowAndRedeem = async (page: Page, signIn: OAuthSignIn) => {
    await page.getByRole('button', { name: 'Accept', exact: true }).click();
    const hit = await signIn.callback.next();
    // Let the browser settle on the callback page so the next navigation is not cut short.
    await page.waitForURL(url => url.href.startsWith(signIn.redirectUri));
    const code = hit.searchParams.get('code');
    expect(code, `callback had no code: ${hit.search}`).toBeTruthy();
    const token = await exchangeCode({
        code: code!,
        clientId: signIn.clientId,
        redirectUri: signIn.redirectUri,
        verifier: signIn.verifier,
    });
    expect(token.status).toBe(200);
    expect(token.body.access_token).toBeTruthy();
    return { hit, token: token.body, accessToken: token.body.access_token! };
};
