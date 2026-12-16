import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    assertAutonomyDevConfig,
    assertSecurityConfig,
    assertTriggerConfig,
    getConfig,
    getModelTokenPricing,
    type ServiceConfig,
} from '../../src/config';

const validConfig: ServiceConfig = {
    nodeEnv: 'development',
    model: 'test-model',
    openAIApiKey: 'test-key',
    cloudWatchMetricsEnabled: false,
    port: 0,
    trustProxyHops: 1,
    walletSeed: 'test-seed',
    maxToolRounds: 5,
    consentFlowAppUrl: 'https://learncard.app',
    consentFlowDataPageSize: 100,
    consentFlowDataMaxPages: 10,
    consentFlowCredentialReadLimit: 50,
    mongoUri: 'mongodb://localhost:27017',
    mongoDbName: 'test-ai-agent',
    selfImprovementEnabled: true,
    retroModel: 'retro-model',
    retroMaxTraceChars: 24_000,
    authChallengeTtlMs: 300_000,
    encryptionKeyId: 'test-key',
    debugEnabled: true,
    autonomyDevEnabled: true,
    autonomyDevDids: ['did:key:fixture'],
    autonomyDevPollIntervalMs: 30_000,
    autonomyDevMaxRunsPerCycle: 3,
    autonomyDevLeaseMs: 900_000,
    autonomyLaunchDarklyFlagKey: 'ai-agent-autonomy-enabled',
};

describe('retrospective model pricing', () => {
    it('requires separate prices for a different model when enforcing a cost budget', () => {
        const config = {
            ...validConfig,
            maxRunCostUsd: 1,
            inputTokenCostUsdPerMillion: 1,
            outputTokenCostUsdPerMillion: 2,
        };
        expect(() => assertSecurityConfig(config)).toThrow('A separate retro model requires');
        expect(getModelTokenPricing(config, 'retro-model')).toEqual({
            inputTokenCostUsdPerMillion: undefined,
            outputTokenCostUsdPerMillion: undefined,
        });
        const priced = {
            ...config,
            retroInputTokenCostUsdPerMillion: 3,
            retroOutputTokenCostUsdPerMillion: 4,
        };
        expect(getModelTokenPricing(priced, 'retro-model')).toEqual({
            inputTokenCostUsdPerMillion: 3,
            outputTokenCostUsdPerMillion: 4,
        });
        expect(() => assertSecurityConfig(priced)).not.toThrow();
        expect(getModelTokenPricing(config, config.model)).toEqual({
            inputTokenCostUsdPerMillion: 1,
            outputTokenCostUsdPerMillion: 2,
        });
    });

    it.each([-1, Infinity, NaN])('rejects invalid retro pricing %s', price => {
        expect(() =>
            assertSecurityConfig({
                ...validConfig,
                retroInputTokenCostUsdPerMillion: price,
            })
        ).toThrow('AI_AGENT_RETRO_INPUT_TOKEN_COST_USD_PER_MILLION');
        expect(() =>
            assertSecurityConfig({
                ...validConfig,
                retroOutputTokenCostUsdPerMillion: price,
            })
        ).toThrow('AI_AGENT_RETRO_OUTPUT_TOKEN_COST_USD_PER_MILLION');
    });

    it('reads the configured retro price pair from the environment', () => {
        vi.stubEnv('NODE_ENV', 'test');
        vi.stubEnv('AI_AGENT_RETRO_MODEL', 'separate-retro');
        vi.stubEnv('AI_AGENT_RETRO_INPUT_TOKEN_COST_USD_PER_MILLION', '3.5');
        vi.stubEnv('AI_AGENT_RETRO_OUTPUT_TOKEN_COST_USD_PER_MILLION', '7');
        try {
            expect(getModelTokenPricing(getConfig(), 'separate-retro')).toEqual({
                inputTokenCostUsdPerMillion: 3.5,
                outputTokenCostUsdPerMillion: 7,
            });
        } finally {
            vi.unstubAllEnvs();
        }
    });
});

