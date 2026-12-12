/**
 * HCP (Human Context Protocol) API, versioned by folder. Each version owns its
 * router, schemas, service, store and Neo4j labels. Add a version as a sibling
 * folder plus one line here; shed one by deleting its folder and its line.
 */
import express, { type Express } from 'express';
import { t } from '@routes';
import cache from '@cache';
import { environment } from '@environment';

import { createHcpAuthServer } from './auth-server';
import { createRedisKv, type RedisLike } from './oauth/kv';
import { createNeo4jHcpV1DepsFactory } from './v1/neo4j-deps';
import { oauthSigner, oauthTenants } from './v1/ports';
import { hcpV1Router } from './v1/router';
import { createNeo4jHcpV1Store, ensureHcpV1Schema } from './v1/store/neo4j';

// Create the v1 schema at boot, when the brain creates its other indexes. The store waits
// for it before every query, so a failure here only logs; the next store call retries.
if (environment.NODE_ENV === 'production' || !environment.NEO4J_SKIP_INDICES) {
    ensureHcpV1Schema().catch((error: unknown) => {
        console.error('Error creating HCP v1 schema:', error);
    });
}

export const hcpRouter = t.router({
    v1: hcpV1Router,
});

export type HcpRouter = typeof hcpRouter;

export { fillRawHeaders as hcpLambdaRequest } from './lambda';

/**
 * Deletes everything HCP holds for a Context Subject (their profile DID): entries,
 * versions, grants, refs and audit events. Called when the profile is deleted.
 * Throws if it fails, so the caller can stop before deleting the profile.
 * Every version folder must be added here.
 */
export const deleteHcpDataForSubject = async (subjectDid: string): Promise<void> => {
    await createNeo4jHcpV1Store().deleteSubjectData(subjectDid);
};

/**
 * The `hcpAuth` Lambda's app (LC-2464): the HCP OAuth AS + MCP endpoint for every
 * `auth.<tenant>` in HCP_OAUTH_TENANTS. With no tenants it answers 404 to everything.
 * Fails closed: production needs Redis (shared sign-in state) and the KMS signer.
 */
export const createHcpAuthApp = (): Express => {
    const tenants = oauthTenants();
    if (tenants.length === 0) {
        const empty = express();
        empty.use((_req, res) => {
            res.status(404).json({ error: 'not_found' });
        });
        return empty;
    }
    const signer = oauthSigner();
    if (!signer)
        throw new Error('HCP_OAUTH_TENANTS is set but HCP_OAUTH_KMS_KEY_ID (the signer) is not');
    const nodeEnv = environment.NODE_ENV;
    if (!cache.redis && nodeEnv === 'production')
        throw new Error('HCP OAuth needs Redis (REDIS_HOST/REDIS_PORT) in production');
    return createHcpAuthServer({
        tenants,
        signer,
        deps: createNeo4jHcpV1DepsFactory(),
        // ioredis-mock (no REDIS_HOST, local only) speaks the same commands.
        kv: createRedisKv(cache.redis ?? (cache.node as unknown as RedisLike)),
        dcrEnabled: environment.HCP_OAUTH_DCR_ENABLED !== 'false',
        nodeEnv,
    });
};
