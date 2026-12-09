import { describe, expect, it } from 'vitest';
import { calculateObjectSize } from 'bson';
import { BSON, ObjectId } from 'mongodb';

import { testDocumentA, testDocumentB } from './helpers/documents';

// customStorage.ts enforces a per-DID quota with `calculateObjectSize` from the `bson` package
// we depend on directly. The bytes that actually land in Mongo are produced by the BSON copy
// the driver bundles. If those two ever diverge, the quota check drifts from reality, so assert
// they agree on the documents this service really stores.
const sizeSerializedByDriver = (value: unknown): number =>
    BSON.serialize(Array.isArray(value) ? { ...value } : (value as BSON.Document)).byteLength;

describe('custom storage size accounting', () => {
    const documents: Record<string, unknown> = {
        'encrypted record A': testDocumentA,
        'encrypted record B': testDocumentB,
        'unicode and nesting': {
            id: 'ünïcödé-日本語-🎉',
            nested: { deep: { deeper: ['a', 'b', { c: null }] } },
            empty: {},
            emptyArray: [],
        },
        'numbers, dates, booleans, null': {
            int32: 1,
            int64: 2 ** 40,
            float: 1.5,
            negative: -42,
            yes: true,
            no: false,
            nothing: null,
            when: new Date('2026-01-01T00:00:00.000Z'),
            oid: new ObjectId('64b7f0c2a1b2c3d4e5f60718'),
        },
    };

    it.each(Object.entries(documents))('matches the driver for %s', (_name, document) => {
        expect(calculateObjectSize(document as BSON.Document)).toBe(
            sizeSerializedByDriver(document)
        );
    });

    it('matches the driver for the array shapes the batch routes measure', () => {
        const batch = [testDocumentA, testDocumentB, { id: 'c', fields: ['x'] }];

        expect(calculateObjectSize(batch as any)).toBe(sizeSerializedByDriver(batch));
    });
});