describe('autonomy development configuration gate', () => {
    it('accepts the explicit development-only fixture configuration', () => {
        expect(() => assertAutonomyDevConfig(validConfig)).not.toThrow();
        expect(() => assertSecurityConfig(validConfig)).not.toThrow();
    });

    it.each([
        {
            label: 'explicit enablement',
            override: { autonomyDevEnabled: false },
            message: 'AI_AGENT_AUTONOMY_DEV_ENABLED=true is required',
        },
        {
            label: 'development mode',
            override: { nodeEnv: 'production' },
            message: 'can only run in development',
        },
        {
            label: 'fixture DID allowlist',
            override: { autonomyDevDids: [] },
            message: 'AI_AGENT_AUTONOMY_DEV_DIDS',
        },
        {
            label: 'Mongo persistence',
            override: { mongoUri: undefined },
            message: 'MONGO_URI',
        },
        {
            label: 'agent encryption identity',
            override: { walletSeed: undefined },
            message: 'AI_AGENT_WALLET_SEED',
        },
        {
            label: 'AI provider',
            override: { openAIApiKey: undefined },
            message: 'OPENAI_API_KEY',
        },
        {
            label: 'post-run self-improvement',
            override: { selfImprovementEnabled: false },
            message: 'AI_AGENT_SELF_IMPROVEMENT_ENABLED=true',
        },
    ])('rejects autonomy without $label', ({ override, message }) => {
        expect(() => assertAutonomyDevConfig({ ...validConfig, ...override })).toThrow(message);
    });

    it('rejects unsafe poll, cycle, and lease bounds', () => {
        expect(() =>
            assertAutonomyDevConfig({ ...validConfig, autonomyDevPollIntervalMs: 999 })
        ).toThrow('AI_AGENT_AUTONOMY_DEV_POLL_INTERVAL_MS');
        expect(() =>
            assertAutonomyDevConfig({ ...validConfig, autonomyDevMaxRunsPerCycle: 11 })
        ).toThrow('AI_AGENT_AUTONOMY_DEV_MAX_RUNS_PER_CYCLE');
        expect(() =>
            assertAutonomyDevConfig({
                ...validConfig,
                autonomyDevLeaseMs: validConfig.autonomyDevPollIntervalMs,
            })
        ).toThrow('AI_AGENT_AUTONOMY_DEV_LEASE_MS');
    });

    it.each([-1, 1.5, 11])('rejects unsafe trusted proxy hop count %s', trustProxyHops => {
        expect(() => assertSecurityConfig({ ...validConfig, trustProxyHops })).toThrow(
            'AI_AGENT_TRUST_PROXY_HOPS'
        );
    });
});

describe('production service configuration gate', () => {
    const productionConfig: ServiceConfig = {
        ...validConfig,
        nodeEnv: 'production',
        sentryEnvironment: 'production',
        authDomain: 'https://agent.learncard.app',
        cloudUrl: 'https://cloud.learncard.com/trpc',
        networkUrl: 'https://network.learncard.com/trpc',
        consentFlowContractUri: 'lc:network:example:contract:test',
        debugEnabled: false,
        autonomyDevEnabled: false,
        inputTokenCostUsdPerMillion: 1,
        outputTokenCostUsdPerMillion: 2,
        sentryDsn: 'https://public@example.ingest.sentry.io/1',
        webSearchProvider: 'none',
    };

    it('accepts an observable, bounded production configuration', () => {
        expect(() => assertSecurityConfig(productionConfig)).not.toThrow();
    });

    it.each([
        {
            override: { inputTokenCostUsdPerMillion: 0 },
            message: 'current positive prices',
        },
        {
            override: { outputTokenCostUsdPerMillion: undefined },
            message: 'current positive prices',
        },
        {
            override: { sentryDsn: undefined },
            message: 'SENTRY_DSN',
        },
        {
            override: { sentryDsn: '{"dsn":"https://public@example.ingest.sentry.io/1"}' },
            message: 'raw Sentry DSN URL',
        },
        {
            override: { debugEnabled: true },
            message: 'AI_AGENT_DEBUG_ENABLED',
        },
        {
            override: { mongoUri: undefined },
            message: 'MONGO_URI',
        },
    ])('rejects an incomplete production configuration', ({ override, message }) => {
        expect(() => assertSecurityConfig({ ...productionConfig, ...override })).toThrow(message);
    });
});

