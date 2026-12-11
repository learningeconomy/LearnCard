import { describe, expect, it } from 'vitest';
import { getSuppliedWagePresentation } from './wage-presentation.selection';
import { SYNTHETIC_WAGE_OCCUPATION } from './__fixtures__/synthetic-wage-occupation';

const rows = SYNTHETIC_WAGE_OCCUPATION.Wages.NationalWagesList;

describe('supplied wage selection with synthetic rows', () => {
    it.each([
        ['per_year', 'Annual', 85000],
        ['per_hour', 'Hourly', 31.75],
    ] as const)(
        'selects %s directly without converting another row',
        (salaryType, rateType, median) => {
            const result = getSuppliedWagePresentation(rows, salaryType, 'synthetic-year');
            expect(result.origin).toBe('supplied');
            expect(result.conversion).toBeUndefined();
            expect(result.referenceYear).toBe('synthetic-year');
            expect(result.source).toEqual(rows.find(row => row.RateType === rateType));
            expect(result.status).toBe('available');
            if (result.status === 'available') {
                expect(result.rateType).toBe(rateType);
                expect(result.values.median).toMatchObject({ status: 'available', value: median });
            }
        }
    );
    it.each([
        ['per_hour', [rows[0]]],
        ['per_year', [rows[1]]],
        ['per_hour', undefined],
        ['per_year', []],
        ['per_year', [{ RateType: 'Weekly', Median: '10' }]],
    ] as const)('does not manufacture missing %s wages', (salaryType, input) => {
        expect(getSuppliedWagePresentation(input, salaryType)).toMatchObject({
            status: 'unavailable',
            origin: 'supplied',
        });
    });
    it('keeps the annual default and first matching row without mutation', () => {
        const source = Object.freeze([rows[0], { ...rows[0], Median: '99999' }, rows[1]]);
        expect(getSuppliedWagePresentation(source).source.Median).toBe('85000');
        expect(source[0]).toEqual(rows[0]);
    });
    it.each(['', 'N/A', '31.75+', '-1'])(
        'never fills invalid hourly median %j from annual data',
        Median => {
            const result = getSuppliedWagePresentation(
                [rows[0], { ...rows[1], Median }],
                'per_hour'
            );
            expect(result.status).toBe('available');
            if (result.status === 'available') {
                expect(result.values.median.status).toBe('unavailable');
                expect(result.range.status).toBe('available');
                expect(result.chart.status).toBe('available');
            }
        }
    );
    it('preserves explicit zero and partial percentile data', () => {
        const result = getSuppliedWagePresentation(
            [{ RateType: 'Hourly', Median: '0' }],
            'per_hour'
        );
        if (result.status !== 'available') throw new Error('Expected supplied hourly row');
        expect(result.values.median).toEqual({ status: 'available', value: 0, raw: '0' });
        expect(result.range.status).toBe('unavailable');
    });
});
