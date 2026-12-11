import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);

const functions: {
    provider: (input?: { env?: Record<string, string | undefined> }) => Record<string, unknown>;
} = require('../../serverless.function-env.cjs');

const HCP_KEYS = [
    'HCP_OAUTH_DEPLOYMENT',
    'HCP_OAUTH_TENANTS',
    'HCP_OAUTH_KMS_KEY_ID',
    'HCP_OAUTH_TOKEN_SECRET',
    'HCP_OAUTH_ISSUER_URL',
    'CONFIG_TENANT',
];

// stageConfig layers the deployment at import, so each case loads it fresh.
const loadStageConfig = async () => {
    vi.resetModules();
    return import('./stageConfig');
};

beforeEach(() => {
    for (const key of HCP_KEYS) vi.stubEnv(key, '');
});
afterEach(() => vi.unstubAllEnvs());

describe('HCP OAuth opt-in (HCP_OAUTH_DEPLOYMENT)', () => {
    it('local dev with a signing secret keeps its secret and issuer, and gets no LEF tenant or KMS key', async () => {
        vi.stubEnv('HCP_OAUTH_TOKEN_SECRET', 'local-dev-secret');
        vi.stubEnv('HCP_OAUTH_ISSUER_URL', 'http://127.0.0.1:18767');
        const { applyBrainServiceStageConfig } = await loadStageConfig();
        applyBrainServiceStageConfig('dev'); // the documented CONFIG_STAGE=dev
        expect(process.env.HCP_OAUTH_TOKEN_SECRET).toBe('local-dev-secret');
        expect(process.env.HCP_OAUTH_ISSUER_URL).toBe('http://127.0.0.1:18767');
        expect(process.env.HCP_OAUTH_KMS_KEY_ID).toBe('');
        expect(process.env.HCP_OAUTH_TENANTS).toBe('[]');
    });

    it('official staging (learncard-staging, stage dev) gets the LEF tenant and KMS alias', async () => {
        vi.stubEnv('HCP_OAUTH_DEPLOYMENT', 'learncard-staging');
        const { applyBrainServiceStageConfig } = await loadStageConfig();
        applyBrainServiceStageConfig('dev');
        expect(process.env.HCP_OAUTH_KMS_KEY_ID).toBe(
            'alias/lcn-brain-service-dev-hcp-oauth-signing'
        );
        // Tenant parsing itself is covered in src/hcp/oauth/tenants.test.ts.
        expect(JSON.parse(process.env.HCP_OAUTH_TENANTS!)).toEqual([
            {
                host: 'auth.staging.network.learncard.com',
                issuer: 'https://auth.staging.network.learncard.com',
                consentOrigin: 'https://staging.learncard.ai',
            },
        ]);
    });

    it.each([
        ['production', 'learncard'],
        ['dev', 'scouts'],
    ])('the switch adds nothing to stage %s for tenant %s', async (stage, tenant) => {
        vi.stubEnv('HCP_OAUTH_DEPLOYMENT', 'learncard-staging');
        vi.stubEnv('CONFIG_TENANT', tenant);
        const { applyBrainServiceStageConfig } = await loadStageConfig();
        applyBrainServiceStageConfig(stage);
        expect(process.env.HCP_OAUTH_KMS_KEY_ID).toBe('');
        expect(process.env.HCP_OAUTH_TENANTS).toBe('[]');
    });

    it('an unknown deployment fails at load instead of silently serving nothing', async () => {
        vi.stubEnv('HCP_OAUTH_DEPLOYMENT', 'learncard-stagign');
        await expect(loadStageConfig()).rejects.toThrow(/Unknown HCP_OAUTH_DEPLOYMENT/);
    });

    it('the Lambda env carries the switch only when the deploy sets it', () => {
        expect(functions.provider({ env: {} })).not.toHaveProperty('HCP_OAUTH_DEPLOYMENT');
        expect(functions.provider({ env: { HCP_OAUTH_DEPLOYMENT: '' } })).not.toHaveProperty(
            'HCP_OAUTH_DEPLOYMENT'
        );
        expect(
            functions.provider({ env: { HCP_OAUTH_DEPLOYMENT: 'learncard-staging' } })
                .HCP_OAUTH_DEPLOYMENT
        ).toBe('learncard-staging');
    });
});
