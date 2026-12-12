import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { OAuthClientContract } from './service/oauth-consent';

/**
 * The OAuth client schema gate against a fake driver and a fake contract store: which
 * queries run, in what order. DDL can be held or failed to stand in for a slow or broken boot.
 */
const db = vi.hoisted(() => ({
    ddl: [] as string[],
    writes: [] as string[],
    lookups: 0,
    creates: 0,
    onSchema: (_query: string): Promise<void> => Promise.resolve(),
}));

vi.mock('@instance', () => {
    const tx = {
        run: async (query: string) => {
            await db.onSchema(query);
            db.ddl.push(query);
            return { records: [] };
        },
    };
    return {
        neogma: {
            driver: {
                session: () => ({
                    executeWrite: (fn: (t: typeof tx) => unknown) => fn(tx),
                    close: async () => undefined,
                }),
            },
            queryRunner: {
                run: async (query: string) => {
                    db.writes.push(query);
                    return { records: [{ get: () => 'did:web:client.example' }] };
                },
            },
        },
    };
});

vi.mock('@accesslayer/consentflowcontract/relationships/read', () => ({
    getContractDetailsById: async () => {
        db.lookups += 1;
        return undefined;
    },
    getContractDetailsByUri: async () => undefined,
    getContractTermsByUri: async () => undefined,
}));

vi.mock('@accesslayer/consentflowcontract/create', () => ({
    createConsentFlowContract: async () => {
        db.creates += 1;
        return 'uri';
    },
}));

vi.mock('@helpers/uri.helpers', () => ({
    constructUri: (type: string, id: string, domain: string) =>
        `lc:network:${domain}/trpc:${type}:${id}`,
    getUriParts: () => ({}),
}));

vi.mock('@helpers/learnCard.helpers', () => ({ getServerDidWebDID: () => 'did:web:server' }));

const SPEC = {
    contractId: 'hcp-oauth-contract',
    owner: { profileId: 'hcp-oauth-owner', displayName: 'Client' },
    name: 'Client',
    description: 'Use your info in Client',
    hcp: { agents: ['did:web:client.example'] },
} as unknown as OAuthClientContract;

const load = async () => {
    vi.resetModules();
    return import('./ports');
};

const untouched = () => ({ lookups: db.lookups, writes: db.writes, creates: db.creates });

beforeEach(() => {
    db.ddl = [];
    db.writes = [];
    db.lookups = 0;
    db.creates = 0;
    db.onSchema = () => Promise.resolve();
});

describe('HCP OAuth client schema gate', () => {
    it('runs no lookup or write until the lock constraint exists', async () => {
        let release!: () => void;
        const held = new Promise<void>(resolve => {
            release = resolve;
        });
        db.onSchema = () => held;
        const { ensureOAuthClientContract, HCP_OAUTH_SCHEMA_QUERIES } = await load();

        const call = ensureOAuthClientContract(SPEC, 'localhost');
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(untouched()).toEqual({ lookups: 0, writes: [], creates: 0 });

        db.onSchema = () => Promise.resolve();
        release();
        await call;
        expect(db.ddl).toEqual([...HCP_OAUTH_SCHEMA_QUERIES]);
        expect(db.lookups).toBe(1);
        expect(db.writes).toHaveLength(1);
        expect(db.creates).toBe(1);
    });

    it('fails the call when the DDL fails, runs nothing else, then retries on the next call', async () => {
        db.onSchema = async () => {
            throw new Error('DDL failed');
        };
        const { ensureOAuthClientContract, ensureHcpOAuthSchema } = await load();
        await expect(ensureHcpOAuthSchema()).rejects.toThrow('DDL failed'); // boot

        await expect(ensureOAuthClientContract(SPEC, 'localhost')).rejects.toThrow('DDL failed');
        expect(untouched()).toEqual({ lookups: 0, writes: [], creates: 0 });

        db.onSchema = () => Promise.resolve();
        await expect(ensureOAuthClientContract(SPEC, 'localhost')).resolves.toContain(
            SPEC.contractId
        );
        expect(db.ddl).toHaveLength(1);
        expect(db.creates).toBe(1);
    });

    it('creates the constraint once for any number of calls', async () => {
        const { ensureOAuthClientContract } = await load();
        await Promise.all([
            ensureOAuthClientContract(SPEC, 'localhost'),
            ensureOAuthClientContract(SPEC, 'localhost'),
        ]);
        await ensureOAuthClientContract(SPEC, 'localhost');
        expect(db.ddl).toHaveLength(1);
    });

    it('counts a rule a peer created first as done', async () => {
        db.onSchema = async () => {
            throw Object.assign(new Error('exists'), {
                code: 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists',
            });
        };
        const { ensureHcpOAuthSchema } = await load();
        await expect(ensureHcpOAuthSchema()).resolves.toBeUndefined();
    });

    it.each([
        ['a deadlock', { code: 'Neo.TransientError.Transaction.DeadlockDetected' }],
        ['a retriable error', { retriable: true }],
    ])('retries the statement after %s', async (_name, props) => {
        let failures = 2;
        db.onSchema = async () => {
            if (failures-- > 0) throw Object.assign(new Error('transient'), props);
        };
        const { ensureHcpOAuthSchema } = await load();
        await expect(ensureHcpOAuthSchema()).resolves.toBeUndefined();
        expect(failures).toBe(-1);
        expect(db.ddl).toHaveLength(1);
    });

    it('gives up on a transient error after five attempts', async () => {
        let attempts = 0;
        db.onSchema = async () => {
            attempts += 1;
            throw Object.assign(new Error('still deadlocked'), { retriable: true });
        };
        const { ensureHcpOAuthSchema } = await load();
        await expect(ensureHcpOAuthSchema()).rejects.toThrow('still deadlocked');
        expect(attempts).toBe(5);
    });
});
