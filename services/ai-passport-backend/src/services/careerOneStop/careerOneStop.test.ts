import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { normalizeCareerOneStopWageMetadata } from './careerOneStop.metadata';
import type {
    CareerOneStopWageDataSource,
    CareerOneStopWageMetadata,
} from '../../helpers/careerOneStop.helpers';
import type {
    CareerOneStopWageMetadata as SharedWageMetadata,
    CareerOneStopSalariesResponse,
} from '../../../../../packages/learn-card-base/src/types/careerOneStop';

// Entirely synthetic responses, occupation values and dates. Public source identifiers
// exercise the documented OEWS mapping; no provider capture or real credentials are used.
const wageSource = {
    DataName: 'Wages by occupation',
    DataSourceName:
        'U.S. Department of Labor, Bureau of Labor Statistics, Occupational Employment and Wage Statistics program',
    DataSourceUrl: 'https://www.bls.gov/oes/',
    DataVintageOrVersion: 'May 2001',
    DataLastUpdate: 'June 2002',
    DataDescription: 'Synthetic wage methodology description.',
    DataSourceCitation: 'Synthetic citation for this test only.',
};
const comparisonSource = {
    ...wageSource,
    DataSourceName:
        'U.S. Department of Labor, Bureau of Labor Statistics, Occupational Employment and Wage Statistics (OEWS)',
};
const employmentProjectionsSource = {
    ...wageSource,
    DataSourceName:
        'U.S. Department of Labor, Bureau of Labor Statistics, Employment Projections program',
};
const unrelatedSource = {
    DataName: 'Synthetic education information',
    DataSourceName: 'Synthetic education publisher',
    DataSourceUrl: 'https://education.example.test/',
};
const envelope = (source: CareerOneStopWageDataSource = wageSource) => ({
    Publisher: 'Synthetic API publisher',
    Sponsor: 'Synthetic sponsor',
    DataSource: [unrelatedSource, source],
});

