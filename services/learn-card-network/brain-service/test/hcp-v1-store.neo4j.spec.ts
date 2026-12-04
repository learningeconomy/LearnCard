import { describe, expect, it } from 'vitest';
import { neogma } from '@instance';

import { createNeo4jHcpV1Store, HCP_V1_LABELS } from '../src/hcp/v1/store/neo4j';
import { describeHcpV1StoreContract } from '../src/hcp/v1/store/store.contract';
import { registerThenRestart } from '../src/hcp/oauth/client-persistence.fixture';

const store = createNeo4jHcpV1Store();

describeHcpV1StoreContract('neo4j', () => ({
    store,
    reset: async () => {
        await neogma.queryRunner.run(
            'MATCH (n) WHERE any(label IN labels(n) WHERE label IN $labels) DETACH DELETE n',
            { labels: [...HCP_V1_LABELS] }
        );
    },
}));

describe('HCP OAuth clients in Neo4j', () => {
    it('keep working after an AS restart (a fresh store instance)', async () => {
        const outcome = await registerThenRestart(() => createNeo4jHcpV1Store());
        expect(outcome.afterRestart.status).toBe(302);
        expect(outcome.afterRestart.location).toMatch(/^http:\/\/app\.test\/hcp\/connect\?/);
        expect(outcome.unknownToken).toMatchObject({
            status: 401,
            body: {
                error: 'invalid_client',
                error_description: expect.stringMatching(/register again/),
            },
        });
    });
});
