import { expect, mock, test } from 'bun:test';

// DOMAIN is read when the MCP constants load, so it is set before the route module is imported.
process.env.DOMAIN = 'https://issuer.example/';

mock.module('../oauth/clients', () => ({ registerClient: async () => ({}) }));
mock.module('../oauth/backend-controllers', () => ({
    handleAuthorize: async () => ({ success: false, error: 'unused', statusCode: 500 }),
    handleCallback: async () => ({ success: false, error: 'unused', statusCode: 500 }),
    handleTokenExchange: async () => ({ success: false, error: 'unused', statusCode: 500 }),
}));

const { handleMcpOAuthRoute } = await import('../oauth/backend-routes');

const json = (data: unknown, status = 200) => Response.json(data, { status });

test('authorization-server metadata endpoints have a single slash (DOMAIN with slash)', async () => {
    const url = new URL('https://mcp.example/.well-known/oauth-authorization-server');
    const response = await handleMcpOAuthRoute(new Request(url), url, json, {});
    const metadata = (await response!.json()) as Record<string, string>;

    expect(metadata.issuer).toBe('https://issuer.example/');
    expect(metadata.authorization_endpoint).toBe('https://issuer.example/oauth/authorize');
    expect(metadata.token_endpoint).toBe('https://issuer.example/oauth/token');
    expect(metadata.registration_endpoint).toBe('https://issuer.example/oauth/register');
});
