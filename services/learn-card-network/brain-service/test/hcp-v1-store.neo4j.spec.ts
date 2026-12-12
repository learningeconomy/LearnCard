import { beforeAll, describe, expect, it, vi } from 'vitest';
import { neogma } from '@instance';

import { createNeo4jHcpV1Store, HCP_V1_LABELS } from '../src/hcp/v1/store/neo4j';
import { describeHcpV1StoreContract } from '../src/hcp/v1/store/store.contract';
import { registerThenRestart } from '../src/hcp/oauth/client-persistence.fixture';

const hcpSchemaNames = async (kind: 'CONSTRAINTS' | 'INDEXES'): Promise<string[]> => {
    // Constraint-backed indexes share the constraint's name; skip them when listing indexes.
    const standalone = kind === 'INDEXES' ? ' AND owningConstraint IS NULL' : '';
    const result = await neogma.queryRunner.run(
        `SHOW ${kind} YIELD * WHERE name STARTS WITH 'hcp_v1_'${standalone} RETURN name`
    );
    return result.records.map(record => record.get('name') as string);
};

// A fresh database: no hcp_v1_* schema, so a reused container can't hide a missing step.
beforeAll(async () => {
    for (const name of await hcpSchemaNames('CONSTRAINTS')) {
        await neogma.queryRunner.run(`DROP CONSTRAINT ${name} IF EXISTS`);
    }
    for (const name of await hcpSchemaNames('INDEXES')) {
        await neogma.queryRunner.run(`DROP INDEX ${name} IF EXISTS`);
    }
}, 120_000);

describe('HCP v1 schema on a fresh database', () => {
    it('is in place before the first concurrent store writes run', async () => {
        // A freshly loaded store module, as on a cold start: nothing has awaited the schema.
        vi.resetModules();
        const { createNeo4jHcpV1Store: coldStore } = await import('../src/hcp/v1/store/neo4j');
        const cold = coldStore();

        const refs = await Promise.all(
            Array.from({ length: 8 }, (_, i) =>
                cold.refFor('urn:uuid:cold-grant', 'urn:uuid:cold-entry', `ref-${i}`)
            )
        );

        expect(new Set(refs).size).toBe(1);
        const stored = await neogma.queryRunner.run(
            'MATCH (r:HcpV1EntryRef {grantId: $grantId}) RETURN count(r) AS n',
            { grantId: 'urn:uuid:cold-grant' }
        );
        expect(Number(stored.records[0]?.get('n'))).toBe(1);
        expect(await hcpSchemaNames('CONSTRAINTS')).toHaveLength(8);
        expect(await hcpSchemaNames('INDEXES')).toHaveLength(6);
    }, 120_000);
});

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
