import { createServer, type Server } from 'node:http';
import { afterAll, describe, expect, it } from 'vitest';

import { makeHarness } from '../v1/service/test-harness';
import { createHcpOAuthApp } from './app';
import { generateLocalSigner } from './signer';

const listen = async (
    app: ReturnType<typeof createHcpOAuthApp>
): Promise<{ server: Server; baseUrl: string }> => {
    const server = createServer(app);
    await new Promise<void>((resolve, reject) => {
        server.listen(0, '127.0.0.1', () => resolve());
        server.on('error', reject);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('expected TCP port');
    return { server, baseUrl: `http://127.0.0.1:${address.port}` };
};

const close = async (server: Server) =>
    new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve()))
    );

describe('HCP HTTP rate limits', () => {
    const harness = makeHarness();

    const app = createHcpOAuthApp({
        store: harness.store,
        hcp: harness.deps,
        issuerUrl: 'http://127.0.0.1',
        resourceUrl: 'http://127.0.0.1',
        signer: generateLocalSigner(),
        now: harness.deps.now,
        consentAppUrl: 'http://app.test',
        devTypedConsent: true,
        rateLimit: { limit: 3, windowMs: 60_000 },
    });

    let server: Server;
    let baseUrl: string;

    afterAll(async () => {
        if (server) await close(server);
    });

    it('returns 429 on /.well-known/oauth-authorization-server past the limit', async () => {
        ({ server, baseUrl } = await listen(app));
        const statuses: number[] = [];
        let limitedBody: unknown;
        for (let i = 0; i < 4; i += 1) {
            const response = await fetch(`${baseUrl}/.well-known/oauth-authorization-server`);
            statuses.push(response.status);
            if (response.status === 429) limitedBody = await response.json();
        }
        expect(statuses).toEqual([200, 200, 200, 429]);
        expect(limitedBody).toEqual({
            error: 'temporarily_unavailable',
            error_description: 'Too many requests. Try again later.',
        });
    });
});
