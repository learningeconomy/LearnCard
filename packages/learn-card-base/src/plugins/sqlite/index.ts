import { withSQLiteDatabase } from 'learn-card-base/SQL/connection';
import { GenerateLearnCard } from '@learncard/core';
import {
    CredentialRecord,
    JWE,
    VC,
    countLegacyX25519Recipients,
    hasLegacyX25519Recipient,
} from '@learncard/types';
import { stringify } from 'learn-card-base/helpers/jsonHelpers';
import {
    ensureCredentialCacheTableExists,
    ensureCredentialsTableExists,
    ensureIndexCacheTableExists,
    ensureIndexCountCacheTableExists,
    ensureIndexPageCacheTableExists,
    ensureIndexTableExists,
} from 'learn-card-base/hooks/useSQLiteStorage';
import sqliteStore from 'learn-card-base/stores/sqliteStore';
import { SQLitePlugin, SQLitePluginDependentMethods, SQLitePluginOptions } from './types';

type SQLiteDependentLearnCard = GenerateLearnCard<
    never,
    Record<never, never>,
    'id',
    SQLitePluginDependentMethods
>;

export const tryBuildXWingReplacement = async <T>(
    learnCard: SQLiteDependentLearnCard,
    oldJwe: JWE,
    decrypted: T
): Promise<JWE | undefined> => {
    if ((oldJwe.recipients?.length ?? 0) !== 1 || !hasLegacyX25519Recipient(oldJwe)) {
        return undefined;
    }

    let candidate: JWE;

    if (
        typeof learnCard.invoke.deriveXWingKeyFromJwk === 'function' &&
        typeof learnCard.invoke.createDagJweForKeys === 'function' &&
        typeof learnCard.id.keypair === 'function'
    ) {
        const { d: _private, ...publicJwk } = learnCard.invoke.deriveXWingKeyFromJwk(
            learnCard.id.keypair()
        );

        candidate = await learnCard.invoke.createDagJweForKeys(
            decrypted,
            [{ jwk: publicJwk }],
            [],
            true
        );
    } else {
        candidate = await learnCard.invoke.createDagJwe(decrypted, [learnCard.id.did()]);
    }

    if (countLegacyX25519Recipients(candidate) >= countLegacyX25519Recipients(oldJwe)) {
        return undefined;
    }

    const verified = await learnCard.invoke.decryptDagJwe<T>(candidate);

    if (stringify(verified) !== stringify(decrypted)) {
        throw new Error('SQLite X-Wing re-encryption verification failed');
    }

    return candidate;
};

