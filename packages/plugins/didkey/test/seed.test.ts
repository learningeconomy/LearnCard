import { randomBytes } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { assertNewSeedIsStrong } from '../src';

describe('assertNewSeedIsStrong', () => {
    it.each(['0'.repeat(64), '0', '00', '0'.repeat(63)])(
        'rejects the all-zero seed %j for a new account',
        seed => {
            expect(() => assertNewSeedIsStrong(seed)).toThrow('New seeds must not be all zeroes!');
        }
    );

    it.each(['', 'not-hex', '1'.repeat(65)])('still rejects malformed seed %j', seed => {
        expect(() => assertNewSeedIsStrong(seed)).toThrow();
    });

    it('accepts a random 32-byte seed and a seed with leading zero bytes', () => {
        expect(() => assertNewSeedIsStrong(randomBytes(32).toString('hex'))).not.toThrow();
        expect(() => assertNewSeedIsStrong(`${'0'.repeat(63)}1`)).not.toThrow();
    });
});
