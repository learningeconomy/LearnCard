/**
 * The production HCP OAuth AS + MCP resource server (LC-2464), served from `auth.<tenant>`
 * hosts by the brain's `hcpAuth` Lambda.
 *
 * One Express app per configured tenant (HCP_OAUTH_TENANTS), chosen by exact Host match;
 * any other host is a 404, so the routes are inert on network.learncard.com and on a
 * stage with no tenants. Issuer, resource, client DIDs and the consent URL come from the
 * tenant record, never from the request.
 *
 * State: registered clients and refresh tokens in Neo4j; pending requests, codes, the
 * CIMD cache and the refresh grace window in Redis. Signing: KMS (oauthSigner).
 */
import express, { type Express } from 'express';

import { createCimdResolver, type CimdResolver } from './oauth/cimd';
import type { HcpOAuthKv } from './oauth/kv';
import { createKvOAuthSessionStore } from './oauth/session-store';
import { createHcpMcpApp } from './mcp/app';
import type { HcpV1Deps } from './v1/service/deps';
import { assertSignerAllowed, type HcpTokenSigner } from './v1/service/signer';
import {
    consentUrlFor,
    isProductionTenant,
    TENANT_MCP_PATH,
    tenantForHost,
    type HcpOAuthTenant,
} from './v1/service/oauth-tenants';

export type HcpAuthServerOptions = {
    tenants: readonly HcpOAuthTenant[];
    signer: HcpTokenSigner;
    /** Fresh v1 deps (Neo4j store and brain ports). */
    deps: () => HcpV1Deps;
    kv: HcpOAuthKv;
    dcrEnabled: boolean;
    nodeEnv?: string;
    /** Tests: a CIMD resolver with a test CA and DNS. */
    cimd?: CimdResolver;
    accessTokenTtlSeconds?: number;
};

export const createHcpAuthServer = (options: HcpAuthServerOptions): Express => {
    assertSignerAllowed(options.signer, {
        nodeEnv: options.nodeEnv,
        productionTenants: options.tenants.some(isProductionTenant),
    });
    // Built up front: middleware such as express-rate-limit must exist before any request.
    const perTenant = new Map<string, Express>();
    for (const tenant of options.tenants) {
        const deps = options.deps();
        const cimd =
            options.cimd ??
            createCimdResolver({
                cache: options.kv,
                reservedIds: [tenant.issuer, tenant.resource],
                nodeEnv: options.nodeEnv,
            });
        perTenant.set(
            tenant.host,
            createHcpMcpApp({
                store: deps.store,
                hcp: deps,
                issuerUrl: tenant.issuer,
                resourceUrl: tenant.resource,
                mcpPath: TENANT_MCP_PATH,
                signer: options.signer,
                sessions: createKvOAuthSessionStore(deps.store, options.kv),
                kv: options.kv,
                cimd,
                dcrEnabled: options.dcrEnabled,
                consentUrl: consentUrlFor(tenant),
                accessTokenTtlSeconds: options.accessTokenTtlSeconds,
            })
        );
    }

    const server = express();
    server.disable('x-powered-by');
    server.use((req, res, next) => {
        const tenant = tenantForHost(options.tenants, req.headers.host);
        if (!tenant) {
            res.status(404).json({ error: 'not_found' });
            return;
        }
        perTenant.get(tenant.host)!(req, res, next);
    });
    return server;
};
