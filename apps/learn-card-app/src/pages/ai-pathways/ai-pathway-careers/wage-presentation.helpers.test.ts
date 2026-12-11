import { describe, expect, expectTypeOf, it } from 'vitest';

import { buildWagePresentation, parseWageValue } from './wage-presentation.helpers';
import type { WageConversion, WagePresentation, WageSourceRow } from './wage-presentation.types';

// Synthetic fixtures only. These are not captured or verified CareerOneStop responses.
const SYNTHETIC_ANNUAL = {
    RateType: 'Annual',
    Pct10: '82,460',
    Pct25: '100000',
    Median: '135980',
    Pct75: '175000',
    Pct90: '214670',
    Mean: '160000', // Deliberately different: never substitute mean for median.
    Area: 'synthetic-national',
    AreaName: 'Synthetic area',
    StFips: 'synthetic-code',
} as const;

type EligibleWagePresentation = Extract<WagePresentation, { status: 'available' }>;

const requireEligible = (result: WagePresentation): EligibleWagePresentation => {
    expect(result.status).toBe('available');
    if (result.status !== 'available') throw new Error('Expected supported wage unit');
    return result;
};

const present = (overrides: WageSourceRow = {}): EligibleWagePresentation =>
    requireEligible(
        buildWagePresentation({
            origin: 'supplied',
            source: { ...SYNTHETIC_ANNUAL, ...overrides },
            referenceYear: 'synthetic-reference-year',
        })
    );

