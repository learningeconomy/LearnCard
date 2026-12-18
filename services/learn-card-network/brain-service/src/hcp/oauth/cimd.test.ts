import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
    CIMD_DEFAULT_TTL_SECONDS,
    CIMD_MAX_TTL_SECONDS,
    CIMD_MIN_TTL_SECONDS,
    CimdError,
    cimdAuthMethodProblem,
    cimdTtlSeconds,
    cimdUrlProblem,
    createCimdResolver,
    createMemoryCimdCache,
    isSpecialUseAddress,
    validateCimdDocument,
} from './cimd';
import { createTestTls } from './test-tls.fixture';

const ID = 'https://client.lc.test/oauth/client.json';
const doc = (extra: Record<string, unknown> = {}) => ({
    client_id: ID,
    client_name: 'Test Client',
    redirect_uris: ['http://127.0.0.1/callback', 'https://client.lc.test/cb'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    ...extra,
});

describe('CIMD -03 §3 client_id URL rules', () => {
    it.each([
        ['http://client.lc.test/c.json', /https/],
        ['https://client.lc.test', /path/],
        ['https://client.lc.test/', /path/],
        ['https://user:pw@client.lc.test/c.json', /userinfo/],
        ['https://client.lc.test/c.json#frag', /fragment/],
        ['https://client.lc.test/c.json?x=1', /query/],
        ['https://client.lc.test/a/../c.json', /dot segments/],
        ['https://client.lc.test/./c.json', /dot segments/],
    ])('refuses %s', (url, reason) => {
        expect(cimdUrlProblem(url)).toMatch(reason);
    });

    it('accepts an https URL with a path', () => {
        expect(cimdUrlProblem(ID)).toBeNull();
        expect(cimdUrlProblem('https://claude.ai/oauth/claude-code-client-metadata')).toBeNull();
    });
});

describe('CIMD -03 §10.7 SSRF: special-use addresses (RFC 6890)', () => {
    it.each([
        '127.0.0.1',
        '10.1.2.3',
        '172.16.0.1',
        '192.168.1.1',
        '169.254.169.254',
        '100.64.0.1',
        '0.0.0.0',
        '198.18.0.1',
        '224.0.0.1',
        '255.255.255.255',
        '::1',
        '::',
        'fe80::1',
        'fc00::1',
        'fd12::1',
        '::ffff:127.0.0.1',
        '::ffff:169.254.169.254',
        '64:ff9b::a9fe:a9fe',
        '2001:db8::1',
        'not-an-ip',
    ])('blocks %s', address => {
        expect(isSpecialUseAddress(address)).toBe(true);
    });

    it.each(['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111'])('allows %s', address => {
        expect(isSpecialUseAddress(address)).toBe(false);
    });
});

describe('CIMD document validation', () => {
    it('accepts a public client and intersects grant_types with what this AS issues', () => {
        const client = validateCimdDocument(
            ID,
            JSON.stringify(
                doc({ grant_types: ['authorization_code', 'refresh_token', 'implicit'] })
            )
        );
        expect(client).toMatchObject({
            client_id: ID,
            client_name: 'Test Client',
            grant_types: ['authorization_code', 'refresh_token'],
            token_endpoint_auth_method: 'none',
            localhostOnly: false,
        });
    });

    it('selects public PKCE from the methods published by ChatGPT', () => {
        const clientId = 'https://chatgpt.com/oauth/client.json';
        const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
        const metadata = {
            client_id: clientId,
            client_name: 'ChatGPT',
            redirect_uris: [redirect],
            grant_types: [
                'authorization_code',
                'refresh_token',
                'urn:ietf:params:oauth:grant-type:jwt-bearer',
            ],
            response_types: ['code'],
            token_endpoint_auth_method: 'private_key_jwt',
            token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
            jwks_uri: 'https://chatgpt.com/oauth/jwks.json',
        };

        expect(validateCimdDocument(clientId, JSON.stringify(metadata))).toEqual({
            client_id: clientId,
            client_name: 'ChatGPT',
            redirect_uris: [redirect],
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            token_endpoint_auth_method: 'none',
            created_at: 0,
            kind: 'cimd',
            localhostOnly: false,
        });
    });

    it('flags a client whose redirects are all loopback (a local app)', () => {
        const client = validateCimdDocument(
            ID,
            JSON.stringify(
                doc({ redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/cb'] })
            )
        );
        expect(client.localhostOnly).toBe(true);
    });

    it.each([
        [doc({ client_id: 'https://other.test/c.json' }), /does not match/],
        [doc({ client_secret: 's' }), /client_secret/],
        [doc({ client_name: '' }), /client_name/],
        [doc({ redirect_uris: [] }), /redirect_uris/],
        [doc({ redirect_uris: ['http://evil.test/cb'] }), /redirect_uris/],
        [doc({ grant_types: ['refresh_token'] }), /authorization_code/],
        [doc({ response_types: ['token'] }), /response_types/],
        [doc({ jwks: {}, jwks_uri: 'https://x' }), /jwks/],
        [doc({ token_endpoint_auth_method: 'client_secret_basic' }), /shared-secret/],
    ])('refuses an invalid document (%#)', (body, reason) => {
        expect(() => validateCimdDocument(ID, JSON.stringify(body))).toThrow(reason);
    });

    it('refuses non-JSON', () => {
        expect(() => validateCimdDocument(ID, '<html>')).toThrow(/JSON/);
    });
});

describe('CIMD -03 §5 token endpoint auth method rules', () => {
    it('assumes none when neither field is present (never RFC 7591 client_secret_basic)', () => {
        expect(cimdAuthMethodProblem({})).toBeNull();
    });
    it('picks none from the plural field even when others are listed', () => {
        expect(
            cimdAuthMethodProblem({
                token_endpoint_auth_methods_supported: ['private_key_jwt', 'none'],
            })
        ).toBeNull();
    });
    it('is invalid_client when none is not offered', () => {
        expect(
            cimdAuthMethodProblem({ token_endpoint_auth_methods_supported: ['private_key_jwt'] })
        ).toMatch(/only public clients/);
        expect(cimdAuthMethodProblem({ token_endpoint_auth_method: 'private_key_jwt' })).toMatch(
            /only public clients/
        );
    });
    it('requires the singular to be one of the plural when both are present', () => {
        expect(
            cimdAuthMethodProblem({
                token_endpoint_auth_method: 'private_key_jwt',
                token_endpoint_auth_methods_supported: ['none'],
            })
        ).toMatch(/must be one of/);
    });
    it('refuses any shared-secret method', () => {
        expect(
            cimdAuthMethodProblem({
                token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
            })
        ).toMatch(/shared-secret/);
    });
});

describe('CIMD cache TTL', () => {
    it('clamps max-age into [5 min, 24 h], defaults to 1 h, and honours no-store', () => {
        expect(cimdTtlSeconds(undefined)).toBe(CIMD_DEFAULT_TTL_SECONDS);
        expect(cimdTtlSeconds('max-age=10')).toBe(CIMD_MIN_TTL_SECONDS);
        expect(cimdTtlSeconds('public, max-age=999999')).toBe(CIMD_MAX_TTL_SECONDS);
        expect(cimdTtlSeconds('max-age=7200')).toBe(7200);
        expect(cimdTtlSeconds('no-store')).toBe(0);
        expect(cimdTtlSeconds('private, max-age=60')).toBe(0);
    });
});

describe('CIMD fetch over real TLS', () => {
    const tls = createTestTls(['client.lc.test', 'redirect.lc.test', '127.0.0.1']);
    let server: https.Server;
    let port = 0;
    const hits: string[] = [];
    let respond: (path: string) => {
        status: number;
        body?: string;
        headers?: Record<string, string>;
    } = () => ({ status: 200, body: JSON.stringify(doc()) });

    beforeAll(async () => {
        server = https.createServer(tls, (req, res) => {
            hits.push(req.url ?? '');
            const out = respond(req.url ?? '');
            res.writeHead(out.status, {
                'content-type': 'application/json',
                ...out.headers,
            });
            res.end(out.body ?? '');
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        port = (server.address() as AddressInfo).port;
    });
    afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

    const idOn = (path = '/oauth/client.json') => `https://client.lc.test:${port}${path}`;
    const resolver = (extra: Parameters<typeof createCimdResolver>[0] = {}) =>
        createCimdResolver({
            ca: tls.cert,
            allowLoopback: true,
            resolve: async () => [{ address: '127.0.0.1', family: 4 }],
            ...extra,
        });

    it('fetches, validates and caches a document', async () => {
        const id = idOn();
        respond = () => ({
            status: 200,
            body: JSON.stringify(doc({ client_id: id })),
            headers: { 'cache-control': 'max-age=600' },
        });
        const cache = createMemoryCimdCache();
        const r = resolver({ cache });
        const before = hits.length;
        await expect(r.resolve(id)).resolves.toMatchObject({ client_id: id, kind: 'cimd' });
        await expect(r.resolve(id)).resolves.toMatchObject({ client_id: id });
        expect(hits.length - before).toBe(1);
    });

    it('refuses a host that resolves to a special-use address unless loopback is allowed (dev only)', async () => {
        const id = idOn('/ssrf.json');
        respond = () => ({ status: 200, body: JSON.stringify(doc({ client_id: id })) });
        await expect(resolver({ allowLoopback: false }).resolve(id)).rejects.toMatchObject({
            kind: 'terminal',
            message: expect.stringMatching(/special-use/),
        });
        await expect(
            resolver({
                allowLoopback: true,
                resolve: async () => [{ address: '10.0.0.5', family: 4 }],
            }).resolve(id)
        ).rejects.toThrow(/special-use/);
    });

    describe('IP-literal client_id hosts are vetted before any connection (review of a86d3cc9a)', () => {
        const literalId = (host: string, path = '/literal.json') =>
            `https://${host}:${port}${path}`;

        it.each([
            '127.0.0.1',
            '[::1]',
            '[::ffff:127.0.0.1]',
            '10.0.0.5',
            '169.254.169.254',
            '192.168.1.1',
            '[fd12::1]',
            '[64:ff9b::a9fe:a9fe]',
        ])('refuses the special-use literal %s without connecting', async host => {
            const before = hits.length;
            await expect(
                resolver({ allowLoopback: false }).resolve(literalId(host))
            ).rejects.toMatchObject({
                kind: 'terminal',
                message: expect.stringMatching(/special-use/),
            });
            expect(hits.length - before).toBe(0);
        });

        it.each(['10.0.0.5', '169.254.169.254', '[fd12::1]'])(
            'the dev loopback exception does not open other special-use literals: %s',
            async host => {
                const before = hits.length;
                await expect(
                    resolver({ allowLoopback: true }).resolve(literalId(host))
                ).rejects.toThrow(/special-use/);
                expect(hits.length - before).toBe(0);
            }
        );

        it.each(['127.0.0.1'])(
            'the dev loopback exception still fetches a loopback literal: %s',
            async host => {
                const id = literalId(host, '/dev-literal.json');
                respond = () => ({ status: 200, body: JSON.stringify(doc({ client_id: id })) });
                await expect(resolver({ allowLoopback: true }).resolve(id)).resolves.toMatchObject({
                    client_id: id,
                });
            }
        );
    });

    it('refuses to allow loopback fetches in production', () => {
        expect(() => createCimdResolver({ allowLoopback: true, nodeEnv: 'production' })).toThrow(
            /not allowed/
        );
    });

    it('never follows a redirect', async () => {
        const id = idOn('/moved.json');
        respond = () => ({ status: 302, headers: { location: idOn('/oauth/client.json') } });
        const before = hits.length;
        await expect(resolver().resolve(id)).rejects.toThrow(/redirected/);
        expect(hits.length - before).toBe(1);
    });

    it('caps the body at 5 KB', async () => {
        const id = idOn('/big.json');
        respond = () => ({
            status: 200,
            body: JSON.stringify(doc({ client_id: id, logo: 'x'.repeat(6000) })),
        });
        await expect(resolver().resolve(id)).rejects.toThrow(/exceeds/);
    });

    it('refuses non-200 and non-JSON responses', async () => {
        respond = () => ({ status: 404 });
        await expect(resolver().resolve(idOn('/missing.json'))).rejects.toThrow(/HTTP 404/);
        respond = () => ({
            status: 200,
            body: '<html/>',
            headers: { 'content-type': 'text/html' },
        });
        await expect(resolver().resolve(idOn('/html.json'))).rejects.toThrow(/not JSON/);
    });

    it('rejects its own issuer as a client_id', async () => {
        const id = idOn('/self');
        await expect(resolver({ reservedIds: [id] }).resolve(id)).rejects.toThrow(/own identifier/);
    });

    it('serves the last good document on a transient failure, never a bad one', async () => {
        const id = idOn('/flaky.json');
        const cache = createMemoryCimdCache();
        respond = () => ({ status: 200, body: JSON.stringify(doc({ client_id: id })) });
        const r = resolver({ cache });
        await r.resolve(id);
        await cache.delete(`hcp-oauth:cimd:${id}`); // fresh copy expired
        respond = () => ({ status: 503 });
        await expect(r.resolve(id)).resolves.toMatchObject({ client_id: id });
        // A terminal answer (404) drops the stale copy too.
        await cache.delete(`hcp-oauth:cimd:${id}`);
        respond = () => ({ status: 404 });
        await expect(r.resolve(id)).rejects.toBeInstanceOf(CimdError);
        respond = () => ({ status: 503 });
        await expect(r.resolve(id)).rejects.toMatchObject({ kind: 'transient' });
    });

    it('does not cache a no-store document', async () => {
        const id = idOn('/nostore.json');
        respond = () => ({
            status: 200,
            body: JSON.stringify(doc({ client_id: id })),
            headers: { 'cache-control': 'no-store' },
        });
        const r = resolver();
        const before = hits.length;
        await r.resolve(id);
        await r.resolve(id);
        expect(hits.length - before).toBe(2);
    });
});
