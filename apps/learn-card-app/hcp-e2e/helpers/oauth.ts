import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { FORBIDDEN_PORTS, ISSUER_URL } from '../stack';

/**
 * A loopback redirect_uri the browser really lands on (RFC 8252). Playwright routes
 * cannot catch the second hop of a redirect chain, so this is a real listener on an
 * ephemeral 127.0.0.1 port.
 */
export type Callback = {
    redirectUri: string;
    /** The next request the browser makes to the callback. */
    next: () => Promise<URL>;
    close: () => Promise<void>;
};

export const callbackServer = async (): Promise<Callback> => {
    const hits: URL[] = [];
    const waiters: ((url: URL) => void)[] = [];
    const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        res.writeHead(200, { 'content-type': 'text/plain' }).end('HCP E2E callback');
        if (url.pathname !== '/callback') return;
        const waiter = waiters.shift();
        if (waiter) waiter(url);
        else hits.push(url);
    });
    for (;;) {
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => resolve());
        });
        const { port } = server.address() as AddressInfo;
        if (!FORBIDDEN_PORTS.includes(port)) break;
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
    const { port } = server.address() as AddressInfo;
    return {
        redirectUri: `http://127.0.0.1:${port}/callback`,
        next: () => {
            const hit = hits.shift();
            return hit ? Promise.resolve(hit) : new Promise(resolve => waiters.push(resolve));
        },
        close: () => new Promise(resolve => server.close(() => resolve())),
    };
};

/** Dynamic client registration (RFC 7591), public client. */
export const registerClient = async (redirectUri: string, clientName: string) => {
    const res = await fetch(`${ISSUER_URL}/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            client_name: clientName,
            redirect_uris: [redirectUri],
            token_endpoint_auth_method: 'none',
        }),
    });
    if (res.status !== 201) throw new Error(`register failed: ${res.status}`);
    return (await res.json()) as { client_id: string; client_name?: string };
};

const base64url = (bytes: Buffer) => bytes.toString('base64url');

/** An Authorization Code + PKCE request: the URL to open and what the client keeps. */
export const authorizeRequest = (input: {
    clientId: string;
    redirectUri: string;
    scope?: string;
}) => {
    const verifier = base64url(randomBytes(32));
    const state = base64url(randomBytes(12));
    const url = new URL(`${ISSUER_URL}/oauth/authorize`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', input.clientId);
    url.searchParams.set('redirect_uri', input.redirectUri);
    url.searchParams.set(
        'code_challenge',
        base64url(createHash('sha256').update(verifier).digest())
    );
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);
    if (input.scope !== undefined) url.searchParams.set('scope', input.scope);
    return { url: url.toString(), verifier, state };
};

export type TokenResponse = {
    status: number;
    body: { access_token?: string; scope?: string; token_type?: string; error?: string };
};

export const exchangeCode = async (input: {
    code: string;
    clientId: string;
    redirectUri: string;
    verifier: string;
}): Promise<TokenResponse> => {
    const res = await fetch(`${ISSUER_URL}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: input.code,
            redirect_uri: input.redirectUri,
            client_id: input.clientId,
            code_verifier: input.verifier,
        }),
    });
    return { status: res.status, body: await res.json() };
};

/** The DID the AS derives for an OAuth client (oauth/client-did.ts). */
export const oauthClientDid = (clientId: string) =>
    `did:web:${new URL(ISSUER_URL).host.toLowerCase().replace(/:/g, '%3A')}:hcp:oauth-clients:${clientId}`;
