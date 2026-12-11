import type { WageAttribution, WageSourceRow } from './wage-presentation.types';

const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;

/** Only absolute, credential-free HTTPS links are eligible for presentation. */
export const getWageSourceUrl = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
    } catch {
        return undefined;
    }
};

/** Resolve metadata independently of numeric eligibility; never fill it from user context. */
export const resolveWageAttribution = (
    raw: unknown,
    row: WageSourceRow,
    referenceYear: unknown
): WageAttribution => {
    const year = typeof referenceYear === 'number' ? String(referenceYear) : text(referenceYear);
    const attribution: WageAttribution = {
        referenceYear: year && /^\d{4}$/.test(year) ? year : undefined,
        area: text(row.AreaName),
    };
    if (!record(raw) || raw.provider !== 'CareerOneStop' || raw.sourceStatus !== 'available') {
        return attribution;
    }
    if (!record(raw.source)) return attribution;
    const source = raw.source;
    const fields = [
        'DataName',
        'DataSourceName',
        'DataSourceUrl',
        'DataVintageOrVersion',
        'DataLastUpdate',
        'DataDescription',
        'DataSourceCitation',
    ];
    if (
        fields.some(
            field =>
                source[field] !== undefined &&
                source[field] !== null &&
                typeof source[field] !== 'string'
        )
    )
        return attribution;
    if (text(source.DataSourceUrl) && !getWageSourceUrl(source.DataSourceUrl)) return attribution;
    const vintage = text(source.DataVintageOrVersion);
    // Check only the documented year/month-year forms; other vintage/version strings
    // stay separate and never become a wage reference year (including for locations).
    const vintageYear = vintage?.match(
        /^(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})$/i
    )?.[1];
    if (attribution.referenceYear && vintageYear && attribution.referenceYear !== vintageYear) {
        return attribution;
    }
    // The API publisher is not necessarily the dataset owner or methodology publisher.
    attribution.sourceName = text(source.DataSourceName);
    attribution.sourceUrl = getWageSourceUrl(source.DataSourceUrl);
    attribution.sourceVintage = vintage;
    attribution.sourceUpdated = text(source.DataLastUpdate);
    if (
        record(raw.currency) &&
        raw.currency.code === 'USD' &&
        raw.currency.origin === 'documentation' &&
        getWageSourceUrl(raw.currency.evidenceUrl)
    ) {
        attribution.currencyCode = 'USD';
    }
    // A short label for the documented dataset avoids filling compact rows with
    // the agency's full name. It does not establish source identity or currency.
    attribution.sourceLabel =
        attribution.currencyCode &&
        attribution.sourceName?.includes('Occupational Employment and Wage Statistics')
            ? 'BLS OEWS'
            : attribution.sourceName;
    return attribution;
};