describe('Sentry runtime configuration', () => {
    const productionDsn = 'https://prod@sentry.invalid/1';
    const stagingDsn = 'https://staging@sentry.invalid/2';
    beforeEach(() => {
        const env = {
            NODE_ENV: 'production',
            SENTRY_ENV: 'production',
            SENTRY_DSN: productionDsn,
            SENTRY_NON_PROD_DSN: undefined,
            SENTRY_TRACES_SAMPLE_RATE: undefined,
            AI_AGENT_AUTH_DOMAIN: 'https://agent.example.test',
            AI_AGENT_WALLET_SEED: 'synthetic-seed',
            AI_AGENT_MONGO_URI: 'mongodb://localhost:27017/test',
            OPENAI_API_KEY: 'synthetic-key',
            AI_AGENT_NETWORK_URL: 'https://network.example.test/trpc',
            AI_AGENT_CLOUD_URL: 'https://cloud.example.test/trpc',
            AI_AGENT_CONSENT_FLOW_CONTRACT_URI: 'lc:network:example.test:contract:synthetic',
            AI_AGENT_INPUT_TOKEN_COST_USD_PER_MILLION: '0.2',
            AI_AGENT_OUTPUT_TOKEN_COST_USD_PER_MILLION: '1.2',
            AI_AGENT_WEB_SEARCH_PROVIDER: 'none',
            AI_AGENT_TRIGGER_ENABLED: 'false',
            AI_AGENT_AUTONOMY_DEV_ENABLED: 'false',
            AI_AGENT_DEBUG_ENABLED: 'false',
        };
        for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    });
    afterEach(() => vi.unstubAllEnvs());

    it.each([
        ['production', 'staging'],
        ['development', 'production'],
        ['test', undefined],
    ])('ignores an inherited production DSN in %s with SENTRY_ENV=%s', (nodeEnv, sentryEnv) => {
        vi.stubEnv('NODE_ENV', nodeEnv);
        vi.stubEnv('SENTRY_ENV', sentryEnv);
        expect(getConfig()).toMatchObject({ sentryDsn: undefined, sentryTracesSampleRate: 0 });
    });

    it.each([undefined, '   '])('rejects a missing deployment environment: %s', value => {
        vi.stubEnv('SENTRY_ENV', value);
        expect(() => getConfig()).toThrow('SENTRY_ENV must be set when NODE_ENV=production');
    });

    it('uses only the production DSN in an explicit production deployment', () => {
        vi.stubEnv('SENTRY_ENV', 'production');
        vi.stubEnv('SENTRY_NON_PROD_DSN', stagingDsn);
        expect(getConfig()).toMatchObject({
            sentryEnvironment: 'production',
            sentryDsn: productionDsn,
            sentryTracesSampleRate: 0.1,
        });
        vi.stubEnv('SENTRY_DSN', undefined);
        expect(() => getConfig()).toThrow('SENTRY_DSN must be set in production');
    });

    it('uses a separate staging DSN and supports an explicit trace sampling override', () => {
        vi.stubEnv('SENTRY_ENV', 'staging');
        vi.stubEnv('SENTRY_NON_PROD_DSN', stagingDsn);
        expect(getConfig()).toMatchObject({
            sentryEnvironment: 'staging',
            sentryDsn: stagingDsn,
            sentryTracesSampleRate: 0,
        });
        vi.stubEnv('SENTRY_TRACES_SAMPLE_RATE', '0.25');
        expect(getConfig().sentryTracesSampleRate).toBe(0.25);
    });

    it('rejects a staging DSN for the same project even with a separate client key', () => {
        vi.stubEnv('SENTRY_ENV', 'staging');
        vi.stubEnv('SENTRY_NON_PROD_DSN', 'https://different-key@sentry.invalid/1');
        expect(() => getConfig()).toThrow('must not use the production Sentry project');
    });

    it.each(['0.l', '-0.01', '1.01'])('rejects a malformed trace override: %s', value => {
        vi.stubEnv('SENTRY_TRACES_SAMPLE_RATE', value);
        expect(() => getConfig()).toThrow('SENTRY_TRACES_SAMPLE_RATE must be between 0 and 1');
    });
});

