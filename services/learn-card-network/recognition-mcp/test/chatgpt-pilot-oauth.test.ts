import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import express from 'express';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { RECOGNITION_AUTHOR_SCOPE } from '../src/auth';
import { createChatGptPilotOAuth } from './chatgpt-pilot-oauth';

const resource = new URL('https://pilot.example.test/');
const oauth = createChatGptPilotOAuth(resource, () => ({
    subject: 'did:example:pilot',
    authorGrantId: 'author-grant',
}));
const app = express();
app.use(oauth.router);
const server = app.listen(0, '127.0.0.1');
let origin: string;

beforeAll(async () => {
    if (!server.listening) await once(server, 'listening');
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const register = (callback: string) =>
    fetch(`${origin}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redirect_uris: [callback], token_endpoint_auth_method: 'none' }),
    });

const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

const connect = async (callback: string, tokenTarget: Record<string, string>) => {
    const registration = await register(callback);
    expect(registration.status).toBe(201);
    const { client_id: clientId } = (await registration.json()) as { client_id: string };

    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: callback,
        resource: resource.href,
        scope: RECOGNITION_AUTHOR_SCOPE,
        state: 'opaque-state',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
    });
    const authorization = await fetch(`${origin}/authorize?${query}`, { redirect: 'manual' });
    const consent = new URL(authorization.headers.get('location')!);

    const page = await fetch(origin + consent.pathname + consent.search);
    // Browsers apply form-action to the redirect that returns the person to the chat app.
    expect(page.headers.get('content-security-policy')).toContain(new URL(callback).origin);

    const approval = await fetch(`${origin}/pilot/consent`, {
        method: 'POST',
        redirect: 'manual',
        headers: { Origin: resource.origin },
        body: new URLSearchParams({
            ticket: consent.searchParams.get('ticket')!,
            key: oauth.consentCode,
        }),
    });
    const redirect = new URL(approval.headers.get('location')!);
    expect(redirect.origin + redirect.pathname).toBe(callback);

    return fetch(`${origin}/token`, {
        method: 'POST',
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            client_id: clientId,
            redirect_uri: callback,
            ...tokenTarget,
            code: redirect.searchParams.get('code')!,
            code_verifier: verifier,
        }),
    });
};

it.each([
    ['ChatGPT', 'https://chatgpt.com/connector_platform_oauth_redirect'],
    ['Claude', CLAUDE_CALLBACK],
])('connects %s through registration, consent, and token exchange', async (_name, callback) => {
    const token = await connect(callback, { resource: resource.href });
    expect(await token.json()).toMatchObject({ scope: RECOGNITION_AUTHOR_SCOPE });
});

it('rejects a token request for another resource', async () => {
    const token = await connect(CLAUDE_CALLBACK, { resource: 'https://other.example.test/' });
    expect(token.status).toBe(400);
});

it('rejects a callback outside the supported chat apps', async () => {
    expect((await register('https://assistant.example/callback')).status).toBe(400);
});

it('advertises only the access this organization can grant', async () => {
    // Chat apps request every advertised scope. Nominations need a published badge first.
    for (const path of ['oauth-protected-resource', 'oauth-authorization-server']) {
        const metadata = await fetch(`${origin}/.well-known/${path}`);
        expect(await metadata.json()).toMatchObject({
            scopes_supported: [RECOGNITION_AUTHOR_SCOPE],
        });
    }
});
