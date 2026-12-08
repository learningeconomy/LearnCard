// Entirely invented test data, not a captured or verified provider response.
// Annual and hourly rows are independently supplied; neither is a conversion.
// Public source identifiers below exercise the optional API contract; the dates are invented.
export const SYNTHETIC_WAGE_METADATA = {
    provider: 'CareerOneStop',
    publisher: 'Synthetic API publisher',
    sourceStatus: 'available',
    source: {
        DataName: 'Wages by occupation',
        DataSourceName:
            'U.S. Department of Labor, Bureau of Labor Statistics, Occupational Employment and Wage Statistics program',
        DataSourceUrl: 'https://www.bls.gov/oes/',
        DataVintageOrVersion: 'May 2001',
        DataLastUpdate: 'June 2002',
    },
    currency: {
        code: 'USD',
        origin: 'documentation',
        evidenceUrl:
            'https://www.bls.gov/opub/mlr/2026/article/skills-savvy-a-skills-based-look-at-occupational-data.htm',
    },
} as const;

export const SYNTHETIC_WAGE_OCCUPATION = {
    OnetTitle: 'Synthetic wage occupation',
    OnetCode: 'synthetic-occupation',
    Wages: {
        WageYear: 'synthetic-year',
        NationalWagesList: [
            {
                RateType: 'Annual',
                Pct10: '40000',
                Pct25: '55000',
                Median: '85000',
                Pct75: '115000',
                Pct90: '160000',
                Area: 'synthetic-area',
                AreaName: 'Synthetic test area',
                StFips: 'synthetic-code',
            },
            {
                RateType: 'Hourly',
                Pct10: '12.25',
                Pct25: '18.50',
                Median: '31.75',
                Pct75: '44.25',
                Pct90: '65.75',
                Area: 'synthetic-area',
                AreaName: 'Synthetic test area',
                StFips: 'synthetic-code',
            },
        ],
    },
} as const;
