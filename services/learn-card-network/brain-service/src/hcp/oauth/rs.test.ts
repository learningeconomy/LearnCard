import { describe, expect, it } from 'vitest';

import { extractBearer } from './rs';

describe('extractBearer', () => {
    it('accepts a valid token with a Bearer scheme of any case', () => {
        expect(extractBearer('Bearer tok-abc')).toBe('tok-abc');
        expect(extractBearer('bearer tok-abc')).toBe('tok-abc');
        expect(extractBearer('BEARER tok-abc')).toBe('tok-abc');
    });

    it('trims the header and extra whitespace around the token', () => {
        expect(extractBearer('  Bearer   tok-abc  ')).toBe('tok-abc');
        expect(extractBearer('Bearer\ttok-abc')).toBe('tok-abc');
    });

    it('rejects missing, empty, or non-Bearer headers', () => {
        expect(extractBearer(undefined)).toBeNull();
        expect(extractBearer('')).toBeNull();
        expect(extractBearer('   ')).toBeNull();
        expect(extractBearer('Basic tok-abc')).toBeNull();
        expect(extractBearer('Bearertok-abc')).toBeNull();
        expect(extractBearer('Bearer')).toBeNull();
        expect(extractBearer('Bearer2 tok-abc')).toBeNull();
    });

    it('rejects empty or whitespace-only tokens, including a long run of spaces', () => {
        expect(extractBearer('Bearer ')).toBeNull();
        expect(extractBearer('Bearer   ')).toBeNull();
        expect(extractBearer(`Bearer ${' '.repeat(10_000)}`)).toBeNull();
    });

    it('rejects tokens that contain internal whitespace', () => {
        expect(extractBearer('Bearer tok en')).toBeNull();
        expect(extractBearer('Bearer tok\ten')).toBeNull();
    });
});
