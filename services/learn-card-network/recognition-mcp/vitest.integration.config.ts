import { createRequire } from 'node:module';

import { createVitestConfig, serviceIntegrationPreset } from '../../../vitest.shared';

const require = createRequire(import.meta.url);

export default createVitestConfig(serviceIntegrationPreset, {
    test: {
        include: ['test/**/*.spec.ts'],
        ...(process.env.LEARNCARD_RECOGNITION_CODEX_DEMO === '1' ? { testTimeout: 150_000 } : {}),
        execArgv: ['--conditions=development'],
        globalSetup: require.resolve('../brain-service/test/helpers/owned-neo4j.setup.ts'),
        alias: { '@instance': require.resolve('../brain-service/test/helpers/mock-instance.ts') },
        env: {
            ...(process.env.LEARNCARD_RECOGNITION_CLAIM_DEMO === '1'
                ? {
                      NODE_ENV: 'development',
                      SEED: 'a'.repeat(64),
                      NEO4J_URI: 'bolt://127.0.0.1:7687',
                      NEO4J_USERNAME: 'neo4j',
                      NEO4J_PASSWORD: 'test-password',
                  }
                : {}),
            IS_E2E_TEST: 'true',
            DOMAIN_NAME: 'localhost%3A3000',
            REDIS_HOST: '',
            SKIP_DIDKIT_NAPI: 'true',
            TRACE_CONSOLE: 'false',
        },
    },
});
