import { describe, expect, it } from 'vitest';

import { buildHcpConfiguration, buildHcpMcpExtension } from './discovery';

/** The routes as a tenant's Express app serves them (auth-server.ts, TENANT_MCP_PATH). */
describe('HCP discovery URLs', () => {
    it('names routes that exist when the resource is the MCP URL itself', () => {
        const urls = { resourceUrl: 'https://auth.staging.example/mcp', mcpPath: '/mcp' };
        expect(buildHcpConfiguration(urls)).toMatchObject({
            mcp_endpoint: 'https://auth.staging.example/mcp',
            protected_resource_metadata:
                'https://auth.staging.example/.well-known/oauth-protected-resource/mcp',
        });
        expect(buildHcpMcpExtension(urls)).toMatchObject({
            discovery: 'https://auth.staging.example/.well-known/hcp-configuration',
        });
    });

    it('keeps the same URLs when the resource is the bare origin', () => {
        const urls = { resourceUrl: 'http://127.0.0.1:4000' };
        expect(buildHcpConfiguration(urls)).toMatchObject({
            mcp_endpoint: 'http://127.0.0.1:4000/mcp',
            protected_resource_metadata:
                'http://127.0.0.1:4000/.well-known/oauth-protected-resource',
        });
        expect(buildHcpMcpExtension(urls)).toMatchObject({
            discovery: 'http://127.0.0.1:4000/.well-known/hcp-configuration',
        });
    });
});
