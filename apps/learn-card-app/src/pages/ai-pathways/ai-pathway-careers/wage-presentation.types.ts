export type WageRateType = 'Annual' | 'Hourly';

/** Unknown inputs are intentional: provider strings have not yet been verified. */
export interface RawWageValues {
    Pct10?: unknown;
    Pct25?: unknown;
    Median?: unknown;
    Pct75?: unknown;
    Pct90?: unknown;
}

export interface WageSourceRow extends RawWageValues {
    RateType?: unknown;
    Area?: unknown;
    AreaName?: unknown;
    StFips?: unknown;
}

export type ParsedWageValue =
    | { status: 'available'; value: number; raw: unknown }
    | { status: 'unavailable'; reason: 'missing' | 'malformed' | 'negative'; raw: unknown };

export interface WagePresentationValues {
    pct10: ParsedWageValue;
    pct25: ParsedWageValue;
    median: ParsedWageValue;
    pct75: ParsedWageValue;
    pct90: ParsedWageValue;
}

/** Describes existing conversion arithmetic, without deciding eligibility or executing it. */
export interface WageConversion {
    from: 'Annual';
    to: 'Hourly';
    hoursPerYear: 2080;
}

export type WagePresentationInput = {
    referenceYear?: unknown;
    metadata?: unknown;
} & (
    | { origin: 'supplied'; source: WageSourceRow }
    | {
          origin: 'converted';
          source: WageSourceRow & { RateType: 'Annual' };
          convertedValues: RawWageValues;
          conversion: WageConversion;
      }
);

export interface WagePercentileMarker {
    percentile: 10 | 25 | 50 | 75 | 90;
    value: number;
}

export type WageRange =
    | { status: 'available'; lower: number; upper: number }
    | { status: 'unavailable'; reason: 'missing-endpoints' | 'inconsistent-percentiles' };

export type WageChart =
    | { status: 'available'; markers: WagePercentileMarker[]; domain: [number, number] }
    | {
          status: 'unavailable';
          reason: 'inconsistent-percentiles' | 'insufficient-values' | 'zero-span';
      };

export interface WageAttribution {
    sourceName?: string;
    sourceLabel?: string;
    sourceUrl?: string;
    referenceYear?: string;
    area?: string;
    currencyCode?: 'USD';
    sourceVintage?: string;
    sourceUpdated?: string;
}

interface WagePresentationBase {
    source: WageSourceRow;
    referenceYear: unknown;
    suppliedRateType: unknown;
    suppliedValues: WagePresentationValues;
    /** Numeric validity only; retained for inspection even when presentation is unavailable. */
    parsedValues: WagePresentationValues;
    attribution: WageAttribution;
}

/** Check status before displaying any wage amount, interval, or chart. */
export type WagePresentation = WagePresentationBase &
    (
        | { origin: 'supplied'; conversion?: never }
        | { origin: 'converted'; conversion: WageConversion }
    ) &
    (
        | {
              status: 'available';
              rateType: WageRateType;
              values: WagePresentationValues;
              range: WageRange;
              chart: WageChart;
          }
        | { status: 'unavailable'; reason: 'unsupported-unit' }
    );
