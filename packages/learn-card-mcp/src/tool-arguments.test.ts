import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

import { z } from 'zod';

import { createMcpApp, createOAuthProxyProvider, defineMcpTool, jsonToolResponse } from './index';

const readOnly = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
};

it('uses schema defaults for omitted tool arguments and retains required-field validation', async () => {
    const requiredHandler = vi.fn(async () => jsonToolResponse({ found: true }));
    const provider = createOAuthProxyProvider({
        authorizationServerUrl: 'https://auth.example.test',
        getClient: async () => undefined,
        verifyAccessToken: async token => ({
            token,
            clientId: 'test-client',
            scopes: [],
            expiresAt: Math.floor(Date.now() / 1000) + 300,
        }),
    });
    const app = createMcpApp({
        serverInfo: { name: 'tool-arguments-test', version: '1.0.0' },
        auth: {
            provider,
            issuerUrl: 'https://auth.example.test',
            baseUrl: 'https://mcp.example.test',
        },
        tools: [
            defineMcpTool({
                name: 'list-items',
                title: 'List items',
                description: 'List items with a default page size.',
                annotations: readOnly,
                inputSchema: { limit: z.number().int().positive().default(25) },
                handler: async ({ limit }) => jsonToolResponse({ limit }),
            }),
            defineMcpTool({
                name: 'get-item',
                title: 'Get item',
                description: 'Get an item by ID.',
                annotations: readOnly,
                inputSchema: { itemId: z.string() },
                handler: requiredHandler,
            }),
        ],
    });
    const server = app.listen(0, '127.0.0.1');

    try {
        await once(server, 'listening');
        const { port } = server.address() as AddressInfo;
        const callWithOmittedArguments = (name: string) =>
            fetch(`http://127.0.0.1:${port}/`, {
                method: 'POST',
                headers: {
                    authorization: 'Bearer test-token',
                    'content-type': 'application/json',
                    accept: 'application/json, text/event-stream',
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'tools/call',
                    params: { name },
                }),
            });

        const optional = await callWithOmittedArguments('list-items');
        expect(optional.status).toBe(200);
        expect(await optional.json()).toMatchObject({
            result: { structuredContent: { limit: 25 } },
        });

        const required = await callWithOmittedArguments('get-item');
        expect(required.status).toBe(200);
        expect(await required.json()).toMatchObject({
            result: {
                isError: true,
                content: [
                    { type: 'text', text: expect.stringContaining('Input validation error') },
                ],
            },
        });
        expect(requiredHandler).not.toHaveBeenCalled();
    } finally {
        await new Promise<void>(resolve => server.close(() => resolve()));
    }
});
