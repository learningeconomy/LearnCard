import { describe, expect, it } from 'vitest';
import { resolveWageAttribution, getWageSourceUrl } from './wage-presentation.metadata';
import { SYNTHETIC_WAGE_METADATA as metadata } from './__fixtures__/synthetic-wage-occupation';
import { buildWagePresentation } from './wage-presentation.helpers';
import { formatWageAmount } from './wage-presentation.formatting';

const row = { RateType: 'Annual', Median: '12.34', AreaName: 'Synthetic selected area' };
describe('wage attribution with entirely synthetic metadata', () => {
    it('resolves the selected row, reference year, source, and explicitly documented currency', () => {
        expect(resolveWageAttribution(metadata, row, '2001')).toEqual({
            sourceName: metadata.source.DataSourceName,
            sourceLabel: 'BLS OEWS',
            sourceUrl: 'https://www.bls.gov/oes/',
            referenceYear: '2001',
            area: row.AreaName,
            currencyCode: 'USD',
            sourceVintage: 'May 2001',
            sourceUpdated: 'June 2002',
        });
    });
    it('preserves an Employment Projections attribution and formats its documented USD wages', () => {
        const sourceName =
            'U.S. Department of Labor, Bureau of Labor Statistics, Employment Projections program';
        const result = resolveWageAttribution(
            { ...metadata, source: { ...metadata.source, DataSourceName: sourceName } },
            row,
            '2001'
        );
        expect(result).toEqual({
            sourceName,
            sourceLabel: sourceName,
            sourceUrl: metadata.source.DataSourceUrl,
            referenceYear: '2001',
            area: row.AreaName,
            currencyCode: 'USD',
            sourceVintage: 'May 2001',
            sourceUpdated: 'June 2002',
        });
        expect(formatWageAmount(34567, 'Annual', 'en-US', 'display', result.currencyCode)).toBe(
            '$34,567'
        );
        expect(formatWageAmount(17.25, 'Hourly', 'en-US', 'display', result.currencyCode)).toBe(
            '$17.25'
        );
    });
    it.each(
        [
            undefined,
            null,
            [],
            'invalid',
            { ...metadata, provider: 'Unknown' },
            ...['missing', 'malformed', 'ambiguous', 'conflicting'].map(sourceStatus => ({
                ...metadata,
                sourceStatus,
            })),
        ].map(raw => [raw])
    )('retains row context without trusting unavailable metadata %j', raw => {
        expect(resolveWageAttribution(raw, row, '2001')).toEqual({
            referenceYear: '2001',
            area: row.AreaName,
        });
    });
    it('does not identify an unknown source currency from its name or dollar symbol', () => {
        const result = resolveWageAttribution(
            {
                ...metadata,
                currency: undefined,
                source: {
                    ...metadata.source,
                    DataSourceName: 'Synthetic $ wage survey',
                    DataSourceUrl: 'https://wages.example.test/',
                },
            },
            row,
            '2001'
        );
        expect(result.sourceName).toBe('Synthetic $ wage survey');
        expect(result.currencyCode).toBeUndefined();
    });
    it.each([
        undefined,
        {},
        { code: 'USD' },
        { code: 'EUR', origin: 'documentation', evidenceUrl: metadata.currency.evidenceUrl },
        { ...metadata.currency, origin: 'guessed' },
        { ...metadata.currency, evidenceUrl: 'javascript:alert(1)' },
    ])(
        'does not establish currency from an incomplete or unsupported currency contract %j',
        currency => {
            expect(
                resolveWageAttribution({ ...metadata, currency }, row, '2001').currencyCode
            ).toBeUndefined();
        }
    );
    it('keeps individual missing fields unavailable without substituting the update date', () => {
        const result = resolveWageAttribution(
            {
                ...metadata,
                publisher: undefined,
                source: { ...metadata.source, DataSourceName: undefined, DataSourceUrl: undefined },
            },
            {},
            undefined
        );
        expect(result.sourceName).toBeUndefined();
        expect(result.sourceUrl).toBeUndefined();
        expect(result.referenceYear).toBeUndefined();
        expect(result.area).toBeUndefined();
        expect(result.sourceVintage).toBe('May 2001');
        expect(result.sourceUpdated).toBe('June 2002');
    });
    it.each([undefined, '', '   '])(
        'retains the methodology link and verified currency without using the publisher for dataset name %j',
        DataSourceName => {
            const result = resolveWageAttribution(
                { ...metadata, source: { ...metadata.source, DataSourceName } },
                row,
                '2001'
            );
            expect(result.sourceName).toBeUndefined();
            expect(result.sourceLabel).toBeUndefined();
            expect(result.sourceUrl).toBe(metadata.source.DataSourceUrl);
            expect(result.currencyCode).toBe('USD');
            expect(result.referenceYear).toBe('2001');
            expect(result.area).toBe(row.AreaName);
        }
    );
    it('does not substitute the publisher when both dataset name and URL are absent', () => {
        const result = resolveWageAttribution({ ...metadata, source: {} }, row, '2001');
        expect(result.sourceName).toBeUndefined();
        expect(result.sourceLabel).toBeUndefined();
        expect(result.sourceUrl).toBeUndefined();
        expect(result.currencyCode).toBe('USD');
    });
    it('does not infer currency from an unnamed dataset methodology URL or API publisher', () => {
        const result = resolveWageAttribution(
            {
                ...metadata,
                currency: undefined,
                source: { ...metadata.source, DataSourceName: undefined },
            },
            row,
            '2001'
        );
        expect(result.sourceName).toBeUndefined();
        expect(result.sourceUrl).toBe(metadata.source.DataSourceUrl);
        expect(result.currencyCode).toBeUndefined();
    });
    it('withholds contradictory source periods but preserves the row year', () => {
        expect(resolveWageAttribution(metadata, row, '2003')).toEqual({
            referenceYear: '2003',
            area: row.AreaName,
        });
    });
    it.each(['synthetic-year', '', null, '2001-2002'])(
        'does not fabricate a year from %j',
        year => {
            expect(resolveWageAttribution(metadata, row, year).referenceYear).toBeUndefined();
        }
    );
    it.each([
        { ...metadata, source: [] },
        { ...metadata, source: { ...metadata.source, DataSourceName: 2002 } },
        { ...metadata, source: { ...metadata.source, DataLastUpdate: 2002 } },
        { ...metadata, source: { ...metadata.source, DataSourceUrl: 'javascript:alert(1)' } },
    ])('withholds malformed source %j', raw => {
        expect(resolveWageAttribution(raw, row, '2001').sourceName).toBeUndefined();
        expect(resolveWageAttribution(raw, row, '2001').currencyCode).toBeUndefined();
    });
    it('metadata availability does not change numeric validation or wage eligibility', () => {
        const model = buildWagePresentation({
            origin: 'supplied',
            source: row,
            referenceYear: '2001',
            metadata: { ...metadata, sourceStatus: 'ambiguous' },
        });
        expect(model.status).toBe('available');
        expect(model.parsedValues.median).toEqual({
            status: 'available',
            value: 12.34,
            raw: '12.34',
        });
        expect(model.attribution.currencyCode).toBeUndefined();
    });
    it.each([
        'javascript:alert(1)',
        'data:text/html,test',
        '//example.test',
        '/relative',
        'http://example.test',
        'https://user:pass@example.test',
        null,
        {},
        'not-a-url',
    ])('rejects unsafe link %j', value => {
        expect(getWageSourceUrl(value)).toBeUndefined();
    });
    it('accepts an absolute credential-free HTTPS source URL', () => {
        expect(getWageSourceUrl('https://source.example.test/methods')).toBe(
            'https://source.example.test/methods'
        );
    });
});
