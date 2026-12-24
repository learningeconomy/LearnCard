import { LEGACY_X25519_JWE_ALG, XWING_JWE_ALG, XWING_JWK_CRV, type JWE } from '@learncard/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = {
    query: vi.fn(),
    run: vi.fn(),
    execute: vi.fn(),
};

vi.mock('learn-card-base/SQL/connection', () => ({
    withSQLiteDatabase: async <T>(_db: unknown, fn: () => Promise<T>) => fn(),
}));

vi.mock('learn-card-base/hooks/useSQLiteStorage', () => ({
    ensureCredentialCacheTableExists: vi.fn().mockResolvedValue(undefined),
    ensureCredentialsTableExists: vi.fn().mockResolvedValue(undefined),
    ensureIndexCacheTableExists: vi.fn().mockResolvedValue(undefined),
    ensureIndexCountCacheTableExists: vi.fn().mockResolvedValue(undefined),
    ensureIndexPageCacheTableExists: vi.fn().mockResolvedValue(undefined),
    ensureIndexTableExists: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('learn-card-base/stores/sqliteStore', () => ({
    default: {
        get: {
            db: () => mockDb,
        },
    },
}));

import { getSQLitePlugin } from './index';

const makeJwe = (alg: string, ciphertext: string, recipientCount = 1): JWE => ({
    protected: 'p',
    iv: 'iv',
    ciphertext,
    tag: 'tag',
    recipients: Array.from({ length: recipientCount }, (_, idx) => ({
        header: { alg, iv: `iv-${idx}`, tag: `tag-${idx}`, kid: `did:key:user#k${idx}` },
        encrypted_key: `ek-${idx}`,
    })),
});

const makeLearnCard = (replacementJwe: JWE) => ({
    id: {
        did: () => 'did:key:user',
        keypair: () => ({ kty: 'OKP', crv: 'Ed25519', x: 'ed-x', d: 'ed-d' }),
    },
    invoke: {
        createDagJwe: vi.fn(),
        createDagJweForKeys: vi.fn().mockResolvedValue(replacementJwe),
        decryptDagJwe: vi.fn(),
        deriveXWingKeyFromJwk: vi.fn().mockReturnValue({
            kty: 'OKP',
            crv: XWING_JWK_CRV,
            x: 'xwing-pub',
            d: 'xwing-priv',
        }),
    },
    debug: vi.fn(),
});

describe('SQLite plugin CAS lazy re-encryption and recipient guard (N-B2, N-NB8)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('gates credential and index lazy re-encryption on enableXWingLazyReencryption and uses conditional UPDATE CAS', async () => {
        const legacyJwe = makeJwe(LEGACY_X25519_JWE_ALG, 'old-ct', 1);
        const xwingJwe = makeJwe(XWING_JWE_ALG, 'new-xwing-ct', 1);
        const rawLegacy = JSON.stringify(legacyJwe);
        const indexData = [{ id: '1', uri: 'lc:sqlite:1' }];

        // In-memory row store that enforces `WHERE ... = ?` conditional CAS
        let storedIndexRow = rawLegacy;
        let storedCredRow = rawLegacy;

        mockDb.query.mockImplementation(async (sql: string) => {
            if (sql.includes('FROM indexRecords')) return { values: [{ records: storedIndexRow }] };

            return { values: [{ credential: storedCredRow }] };
        });
        mockDb.run.mockImplementation(async (sql: string, params: string[]) => {
            if (sql.includes('UPDATE indexRecords') && params[2] === storedIndexRow) {
                storedIndexRow = params[0]!;

                return { changes: { changes: 1 } };
            }

            if (sql.includes('UPDATE credentials') && params[2] === storedCredRow) {
                storedCredRow = params[0]!;

                return { changes: { changes: 1 } };
            }

            return { changes: { changes: 0 } };
        });

        const lc = makeLearnCard(xwingJwe);
        lc.invoke.decryptDagJwe.mockResolvedValue(indexData);

        // (a) Default flag OFF -> no UPDATE
        const pluginOff = await getSQLitePlugin(lc as never);

        await expect(pluginOff.index!.get(lc as never)).resolves.toEqual(indexData);
        await expect(pluginOff.read!.get(lc as never, 'lc:sqlite:1')).resolves.toEqual(indexData);
        expect(mockDb.run).not.toHaveBeenCalled();

        // (b) Flag ON -> conditional UPDATE swaps both index and credential to X-Wing
        const pluginOn = await getSQLitePlugin(lc as never, { enableXWingLazyReencryption: true });

        await expect(pluginOn.index!.get(lc as never)).resolves.toEqual(indexData);
        expect(storedIndexRow).toBe(JSON.stringify(xwingJwe));

        await expect(pluginOn.read!.get(lc as never, 'lc:sqlite:1')).resolves.toEqual(indexData);
        expect(storedCredRow).toBe(JSON.stringify(xwingJwe));

        // (e) Second read on already-X-Wing rows -> no UPDATE (termination)
        mockDb.run.mockClear();
        await expect(pluginOn.index!.get(lc as never)).resolves.toEqual(indexData);
        await expect(pluginOn.read!.get(lc as never, 'lc:sqlite:1')).resolves.toEqual(indexData);
        expect(mockDb.run).not.toHaveBeenCalled();
    });

    it('preserves concurrent writes on CAS loss, skips on verify mismatch, and refuses multi-recipient index/credential rewrites (c, d, N-NB8)', async () => {
        const legacySingle = makeJwe(LEGACY_X25519_JWE_ALG, 'old-ct', 1);
        const legacyMulti = makeJwe(LEGACY_X25519_JWE_ALG, 'multi-ct', 2);
        const xwingJwe = makeJwe(XWING_JWE_ALG, 'new-xwing-ct', 1);
        const concurrentRow = JSON.stringify(makeJwe(XWING_JWE_ALG, 'concurrent-writer-ct', 1));
        const record = [{ id: '1', uri: 'lc:sqlite:1' }];

        // (c) Concurrent writer modifies row between SELECT and conditional UPDATE
        let storedIndexRow = JSON.stringify(legacySingle);

        mockDb.query.mockImplementation(async () => {
            const snapshot = storedIndexRow;

            storedIndexRow = concurrentRow;

            return { values: [{ records: snapshot }] };
        });
        mockDb.run.mockImplementation(async (_sql: string, params: string[]) => {
            if (params[2] === storedIndexRow) {
                storedIndexRow = params[0]!;

                return { changes: { changes: 1 } };
            }

            return { changes: { changes: 0 } };
        });

        const lc = makeLearnCard(xwingJwe);
        lc.invoke.decryptDagJwe.mockResolvedValue(record);

        const plugin = await getSQLitePlugin(lc as never, { enableXWingLazyReencryption: true });

        await expect(plugin.index!.get(lc as never)).resolves.toEqual(record);
        // Concurrent writer's row stays intact!
        expect(storedIndexRow).toBe(concurrentRow);

        // (d) Verification mismatch -> no UPDATE, read still succeeds
        mockDb.run.mockClear();
        mockDb.query.mockResolvedValue({ values: [{ records: JSON.stringify(legacySingle) }] });
        lc.invoke.decryptDagJwe
            .mockResolvedValueOnce(record)
            .mockResolvedValueOnce([{ id: '1', uri: 'corrupted' }]);

        await expect(plugin.index!.get(lc as never)).resolves.toEqual(record);
        expect(mockDb.run).not.toHaveBeenCalled();

        // (N-NB8) Multi-recipient JWE on BOTH index and credential -> no UPDATE (never drops recipients!)
        mockDb.run.mockClear();
        lc.invoke.decryptDagJwe.mockResolvedValue(record);
        mockDb.query.mockResolvedValueOnce({ values: [{ records: JSON.stringify(legacyMulti) }] });
        await expect(plugin.index!.get(lc as never)).resolves.toEqual(record);

        mockDb.query.mockResolvedValueOnce({
            values: [{ credential: JSON.stringify(legacyMulti) }],
        });
        await expect(plugin.read!.get(lc as never, 'lc:sqlite:1')).resolves.toEqual(record);
        expect(mockDb.run).not.toHaveBeenCalled();
    });
});
