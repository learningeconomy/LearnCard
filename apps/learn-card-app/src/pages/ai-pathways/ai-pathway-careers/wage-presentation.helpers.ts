import { resolveWageAttribution } from './wage-presentation.metadata';
import type {
    ParsedWageValue,
    RawWageValues,
    WageChart,
    WagePercentileMarker,
    WagePresentation,
    WagePresentationInput,
    WagePresentationValues,
    WageRange,
    WageRateType,
} from './wage-presentation.types';

// Accept complete decimal values with optional correctly grouped commas. Currency symbols,
// exponents, qualifiers and provider-specific sentinel codes are deliberately unsupported.
const DECIMAL_WAGE = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

// Compare decimal coefficients and powers of ten, ignoring insignificant leading/trailing
// zeroes. Exponents are supported here only for Number.toString(), not provider strings.
const decimalSignature = (decimal: string): string => {
    const [mantissa, exponent = '0'] = decimal.split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    const digits = `${whole}${fraction}`.replace(/^0+/, '');
    const significant = digits.replace(/0+$/, '');
    if (!significant) return '0';

    return `${significant}e${Number(exponent) - fraction.length + digits.length - significant.length}`;
};

/**
 * Decimal precision policy: retain a decimal only if its significant digits round-trip
 * through Number's shortest decimal representation unchanged, within MAX_SAFE_INTEGER.
 * Insignificant zeroes are ignored. Ordinary decimals such as 0.1 are allowed; exact binary
 * representation is not required. Never round to an assumed wage precision or currency.
 * For numeric inputs, only the received number can be checked: earlier precision loss is
 * unknowable. Raw strings are retained, including those rejected for precision/underflow.
 */
export const parseWageValue = (raw: unknown): ParsedWageValue => {
    if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
        return { status: 'unavailable', reason: 'missing', raw };
    }

    if (typeof raw !== 'number' && (typeof raw !== 'string' || !DECIMAL_WAGE.test(raw.trim()))) {
        return { status: 'unavailable', reason: 'malformed', raw };
    }

    const decimal = typeof raw === 'number' ? String(raw) : raw.trim().replace(/,/g, '');
    const value = typeof raw === 'number' ? raw : Number(decimal);
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) {
        return { status: 'unavailable', reason: 'malformed', raw };
    }
    if (value < 0 || Object.is(value, -0)) {
        return { status: 'unavailable', reason: 'negative', raw };
    }
    if (decimalSignature(decimal) !== decimalSignature(String(value))) {
        return { status: 'unavailable', reason: 'malformed', raw };
    }

    return { status: 'available', value, raw };
};

const parseValues = (raw: RawWageValues): WagePresentationValues => ({
    pct10: parseWageValue(raw.Pct10),
    pct25: parseWageValue(raw.Pct25),
    median: parseWageValue(raw.Median),
    pct75: parseWageValue(raw.Pct75),
    pct90: parseWageValue(raw.Pct90),
});

const getMarkers = (values: WagePresentationValues): WagePercentileMarker[] => {
    const entries = [
        [10, values.pct10],
        [25, values.pct25],
        [50, values.median],
        [75, values.pct75],
        [90, values.pct90],
    ] as const;

    return entries.flatMap(([percentile, wage]) =>
        wage.status === 'available' ? [{ percentile, value: wage.value }] : []
    );
};

const getRange = (values: WagePresentationValues, inconsistent: boolean): WageRange => {
    if (inconsistent) {
        return { status: 'unavailable', reason: 'inconsistent-percentiles' };
    }
    if (values.pct10.status !== 'available' || values.pct90.status !== 'available') {
        return { status: 'unavailable', reason: 'missing-endpoints' };
    }
    return { status: 'available', lower: values.pct10.value, upper: values.pct90.value };
};

const getChart = (markers: WagePercentileMarker[], inconsistent: boolean): WageChart => {
    if (inconsistent) return { status: 'unavailable', reason: 'inconsistent-percentiles' };
    if (markers.length < 2) return { status: 'unavailable', reason: 'insufficient-values' };

    const lower = markers[0].value;
    const upper = markers[markers.length - 1].value;
    if (lower === upper) return { status: 'unavailable', reason: 'zero-span' };

    return { status: 'available', markers, domain: [lower, upper] };
};

/**
 * Prepare one explicitly selected wage row; never select geography, infer metadata, sort
 * inconsistent percentiles, or calculate conversions. Converted inputs must be supplied
 * explicitly by a future caller after conversion eligibility has been resolved.
 * The output status is the single unit eligibility gate. Only available presentations
 * expose display values, range and chart; parsedValues always retains numeric diagnostics.
 */
export const buildWagePresentation = (input: WagePresentationInput): WagePresentation => {
    const source = { ...input.source };
    const suppliedValues = parseValues(source);
    const values =
        input.origin === 'converted' ? parseValues(input.convertedValues) : suppliedValues;
    const requestedRateType = input.origin === 'converted' ? input.conversion.to : source.RateType;
    const preserved = {
        source,
        referenceYear: input.referenceYear,
        suppliedRateType: source.RateType,
        suppliedValues,
        parsedValues: values,
        attribution: resolveWageAttribution(input.metadata, source, input.referenceYear),
    };
    const provenance =
        input.origin === 'converted'
            ? ({ origin: 'converted', conversion: { ...input.conversion } } as const)
            : ({ origin: 'supplied' } as const);

    if (requestedRateType !== 'Annual' && requestedRateType !== 'Hourly') {
        return { ...preserved, ...provenance, status: 'unavailable', reason: 'unsupported-unit' };
    }

    const rateType: WageRateType = requestedRateType;
    const markers = getMarkers(values);
    const inconsistent = markers.some(
        (marker, index) => index > 0 && marker.value < markers[index - 1].value
    );

    return {
        ...preserved,
        ...provenance,
        status: 'available',
        rateType,
        values,
        range: getRange(values, inconsistent),
        chart: getChart(markers, inconsistent),
    };
};