describe('wage-specific metadata normalization', () => {
    it('selects the wage entry rather than the first source and preserves its fields', () => {
        const raw = envelope();
        const result = normalizeCareerOneStopWageMetadata(raw, '2001');
        expect(result).toMatchObject({
            provider: 'CareerOneStop',
            publisher: 'Synthetic API publisher',
            sourceStatus: 'available',
            source: wageSource,
            currency: { code: 'USD', origin: 'documentation' },
        });
        expect(result?.source).not.toBe(wageSource);
        expect(raw.DataSource).toEqual([unrelatedSource, wageSource]);
        expect(result).not.toHaveProperty('Sponsor');
    });

    it.each([undefined, null])('does not add metadata to an absent envelope: %j', raw => {
        expect(normalizeCareerOneStopWageMetadata(raw)).toBeUndefined();
    });

    it.each([{}, { DataSource: [] }, { DataSource: null }, { DataSource: [unrelatedSource] }])(
        'does not substitute unrelated source information: %j',
        raw => {
            expect(normalizeCareerOneStopWageMetadata(raw)).toEqual({
                provider: 'CareerOneStop',
                sourceStatus: 'missing',
            });
        }
    );

    it.each(
        [
            'not metadata',
            [],
            7,
            { DataSource: 'not a list' },
            { DataSource: {} },
            { DataSource: [null, wageSource] },
            { DataSource: [{ ...wageSource, DataName: 12 }] },
            { DataSource: [{ ...wageSource, DataVintageOrVersion: 2001 }] },
            { DataSource: [{ ...wageSource, DataSourceUrl: 'not a URL' }] },
            { DataSource: [{ ...wageSource, DataSourceUrl: 'javascript:alert(1)' }] },
            {
                DataSource: [
                    { ...wageSource, DataSourceUrl: 'https://user:password@example.test/' },
                ],
            },
        ].map(raw => [raw])
    )('withholds malformed source metadata: %j', raw => {
        expect(normalizeCareerOneStopWageMetadata(raw)).toEqual({
            provider: 'CareerOneStop',
            sourceStatus: 'malformed',
        });
    });

    it.each(
        [
            [wageSource, wageSource],
            [wageSource, { ...wageSource, DataVintageOrVersion: 'May 2003' }],
            [wageSource, { ...wageSource, DataSourceName: 'Another synthetic wage source' }],
        ].map(sources => [sources])
    )('never chooses arbitrarily among multiple wage entries', sources => {
        expect(normalizeCareerOneStopWageMetadata({ DataSource: sources })).toEqual({
            provider: 'CareerOneStop',
            sourceStatus: 'ambiguous',
        });
    });

    it('keeps reference year, source vintage and update date distinct', () => {
        const result = normalizeCareerOneStopWageMetadata(envelope(), '2001');
        expect(result?.sourceStatus).toBe('available');
        expect(result?.source?.DataVintageOrVersion).toBe('May 2001');
        expect(result?.source?.DataLastUpdate).toBe('June 2002');
        expect(result).not.toHaveProperty('WageYear');
        expect(result).not.toHaveProperty('referenceYear');
    });

    it('retains conflicting vintage for inspection without inferring currency', () => {
        const result = normalizeCareerOneStopWageMetadata(envelope(), '2003');
        expect(result?.sourceStatus).toBe('conflicting');
        expect(result?.source).toEqual(wageSource);
        expect(result).not.toHaveProperty('currency');
    });

    it.each(['version 7', '2000–2001', '', undefined])(
        'does not turn ambiguous or absent vintage %j into a reference year',
        DataVintageOrVersion => {
            const result = normalizeCareerOneStopWageMetadata(
                envelope({ ...wageSource, DataVintageOrVersion }),
                '2001'
            );
            expect(result?.sourceStatus).toBe('available');
            expect(result?.source?.DataVintageOrVersion).toBe(DataVintageOrVersion || undefined);
            expect(result).not.toHaveProperty('WageYear');
        }
    );

    it('identifies USD only through OEWS documentation, not provider currency fields', () => {
        const result = normalizeCareerOneStopWageMetadata(envelope());
        expect(result?.currency).toEqual({
            code: 'USD',
            origin: 'documentation',
            evidenceUrl:
                'https://www.bls.gov/opub/mlr/2026/article/skills-savvy-a-skills-based-look-at-occupational-data.htm',
        });
    });

    it('recognizes the salary-comparison OEWS name without rewriting its source fields', () => {
        expect(normalizeCareerOneStopWageMetadata(envelope(comparisonSource))).toMatchObject({
            sourceStatus: 'available',
            source: comparisonSource,
            currency: { code: 'USD', origin: 'documentation' },
        });
    });
    it('accepts the specific Employment Projections attribution for the OEWS wage dataset', () => {
        const raw = envelope(employmentProjectionsSource);
        expect(normalizeCareerOneStopWageMetadata(raw, '2001')).toEqual({
            provider: 'CareerOneStop',
            publisher: raw.Publisher,
            sourceStatus: 'available',
            source: employmentProjectionsSource,
            currency: {
                code: 'USD',
                origin: 'documentation',
                evidenceUrl:
                    'https://www.bls.gov/opub/mlr/2026/article/skills-savvy-a-skills-based-look-at-occupational-data.htm',
            },
        });
        expect(raw.DataSource).toEqual([unrelatedSource, employmentProjectionsSource]);
    });
    it.each([
        { DataSourceUrl: undefined, status: 'available' },
        { DataSourceUrl: '', status: 'available' },
        { DataSourceUrl: 'https://www.bls.gov/emp/', status: 'conflicting' },
        { DataSourceUrl: 'https://www.bls.gov/oes-other/', status: 'conflicting' },
        { DataSourceUrl: 'https://www.bls.gov.example.test/oes/', status: 'conflicting' },
        { DataSourceUrl: 'https://www.bls.gov:8443/oes/', status: 'conflicting' },
        { DataSourceUrl: 'http://www.bls.gov/oes/', status: 'malformed' },
        { DataSourceUrl: 'https://user:password@www.bls.gov/oes/', status: 'malformed' },
        { DataSourceUrl: 'not a URL', status: 'malformed' },
    ])(
        'does not verify Employment Projections currency with URL $DataSourceUrl',
        ({ DataSourceUrl, status }) => {
            const result = normalizeCareerOneStopWageMetadata(
                envelope({ ...employmentProjectionsSource, DataSourceUrl }),
                '2001'
            );
            expect(result?.sourceStatus).toBe(status);
            // An absent URL can retain reported attribution, but never verifies USD.
            expect(result).not.toHaveProperty('currency');
        }
    );
    it.each<{
        DataSource: unknown[];
        status: CareerOneStopWageMetadata['sourceStatus'];
    }>([
        { DataSource: [employmentProjectionsSource, wageSource], status: 'ambiguous' },
        {
            DataSource: [{ ...employmentProjectionsSource, DataName: 'Employment projections' }],
            status: 'missing',
        },
        {
            DataSource: [{ ...employmentProjectionsSource, DataVintageOrVersion: 'May 1999' }],
            status: 'conflicting',
        },
        {
            DataSource: [{ ...employmentProjectionsSource, DataLastUpdate: 2002 }],
            status: 'malformed',
        },
        {
            DataSource: [
                {
                    ...employmentProjectionsSource,
                    DataSourceName: `${employmentProjectionsSource.DataSourceName} (unverified)`,
                },
            ],
            status: 'conflicting',
        },
    ])(
        'preserves $status safeguards for Employment Projections metadata',
        ({ DataSource, status }) => {
            const result = normalizeCareerOneStopWageMetadata({ DataSource }, '2001');
            expect(result?.sourceStatus).toBe(status);
            expect(result).not.toHaveProperty('currency');
        }
    );
    it.each([
        undefined,
        'https://www.bls.gov.example.test/oes/',
        'https://www.bls.gov/other-program/',
    ])('does not establish USD for the comparison name with URL %j', DataSourceUrl => {
        expect(
            normalizeCareerOneStopWageMetadata(envelope({ ...comparisonSource, DataSourceUrl }))
        ).not.toHaveProperty('currency');
    });

    it('retains an unknown wage source without assuming its currency', () => {
        const source = {
            ...wageSource,
            DataSourceName: 'Synthetic regional wage survey',
            DataSourceUrl: 'https://wages.example.test/',
        };
        expect(normalizeCareerOneStopWageMetadata(envelope(source))).toEqual({
            provider: 'CareerOneStop',
            publisher: 'Synthetic API publisher',
            sourceStatus: 'available',
            source,
        });
    });

    it.each([
        { DataSourceUrl: 'https://www.bls.gov.example.test/oes/' },
        { DataSourceUrl: 'https://www.bls.gov/other-program/' },
        { DataSourceName: 'Synthetic non-OEWS program' },
    ])('flags disagreement between the identified program and its URL: %j', changes => {
        const source = { ...wageSource, ...changes };
        expect(normalizeCareerOneStopWageMetadata(envelope(source))).toMatchObject({
            sourceStatus: 'conflicting',
            source,
        });
        expect(normalizeCareerOneStopWageMetadata(envelope(source))).not.toHaveProperty('currency');
    });

    it.each([{ DataSourceName: undefined }, { DataSourceUrl: undefined }])(
        'does not infer currency from only one source identifier',
        missing => {
            expect(
                normalizeCareerOneStopWageMetadata(envelope({ ...wageSource, ...missing }))
            ).not.toHaveProperty('currency');
        }
    );

    it('omits malformed publisher and ignores unrelated fields without leaking them', () => {
        const result = normalizeCareerOneStopWageMetadata({
            ...envelope(),
            Publisher: 12,
            unrecognizedPrivateField: 'synthetic-do-not-forward',
            DataSource: [{ ...wageSource, unrecognizedField: 'synthetic-do-not-forward' }],
        });
        expect(result?.sourceStatus).toBe('available');
        expect(result).not.toHaveProperty('publisher');
        expect(JSON.stringify(result)).not.toContain('synthetic-do-not-forward');
    });

    it('keeps backend and shared metadata contracts mutually assignable', () => {
        const backend: CareerOneStopWageMetadata = normalizeCareerOneStopWageMetadata(envelope())!;
        const shared: SharedWageMetadata = backend;
        const roundTrip: CareerOneStopWageMetadata = shared;
        const legacyLocation: CareerOneStopSalariesResponse = { LocationsList: [] };
        expect(roundTrip).toEqual(backend);
        expect(legacyLocation.Metadata).toBeUndefined();
    });
});

