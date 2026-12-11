import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

import {
    APP_PORT,
    APP_URL,
    AS_PORT,
    BRAIN_PORT,
    BRAIN_URL,
    ISSUER_URL,
    NEO4J_PORT,
} from './hcp-e2e/stack';

/**
 * HCP E2E (LC-2419): connect and consent in the real app, OAuth sign-in through the
 * HCP AS, and an MCP client on the token. Starts the brain (:4329), the HCP OAuth AS +
 * MCP sidecar (:18797) and the app's Vite dev server (:3329); Neo4j must already be on
 * :27688 with NEO4J_PASSWORD set. HCP_E2E_EXTERNAL_STACK=true skips starting them.
 */
const externalStack = process.env.HCP_E2E_EXTERNAL_STACK === 'true';
const brainDir = resolve(__dirname, '../../services/learn-card-network/brain-service');

/** Test-only secrets: from the environment, else fresh for this run. Never logged. */
const secret = (name: string) => process.env[name] || randomBytes(32).toString('hex');
const tokenSecret = secret('HCP_OAUTH_TOKEN_SECRET');
const brainSeed = secret('HCP_E2E_BRAIN_SEED');

const stackEnv = (): Record<string, string> => {
    const neo4jPassword = process.env.NEO4J_PASSWORD;
    if (!neo4jPassword) {
        throw new Error(
            `Set NEO4J_PASSWORD for the Neo4j on 127.0.0.1:${NEO4J_PORT} (or HCP_E2E_EXTERNAL_STACK=true).`
        );
    }
    return {
        NODE_ENV: 'development',
        IS_OFFLINE: 'true',
        PORT: String(BRAIN_PORT),
        DOMAIN_NAME: `localhost%3A${BRAIN_PORT}`,
        NEO4J_URI: `bolt://127.0.0.1:${NEO4J_PORT}`,
        NEO4J_USERNAME: process.env.NEO4J_USERNAME || 'neo4j',
        NEO4J_PASSWORD: neo4jPassword,
        SEED: brainSeed,
        HCP_OAUTH_TOKEN_SECRET: tokenSecret,
        HCP_OAUTH_ISSUER_URL: ISSUER_URL,
        HCP_OAUTH_CONSENT_APP_URL: APP_URL,
        HCP_MCP_DEV_STORE: 'neo4j',
        SKIP_DIDKIT_NAPI: '1',
        SKIP_SKILL_FRAMEWORK_SEED: 'true',
    };
};

const webServer = () => {
    const env = { ...(process.env as Record<string, string>), ...stackEnv() };
    return [
        {
            command: 'bun --conditions=development src/docker-entry.ts',
            cwd: brainDir,
            env,
            url: `${BRAIN_URL}/api/hcp/v1/meta`,
            timeout: 3 * 60 * 1000,
            reuseExistingServer: false,
        },
        {
            command: `bun --conditions=development src/hcp/mcp/dev-server.ts ${AS_PORT}`,
            cwd: brainDir,
            env,
            url: `${ISSUER_URL}/.well-known/oauth-protected-resource`,
            timeout: 2 * 60 * 1000,
            reuseExistingServer: false,
        },
        {
            // Compile paraglide before Vite starts so its dep scan never reads a half-written file.
            command: [
                'bun scripts/prepare-native-config.ts learncard --stage local',
                'bun hcp-e2e/point-app-at-brain.ts',
                'bun run i18n:compile',
                `bun --conditions=development ../../node_modules/vite/bin/vite.js --port ${APP_PORT} --strictPort --host 127.0.0.1`,
            ].join(' && '),
            cwd: __dirname,
            env: { ...(process.env as Record<string, string>) },
            // Stay 503 until Vite has finished the cold-start warmup (same as mock e2e).
            // Waiting on APP_URL alone lets the first Firefox sign-in start mid-optimize
            // and hang until the 180s test timeout.
            url: `${APP_URL}/__lc-dev-ready`,
            timeout: 5 * 60 * 1000,
            reuseExistingServer: false,
        },
    ];
};

export default defineConfig({
    testDir: './hcp-e2e',
    testMatch: /\.spec\.ts$/,
    timeout: 3 * 60 * 1000,
    expect: { timeout: 15_000 },
    fullyParallel: false,
    workers: 1,
    retries: 0,
    forbidOnly: !!process.env.CI,
    outputDir: 'test-results/hcp',
    reporter: [
        [process.env.CI ? 'dot' : 'list'],
        ['html', { open: 'never', outputFolder: 'playwright-report/hcp' }],
        ...(process.env.CI ? [['github'] as const] : []),
    ],
    use: {
        baseURL: APP_URL,
        trace: 'retain-on-failure',
        video: 'retain-on-failure',
        ignoreHTTPSErrors: true,
    },
    projects: [{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }],
    webServer: externalStack ? undefined : webServer(),
});
