import { describe, expect, it } from 'vitest';
import {
    getRetryDelayMs,
    MAX_RETRY_AFTER_MS,
    MAX_RETRY_DELAY_MS,
    MIN_RETRY_AFTER_MS,
    parseRetryAfter,
} from './transcriptIssuerCall.helpers';

describe('transcript issuer retry timing', () => {
    it('reads Retry-After as seconds or an HTTP date', () => {
        const now = new Date('2026-01-01T00:00:00.000Z');
        expect(parseRetryAfter('120', now)).toBe(120_000);
        expect(parseRetryAfter(['5'], now)).toBe(5_000);
        expect(parseRetryAfter('Thu, 01 Jan 2026 00:02:00 GMT', now)).toBe(120_000);
        expect(parseRetryAfter('Wed, 31 Dec 2025 00:00:00 GMT', now)).toBe(0);
        expect(parseRetryAfter('soon', now)).toBeUndefined();
        expect(parseRetryAfter(undefined, now)).toBeUndefined();
    });

    it('backs off exponentially from 30 seconds up to a cap', () => {
        expect([1, 2, 3, 4, 5, 6].map(attempt => getRetryDelayMs(attempt))).toEqual([
            30_000,
            60_000,
            120_000,
            240_000,
            MAX_RETRY_DELAY_MS,
            MAX_RETRY_DELAY_MS,
        ]);
    });

    it('honors Retry-After only within bounds', () => {
        expect(getRetryDelayMs(1, 1_000)).toBe(MIN_RETRY_AFTER_MS);
        expect(getRetryDelayMs(1, 90_000)).toBe(90_000);
        expect(getRetryDelayMs(1, 24 * 60 * 60_000)).toBe(MAX_RETRY_AFTER_MS);
    });
});
