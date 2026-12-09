import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';

import {
    DEFAULT_CONSENT_PATH,
    TENANT_MCP_PATH,
    consentUrlFor,
    isProductionTenant,
    parseHcpOAuthTenants,
    tenantForHost,
    tenantForIssuer,
} from './tenants';

const learncard = {
    host: 'auth.learncard.app',
    issuer: 'https://auth.learncard.app',
    consentOrigin: 'https://learncard.app',
};

describe('HCP_OAUTH_TENANTS', () => {
    it('is empty by default (no production AS served)', () => {
        expect(parseHcpOAuthTenants(undefined)).toEqual([]);
        expect(parseHcpOAuthTenants('')).toEqual([]);
        expect(parseHcpOAuthTenants('[]')).toEqual([]);
    });

    it('defaults the resource to <issuer>/mcp and consent to the app route (not /hcp/connect)', () => {
        const [tenant] = parseHcpOAuthTenants(JSON.stringify([learncard]));
        expect(tenant).toEqual({
            host: 'auth.learncard.app',
            issuer: 'https://auth.learncard.app',
            resource: 'https://auth.learncard.app/mcp',
            consentOrigin: 'https://learncard.app',
            consentPath: DEFAULT_CONSENT_PATH,
        });
        expect(consentUrlFor(tenant!)).toBe('https://learncard.app/connect-app');
        expect(DEFAULT_CONSENT_PATH).not.toContain('/hcp');
    });

    it.each([
        ['not json', /JSON array/],
        [JSON.stringify([{ ...learncard, issuer: 'https://auth.vetpass.app' }]), /not on host/],
        [JSON.stringify([{ ...learncard, issuer: 'http://auth.learncard.app' }]), /https/],
        [JSON.stringify([{ ...learncard, issuer: 'https://auth.learncard.app/x' }]), /origin/],
        [JSON.stringify([{ ...learncard, resource: 'https://other.app/mcp' }]), /issuer's origin/],
        [JSON.stringify([{ ...learncard, consentOrigin: 'https://learncard.app/x' }]), /origin/],
        [JSON.stringify([learncard, learncard]), /duplicate/],
        [JSON.stringify([{ ...learncard, extra: 1 }]), /./],
    ])('refuses a bad config (%#)', (raw, reason) => {
        expect(() => parseHcpOAuthTenants(raw)).toThrow(reason);
    });

    describe('resource and host shape (review of 39de914b7)', () => {
        it('accepts the resource only as <issuer>/mcp, with or without a trailing slash', () => {
            for (const resource of [
                'https://auth.learncard.app/mcp',
                'https://auth.learncard.app/mcp/',
            ])
                expect(
                    parseHcpOAuthTenants(JSON.stringify([{ ...learncard, resource }]))[0]!.resource
                ).toBe('https://auth.learncard.app/mcp');
        });

        it.each([
            'https://auth.learncard.app/alternate-mcp',
            'https://auth.learncard.app/mcp/extra',
            'https://auth.learncard.app/MCP',
            'https://auth.learncard.app/',
            'https://auth.learncard.app',
            'https://auth.learncard.app/oauth/mcp',
        ])('refuses a resource the hcpAuth gateway does not route: %s', resource => {
            expect(() =>
                parseHcpOAuthTenants(JSON.stringify([{ ...learncard, resource }]))
            ).toThrow(/must be https:\/\/auth\.learncard\.app\/mcp/);
        });

        it.each(['learncard.app', 'api.learncard.app', 'authx.learncard.app', 'auth.app'])(
            'refuses a public host that is not auth.<tenant>: %s',
            host => {
                expect(() =>
                    parseHcpOAuthTenants(
                        JSON.stringify([{ ...learncard, host, issuer: `https://${host}` }])
                    )
                ).toThrow(/auth\.<tenant>/);
            }
        );

        it('a loopback dev tenant keeps its own host, but still serves only /mcp', () => {
            const dev = {
                host: '127.0.0.1:18767',
                issuer: 'http://127.0.0.1:18767',
                consentOrigin: 'http://localhost:3000',
            };
            expect(parseHcpOAuthTenants(JSON.stringify([dev]))[0]!.resource).toBe(
                'http://127.0.0.1:18767/mcp'
            );
            expect(() =>
                parseHcpOAuthTenants(
                    JSON.stringify([{ ...dev, resource: 'http://127.0.0.1:18767/other' }])
                )
            ).toThrow(/\/mcp/);
        });

        it('every path a tenant advertises is a route on the hcpAuth gateway (serverless.yml)', () => {
            const config = parse(
                readFileSync(new URL('../../../serverless.yml', import.meta.url), 'utf8')
            );
            const routes: string[] = config.functions.hcpAuth.events.map(
                (event: { httpApi: string }) => event.httpApi
            );
            expect(TENANT_MCP_PATH).toBe('/mcp');
            const [tenant] = parseHcpOAuthTenants(JSON.stringify([learncard]));
            const mcpPath = new URL(tenant!.resource).pathname;
            expect(routes).toContain(`ANY ${mcpPath}`);
            // PRM is path-inserted (RFC 9728 §3): /.well-known/oauth-protected-resource/mcp.
            expect(routes).toContain('GET /.well-known/oauth-protected-resource/{path+}');
        });
    });

    describe('consent origin (review of 39de914b7)', () => {
        it.each(['http://learncard.app', 'http://127.0.0.1:3000', 'http://localhost:3000'])(
            'a public tenant refuses a cleartext consent origin: %s',
            consentOrigin => {
                expect(() =>
                    parseHcpOAuthTenants(JSON.stringify([{ ...learncard, consentOrigin }]))
                ).toThrow(/consentOrigin .* must use https/);
            }
        );

        it('a loopback dev tenant may use a loopback http consent origin, never a public one', () => {
            const dev = { host: '127.0.0.1:18767', issuer: 'http://127.0.0.1:18767' };
            expect(
                parseHcpOAuthTenants(
                    JSON.stringify([{ ...dev, consentOrigin: 'http://localhost:3000' }])
                )[0]!.consentOrigin
            ).toBe('http://localhost:3000');
            expect(() =>
                parseHcpOAuthTenants(
                    JSON.stringify([{ ...dev, consentOrigin: 'http://app.example.test' }])
                )
            ).toThrow(/must use https/);
        });

        it('NODE_ENV production refuses http consent even for a loopback tenant', () => {
            const dev = {
                host: '127.0.0.1:18767',
                issuer: 'http://127.0.0.1:18767',
                consentOrigin: 'http://localhost:3000',
            };
            expect(() =>
                parseHcpOAuthTenants(JSON.stringify([dev]), { nodeEnv: 'production' })
            ).toThrow(/must use https/);
            expect(
                parseHcpOAuthTenants(
                    JSON.stringify([{ ...dev, consentOrigin: 'https://localhost:3000' }]),
                    { nodeEnv: 'production' }
                )
            ).toHaveLength(1);
        });

        it('builds the consent URL from the https origin', () => {
            const [tenant] = parseHcpOAuthTenants(JSON.stringify([learncard]));
            expect(new URL(consentUrlFor(tenant!)).protocol).toBe('https:');
        });
    });

    it('matches the Host header exactly and finds a tenant by issuer', () => {
        const tenants = parseHcpOAuthTenants(
            JSON.stringify([
                learncard,
                {
                    host: 'auth.vetpass.app',
                    issuer: 'https://auth.vetpass.app',
                    consentOrigin: 'https://vetpass.app',
                },
            ])
        );
        expect(tenantForHost(tenants, 'AUTH.learncard.app')?.issuer).toBe(
            'https://auth.learncard.app'
        );
        expect(tenantForHost(tenants, 'network.learncard.com')).toBeNull();
        expect(tenantForHost(tenants, 'auth.learncard.app.evil.test')).toBeNull();
        expect(tenantForHost(tenants, undefined)).toBeNull();
        expect(tenantForIssuer(tenants, 'https://auth.vetpass.app/')?.host).toBe(
            'auth.vetpass.app'
        );
        expect(isProductionTenant(tenants[0]!)).toBe(true);
        expect(isProductionTenant({ issuer: 'http://127.0.0.1:18767' })).toBe(false);
    });
});

describe('checked-in stage config (config/*.json) and the serverless.yml auth domains', () => {
    const readJson = (name: string): Record<string, string> =>
        JSON.parse(readFileSync(new URL(`../../../config/${name}`, import.meta.url), 'utf8'));
    const base = readJson('config.json');
    const stage = (name: string) => ({ ...base, ...readJson(name) });
    const manifest = parse(
        readFileSync(new URL('../../../serverless.yml', import.meta.url), 'utf8')
    );
    const authDomains = (key: string): string[] =>
        (manifest.custom.hcpAuthDomains[key] as { domainName: string }[]).map(
            domain => domain.domainName
        );

    it('staging (config.dev.json) serves auth.staging.network.learncard.com, consent on staging.learncard.ai', () => {
        const config = stage('config.dev.json');
        expect(parseHcpOAuthTenants(config.HCP_OAUTH_TENANTS, { nodeEnv: 'production' })).toEqual([
            {
                host: 'auth.staging.network.learncard.com',
                issuer: 'https://auth.staging.network.learncard.com',
                resource: 'https://auth.staging.network.learncard.com/mcp',
                consentOrigin: 'https://staging.learncard.ai',
                consentPath: DEFAULT_CONSENT_PATH,
            },
        ]);
        // The alias serverless.yml declares for service lcn-brain-service, stage dev.
        expect(config.HCP_OAUTH_KMS_KEY_ID).toBe('alias/lcn-brain-service-dev-hcp-oauth-signing');
        expect(manifest.resources.Resources.HcpOAuthSigningKeyAlias.Properties.AliasName).toBe(
            'alias/${self:service}-${self:provider.stage}-hcp-oauth-signing'
        );
    });

    it('production serves no tenant yet and selects no KMS key', () => {
        const config = stage('config.production.json');
        expect(parseHcpOAuthTenants(config.HCP_OAUTH_TENANTS, { nodeEnv: 'production' })).toEqual(
            []
        );
        expect(config.HCP_OAUTH_KMS_KEY_ID).toBe('');
    });

    it.each([
        ['config.dev.json', 'learncard-dev'],
        ['config.production.json', 'learncard-production'],
        ['config.scouts.dev.json', 'scouts-dev'],
        ['config.scouts.production.json', 'scouts-production'],
    ])(
        'every tenant host in %s has a custom domain on that deploy (%s), and no extras',
        (file, key) => {
            const hosts = parseHcpOAuthTenants(stage(file).HCP_OAUTH_TENANTS, {
                nodeEnv: 'production',
            }).map(tenant => tenant.host);
            expect(authDomains(key).sort()).toEqual(hosts.sort());
        }
    );

    it('the signing key is P-384 and its grants pin ECDSA_SHA_384', () => {
        const resources = manifest.resources.Resources;
        expect(resources.HcpOAuthSigningKey).toBeUndefined();
        const key = resources.HcpOAuthSigningKeyP384;
        expect(key.Properties).toMatchObject({ KeySpec: 'ECC_NIST_P384', KeyUsage: 'SIGN_VERIFY' });
        expect(key.DeletionPolicy).toBe('Retain');
        const signStatements = [
            ...key.Properties.KeyPolicy.Statement,
            ...resources.HcpOAuthSigningKeyPolicy.Properties.PolicyDocument.Statement,
        ].filter((statement: { Action: string }) => statement.Action === 'kms:Sign');
        expect(signStatements).toHaveLength(2);
        for (const statement of signStatements)
            expect(statement.Condition).toEqual({
                StringEquals: { 'kms:SigningAlgorithm': 'ECDSA_SHA_384' },
            });
        expect(resources.HcpOAuthSigningKeyAlias.Properties.TargetKeyId).toEqual({
            Ref: 'HcpOAuthSigningKeyP384',
        });
    });
});