// The backend runner isolates this file because Bun module mocks are process-global.
mock.module('./careerOneStopConfig', () => ({
    getCareerOneStopConfig: () => ({ userId: 'synthetic-user', apiKey: 'synthetic-api-key' }),
}));
const { getOccupationDetailsForKeyword, getSalariesByKeywordCompare } =
    await import('./careerOneStop');

let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>> | undefined;
afterEach(() => fetchSpy?.mockRestore());

const row = {
    RateType: 'Annual' as const,
    Pct10: '12345',
    Pct25: '23456',
    Median: '34567',
    Pct75: '45678',
    Pct90: '56789',
    Area: 'synthetic-national',
    AreaName: 'Synthetic national area',
    StFips: 'synthetic',
};
const occupation = () => ({
    OnetTitle: 'Synthetic occupation',
    OnetCode: 'synthetic-occupation',
    Wages: { WageYear: '2001', NationalWagesList: [row], ExistingWageField: 'retained' },
    ExistingOccupationField: { retained: true },
});
const mockOccupationResponse = (details: unknown, metadata?: unknown): void => {
    fetchSpy = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
            Response.json({ OccupationList: [{ OnetTitle: 'Synthetic occupation' }] })
        )
        .mockResolvedValueOnce(Response.json({ OccupationDetail: [details], MetaData: metadata }));
};

