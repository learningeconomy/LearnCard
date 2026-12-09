import { z } from 'zod';
import { zx } from '@traversable/zod';
import { setTimeout } from 'timers/promises';
import { client } from '@mongo';

import {
    JWE,
    JWEValidator,
    EncryptedCredentialRecordValidator,
    EncryptedCredentialRecord,
    PaginatedEncryptedCredentialRecordsValidator,
} from '@learncard/types';

import { t, didAndChallengeRoute } from '@routes';
import { isEncrypted } from '@learncard/helpers';
import {
    countCredentialRecordsForDid,
    getCredentialRecordsForDid,
} from '@accesslayer/credential-record/read';
import {
    createCredentialRecord,
    createCredentialRecords,
} from '@accesslayer/credential-record/create';
import { TRPCError } from '@trpc/server';
import {
    replaceCredentialRecordIfCurrent,
    updateCredentialRecord,
} from '@accesslayer/credential-record/update';
import {
    deleteCredentialRecordById,
    deleteCredentialRecordsForDid,
} from '@accesslayer/credential-record/delete';
import { decryptObject, encryptObject } from '@helpers/encryption.helpers';
import { PaginationOptionsValidator } from 'types/mongo';
import {
    flushIndexCacheForDid,
    getCachedIndexPageForDid,
    setCachedIndexPageForDid,
} from '@cache/indexPlane';
import { getAllDidsForDid } from '@accesslayer/user/read';
import { MAX_INDEX_PAGE_LIMIT } from 'src/constants/limits';
import { withInternalError } from '@helpers/error.helpers';

const INDEX_READ_ERROR = 'Could not read index';

