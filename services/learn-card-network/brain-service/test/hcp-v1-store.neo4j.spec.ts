import { beforeAll, describe, expect, it } from 'vitest';
import { neogma } from '@instance';

import { createNeo4jHcpV1Store, HCP_V1_LABELS } from '../src/hcp/v1/store/neo4j';
import { describeHcpV1StoreContract } from '../src/hcp/v1/store/store.contract';
import { registerThenRestart } from '../src/hcp/oauth/client-persistence.fixture';

// The store no longer creates its schema on first use; startup does (models/index.ts).
// Drop the hcp_v1_* schema first so a reused database can't hide a missing startup query.
beforeAll(async () => {
    const names = async (kind: 'CONSTRAINTS' | 'INDEXES'): Promise<string[]> => {
        // Constraint-backed indexes share the constraint's name; skip them when listing indexes.
        const standalone = kind === 'INDEXES' ? ' AND owningConstraint IS NULL' : '';
        const result = await neogma.queryRunner.run(
            `SHOW ${kind} YIELD * WHERE name STARTS WITH 'hcp_v1_'${standalone} RETURN name`
        );
        return result.records.map(record => record.get('name') as string);
    };
    for (const name of await names('CONSTRAINTS')) {
        await neogma.queryRunner.run(`DROP CONSTRAINT ${name} IF EXISTS`);
    }
    for (const name of await names('INDEXES')) {
        await neogma.queryRunner.run(`DROP INDEX ${name} IF EXISTS`);
    }

    const { modelSchemaInitialization } = await import('@models');
    await modelSchemaInitialization;

    expect(await names('CONSTRAINTS')).toHaveLength(8);
    expect(await names('INDEXES')).toHaveLength(6);
}, 120_000);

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
        expect(outcome.afterRestart.location).toMatch(/^http:\/\/app\.test\/connect-app\?/);
        expect(outcome.unknownToken).toMatchObject({
            status: 401,
            body: {
                error: 'invalid_client',
                error_description: expect.stringMatching(/register again/),
            },
        });
    });
});
