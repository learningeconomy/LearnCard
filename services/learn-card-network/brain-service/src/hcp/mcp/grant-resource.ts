/**
 * `hcp://grant`: Draft 3 §5.2.6 "read own grant" for MCP clients. The Core grant the
 * bearer is bound to, narrowed to the token's scopes, so a client can learn the
 * purpose codes and category ids its reads must name (§6.1.5.2). The §10.3 tool set
 * does not carry this operation, so it is a resource (a LearnCard extension).
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import type { Grant } from '../v1/schemas';
import type { HcpV1Deps } from '../v1/service/deps';
import { getGrant } from '../v1/service/grants';
import { requireHcpAuth, withTokenScopedGrant } from './auth-bridge';
import { clientCaller } from './tools';

export const HCP_GRANT_RESOURCE_URI = 'hcp://grant';

export type CategoryAccess = {
    category: string;
    /**
     * `read`: the entries can be read. `suggest`: a write becomes a suggestion the person
     * reviews, and it is not in reads until they accept it. `write`: a write is saved
     * as an active entry. A category with read and write has one row for each.
     */
    access: 'read' | 'suggest' | 'write';
};

/**
 * LC-2461: what the grant lets this client do with each category, in one plain word. The
 * raw `access` and `canWrite` stay on the grant, but `write` in `access` beside
 * `canWrite: false` read as a contradiction to agents; it means suggest.
 */
export const categoryAccess = (grant: Pick<Grant, 'access' | 'canWrite'>): CategoryAccess[] => {
    const rows = new Map<string, CategoryAccess>();
    for (const detail of grant.access) {
        for (const category of detail.categories) {
            for (const action of detail.actions) {
                const access = action === 'read' ? 'read' : grant.canWrite ? 'write' : 'suggest';
                rows.set(`${category} ${access}`, { category, access });
            }
        }
    }
    return [...rows.values()].sort(
        (a, b) => a.category.localeCompare(b.category) || a.access.localeCompare(b.access)
    );
};

export const grantResourceBody = async (
    deps: HcpV1Deps,
    authInfo: Parameters<typeof requireHcpAuth>[0]
): Promise<Grant & { categories: CategoryAccess[] }> => {
    const auth = requireHcpAuth(authInfo);
    const scoped = withTokenScopedGrant(deps, auth.grantId, auth.scopes);
    const grant = await getGrant(scoped, clientCaller(auth.did), auth.grantId);
    return { ...grant, categories: categoryAccess(grant) };
};

export const registerHcpGrantResource = (server: McpServer, deps: HcpV1Deps): void => {
    server.registerResource(
        'hcp-grant',
        HCP_GRANT_RESOURCE_URI,
        {
            title: 'Your HCP grant',
            description:
                'The grant this connection acts under (HCP read own grant). Its access lists the purpose codes and category ids that hcp_queryContext and hcp_getEntry must name. `categories` gives each category one plain access: "read", "suggest" (a write is a suggestion the person reviews) or "write".',
            mimeType: 'application/json',
        },
        async (uri, extra) => {
            const grant = await grantResourceBody(deps, extra.authInfo);
            return {
                contents: [
                    { uri: uri.href, mimeType: 'application/json', text: JSON.stringify(grant) },
                ],
            };
        }
    );
};
