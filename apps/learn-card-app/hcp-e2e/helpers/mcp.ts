import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { MCP_URL } from '../stack';

/** An MCP client on the HCP Streamable HTTP endpoint, authorized by an OAuth bearer. */
export const connectMcp = async (accessToken: string) => {
    const client = new Client({ name: 'hcp-e2e', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
        requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    await client.connect(transport);
    return client;
};

/** A raw JSON-RPC POST to the MCP endpoint, for checking the HTTP-level answer. */
export const postMcp = (body: unknown, headers: Record<string, string> = {}) =>
    fetch(MCP_URL, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...headers,
        },
        body: JSON.stringify(body),
    });

export const toolsListRequest = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
