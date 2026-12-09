import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { resolveTenantConfig } from '../resolveTenantConfig';
import { DEFAULT_LEARNCARD_TENANT_CONFIG } from '../tenantDefaults';
import { TENANT_CONFIG_SCHEMA_VERSION } from '../tenantConfigSchema';
import type { TenantConfig } from '../tenantConfig';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MINIMAL_OVERRIDES = {
    tenantId: 'vetpass',
    domain: 'vetpass.example.com',
    branding: {
        name: 'VetPass',
        loginRedirectPath: '/home?login=done',
    },
};

/** Build a full valid config for testing baked / static paths */
const buildFullConfig = (overrides: Partial<TenantConfig> = {}): TenantConfig => ({
    ...DEFAULT_LEARNCARD_TENANT_CONFIG,
    tenantId: 'test-tenant',
    domain: 'test.example.com',
    ...overrides,
});

// ---------------------------------------------------------------------------
// Mock fetch & localStorage
// ---------------------------------------------------------------------------

let fetchMock: ReturnType<typeof vi.fn>;
let localStorageMock: Record<string, string>;

beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    localStorageMock = {};

    vi.stubGlobal('localStorage', {
        getItem: (key: string) => localStorageMock[key] ?? null,
        setItem: (key: string, value: string) => {
            localStorageMock[key] = value;
        },
        removeItem: (key: string) => {
            delete localStorageMock[key];
        },
    });
});

