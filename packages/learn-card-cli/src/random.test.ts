import crypto from 'crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { generateRandomSeed } from './random';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('generateRandomSeed', () => {
    it('mints a 32-byte hex seed', () => {
        expect(generateRandomSeed()).toMatch(/^[0-9a-f]{64}$/);
    });

    it('refuses to mint an all-zero seed for a new identity', () => {
        vi.spyOn(crypto, 'randomBytes').mockImplementation((() => Buffer.alloc(32)) as never);

        expect(() => generateRandomSeed()).toThrow('New seeds must not be all zeroes!');
    });
});
