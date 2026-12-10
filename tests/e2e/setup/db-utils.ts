import Redis from 'ioredis';
import { MongoClient } from 'mongodb';
import neo4j from 'neo4j-driver';
import { Client } from 'pg';
import { clearLocalDidWebCache } from '../tests/helpers/learncard.helpers';

const redis1 = new Redis();
const redis2 = new Redis({ port: 6380 });
const redis3 = new Redis({ port: 6381 });
const mongoClient = new MongoClient('mongodb://localhost:27017');
const neo4jDriver = neo4j.driver('bolt://localhost:7687');
const createPgClient = () =>
    new Client({
        host: 'localhost',
        port: 5432,
        user: 'lrsql_user',
        password: 'lrsql_password',
        database: 'lrsql_db',
    });

export async function clearDatabases(clearLcaApi = true) {
    const pgClient = createPgClient();

    try {
        // Connect to Postgres
        try {
            await pgClient.connect();
        } catch (error) {
            // A failed connect surfaces from the pg query below.
        }

        // Run all clear operations concurrently
        await Promise.all([
            // Clear Redises
            redis1.flushall(),
            redis2.flushall(),
            ...(clearLcaApi ? [redis3.flushall()] : []),

            // Clear Didkit Cache in services
            fetch('http://localhost:4000/test/clear-cache'),
            fetch('http://localhost:4100/test/clear-cache'),
            fetch('http://localhost:5200/test/clear-cache'),

            // Clear Mongodb
            (async () => {
                const db = mongoClient.db('learn-cloud');
                const collections = await db.listCollections().toArray();
                await Promise.all(
                    collections.map(collection => db.collection(collection.name).deleteMany({}))
                );
            })(),
            (async () => {
                const db = mongoClient.db('lca-api-e2e');
                const collections = clearLcaApi
                    ? await db.listCollections().toArray()
                    : [{ name: 'signingauthorities' }];
                await Promise.all(
                    collections.map(collection => db.collection(collection.name).deleteMany({}))
                );
            })(),

            // Clear Neo4j
            (async () => {
                const session = neo4jDriver.session();
                try {
                    await session.run('MATCH (n) DETACH DELETE n');

                    await session.run('CALL db.clearQueryCaches()');
                } finally {
                    await session.close();
                }
            })(),

            // Clear Postgres
            (async () => {
                // Get all tables in public schema
                const result = await pgClient.query(`
                    SELECT tablename FROM pg_tables 
                    WHERE schemaname = 'public'
                `);

                // Truncate all tables in a single transaction
                await pgClient.query('BEGIN');
                try {
                    const tables = result.rows
                        .map(row => row.tablename)
                        .filter(
                            tablename =>
                                ![
                                    'lrs_credential',
                                    'credential_to_scope',
                                    'admin_account',
                                ].includes(tablename)
                        )
                        .map(tablename => `"${tablename}"`);

                    if (tables.length > 0) {
                        await pgClient.query(`TRUNCATE TABLE ${tables.join(', ')} CASCADE`);
                    }

                    await pgClient.query('COMMIT');
                } catch (error) {
                    await pgClient.query('ROLLBACK');
                    throw error;
                }
            })(),
        ]);

        // Last, so a did:web fetch that was in flight against the old data cannot re-cache it.
        await clearLocalDidWebCache();
    } catch (error) {
        console.log(error);
    } finally {
        await pgClient.end().catch(() => undefined);
    }
}