describe('parseWageValue', () => {
    it.each([
        ['135980', 135980],
        ['135,980', 135980],
        [' 65.38 ', 65.38],
        ['1,234.50', 1234.5],
        ['000135980.0000', 135980],
        ['0.0000001', 0.0000001],
        ['0.1', 0.1],
        ['0.0000', 0],
        ['9007199254740991', Number.MAX_SAFE_INTEGER],
        [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
        [0.1, 0.1],
        [Number.MIN_VALUE, Number.MIN_VALUE],
        [135980, 135980],
        ['0', 0],
        [0, 0],
    ])('parses a complete numeric value %j and retains its raw input', (raw, value) => {
        expect(parseWageValue(raw)).toEqual({ status: 'available', value, raw });
    });

    it.each([undefined, null, '', '   ', '\t\n'])('keeps %j missing rather than zero', raw => {
        expect(parseWageValue(raw)).toEqual({ status: 'unavailable', reason: 'missing', raw });
    });

    it.each([
        '82,46',
        '1,,000',
        '1,000,',
        '12 000',
        '1.2.3',
        '123abc',
        '1e5',
        '0x10',
        '+123',
        '$135980',
        'N/A',
        '**',
        '#',
        '239,200+',
        '>=239200',
        'Infinity',
        '9007199254740992',
        NaN,
        Infinity,
        -Infinity,
        Number.MAX_SAFE_INTEGER + 1,
        true,
        false,
        [],
        {},
    ])('rejects %j without assigning an unverified provider meaning', raw => {
        const parsed = parseWageValue(raw);
        expect(parsed).toEqual({ status: 'unavailable', reason: 'malformed', raw });
        expect(parsed).not.toHaveProperty('value');
    });

    it.each([-1, '-1', '-1,234.50', -0, '-0'])('rejects negative value %j', raw => {
        expect(parseWageValue(raw)).toEqual({ status: 'unavailable', reason: 'negative', raw });
    });

    it.each([
        ['positive underflow', `0.${'0'.repeat(400)}1`],
        ['rounding into the safe boundary', '9007199254740991.1'],
        ['lost fractional precision near the safe boundary', '9007199254740990.5'],
        ['lost significant fractional digits', '0.10000000000000001'],
        ['lost significant digits after an integer', '1.00000000000000001'],
    ])('rejects %s without returning a rounded or zero wage', (_case, raw) => {
        expect(parseWageValue(raw)).toEqual({ status: 'unavailable', reason: 'malformed', raw });
    });
});

describe('buildWagePresentation with synthetic data', () => {
    it('maps the five supplied percentiles in percentile order, independently of mean', () => {
        const result = present();
        expect(result.values.median).toEqual({
            status: 'available',
            value: 135980,
            raw: '135980',
        });
        expect(result.range).toEqual({ status: 'available', lower: 82460, upper: 214670 });
        expect(result.chart).toEqual({
            status: 'available',
            domain: [82460, 214670],
            markers: [
                { percentile: 10, value: 82460 },
                { percentile: 25, value: 100000 },
                { percentile: 50, value: 135980 },
                { percentile: 75, value: 175000 },
                { percentile: 90, value: 214670 },
            ],
        });
    });

    it('preserves source values, supplied unit, area and reference year without mutation', () => {
        const source = Object.freeze({ ...SYNTHETIC_ANNUAL });
        const result = requireEligible(
            buildWagePresentation({
                origin: 'supplied',
                source,
                referenceYear: ' 2001 ',
            })
        );
        expect(result.source).toEqual(source);
        expect(result.source).not.toBe(source);
        expect(result.referenceYear).toBe(' 2001 ');
        expect(result.suppliedRateType).toBe('Annual');
        expect(result.rateType).toBe('Annual');
        expect(result.origin).toBe('supplied');
        expect(result.conversion).toBeUndefined();
    });

    it('does not infer absent metadata, including geography or reference year', () => {
        const result = buildWagePresentation({ origin: 'supplied', source: { Median: '10' } });
        expect(result.referenceYear).toBeUndefined();
        expect(result.source.AreaName).toBeUndefined();
        expect(result.status).toBe('unavailable');
        expect(result.parsedValues.median).toEqual({ status: 'available', value: 10, raw: '10' });
        if (result.status === 'unavailable') expect(result.reason).toBe('unsupported-unit');
        expect(result).not.toHaveProperty('rateType');
        expect(result).not.toHaveProperty('values');
        expect(result).not.toHaveProperty('range');
        expect(result).not.toHaveProperty('chart');
        expect(result).not.toHaveProperty('currencyCode');
    });

    it('supports a supplied hourly row without rounding or converting it', () => {
        const result = present({
            RateType: 'Hourly',
            Pct10: '10.01',
            Pct25: '12.34',
            Median: '20.123',
            Pct75: '30.50',
            Pct90: '40.99',
        });
        expect(result.rateType).toBe('Hourly');
        expect(result.values.median).toEqual({
            status: 'available',
            value: 20.123,
            raw: '20.123',
        });
        expect(result.conversion).toBeUndefined();
    });

    it('retains a median when no percentile range or chart is available', () => {
        const result = requireEligible(
            buildWagePresentation({
                origin: 'supplied',
                source: { RateType: 'Annual', Median: '135980' },
            })
        );
        expect(result.values.median.status).toBe('available');
        expect(result.range).toEqual({ status: 'unavailable', reason: 'missing-endpoints' });
        expect(result.chart).toEqual({ status: 'unavailable', reason: 'insufficient-values' });
    });

    it('retains an endpoint range and four markers when median is missing', () => {
        const result = present({ Median: undefined });
        expect(result.values.median.status).toBe('unavailable');
        expect(result.range.status).toBe('available');
        expect(result.chart.status).toBe('available');
        if (result.chart.status === 'available') {
            expect(result.chart.markers.map(marker => marker.percentile)).toEqual([10, 25, 75, 90]);
        }
    });

    it.each([null, 'N/A', '239200+', '-1', 'not-a-wage'])(
        'keeps invalid median %j unavailable without discarding usable endpoints',
        raw => {
            const result = present({ Median: raw });
            expect(result.values.median).toEqual(parseWageValue(raw));
            expect(result.values.median).not.toHaveProperty('value');
            expect(result.range).toEqual({ status: 'available', lower: 82460, upper: 214670 });
            expect(result.chart.status).toBe('available');
            if (result.chart.status === 'available') {
                expect(result.chart.markers.some(marker => marker.percentile === 50)).toBe(false);
            }
        }
    );

    it.each(['Pct10', 'Pct90'] as const)('does not invent a missing %s endpoint', field => {
        const result = present({ [field]: '' });
        expect(result.values.median.status).toBe('available');
        expect(result.range.status).toBe('unavailable');
        expect(result.chart.status).toBe('available');
        if (result.chart.status === 'available') {
            expect(result.chart.markers).toHaveLength(4);
        }
    });

    it.each([
        { Pct10: '150000' },
        { Pct25: '140000' },
        { Median: '220000' },
        { Pct75: '220000' },
        { Pct90: '170000' },
    ])('suppresses inconsistent ranges/charts without changing the median: %j', overrides => {
        const result = present(overrides);
        expect(result.range).toEqual({
            status: 'unavailable',
            reason: 'inconsistent-percentiles',
        });
        expect(result.chart).toEqual({
            status: 'unavailable',
            reason: 'inconsistent-percentiles',
        });
        expect(result.values.median).toEqual(parseWageValue(overrides.Median ?? '135980'));
    });

    it('omits malformed and negative intermediate markers without inventing replacements', () => {
        const result = present({ Pct25: 'N/A', Pct75: '-10' });
        expect(result.range.status).toBe('available');
        expect(result.chart.status).toBe('available');
        if (result.chart.status === 'available') {
            expect(result.chart.markers.map(marker => marker.percentile)).toEqual([10, 50, 90]);
        }
    });

    it('allows ties without inventing a nonzero chart domain when all values coincide', () => {
        const result = present({
            Pct10: '10',
            Pct25: '10',
            Median: '10',
            Pct75: '10',
            Pct90: '10',
        });
        expect(result.range).toEqual({ status: 'available', lower: 10, upper: 10 });
        expect(result.values.median.status).toBe('available');
        expect(result.chart).toEqual({ status: 'unavailable', reason: 'zero-span' });
    });

    it('keeps adjacent equal percentile markers in a nonzero domain', () => {
        const result = present({ Pct25: '135980', Pct75: '135980' });
        expect(result.range).toEqual({ status: 'available', lower: 82460, upper: 214670 });
        expect(result.chart).toEqual({
            status: 'available',
            domain: [82460, 214670],
            markers: [
                { percentile: 10, value: 82460 },
                { percentile: 25, value: 135980 },
                { percentile: 50, value: 135980 },
                { percentile: 75, value: 135980 },
                { percentile: 90, value: 214670 },
            ],
        });
    });

    it('uses only internal markers when both endpoints are missing, without claiming a range', () => {
        const result = present({ Pct10: undefined, Pct90: null });
        expect(result.values.median.status).toBe('available');
        expect(result.range).toEqual({ status: 'unavailable', reason: 'missing-endpoints' });
        expect(result.chart).toEqual({
            status: 'available',
            domain: [100000, 175000],
            markers: [
                { percentile: 25, value: 100000 },
                { percentile: 50, value: 135980 },
                { percentile: 75, value: 175000 },
            ],
        });
    });

    it.each(['Weekly', 'annual', '', '   ', null, undefined, 12, true, {}])(
        'preserves numeric data for unit %j while withholding all wage presentation fields',
        RateType => {
            const source = { ...SYNTHETIC_ANNUAL, RateType };
            const result = buildWagePresentation({
                origin: 'supplied',
                source,
                referenceYear: 'synthetic-reference-year',
            });
            expect(result.status).toBe('unavailable');
            if (result.status === 'unavailable') expect(result.reason).toBe('unsupported-unit');
            expect(result.suppliedRateType).toBe(RateType);
            expect(result.source).toEqual(source);
            expect(result.referenceYear).toBe('synthetic-reference-year');
            expect(result.parsedValues).toEqual(result.suppliedValues);
            expect(result.parsedValues.median).toEqual({
                status: 'available',
                value: 135980,
                raw: '135980',
            });
            expect(result.parsedValues.pct10).toEqual({
                status: 'available',
                value: 82460,
                raw: '82,460',
            });
            expect(result.parsedValues.pct90).toEqual({
                status: 'available',
                value: 214670,
                raw: '214670',
            });
            expect(result).not.toHaveProperty('rateType');
            expect(result).not.toHaveProperty('values');
            expect(result).not.toHaveProperty('range');
            expect(result).not.toHaveProperty('chart');
            expect(result.origin).toBe('supplied');
            expect(result.conversion).toBeUndefined();
        }
    );

    it('exposes supported units and display fields only after the eligibility gate', () => {
        type Unavailable = Extract<WagePresentation, { status: 'unavailable' }>;
        expectTypeOf<EligibleWagePresentation['rateType']>().toEqualTypeOf<'Annual' | 'Hourly'>();
        expectTypeOf<'rateType'>().not.toMatchTypeOf<keyof Unavailable>();
        expectTypeOf<'values'>().not.toMatchTypeOf<keyof Unavailable>();
        expectTypeOf<'range'>().not.toMatchTypeOf<keyof Unavailable>();
        expectTypeOf<'chart'>().not.toMatchTypeOf<keyof Unavailable>();
    });

    it('requires conversion metadata only for the converted output variant', () => {
        type Supplied = Extract<WagePresentation, { origin: 'supplied' }>;
        type Converted = Extract<WagePresentation, { origin: 'converted' }>;
        expectTypeOf<Supplied['conversion']>().toEqualTypeOf<undefined>();
        expectTypeOf<Converted['conversion']>().toEqualTypeOf<WageConversion>();
        expectTypeOf<Omit<Converted, 'conversion'>>().not.toMatchTypeOf<WagePresentation>();
        expectTypeOf<
            Omit<Supplied, 'conversion'> & { conversion: WageConversion }
        >().not.toMatchTypeOf<WagePresentation>();
    });

    it('records explicit preconverted values and their assumption without performing conversion', () => {
        const result = requireEligible(
            buildWagePresentation({
                origin: 'converted',
                source: SYNTHETIC_ANNUAL,
                referenceYear: 'synthetic-reference-year',
                convertedValues: { Median: '65.38' },
                conversion: { from: 'Annual', to: 'Hourly', hoursPerYear: 2080 },
            })
        );
        expect(result.origin).toBe('converted');
        expect(result.rateType).toBe('Hourly');
        expect(result.suppliedRateType).toBe('Annual');
        expect(result.suppliedValues.median).toEqual(parseWageValue('135980'));
        expect(result.values.median).toEqual(parseWageValue('65.38'));
        expect(result.values.pct10.status).toBe('unavailable');
        expect(result.source).toEqual(SYNTHETIC_ANNUAL);
        expect(result.referenceYear).toBe('synthetic-reference-year');
        expect(result.conversion).toEqual({ from: 'Annual', to: 'Hourly', hoursPerYear: 2080 });
        expect(result.range.status).toBe('unavailable');
    });
});
