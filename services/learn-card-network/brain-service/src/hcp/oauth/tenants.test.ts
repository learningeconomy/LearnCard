import { describe, expect, it } from 'vitest';

import {
    DEFAULT_CONSENT_PATH,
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
