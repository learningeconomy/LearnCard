import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createHcpAuthServer } from '../auth-server';
import { makeHarness } from '../v1/service/test-harness';
import { createMemoryKv } from './kv';
import { createLocalSigner, generateLocalSigner } from './signer';
import { runHcpOAuthSmoke } from './smoke';
import { parseHcpOAuthTenants } from './tenants';

/** The real hcpAuth gateway (createHcpAuthServer) for one loopback tenant on a free port. */
const startGateway = async (signer = generateLocalSigner()) => {
    const server = http.createServer();
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const issuer = `http://127.0.0.1:${port}`;
    const tenants = parseHcpOAuthTenants(
        JSON.stringify([
            { host: `127.0.0.1:${port}`, issuer, consentOrigin: 'http://127.0.0.1:3000' },
        ]),
        { nodeEnv: 'test' }
    );
    const harness = makeHarness();
    server.on(
        'request',
        createHcpAuthServer({
            tenants,
            signer,
            deps: () => harness.deps,
            kv: createMemoryKv(),
            dcrEnabled: true,
            nodeEnv: 'test',
        })
    );
    return { server, issuer, port };
};

const close = (server: http.Server) => new Promise<void>(resolve => server.close(() => resolve()));

describe('hcp-oauth-smoke against the real hcpAuth gateway (loopback tenant)', () => {
    let gateway: Awaited<ReturnType<typeof startGateway>>;
    beforeAll(async () => {
        gateway = await startGateway();
    });
    afterAll(async () => close(gateway.server));

    it('passes all four checks on a configured tenant host', async () => {
        const checks = await runHcpOAuthSmoke(gateway.issuer);
        expect(checks.map(check => check.name)).toEqual([
            'GET /.well-known/oauth-authorization-server',
            'GET /.well-known/oauth-protected-resource/mcp',
            'GET /.well-known/jwks.json (P-384)',
            'POST /mcp without a token is 401',
        ]);
        expect(checks.filter(check => !check.ok)).toEqual([]);
    });

    it('fails every check on a host that is not a tenant (the staging 404 today)', async () => {
        const checks = await runHcpOAuthSmoke(`http://localhost:${gateway.port}`);
        expect(checks.every(check => !check.ok)).toBe(true);
        expect(checks[0]!.detail).toBe('status 404, expected 200');
    });
});

describe('hcp-oauth-smoke JWKS check', () => {
    it('fails a P-256 JWKS', async () => {
        const p256 = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
            format: 'jwk',
        });
        const fetchImpl = async (url: string) =>
            url.endsWith('/.well-known/jwks.json')
                ? Response.json({ keys: [{ ...p256, d: undefined, alg: 'ES256', kid: 'k' }] })
                : new Response(null, { status: 500 });
        const checks = await runHcpOAuthSmoke('https://auth.example.test', fetchImpl);
        expect(checks[2]).toMatchObject({ ok: false, detail: expect.stringMatching(/P-256/) });
    });

    it('passes the JWKS a P-384 local signer publishes', async () => {
        const signer = createLocalSigner(
            generateKeyPairSync('ec', { namedCurve: 'P-384' }).privateKey
        );
        const jwks = await signer.jwks();
        const fetchImpl = async (url: string) =>
            url.endsWith('/.well-known/jwks.json')
                ? Response.json(jwks)
                : new Response(null, { status: 500 });
        const checks = await runHcpOAuthSmoke('https://auth.example.test', fetchImpl);
        expect(checks[2]).toEqual({
            name: 'GET /.well-known/jwks.json (P-384)',
            ok: true,
            detail: 'ok',
        });
    });
});