afterEach(() => {
    vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('resolveTenantConfig – full boot path', () => {
    it.each(['static', 'baked', 'endpoint', 'cache'] as const)(
        'accepts a retired Userflow property from %s without changing analytics policy',
        async source => {
            const config = buildFullConfig({
                features: { ...DEFAULT_LEARNCARD_TENANT_CONFIG.features, analytics: false },
                observability: {
                    ...DEFAULT_LEARNCARD_TENANT_CONFIG.observability,
                    userflowToken: 'retired-test-token',
                    analyticsProvider: 'firebase',
                },
            });
            fetchMock.mockImplementation(async (url: string) => ({
                ok:
                    (source === 'baked' && url === '/tenant-config.json') ||
                    (source === 'endpoint' && url === '/__tenant-config'),
                status: 404,
                json: async () =>
                    source === 'endpoint'
                        ? {
                              tenantId: config.tenantId,
                              domain: config.domain,
                              features: { analytics: false },
                              observability: config.observability,
                          }
                        : config,
            }));
            if (source === 'cache') {
                localStorageMock['tenant-config-cache'] = JSON.stringify({
                    config,
                    cachedAt: Date.now(),
                    schemaVersion: TENANT_CONFIG_SCHEMA_VERSION,
                });
            }

            const result = await resolveTenantConfig(
                source === 'static' ? { staticConfig: config } : {}
            );

            expect(result.tenantId).toBe(config.tenantId);
            expect(result.features.analytics).toBe(false);
            expect(result.observability).toEqual(config.observability);
        }
    );

    it('returns static config when provided (test/dev shortcut)', async () => {
        const staticConfig = buildFullConfig({ tenantId: 'static-test' });

        const result = await resolveTenantConfig({ staticConfig });

        expect(result.tenantId).toBe('static-test');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects an invalid explicit static config', async () => {
        await expect(
            resolveTenantConfig({ staticConfig: { tenantId: 'incomplete' } })
        ).rejects.toThrow(/Invalid TenantConfig from static override/);
    });

    it('rejects an invalid successful config response instead of using defaults', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (url.includes('tenant-config.json')) return { ok: false, status: 404 };

            return {
                ok: true,
                json: async () => ({
                    tenantId: 'broken',
                    domain: 'broken.example.com',
                    apis: { brainService: 'not-a-url' },
                }),
            };
        });

        await expect(resolveTenantConfig()).rejects.toThrow(/Invalid TenantConfig/);
    });

    it('fails when no source resolves unless the default is explicitly allowed', async () => {
        fetchMock.mockResolvedValue({ ok: false, status: 404 });

        await expect(resolveTenantConfig()).rejects.toThrow(/No valid TenantConfig source/);
    });

    it('uses the validated default only when explicitly allowed', async () => {
        fetchMock.mockImplementation(async () => ({
            ok: false,
            status: 404,
        }));

        const result = await resolveTenantConfig({ allowDefault: true });

        expect(result.tenantId).toBe(DEFAULT_LEARNCARD_TENANT_CONFIG.tenantId);
        expect(result.domain).toBe(DEFAULT_LEARNCARD_TENANT_CONFIG.domain);
    });

    it('uses baked config when fetch succeeds for /tenant-config.json', async () => {
        const bakedConfig = buildFullConfig({ tenantId: 'baked' });

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return {
                    ok: true,
                    json: async () => bakedConfig,
                };
            }

            return { ok: false, status: 404 };
        });

        const result = await resolveTenantConfig();

        expect(result.tenantId).toBe('baked');
    });

    it('falls back to baked config when /__tenant-config returns HTTP 200 with non-JSON (native SPA fallback)', async () => {
        const bakedConfig = buildFullConfig({ tenantId: 'baked' });

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: true, json: async () => bakedConfig };
            }

            return {
                ok: true,
                status: 200,
                json: async () => {
                    throw new SyntaxError('Unexpected token <');
                },
            };
        });

        const result = await resolveTenantConfig();

        expect(result.tenantId).toBe('baked');
    });

    it('rejects non-JSON /__tenant-config response when no baked config exists', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            return {
                ok: true,
                status: 200,
                json: async () => {
                    throw new SyntaxError('Unexpected token <');
                },
            };
        });

        await expect(resolveTenantConfig()).rejects.toThrow(/returned invalid JSON/);
    });

    it('prefers fresh edge-function config over baked config', async () => {
        const bakedConfig = buildFullConfig({ tenantId: 'baked' });
        const freshConfig = buildFullConfig({ tenantId: 'fresh-edge' });

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: true, json: async () => bakedConfig };
            }

            if (typeof url === 'string' && url.includes('__tenant-config')) {
                return { ok: true, json: async () => freshConfig };
            }

            return { ok: false, status: 404 };
        });

        const result = await resolveTenantConfig();

        expect(result.tenantId).toBe('fresh-edge');
    });

    it('deep-merges partial edge-function response onto defaults', async () => {
        // Edge function returns only overrides (partial config)
        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            if (typeof url === 'string' && url.includes('__tenant-config')) {
                return { ok: true, json: async () => MINIMAL_OVERRIDES };
            }

            return { ok: false, status: 404 };
        });

        const result = await resolveTenantConfig();

        // Overridden fields
        expect(result.tenantId).toBe('vetpass');
        expect(result.domain).toBe('vetpass.example.com');
        expect(result.branding.name).toBe('VetPass');
        expect(result.branding.loginRedirectPath).toBe('/home?login=done');

        // Inherited defaults (deep-merged)
        expect(result.apis.brainService).toBe(DEFAULT_LEARNCARD_TENANT_CONFIG.apis.brainService);
        expect(result.auth.provider).toBe('firebase');
        expect(result.auth.keyDerivation).toBe('sss');
        expect(result.storage.provider).toBe('filestack');
        expect(result.features.aiFeatures).toBe(true);
    });

    it('accepts a partial auth overlay whose cross-field requirements are satisfied by the base', async () => {
        const vetpassLikeOverlay = {
            tenantId: 'vetpass',
            domain: 'vetpass.app',
            auth: {
                keyDerivation: 'web3auth',
                web3Auth: {
                    clientId: 'client-id',
                    network: 'testnet',
                    verifierId: 'learncardapp-firebase',
                    rpcTarget: 'https://rpc.example.com',
                },
            },
        };

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            return { ok: true, json: async () => vetpassLikeOverlay };
        });

        const result = await resolveTenantConfig();

        expect(result.tenantId).toBe('vetpass');
        expect(result.auth.keyDerivation).toBe('web3auth');
        expect(result.auth.web3Auth?.clientId).toBe('client-id');
        expect(result.auth.provider).toBe('firebase');
        expect(result.auth.firebase).toEqual(DEFAULT_LEARNCARD_TENANT_CONFIG.auth.firebase);
    });

    it('does not let overlay parsing inject defaults that clobber the base config', async () => {
        const bakedConfig = buildFullConfig({
            tenantId: 'baked',
            auth: {
                ...DEFAULT_LEARNCARD_TENANT_CONFIG.auth,
                provider: 'custom-oidc',
                sss: {
                    ...DEFAULT_LEARNCARD_TENANT_CONFIG.auth.sss,
                    serverUrl: 'https://sss.baked.example.com',
                    requireEmailForPhoneUsers: false,
                },
            },
        });

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: true, json: async () => bakedConfig };
            }

            return {
                ok: true,
                json: async () => ({
                    auth: {
                        provider: 'custom-oidc',
                        keyDerivation: 'sss',
                        sss: { enableEmailBackupShare: false },
                    },
                }),
            };
        });

        const result = await resolveTenantConfig();

        expect(result.auth.provider).toBe('custom-oidc');
        expect(result.auth.sss?.serverUrl).toBe('https://sss.baked.example.com');
        expect(result.auth.sss?.requireEmailForPhoneUsers).toBe(false);
        expect(result.auth.sss?.enableEmailBackupShare).toBe(false);
    });

    it('still rejects a merged config whose overlay breaks cross-field requirements', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            return {
                ok: true,
                json: async () => ({
                    tenantId: 'broken',
                    domain: 'broken.example.com',
                    auth: { keyDerivation: 'web3auth' },
                }),
            };
        });

        await expect(resolveTenantConfig()).rejects.toThrow(
            /merged overlay; overlay keys: tenantId, domain, auth → defaults[\s\S]*Required when auth.keyDerivation is web3auth/
        );
    });

    it('rejects a non-object overlay payload', async () => {
        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            return { ok: true, json: async () => 'not a config' };
        });

        await expect(resolveTenantConfig()).rejects.toThrow(
            /Invalid TenantConfig from fetch \/__tenant-config \(overlay shape\)/
        );
    });

    it('writes fresh config to localStorage cache', async () => {
        const freshConfig = buildFullConfig({ tenantId: 'cached-test' });

        fetchMock.mockImplementation(async (url: string) => {
            if (typeof url === 'string' && url.includes('tenant-config.json')) {
                return { ok: false, status: 404 };
            }

            if (typeof url === 'string' && url.includes('__tenant-config')) {
                return { ok: true, json: async () => freshConfig };
            }

            return { ok: false, status: 404 };
        });

        await resolveTenantConfig();

        const cacheKey = 'tenant-config-cache:cached-test';
        const cached = JSON.parse(localStorageMock[cacheKey]);

        expect(cached.config.tenantId).toBe('cached-test');
        expect(cached.cachedAt).toBeGreaterThan(0);
    });

    it('skips network fetch when offlineOnly is set', async () => {
        const result = await resolveTenantConfig({ offlineOnly: true, allowDefault: true });

        // Only baked fetch should have been called (for /tenant-config.json)
        const fetchCalls = fetchMock.mock.calls.map((c: unknown[]) => c[0]);
        const edgeCalls = fetchCalls.filter(
            (url: unknown): url is string =>
                typeof url === 'string' && url.includes('__tenant-config')
        );

        expect(edgeCalls).toHaveLength(0);
        expect(result.tenantId).toBe(DEFAULT_LEARNCARD_TENANT_CONFIG.tenantId);
    });

    it('uses cached config when fresh fetch fails and no baked config', async () => {
        // Pre-populate cache
        const cachedConfig = buildFullConfig({ tenantId: 'from-cache' });

        localStorageMock['tenant-config-cache:from-cache'] = JSON.stringify({
            config: cachedConfig,
            cachedAt: Date.now(),
            schemaVersion: TENANT_CONFIG_SCHEMA_VERSION,
        });

        // All fetches fail
        fetchMock.mockImplementation(async () => ({ ok: false, status: 500 }));

        // We need the baked config to provide a tenant hint for cache lookup.
        // Without it, the resolver tries a generic key. Let's test with the generic key.
        localStorageMock['tenant-config-cache'] = JSON.stringify({
            config: cachedConfig,
            cachedAt: Date.now(),
            schemaVersion: TENANT_CONFIG_SCHEMA_VERSION,
        });

        const result = await resolveTenantConfig();

        expect(result.tenantId).toBe('from-cache');
    });
});
