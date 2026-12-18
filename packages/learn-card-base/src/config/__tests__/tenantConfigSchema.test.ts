import { describe, it, expect } from 'vitest';
import { ESCROW_AUTHORITY_TENANT_PATTERN } from '@learncard/sss-key-manager';

import {
    tenantConfigSchema,
    tenantAuthConfigSchema,
    parseTenantConfig,
    ESCROW_AUTHORITY_TENANT_LABEL,
} from '../tenantConfigSchema';
import { DEFAULT_LEARNCARD_TENANT_CONFIG } from '../tenantDefaults';

describe('tenantConfigSchema', () => {
    it('validates escrowAuthorityTenant exactly like the SDK', () => {
        expect(ESCROW_AUTHORITY_TENANT_LABEL.source).toBe(ESCROW_AUTHORITY_TENANT_PATTERN.source);
        expect(ESCROW_AUTHORITY_TENANT_LABEL.flags).toBe(ESCROW_AUTHORITY_TENANT_PATTERN.flags);
    });

    it('accepts Keycloak with default scopes', () => {
        const auth = tenantAuthConfigSchema.parse({
            provider: 'keycloak',
            sss: {},
            keycloak: {
                serverUrl: 'https://auth.example.org',
                realm: 'learncard',
                clientId: 'app',
            },
        });
        expect(auth.keycloak?.scopes).toEqual(['openid', 'profile', 'email', 'phone']);
    });

    it('requires the Keycloak block for the Keycloak provider', () => {
        const result = tenantAuthConfigSchema.safeParse({ provider: 'keycloak', sss: {} });
        expect(result.success).toBe(false);
        expect(result.error?.issues).toContainEqual(
            expect.objectContaining({ path: ['keycloak'] })
        );
    });

    it('preserves unknown Keycloak config keys', () => {
        const auth = tenantAuthConfigSchema.parse({
            provider: 'keycloak',
            sss: {},
            keycloak: {
                serverUrl: 'https://auth.example.org',
                realm: 'learncard',
                clientId: 'app',
                future: true,
            },
        });
        expect(auth.keycloak?.future).toBe(true);
    });

    it('validates the default config successfully', () => {
        const result = tenantConfigSchema.safeParse(DEFAULT_LEARNCARD_TENANT_CONFIG);

        expect(result.success).toBe(true);
    });

    it('requires strategy-specific auth configuration', () => {
        const result = tenantConfigSchema.safeParse({
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            auth: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.auth,
                keyDerivation: 'web3auth',
                web3Auth: undefined,
            },
        });

        expect(result.success).toBe(false);
        expect(result.error?.issues.some(issue => issue.path.join('.') === 'auth.web3Auth')).toBe(
            true
        );
    });

    it('returns the full config shape from defaults', () => {
        const result = tenantConfigSchema.parse(DEFAULT_LEARNCARD_TENANT_CONFIG);

        expect(result.tenantId).toBe('learncard');
        expect(result.domain).toBe('learncard.app');
        expect(result.apis.brainService).toContain('network.learncard.com');
        expect(result.auth.provider).toBe('firebase');
        expect(result.auth.keyDerivation).toBe('sss');
        expect(result.storage.provider).toBe('filestack');
        if (result.storage.provider === 'filestack') {
            expect(result.storage.apiKey).toBe('A7RsW3VzfSNO2TCsFJ6Eiz');
            expect(result.storage.cdnDomain).toBe('cdn.filestackcontent.com');
        }
        expect(result.branding.name).toBe('LearnCard');
        expect(result.features.aiFeatures).toBe(true);
        expect(result.observability.launchDarklyClientId).toBeTruthy();
        expect(result.native.bundleId).toBe('com.learncard.app');
    });

    it('applies Zod defaults for missing optional fields', () => {
        const minimal = {
            tenantId: 'test',
            domain: 'test.example.com',
            apis: {
                brainService: 'https://brain.test.com/trpc',
                brainServiceApi: 'https://brain.test.com/api',
                cloudService: 'https://cloud.test.com/trpc',
                lcaApi: 'https://api.test.com/trpc',
            },
            auth: {
                firebase: {
                    apiKey: 'test-key',
                    authDomain: 'test.firebaseapp.com',
                    projectId: 'test',
                    storageBucket: 'test.appspot.com',
                    messagingSenderId: '123',
                    appId: '1:123:web:abc',
                },
                sss: {},
            },
            branding: {
                name: 'Test App',
            },
            features: {},
            observability: {
                launchDarklyClientId: 'test-ld-id',
            },
            links: {},
            native: {
                bundleId: 'com.test.app',
                displayName: 'Test',
                deepLinkDomains: ['test.example.com'],
            },
        };

        const result = tenantConfigSchema.parse(minimal);

        // Zod defaults should be applied
        expect(result.auth.provider).toBe('firebase');
        expect(result.auth.keyDerivation).toBe('sss');
        expect(result.auth.sss?.enableEmailBackupShare).toBe(true);
        expect(result.auth.sss?.escrowRelayPublicKey).toBe('');
        expect(result.auth.sss?.escrowRelayKeyId).toBe('');
        expect(result.auth.sss?.escrowEnclaveMode).toBe('off');
        expect(result.auth.sss?.escrowEnclavePublicKeys).toEqual([]);
        expect(result.auth.sss?.escrowEnclaveMeasurements).toEqual([]);
        expect(result.auth.sss?.requireEmailForPhoneUsers).toBe(true);
        expect(result.branding.defaultTheme).toBe('colorful');
        expect(result.branding.loginRedirectPath).toBe('/waitingsofa?loginCompleted=true');
        expect(result.features.aiFeatures).toBe(true);
        expect(result.features.analytics).toBe(true);
        expect(result.features.escrowRolloutPercent).toBe(0);
        expect(result.features.escrowRolloutAllowlist).toEqual([]);
        expect(result.observability.analyticsProvider).toBe('noop');
        expect(result.storage.provider).toBe('filestack');
        expect(result.registries).toEqual({ badgePackUrls: [], badgePackAssets: [] });
    });

    it.each([
        {
            registries: undefined,
            expected: { badgePackUrls: [], badgePackAssets: [] },
        },
        {
            registries: {},
            expected: { badgePackUrls: [], badgePackAssets: [] },
        },
        {
            registries: { badgePackUrls: ['https://example.org/badges.json'] },
            expected: {
                badgePackUrls: ['https://example.org/badges.json'],
                badgePackAssets: [],
            },
        },
        {
            registries: { badgePackAssets: ['example'], future: true },
            expected: { badgePackUrls: [], badgePackAssets: ['example'], future: true },
        },
    ])(
        'fills missing registry arrays without replacing configured sources: $registries',
        ({ registries, expected }) => {
            const result = tenantConfigSchema.parse({
                ...DEFAULT_LEARNCARD_TENANT_CONFIG,
                registries,
            });

            expect(result.registries).toEqual(expected);
        }
    );

    it('accepts an explicit escrow rollout percent and allowlist', () => {
        const allowlistHash = 'a'.repeat(64);
        const result = tenantConfigSchema.parse({
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            features: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.features,
                escrowRolloutPercent: 25,
                escrowRolloutAllowlist: [allowlistHash],
            },
        });

        expect(result.features.escrowRolloutPercent).toBe(25);
        expect(result.features.escrowRolloutAllowlist).toEqual([allowlistHash]);
    });

    it.each([-1, 101, 1.5])('rejects an out-of-range escrowRolloutPercent (%s)', percent => {
        const result = tenantConfigSchema.safeParse({
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            features: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.features,
                escrowRolloutPercent: percent,
            },
        });

        expect(result.success).toBe(false);
    });

    it('rejects escrowRolloutAllowlist entries that are not 64-char hex hashes', () => {
        const result = tenantConfigSchema.safeParse({
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            features: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.features,
                escrowRolloutAllowlist: ['not-a-hash'],
            },
        });

        expect(result.success).toBe(false);
    });

    it('validates sample persona contract configuration', () => {
        const result = tenantConfigSchema.parse({
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            features: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.features,
                samplePersonas: [
                    {
                        id: 'student',
                        contractUri: 'lc:network:network.example/trpc:contract:student',
                    },
                ],
                legacySamplePersonaContractUris: [
                    'lc:network:network.example/trpc:contract:legacy',
                ],
            },
        });

        expect(result.features.samplePersonas).toEqual([
            {
                id: 'student',
                contractUri: 'lc:network:network.example/trpc:contract:student',
            },
        ]);
        expect(result.features.legacySamplePersonaContractUris).toEqual([
            'lc:network:network.example/trpc:contract:legacy',
        ]);
    });

    it('accepts S3 storage config and preserves extra fields', () => {
        const withS3Storage = {
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            storage: {
                provider: 's3',
                uploadEndpoint: 'https://uploads.example.com/images',
                cdnDomain: 'cdn.mytenant.app',
                bucket: 'mytenant-images',
                customField: 'preserved',
            },
        };

        const result = tenantConfigSchema.parse(withS3Storage);

        expect(result.storage.provider).toBe('s3');
        if (result.storage.provider === 's3') {
            expect(result.storage.uploadEndpoint).toBe('https://uploads.example.com/images');
            expect(result.storage.cdnDomain).toBe('cdn.mytenant.app');
            expect(result.storage.bucket).toBe('mytenant-images');
            expect((result.storage as Record<string, unknown>).customField).toBe('preserved');
        }
    });

    it('rejects config with missing required fields', () => {
        const invalid = {
            tenantId: 'test',
            // missing domain, apis, etc.
        };

        const result = tenantConfigSchema.safeParse(invalid);

        expect(result.success).toBe(false);
    });

    it('accepts branding asset URL fields', () => {
        const withAssets = {
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            branding: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.branding,
                textLogoUrl: '/branding/text-logo.svg',
                brandMarkUrl: '/branding/brand-mark.png',
                appIconUrl: '/branding/app-icon.png',
                desktopLoginBgUrl: '/branding/desktop-login-bg.png',
                desktopLoginBgAltUrl: '/branding/desktop-login-bg-alt.png',
            },
        };

        const result = tenantConfigSchema.parse(withAssets);

        expect(result.branding.textLogoUrl).toBe('/branding/text-logo.svg');
        expect(result.branding.brandMarkUrl).toBe('/branding/brand-mark.png');
        expect(result.branding.appIconUrl).toBe('/branding/app-icon.png');
        expect(result.branding.desktopLoginBgUrl).toBe('/branding/desktop-login-bg.png');
        expect(result.branding.desktopLoginBgAltUrl).toBe('/branding/desktop-login-bg-alt.png');
    });

    it('accepts absolute URLs for branding assets', () => {
        const withAbsolute = {
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            branding: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.branding,
                textLogoUrl: 'https://cdn.example.com/logo.svg',
                appIconUrl: 'https://cdn.example.com/icon.png',
            },
        };

        const result = tenantConfigSchema.parse(withAbsolute);

        expect(result.branding.textLogoUrl).toBe('https://cdn.example.com/logo.svg');
        expect(result.branding.appIconUrl).toBe('https://cdn.example.com/icon.png');
    });

    it('leaves branding asset fields undefined when not provided', () => {
        const result = tenantConfigSchema.parse(DEFAULT_LEARNCARD_TENANT_CONFIG);

        expect(result.branding.textLogoUrl).toBeUndefined();
        expect(result.branding.brandMarkUrl).toBeUndefined();
        expect(result.branding.appIconUrl).toBeUndefined();
        expect(result.branding.desktopLoginBgUrl).toBeUndefined();
        expect(result.branding.desktopLoginBgAltUrl).toBeUndefined();
    });

    it.each([{}, { userflowToken: 'retired-test-token' }])(
        'accepts observability configuration with retired properties: %j',
        legacyProperties => {
            const result = tenantConfigSchema.parse({
                ...DEFAULT_LEARNCARD_TENANT_CONFIG,
                features: { ...DEFAULT_LEARNCARD_TENANT_CONFIG.features, analytics: false },
                observability: {
                    ...DEFAULT_LEARNCARD_TENANT_CONFIG.observability,
                    ...legacyProperties,
                    analyticsProvider: 'firebase',
                },
            });

            expect(result.features.analytics).toBe(false);
            expect(result.observability.analyticsProvider).toBe('firebase');
            expect(result.observability).toEqual({
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.observability,
                ...legacyProperties,
                analyticsProvider: 'firebase',
            });
        }
    );

    it('preserves extra fields via .passthrough()', () => {
        const withExtra = {
            ...DEFAULT_LEARNCARD_TENANT_CONFIG,
            apis: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.apis,
                customEndpoint: 'https://custom.example.com',
            },
        };

        const result = tenantConfigSchema.parse(withExtra);

        expect((result.apis as Record<string, unknown>).customEndpoint).toBe(
            'https://custom.example.com'
        );
    });
});

describe('parseTenantConfig', () => {
    it('returns validated config for valid input', () => {
        const config = parseTenantConfig(DEFAULT_LEARNCARD_TENANT_CONFIG, 'test');

        expect(config.tenantId).toBe('learncard');
    });

    it('throws actionable errors for invalid input', () => {
        expect(() => parseTenantConfig({ tenantId: 'bad' }, 'test fixture')).toThrow(
            /Invalid TenantConfig from test fixture/
        );
    });
});