describe('Trigger.dev environment configuration gate', () => {
    const triggerConfig: ServiceConfig = {
        ...validConfig,
        autonomyDevEnabled: false,
        triggerEnabled: true,
        triggerEnvironment: 'dev',
        triggerSecretKey: 'tr_dev_test',
    };

    const stagingTriggerConfig: ServiceConfig = {
        ...triggerConfig,
        nodeEnv: 'production',
        sentryEnvironment: 'staging',
        triggerEnvironment: 'staging',
        launchDarklySdkKey: 'sdk-test',
        authDomain: 'https://agent-staging.learncard.app',
        cloudUrl: 'https://cloud.learncard.com/trpc',
        networkUrl: 'https://network.learncard.com/trpc',
        consentFlowContractUri: 'lc:network:example:contract:test',
        debugEnabled: false,
        inputTokenCostUsdPerMillion: 1,
        outputTokenCostUsdPerMillion: 2,
        sentryDsn: 'https://public@example.ingest.sentry.io/1',
        webSearchProvider: 'none',
    };

    const productionTriggerConfig: ServiceConfig = {
        ...stagingTriggerConfig,
        sentryEnvironment: 'production',
        triggerEnvironment: 'production',
        autonomyDevDids: [],
    };

    it.each([triggerConfig, stagingTriggerConfig, productionTriggerConfig])(
        'accepts explicitly configured Trigger deployments',
        config => {
            expect(() => assertSecurityConfig(config)).not.toThrow();
        }
    );

    it.each([
        { ...productionTriggerConfig, sentryEnvironment: 'staging' },
        { ...stagingTriggerConfig, sentryEnvironment: 'production' },
        { ...productionTriggerConfig, sentryEnvironment: undefined },
        { ...productionTriggerConfig, triggerEnvironment: 'dev' },
        { ...productionTriggerConfig, nodeEnv: 'development' },
    ])('rejects mismatched deployment environments', config => {
        expect(() => assertTriggerConfig(config)).toThrow();
    });

    it.each([stagingTriggerConfig, productionTriggerConfig])(
        'requires LaunchDarkly even when local DID targets are present',
        config => {
            expect(() =>
                assertTriggerConfig({
                    ...config,
                    launchDarklySdkKey: undefined,
                    autonomyDevDids: ['did:key:fixture'],
                })
            ).toThrow('LAUNCHDARKLY_SDK_KEY');
        }
    );

    it('rejects missing credentials, missing local access control, and local polling', () => {
        expect(() =>
            assertTriggerConfig({ ...triggerConfig, triggerSecretKey: undefined })
        ).toThrow('TRIGGER_SECRET_KEY');
        expect(() => assertTriggerConfig({ ...triggerConfig, autonomyDevDids: [] })).toThrow(
            'AI_AGENT_AUTONOMY_DEV_DIDS'
        );
        expect(() => assertSecurityConfig({ ...triggerConfig, autonomyDevEnabled: true })).toThrow(
            'cannot both be true'
        );
    });
});
