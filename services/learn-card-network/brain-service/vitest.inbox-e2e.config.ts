import { createRequire } from 'node:module';

import { createVitestConfig, serviceIntegrationPreset } from '../../../vitest.shared';

const require = createRequire(import.meta.url);

export default createVitestConfig(serviceIntegrationPreset, {
    test: {
        globalSetup: './inbox-e2e-setup.ts',
        setupFiles: ['./test/helpers/inbox-e2e-environment.ts'],
        include: [
            'test/inbox-security.e2e.ts',
            'test/inbox-batch.spec.ts',
            'test/inbox-single-idempotency.spec.ts',
            'test/contract-write-key.spec.ts',
            'test/atomic-counter.e2e.ts',
            'test/credential-storage.neo4j.spec.ts',
            'test/app-credential-delivery.neo4j.spec.ts',
            'test/inbox.spec.ts',
            // Delegate-bound issuance: hosted CI runs only this config for the inbox.
            'test/delegate-grant-acceptance.spec.ts',
            'test/delegate-grant-management.spec.ts',
            'test/delegate-grant-storage.spec.ts',
        ],
        alias: { '@instance': require.resolve('./test/helpers/mock-instance.ts') },
        env: {
            NODE_ENV: 'test',
            IS_E2E_TEST: 'true',
            IS_OFFLINE: 'false',
            DOMAIN_NAME: 'localhost%3A3000',
            SEED: 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
            TRACE_CONSOLE: 'false',
            SKIP_DIDKIT_NAPI: 'true',
        },
    },
});