export const indexRouter = t.router({
    // CAS callers must read directly from MongoDB: an older cache-miss read can
    // populate a stale page after a competing write has invalidated the cache.
    getForUpdate: didAndChallengeRoute
        .input(z.object({ id: z.string() }))
        .output(JWEValidator)
        .query(async ({ ctx, input }) => {
            const records = await withInternalError(INDEX_READ_ERROR, () =>
                getCredentialRecordsForDid(
                    ctx.user.did,
                    { id: input.id },
                    'newestFirst',
                    undefined,
                    2
                )
            );
            const encryptedRecords = records.map(
                ({
                    did: _did,
                    _id,
                    cursor: _cursor,
                    created: _created,
                    modified: _modified,
                    ...record
                }) => record
            );
            return encryptObject({ records: encryptedRecords }, ctx.domain, [ctx.user.did]);
        }),
    get: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/index/get',
                tags: ['Index'],
                summary: 'Get CredentialRecords index',
                description: 'This endpoint allows the user to query their CredentialRecords index',
            },
        })
        .input(
            PaginationOptionsValidator.extend({
                limit: PaginationOptionsValidator.shape.limit.default(25),
                query: z.record(z.string(), z.any()).or(JWEValidator).optional(),
                encrypt: z.boolean().default(true),
                sort: z.enum(['newestFirst', 'oldestFirst']).default('newestFirst'),
                includeAssociatedDids: z.boolean().default(true),
            }).default({
                limit: 25,
                encrypt: true,
                sort: 'newestFirst',
                includeAssociatedDids: true,
            })
        )
        .output(PaginatedEncryptedCredentialRecordsValidator.or(JWEValidator))
        .query(async ({ ctx, input }) => {
            const { query: _query, encrypt, cursor, includeAssociatedDids, sort } = input;
            // Clamped, so the page and its cache entry stay small whatever the client asks for.
            const limit = Math.min(input.limit, MAX_INDEX_PAGE_LIMIT);
            const {
                user: { did },
            } = ctx;

            let query: Record<string, any> = _query || {};

            if (isEncrypted(query)) query = await decryptObject(query as JWE);

            const cachedResponse = await getCachedIndexPageForDid(
                did,
                query,
                { limit, cursor, sort },
                includeAssociatedDids
            );

            if (cachedResponse) {
                return encrypt ? encryptObject(cachedResponse, ctx.domain, [did]) : cachedResponse;
            }

            // Throws on a failed read, so only a real result reaches the cache below.
            const rawResults = await withInternalError(INDEX_READ_ERROR, () =>
                getCredentialRecordsForDid(
                    did,
                    query,
                    sort,
                    cursor,
                    limit + 1,
                    includeAssociatedDids
                )
            );
            const results = rawResults.map(record => {
                const {
                    did: _did,
                    _id,
                    cursor: _cursor,
                    created: _created,
                    modified: _modified,
                    ...rest
                } = record;

                return { ...rest };
            });

            const hasMore = results.length > limit;
            const newCursor = rawResults.at(hasMore ? -2 : -1)?.cursor.toString();

            const paginationResult = {
                records: results.slice(0, limit),
                hasMore,
                ...(newCursor ? { cursor: newCursor } : {}),
            };

            await setCachedIndexPageForDid(
                did,
                query,
                { limit, cursor, sort },
                paginationResult,
                includeAssociatedDids
            );

            if (encrypt) return encryptObject(paginationResult, ctx.domain, [did]);

            return paginationResult;
        }),

    count: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/index/count',
                tags: ['Index'],
                summary: 'Count records in index for query',
                description:
                    'This endpoint allows the user to see how many records they have in their index for a query',
            },
        })
        .input(
            z
                .object({
                    query: z.record(z.string(), z.any()).or(JWEValidator).optional(),
                    encrypt: z.boolean().default(true),
                    includeAssociatedDids: z.boolean().default(true),
                })
                .default({ encrypt: true, includeAssociatedDids: true })
        )
        .output(z.number().int().positive().or(JWEValidator))
        .query(async ({ ctx, input }) => {
            const { query: _query, encrypt, includeAssociatedDids } = input;
            const {
                user: { did },
            } = ctx;

            let query: Record<string, any> = _query || {};

            if (isEncrypted(query)) query = await decryptObject(query as JWE);

            const count = await withInternalError(INDEX_READ_ERROR, () =>
                countCredentialRecordsForDid(did, query, includeAssociatedDids)
            );

            if (encrypt) return encryptObject(count, ctx.domain, [did]);

            return count;
        }),

    add: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/index/add',
                tags: ['Index'],
                summary: 'Add to index',
                description: "This endpoint adds a CredentialRecord to the user's index",
            },
        })
        .input(
            z.object({
                record: EncryptedCredentialRecordValidator.omit({ id: true }).or(JWEValidator),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { record: _record } = input;
            const {
                user: { did },
            } = ctx;

            let record: EncryptedCredentialRecord = _record as any;

            if (isEncrypted(record)) record = await decryptObject(record as any);

            const success = Boolean(await createCredentialRecord(did, record));

            const flushTimeout = 23000; // 5 seconds timeout
            try {
                const timeoutPromise = setTimeout(flushTimeout, 'Timeout');
                const flushPromise = flushIndexCacheForDid(did);

                const flushResult = await Promise.race([flushPromise, timeoutPromise]);

                if (flushResult === 'Timeout') {
                    console.error(`flushIndexCacheForDid timed out after ${flushTimeout}ms`, did);
                }
            } catch (error) {
                console.error('Error flushing index cache:', error);
            }

            if (!success) {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Could not create record',
                });
            }

            return true;
        }),
    addMany: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'POST',
                path: '/index/addMany',
                tags: ['Index'],
                summary: 'Add many to index',
                description: "This endpoint adds multiple CredentialRecords to the user's index",
            },
        })
        .input(
            z.object({
                records: EncryptedCredentialRecordValidator.omit({ id: true })
                    .array()
                    .or(JWEValidator),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { records: _records } = input;
            const {
                user: { did },
            } = ctx;

            const records = isEncrypted(_records)
                ? await decryptObject<EncryptedCredentialRecord[]>(_records as JWE)
                : _records;

            await createCredentialRecords(did, records);

            await flushIndexCacheForDid(did);

            return true;
        }),
    update: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'PATCH',
                path: '/index/{id}',
                tags: ['Index'],
                summary: 'Update a CredentialRecord',
                description: 'This endpoint updates a CredentialRecord',
            },
        })
        .input(
            z.object({
                id: z.string(),
                updates: zx.deepPartial(EncryptedCredentialRecordValidator).or(JWEValidator),
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { id, updates: _updates } = input;
            const {
                user: { did },
            } = ctx;

            let updates: EncryptedCredentialRecord = _updates as any;

            if (isEncrypted(_updates)) {
                updates = await decryptObject(_updates as JWE);
            }

            const session = client.startSession();

            const dids = await session.withTransaction(async () => getAllDidsForDid(did, session));

            const success = Boolean(await updateCredentialRecord(dids, id, updates));
            await flushIndexCacheForDid(did);

            if (!success) {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Could not update record',
                });
            }

            return true;
        }),
    // Separate route so an older service cannot silently ignore the write precondition.
    replaceIfCurrent: didAndChallengeRoute
        .input(
            z.object({
                id: z.string(),
                expectedCiphertext: z.string().min(1).nullable(),
                record: JWEValidator,
            })
        )
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { did } = ctx.user;
            const record = EncryptedCredentialRecordValidator.parse({
                ...(await decryptObject<EncryptedCredentialRecord>(input.record)),
                id: input.id,
            });
            if (
                Object.keys(record).some(
                    key =>
                        ['did', '_id', 'cursor', 'created', 'modified'].includes(key) ||
                        key.startsWith('$') ||
                        key.includes('.')
                )
            ) {
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid index metadata key' });
            }
            const dids = await getAllDidsForDid(did);
            if (input.expectedCiphertext === null) {
                // Linked identities read one index. Use the same owner for concurrent inserts
                // and respect records originally created under an associated identity.
                if (dids.length > 1 && (await countCredentialRecordsForDid(did, { id: input.id })))
                    return false;
                try {
                    if (!(await createCredentialRecord(dids[0] ?? did, record)))
                        throw new Error('Could not create index record');
                } catch (error) {
                    if (error instanceof TRPCError && error.code === 'CONFLICT') return false;
                    throw error;
                }
            } else {
                if (
                    !(await replaceCredentialRecordIfCurrent(
                        dids,
                        record,
                        input.expectedCiphertext
                    ))
                )
                    return false;
            }
            await flushIndexCacheForDid(did);
            return true;
        }),
    remove: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'DELETE',
                path: '/index/{id}',
                tags: ['Index'],
                summary: 'Deletes a CredentialRecord',
                description: 'This endpoint deletes a CredentialRecord',
            },
        })
        .input(z.object({ id: z.string() }))
        .output(z.boolean())
        .mutation(async ({ ctx, input }) => {
            const { id } = input;
            const {
                user: { did },
            } = ctx;

            const success = Boolean(await deleteCredentialRecordById(did, id));
            await flushIndexCacheForDid(did);

            if (!success) {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Could not delete record',
                });
            }

            return true;
        }),
    removeAll: didAndChallengeRoute
        .meta({
            openapi: {
                protect: true,
                method: 'DELETE',
                path: '/index',
                tags: ['Index'],
                summary: 'Deletes all CredentialRecords',
                description: 'This endpoint deletes all CredentialRecords',
            },
        })
        .input(z.void())
        .output(z.boolean())
        .mutation(async ({ ctx }) => {
            const {
                user: { did },
            } = ctx;

            // An already-empty index is a successful idempotent deletion.
            const success = (await deleteCredentialRecordsForDid(did)) !== false;
            await flushIndexCacheForDid(did);

            if (!success) {
                throw new TRPCError({
                    code: 'INTERNAL_SERVER_ERROR',
                    message: 'Could not delete record',
                });
            }

            return true;
        }),
});
export type IndexRouter = typeof indexRouter;
