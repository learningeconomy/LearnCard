import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The store's schema gate against a fake driver: which queries run, in what order.
 * DDL can be held or failed to stand in for a slow or broken boot.
 */
const db = vi.hoisted(() => ({
    queries: [] as string[],
    onSchema: (_query: string): Promise<void> => Promise.resolve(),
}));

vi.mock('@instance', () => {
    const tx = {
        run: async (query: string) => {
            if (query.startsWith('CREATE ')) await db.onSchema(query);
            db.queries.push(query);
            return { records: [{ get: () => 'ref' }] };
        },
    };
    return {
        neogma: {
            driver: {
                session: () => ({
                    executeWrite: (fn: (t: typeof tx) => unknown) => fn(tx),
                    executeRead: (fn: (t: typeof tx) => unknown) => fn(tx),
                    close: async () => undefined,
                }),
            },
        },
    };
});

const load = async () => {
    vi.resetModules();
    return import('./neo4j');
};

const isSchema = (query: string): boolean => query.startsWith('CREATE ');

beforeEach(() => {
    db.queries = [];
    db.onSchema = () => Promise.resolve();
});

describe('Neo4j HCP v1 store schema gate', () => {
    it('runs no store query until every constraint and index exists', async () => {
        let release!: () => void;
        const held = new Promise<void>(resolve => {
            release = resolve;
        });
        db.onSchema = () => held;
        const { createNeo4jHcpV1Store, ensureHcpV1Schema, HCP_V1_SCHEMA_QUERIES } = await load();
        void ensureHcpV1Schema().catch(() => undefined); // boot
        const store = createNeo4jHcpV1Store();

        const calls = [
            store.refFor('g1', 'e1', 'ref-a'),
            store.refFor('g1', 'e1', 'ref-b'),
            store.resolveRef('g1', 'ref-a'),
        ];
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(db.queries).toEqual([]);

        db.onSchema = () => Promise.resolve();
        release();
        await Promise.all(calls);

        const firstStoreQuery = db.queries.findIndex(query => !isSchema(query));
        expect(db.queries.slice(0, firstStoreQuery)).toEqual([...HCP_V1_SCHEMA_QUERIES]);
        expect(db.queries.slice(firstStoreQuery).filter(isSchema)).toEqual([]);
        expect(db.queries.filter(query => !isSchema(query))).toHaveLength(3);
    });

    it('fails store calls when a schema statement fails, then retries on the next call', async () => {
        db.onSchema = async query => {
            if (query.includes('hcp_v1_ref_entry')) throw new Error('DDL failed');
        };
        const { createNeo4jHcpV1Store, ensureHcpV1Schema, HCP_V1_SCHEMA_QUERIES } = await load();
        await expect(ensureHcpV1Schema()).rejects.toThrow('DDL failed'); // boot
        const store = createNeo4jHcpV1Store();

        await expect(store.refFor('g1', 'e1', 'ref-a')).rejects.toThrow('DDL failed');
        expect(db.queries.filter(query => !isSchema(query))).toEqual([]);

        db.onSchema = () => Promise.resolve();
        await expect(store.refFor('g1', 'e1', 'ref-a')).resolves.toBe('ref');
        expect(db.queries.filter(isSchema)).toEqual(
            expect.arrayContaining([...HCP_V1_SCHEMA_QUERIES])
        );
        expect(db.queries.at(-1)).toMatch(/^MERGE \(r:HcpV1EntryRef/);
    });

    it('counts a rule a peer created first as done', async () => {
        db.onSchema = async query => {
            if (query.includes('hcp_v1_grant_id'))
                throw Object.assign(new Error('exists'), {
                    code: 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists',
                });
        };
        const { createNeo4jHcpV1Store } = await load();
        await expect(createNeo4jHcpV1Store().refFor('g1', 'e1', 'ref-a')).resolves.toBe('ref');
    });

    it('retries a deadlocked statement instead of failing the schema', async () => {
        let failures = 2;
        db.onSchema = async query => {
            if (query.includes('hcp_v1_event_id') && failures-- > 0)
                throw Object.assign(new Error('deadlock'), {
                    code: 'Neo.TransientError.Transaction.DeadlockDetected',
                });
        };
        const { createNeo4jHcpV1Store } = await load();
        await expect(createNeo4jHcpV1Store().refFor('g1', 'e1', 'ref-a')).resolves.toBe('ref');
        expect(failures).toBe(-1);
    });
});