describe('CareerOneStop response compatibility', () => {
    it('attaches only wage metadata without changing occupation fields or wage values', async () => {
        const original = occupation();
        mockOccupationResponse(original, envelope());
        const [result] = await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
        const { Metadata, ...wages } = result!.Wages;
        expect<unknown>({ ...result, Wages: wages }).toEqual(original);
        expect(Metadata?.source).toEqual(wageSource);
        const request = new URL(String(fetchSpy!.mock.calls[1]![0]));
        expect(request.searchParams.get('enableMetaData')).toBe('true');
    });

    it('preserves occupation wages and the Employment Projections source with documented USD', async () => {
        const original = occupation();
        mockOccupationResponse(original, envelope(employmentProjectionsSource));
        const [result] = await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
        const { Metadata, ...wages } = result!.Wages;
        expect<unknown>({ ...result, Wages: wages }).toEqual(original);
        expect(Metadata?.sourceStatus).toBe('available');
        expect(Metadata?.source).toEqual(employmentProjectionsSource);
        expect(Metadata?.currency).toMatchObject({ code: 'USD', origin: 'documentation' });
    });

    it.each([
        { raw: { DataSource: 'invalid' }, status: 'malformed' },
        { raw: { DataSource: [wageSource, wageSource] }, status: 'ambiguous' },
        {
            raw: envelope({ ...wageSource, DataVintageOrVersion: 'May 1999' }),
            status: 'conflicting',
        },
    ])('preserves usable wage data when metadata is $status', async ({ raw, status }) => {
        const original = occupation();
        mockOccupationResponse(original, raw);
        const [result] = await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
        expect(result?.Wages.Metadata?.sourceStatus).toBe(status);
        expect(result?.Wages.Metadata).not.toHaveProperty('currency');
        const { Metadata: _metadata, ...wages } = result!.Wages;
        expect<unknown>({ ...result, Wages: wages }).toEqual(original);
    });

    it('keeps metadata associated with each returned occupation and its reference year', async () => {
        const first = occupation();
        const second = {
            ...occupation(),
            OnetTitle: 'Another synthetic occupation',
            Wages: { ...occupation().Wages, WageYear: '1999' },
        };
        const secondSource = { ...wageSource, DataVintageOrVersion: 'May 1999' };
        fetchSpy = spyOn(globalThis, 'fetch')
            .mockResolvedValueOnce(Response.json({ OccupationList: [first, second] }))
            .mockResolvedValueOnce(
                Response.json({ OccupationDetail: [first], MetaData: envelope() })
            )
            .mockResolvedValueOnce(
                Response.json({ OccupationDetail: [second], MetaData: envelope(secondSource) })
            );
        const results = await getOccupationDetailsForKeyword('Synthetic occupation', 2, 2);
        expect(results.map(result => result.OnetTitle)).toEqual([
            first.OnetTitle,
            second.OnetTitle,
        ]);
        expect(results.map(result => result.Wages.Metadata?.source?.DataVintageOrVersion)).toEqual([
            'May 2001',
            'May 1999',
        ]);
        expect(results.every(result => result.Wages.Metadata?.sourceStatus === 'available')).toBe(
            true
        );
    });

    it.each([undefined, null])(
        'preserves legacy occupation responses with metadata %j',
        async raw => {
            const original = occupation();
            mockOccupationResponse(original, raw);
            expect<unknown>(
                await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1)
            ).toEqual([original]);
        }
    );

    it('does not fill an absent occupation wage year from source vintage or update date', async () => {
        const { WageYear: _year, ...wages } = occupation().Wages;
        mockOccupationResponse({ ...occupation(), Wages: wages }, envelope());
        const [result] = await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
        expect(result?.Wages).not.toHaveProperty('WageYear');
        expect(result?.Wages.Metadata?.source?.DataVintageOrVersion).toBe('May 2001');
        expect(result?.Wages.Metadata?.source?.DataLastUpdate).toBe('June 2002');
    });

    it.each([null, { OnetTitle: 'Synthetic occupation without wages' }])(
        'does not create wages or fabricate an occupation for %j',
        async details => {
            mockOccupationResponse(details, envelope());
            expect<unknown>(
                await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1)
            ).toEqual(details ? [details] : []);
        }
    );

    it.each(['', 'N/A', '#', '**', '12345+', '>=12345', '-1', '0', '999999'])(
        'preserves raw wage %j without interpreting qualifiers, sentinels or thresholds',
        async Median => {
            const original = occupation();
            original.Wages.NationalWagesList = [{ ...row, Median }];
            mockOccupationResponse(original, envelope());
            const [result] = await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
            expect(result?.Wages.NationalWagesList).toEqual(original.Wages.NationalWagesList);
        }
    );

    it('uses location response metadata independently and preserves its original envelope', async () => {
        mockOccupationResponse(occupation(), envelope());
        await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
        const regionalSource = {
            ...wageSource,
            DataSourceName: 'Synthetic regional survey',
            DataSourceUrl: 'https://regional.example.test/',
            DataVintageOrVersion: 'May 1999',
        };
        const locationResponse = {
            LocationsList: [
                {
                    LocationName: 'Synthetic region',
                    OccupationList: [
                        {
                            WageInfo: [
                                {
                                    ...row,
                                    Area: 'synthetic-region',
                                    AreaName: 'Synthetic regional coverage',
                                },
                            ],
                        },
                    ],
                },
            ],
            MetaData: envelope(regionalSource),
            ExistingLocationField: 'retained',
        };
        fetchSpy!.mockResolvedValueOnce(Response.json(locationResponse));
        const result = await getSalariesByKeywordCompare({
            keyword: 'Synthetic occupation',
            locations: ['synthetic'],
        });
        const { Metadata, ...legacy } = result;
        expect(legacy).toEqual(locationResponse);
        expect(Metadata.source).toEqual(regionalSource);
        expect(Metadata).not.toHaveProperty('currency');
        expect(Metadata).not.toHaveProperty('WageYear');
        expect(result).not.toHaveProperty('WageYear');
    });

    it('preserves synthetic location wages while recognizing the comparison-specific OEWS name', async () => {
        const response = {
            LocationsList: [
                { LocationName: 'Synthetic region', OccupationList: [{ WageInfo: [row] }] },
            ],
            MetaData: envelope(comparisonSource),
        };
        fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(response));
        const result = await getSalariesByKeywordCompare({
            keyword: 'Synthetic occupation',
            locations: ['synthetic'],
        });
        const { Metadata, ...legacy } = result;
        expect(legacy).toEqual(response);
        expect(Metadata.source).toEqual(comparisonSource);
        expect(Metadata.sourceStatus).toBe('available');
        expect(Metadata.currency).toMatchObject({ code: 'USD', origin: 'documentation' });
        expect(result).not.toHaveProperty('WageYear');
    });
    it('can identify OEWS currency from the location response alone', async () => {
        fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValueOnce(
            Response.json({ LocationsList: [], MetaData: envelope() })
        );
        const result = await getSalariesByKeywordCompare({
            keyword: 'Synthetic occupation',
            locations: ['synthetic'],
        });
        expect(result.Metadata.currency).toMatchObject({ code: 'USD', origin: 'documentation' });
        expect(result.Metadata.source.DataVintageOrVersion).toBe('May 2001');
        expect(result.Metadata).not.toHaveProperty('WageYear');
    });

    it('independently resolves Employment Projections metadata from the location response', async () => {
        const response = {
            LocationsList: [
                { LocationName: 'Synthetic region', OccupationList: [{ WageInfo: [row] }] },
            ],
            MetaData: envelope(employmentProjectionsSource),
        };
        fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(response));
        const result = await getSalariesByKeywordCompare({
            keyword: 'Synthetic occupation',
            locations: ['synthetic'],
        });
        const { Metadata, ...legacy } = result;
        expect(legacy).toEqual(response);
        expect(Metadata.sourceStatus).toBe('available');
        expect(Metadata.source).toEqual(employmentProjectionsSource);
        expect(Metadata.currency).toMatchObject({ code: 'USD', origin: 'documentation' });
        expect(Metadata).not.toHaveProperty('WageYear');
    });

    it.each([undefined, null])(
        'preserves legacy location responses with metadata %j',
        async MetaData => {
            const original = { LocationsList: [], MetaData, RecordCount: 0 };
            mockOccupationResponse(occupation(), envelope());
            await getOccupationDetailsForKeyword('Synthetic occupation', 1, 1);
            fetchSpy!.mockResolvedValueOnce(Response.json(original));
            const result = await getSalariesByKeywordCompare({
                keyword: 'Synthetic occupation',
                locations: ['synthetic'],
            });
            expect(result).toEqual(JSON.parse(JSON.stringify(original)));
            expect(result).not.toHaveProperty('Metadata');
        }
    );
});
