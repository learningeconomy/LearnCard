/**
 * Test fixture: a registered OAuth client must survive an AS restart. Each "process"
 * is a fresh app with its own in-memory sessions over a fresh store instance from
 * `makeStore`; only what the store persists carries over.
 */
import { createServer } from 'node:http';

import { makeHarness } from '../v1/service/test-harness';
import type { HcpV1Store } from '../v1/store/port';
import { createHcpOAuthApp } from './app';
import { createCodeChallenge, createCodeVerifier } from './pkce';
import { generateLocalSigner } from './signer';

const REDIRECT = 'http://127.0.0.1:33418/callback';

const startAs = async (store: HcpV1Store) => {
    const harness = makeHarness();
    const server = createServer(
        createHcpOAuthApp({
            store,
            hcp: { ...harness.deps, store },
            issuerUrl: 'http://as.test',
            resourceUrl: 'http://as.test',
            signer: generateLocalSigner(),
            consentAppUrl: 'http://app.test',
        })
    );
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('expected TCP port');
    return {
        url: `http://127.0.0.1:${address.port}`,
        stop: () => new Promise<void>(resolve => server.close(() => resolve())),
    };
};

const authorize = (url: string, clientId: string) => {
    const query = new URLSearchParams({
        client_id: clientId,
        redirect_uri: REDIRECT,
        response_type: 'code',
        code_challenge: createCodeChallenge(createCodeVerifier()),
        code_challenge_method: 'S256',
        state: 's',
    });
    return fetch(`${url}/oauth/authorize?${query}`, { redirect: 'manual' });
};

export type RestartOutcome = {
    /** Authorize with the client registered before the restart. */
    afterRestart: { status: number; location: string | null };
    unknownAuthorize: { status: number; body: { error?: string; error_description?: string } };
    unknownToken: { status: number; body: { error?: string; error_description?: string } };
};

export const registerThenRestart = async (makeStore: () => HcpV1Store): Promise<RestartOutcome> => {
    const first = await startAs(makeStore());
    let clientId: string;
    try {
        const registered = await fetch(`${first.url}/oauth/register`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: 'Claude Code' }),
        });
        clientId = ((await registered.json()) as { client_id: string }).client_id;
    } finally {
        await first.stop();
    }

    const second = await startAs(makeStore());
    try {
        const after = await authorize(second.url, clientId);
        const unknown = await authorize(second.url, 'hcp_oauth_never_registered');
        const token = await fetch(`${second.url}/oauth/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'authorization_code',
                code: 'c',
                redirect_uri: REDIRECT,
                client_id: 'hcp_oauth_never_registered',
                code_verifier: createCodeVerifier(),
            }).toString(),
        });
        return {
            afterRestart: { status: after.status, location: after.headers.get('location') },
            unknownAuthorize: { status: unknown.status, body: await unknown.json() },
            unknownToken: { status: token.status, body: await token.json() },
        };
    } finally {
        await second.stop();
    }
};
