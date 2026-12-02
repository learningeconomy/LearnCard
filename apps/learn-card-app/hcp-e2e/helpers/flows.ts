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

/** The browser opens the AS authorize URL and the AS hands it to the app's consent screen. */
export const openConsent = async (page: Page, signIn: OAuthSignIn) => {
    await page.goto(signIn.authorizeUrl);
    await page.waitForURL(/\/hcp\/connect\?oauth_request=/, { timeout: 30_000 });
    await expect(
        page.getByRole('heading', {
            name: `${signIn.clientName} would like to see some of your info`,
        })
    ).toBeVisible({ timeout: 60_000 });
};

/** Allow on the consent screen, then redeem the code the browser brings back. */
export const allowAndRedeem = async (page: Page, signIn: OAuthSignIn) => {
    await page.getByRole('button', { name: 'Allow', exact: true }).click();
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