export const getSQLitePlugin = async (
    learnCard: SQLiteDependentLearnCard,
    options: SQLitePluginOptions = {}
): Promise<SQLitePlugin> => {
    const enableXWingLazyReencryption = options.enableXWingLazyReencryption ?? false;

    const getIndex = async (_learnCard: SQLiteDependentLearnCard): Promise<CredentialRecord[]> => {
        // TODO: Add query support
        const db = sqliteStore.get.db();

        if (!db) return [];
        return await withSQLiteDatabase(db, async () => {
            await ensureIndexTableExists(db);

            const result = await db.query(
                `SELECT * FROM indexRecords WHERE did="${learnCard.id.did()}";`
            );

            if (result.values?.length === 0) return [];

            const rawRecords = result.values![0].records as string;
            const encryptedRecords = JSON.parse(rawRecords) as JWE;
            const decrypted = (await _learnCard.invoke.decryptDagJwe(
                encryptedRecords
            )) as CredentialRecord[];

            if (
                enableXWingLazyReencryption &&
                (encryptedRecords.recipients?.length ?? 0) === 1 &&
                hasLegacyX25519Recipient(encryptedRecords)
            ) {
                try {
                    const replacement = await tryBuildXWingReplacement(
                        _learnCard,
                        encryptedRecords,
                        decrypted
                    );

                    if (replacement) {
                        await db.run(
                            'UPDATE indexRecords SET records = ? WHERE did = ? AND records = ?;',
                            [JSON.stringify(replacement), learnCard.id.did(), rawRecords]
                        );
                    }
                } catch (error) {
                    // Best-effort lazy re-encryption must never break a valid read.
                    _learnCard.debug?.('[pqc] SQLite index lazy re-encryption skipped', error);
                }
            }

            return decrypted;
        });
    };

    const upsertIndex = async (
        _learnCard: SQLiteDependentLearnCard,
        records: CredentialRecord[]
    ) => {
        const db = sqliteStore.get.db();

        if (!db) return false;
        return await withSQLiteDatabase(db, async () => {
            await ensureIndexTableExists(db);

            const encryptedRecords = await _learnCard.invoke.createDagJwe(records, [
                _learnCard.id.did(),
            ]);

            const result = await db.execute(
                `INSERT INTO indexRecords (did, records) VALUES ('${learnCard.id.did()}', '${JSON.stringify(
                    encryptedRecords
                )}')
                ON CONFLICT (did) DO UPDATE SET records=excluded.records;`
            );

            return (result.changes?.changes ?? 0) > 0;
        });
    };

    return {
        name: 'SQLite',
        displayName: 'SQLite',
        description: 'Stores Credentials/Index locally using SQLite',
        methods: {},
        read: {
            get: async (_learnCard, uri) => {
                _learnCard.debug?.('sqlite:read:get', uri);

                if (!uri) return undefined;

                const [_lc, method, id] = uri.split(':');

                if (method !== 'sqlite') return undefined;

                const db = sqliteStore.get.db();

                if (!db) return undefined;
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialsTableExists(db);

                    const result = await db.query(`SELECT * FROM credentials WHERE id="${id}";`);

                    if (result.values?.length === 0) return undefined;

                    const rawCredential = result.values![0].credential as string;
                    const encryptedVc = JSON.parse(rawCredential) as JWE;
                    const decrypted = await _learnCard.invoke.decryptDagJwe(encryptedVc);

                    if (
                        enableXWingLazyReencryption &&
                        (encryptedVc.recipients?.length ?? 0) === 1 &&
                        hasLegacyX25519Recipient(encryptedVc)
                    ) {
                        try {
                            const replacement = await tryBuildXWingReplacement(
                                _learnCard,
                                encryptedVc,
                                decrypted
                            );

                            if (replacement) {
                                await db.run(
                                    'UPDATE credentials SET credential = ? WHERE id = ? AND credential = ?;',
                                    [JSON.stringify(replacement), id, rawCredential]
                                );
                            }
                        } catch (error) {
                            // Best-effort lazy re-encryption must never break a valid read.
                            _learnCard.debug?.(
                                '[pqc] SQLite credential lazy re-encryption skipped',
                                error
                            );
                        }
                    }

                    return decrypted as VC;
                });
            },
        },
        store: {
            upload: async (_learnCard, vc) => {
                _learnCard.debug?.('sqlite:store:upload', vc);

                const db = sqliteStore.get.db();

                if (!db) throw new Error('SQLite unavailable');
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialsTableExists(db);

                    const encryptedVc = await _learnCard.invoke.createDagJwe(vc, [
                        _learnCard.id.did(),
                    ]);

                    const result = await db.execute(
                        `INSERT INTO credentials (credential) VALUES ('${JSON.stringify(
                            encryptedVc
                        )}');`
                    );

                    if (result.changes?.changes) return `lc:sqlite:${result.changes.lastId}`;

                    throw new Error('Could not get ID From SQLite');
                });
            },
            uploadEncrypted: async (_learnCard, vc, params) => {
                _learnCard.debug?.('sqlite:store:uploadEncrypted', vc);

                const db = sqliteStore.get.db();

                if (!db) throw new Error('SQLite unavailable');
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialsTableExists(db);

                    const encryptedVc = await _learnCard.invoke.createDagJwe(vc, [
                        _learnCard.id.did(),
                        ...(params?.recipients ?? []),
                    ]);

                    const result = await db.execute(
                        `INSERT INTO credentials (credential) VALUES ('${JSON.stringify(
                            encryptedVc
                        )}');`
                    );

                    if (result.changes?.changes) return `lc:sqlite:${result.changes.lastId}`;

                    throw new Error('Could not get ID From SQLite');
                });
            },
        },
        index: {
            get: async (_learnCard, _query) => {
                _learnCard.debug?.('sqlite:index:get', _query);

                return getIndex(_learnCard);
            },
            add: async (_learnCard, record) => {
                _learnCard.debug?.('sqlite:index:add', record);

                const records = await getIndex(_learnCard);

                return upsertIndex(_learnCard, [...records, record]);
            },
            addMany: async (_learnCard, records) => {
                _learnCard.debug?.('sqlite:index:addMany', records);

                const existingRecords = await getIndex(_learnCard);

                return upsertIndex(_learnCard, [...existingRecords, ...records]);
            },
            update: async () => false, // TODO: Implement
            remove: async (_learnCard, id) => {
                _learnCard.debug?.('sqlite:index:remove', id);

                const records = await getIndex(_learnCard);

                return upsertIndex(
                    _learnCard,
                    records.filter(record => record.id !== id)
                );
            },
            removeAll: async _learnCard => {
                _learnCard.debug?.('sqlite:index:removeAll');

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexTableExists(db);

                    const result = await db.execute(
                        `DELETE FROM indexRecords WHERE did='${learnCard.id.did()}';`
                    );

                    return (result.changes?.changes ?? 0) > 0;
                });
            },
        },
        cache: {
            getVc: async (_learnCard, uri) => {
                _learnCard.debug?.('sqlite:cache:getVc', uri);

                if (!uri) return undefined;

                const db = sqliteStore.get.db();

                if (!db) return undefined;
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialCacheTableExists(db);

                    const result = await db.query(
                        `SELECT * FROM credentialsCache WHERE uri="${uri}";`
                    );

                    if (result.values?.length === 0) return undefined;

                    return JSON.parse(result.values![0].credential);
                });
            },
            setVc: async (_learnCard, uri, vc) => {
                _learnCard.debug?.('sqlite:cache:setVc', uri, vc);

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialCacheTableExists(db);

                    const result = await db.execute(
                        `INSERT INTO credentialsCache (uri, credential) VALUES ('${uri}', '${JSON.stringify(
                            vc
                        )}')
                        ON CONFLICT (uri) DO UPDATE SET credential=excluded.credential;`
                    );

                    return !!result.changes?.changes;
                });
            },
            flushVc: async _learnCard => {
                _learnCard.debug?.('sqlite:cache:flushVc');

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureCredentialCacheTableExists(db);

                    const result = await db.execute(`DELETE FROM credentialsCache;`);

                    return !!result.changes?.changes;
                });
            },
            getIndex: async (_learnCard, name, query) => {
                _learnCard.debug?.('sqlite:cache:getIndex', name, query);

                if (!name) return undefined;

                const db = sqliteStore.get.db();

                if (!db) return undefined;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexCacheTableExists(db);

                    const result = await db.query(
                        `SELECT * FROM indexCache WHERE did='${learnCard.id.did()}' AND name='${name}' AND indexQuery='${stringify(
                            query
                        )}';`
                    );

                    if (result.values?.length === 0) return undefined;

                    return JSON.parse(result.values![0].records);
                });
            },
            setIndex: async (_learnCard, name, query, records) => {
                _learnCard.debug?.('sqlite:cache:setIndex', name, query, records);

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexCacheTableExists(db);

                    const result = await db.execute(
                        `INSERT INTO indexCache (did, name, indexQuery, records) VALUES ('${learnCard.id.did()}', '${name}', '${stringify(
                            query
                        )}', '${JSON.stringify(records)} ')
                        ON CONFLICT(did, name, indexQuery) DO UPDATE SET records=excluded.records; `
                    );

                    return !!result.changes?.changes;
                });
            },
            getIndexPage: async (_learnCard, name, query, paginationOptions) => {
                _learnCard.debug?.('sqlite:cache:getIndexPage', name, query, paginationOptions);

                if (!name) return undefined;

                const db = sqliteStore.get.db();

                if (!db) return undefined;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexPageCacheTableExists(db);

                    const result = await db.query(
                        `SELECT * FROM indexPageCache WHERE did='${learnCard.id.did()}' AND name='${name}' AND indexQuery='${stringify(
                            query
                        )}' AND paginationOptions='${stringify(paginationOptions)}';`
                    );

                    if (result.values?.length === 0) return undefined;

                    return JSON.parse(result.values![0].result);
                });
            },
            setIndexPage: async (_learnCard, name, query, result, paginationOptions) => {
                _learnCard.debug?.(
                    'sqlite:cache:setIndexPage',
                    name,
                    query,
                    result,
                    paginationOptions
                );

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexPageCacheTableExists(db);

                    const results = await db.execute(
                        `INSERT INTO indexPageCache (did, name, indexQuery, paginationOptions, result) VALUES ('${learnCard.id.did()}', '${name}', '${stringify(
                            query
                        )}', '${stringify(paginationOptions)}', '${stringify(result)} ')
                        ON CONFLICT(did, name, indexQuery, paginationOptions) DO UPDATE SET result=excluded.result; `
                    );

                    return !!results.changes?.changes;
                });
            },
            getIndexCount: async (_learnCard, name, query) => {
                _learnCard.debug?.('sqlite:cache:getIndexCount', name, query);

                if (!name) return undefined;

                const db = sqliteStore.get.db();

                if (!db) return undefined;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexCountCacheTableExists(db);

                    const result = await db.query(
                        `SELECT * FROM indexCountCache WHERE did='${learnCard.id.did()}' AND name='${name}' AND indexQuery='${stringify(
                            query
                        )}';`
                    );

                    if (result.values?.length === 0) return undefined;

                    return JSON.parse(result.values![0].count);
                });
            },
            setIndexCount: async (_learnCard, name, query, count) => {
                _learnCard.debug?.('sqlite:cache:setIndexCount', name, query, count);

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexCountCacheTableExists(db);

                    const result = await db.execute(
                        `INSERT INTO indexCountCache (did, name, indexQuery, count) VALUES ('${learnCard.id.did()}', '${name}', '${stringify(
                            query
                        )}', ${count})
                        ON CONFLICT(did, name, indexQuery) DO UPDATE SET count=excluded.count; `
                    );

                    return !!result.changes?.changes;
                });
            },
            flushIndex: async _learnCard => {
                _learnCard.debug?.('sqlite:cache:flushIndex');

                const db = sqliteStore.get.db();

                if (!db) return false;
                return await withSQLiteDatabase(db, async () => {
                    await ensureIndexCacheTableExists(db);
                    await ensureIndexPageCacheTableExists(db);
                    await ensureIndexCountCacheTableExists(db);

                    const indexResult = await db.execute(
                        `DELETE FROM indexCache WHERE did='${learnCard.id.did()}';`
                    );
                    const pageResult = await db.execute(
                        `DELETE FROM indexPageCache WHERE did='${learnCard.id.did()}';`
                    );
                    const countResult = await db.execute(
                        `DELETE FROM indexCountCache WHERE did='${learnCard.id.did()}';`
                    );

                    return Boolean(
                        indexResult.changes?.changes ||
                        pageResult.changes?.changes ||
                        countResult.changes?.changes
                    );
                });
            },
        },
    };
};
