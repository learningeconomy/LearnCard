import { describe, expect, it } from 'vitest';

import {
    DEFAULT_GRANT_DURATION,
    GRANT_DURATIONS,
    grantDurationsUpTo,
    earliestEnd,
    grantExpiresAt,
    initialGrantDuration,
    isGrantDuration,
} from './grantDuration';

const NOW = new Date('2026-12-14T17:00:00.000Z');

describe('grantDuration (LC-2462)', () => {
    it('offers 1 hour, 4 hours, 24 hours and ongoing, shortest first', () => {
        expect(GRANT_DURATIONS).toEqual(['1h', '4h', '24h', 'ongoing']);
    });

    it('offers every duration up to the contract own', () => {
        expect(grantDurationsUpTo('ongoing')).toEqual(['1h', '4h', '24h', 'ongoing']);
        expect(grantDurationsUpTo('24h')).toEqual(['1h', '4h', '24h']);
        expect(grantDurationsUpTo('4h')).toEqual(['1h', '4h']);
        expect(grantDurationsUpTo('1h')).toEqual(['1h']);
    });

    it('starts an OAuth sign-in on 1 hour and any other contract on its own duration', () => {
        expect(DEFAULT_GRANT_DURATION).toBe('1h');
        expect(initialGrantDuration('ongoing', { oauthClient: true })).toBe('1h');
        expect(initialGrantDuration('ongoing', { oauthClient: false })).toBe('ongoing');
        expect(initialGrantDuration('4h', { oauthClient: false })).toBe('4h');
    });

    it('ends a timed pick that long from now, and an ongoing one never', () => {
        expect(grantExpiresAt('1h', NOW)).toBe('2026-12-14T18:00:00.000Z');
        expect(grantExpiresAt('4h', NOW)).toBe('2026-12-14T21:00:00.000Z');
        expect(grantExpiresAt('24h', NOW)).toBe('2026-12-15T17:00:00.000Z');
        expect(grantExpiresAt('ongoing', NOW)).toBeNull();
    });

    it('recognizes only the four durations', () => {
        for (const value of GRANT_DURATIONS) expect(isGrantDuration(value)).toBe(true);
        for (const value of ['48h', '', null, 4]) expect(isGrantDuration(value)).toBe(false);
    });

    it('ends at the earliest limit, treating null and undefined as no limit', () => {
        const grant = '2026-12-15T05:00:00.000Z';
        const consent = '2026-12-14T20:00:00.000Z';
        const contract = '2026-12-16T00:00:00.000Z';
        expect(earliestEnd(grant, consent, contract)).toBe(consent);
        expect(earliestEnd(grant, null, contract)).toBe(grant);
        expect(earliestEnd(null, undefined, contract)).toBe(contract);
        expect(earliestEnd(null, null, null)).toBeNull();
        expect(earliestEnd()).toBeNull();
    });
});
