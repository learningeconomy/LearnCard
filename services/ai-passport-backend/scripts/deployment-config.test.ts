import { expect, test } from 'bun:test';

const configurations = ['fly.toml', 'fly.mcp.toml', 'fly.mcp.staging.toml'];

for (const file of configurations) {
    const configuration = Bun.TOML.parse(
        await Bun.file(new URL(`../${file}`, import.meta.url)).text()
    );

    test(`${file} stops idle Machines and can wake from zero`, () => {
        expect(configuration).toHaveProperty('http_service.auto_stop_machines', 'stop');
        expect(configuration).toHaveProperty('http_service.auto_start_machines', true);
        expect(configuration).toHaveProperty('http_service.min_machines_running', 0);
    });

    test(`${file} does not activate migration or change read/write routing on deployment`, () => {
        // Release configuration must not turn a completed backfill into read cutover
        // or new paid/admin authority. Existing live settings need separate review.
        for (const key of [
            'BEDROCK_EMBEDDINGS_ENABLED',
            'EMBEDDINGS_ADMIN_ENABLED',
            'EMBEDDINGS_DUAL_WRITE',
            'EMBEDDINGS_LAUNCHDARKLY_ENABLED',
            'EMBEDDINGS_READ_GENERATION',
            'EMBEDDINGS_WRITE_GENERATION',
        ]) {
            expect(configuration).not.toHaveProperty(`env.${key}`);
        }
    });
}

test('fly.mcp.staging.toml targets staging only', async () => {
    const text = await Bun.file(new URL('../fly.mcp.staging.toml', import.meta.url)).text();
    const configuration = Bun.TOML.parse(text) as { app?: string; env?: Record<string, string> };

    expect(configuration.app).toBe('mcp-learncard-staging');
    expect(configuration.env?.MCP_SERVER_URL).not.toContain('mcp.learncard.ai');
    expect(configuration.env?.DOMAIN).not.toContain('learncloud.ai');
    expect(configuration.env?.LCA_URL).toBe('https://staging.learncard.ai');
    expect(configuration.env?.LEARNCARD_NETWORK_URL).toContain('staging.network.learncard.com');
    expect(configuration.env?.LEARNCARD_CLOUD_URL).toContain('staging.cloud.learncard.com');
    expect(configuration.env?.LEARNCARD_DID_WEB).toContain('staging.network.learncard.com');
    expect(configuration.env?.LEARNCARD_CONTRACT_URI).toContain('staging.network.learncard.com');
    // The production role ARN lives in fly.mcp.toml. Staging passes its own with --env.
    expect(configuration.env).not.toHaveProperty('AWS_ROLE_ARN');
    expect(text).not.toContain('206533012615');
});
