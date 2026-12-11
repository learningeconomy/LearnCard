/**
 * `hcp://grant`: Draft 3 §5.2.6 "read own grant" for MCP clients. The Core grant the
 * bearer is bound to, narrowed to the token's scopes, so a client can learn the
 * purpose codes and category ids its reads must name (§6.1.5.2). The §10.3 tool set
 * does not carry this operation, so it is a resource (a LearnCard extension).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { HcpV1Deps } from '../v1/service/deps';
import { getGrant } from '../v1/service/grants';
import { requireHcpAuth, withTokenScopedGrant } from './auth-bridge';
import { clientCaller } from './tools';

export const HCP_GRANT_RESOURCE_URI = 'hcp://grant';

export const registerHcpGrantResource = (server: McpServer, deps: HcpV1Deps): void => {
    server.registerResource(
        'hcp-grant',
        HCP_GRANT_RESOURCE_URI,
        {
            title: 'Your HCP grant',
            description:
                'The grant this connection acts under (HCP read own grant). Its access lists the purpose codes and category ids that hcp_queryContext and hcp_getEntry must name.',
            mimeType: 'application/json',
        },
        async (uri, extra) => {
            const auth = requireHcpAuth(extra.authInfo);
            const scoped = withTokenScopedGrant(deps, auth.grantId, auth.scopes);
            const grant = await getGrant(scoped, clientCaller(auth.did), auth.grantId);
            return {
                contents: [
                    { uri: uri.href, mimeType: 'application/json', text: JSON.stringify(grant) },
                ],
            };
        }
    );
};
