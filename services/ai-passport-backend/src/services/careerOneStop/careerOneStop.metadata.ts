import type {
    CareerOneStopWageDataSource,
    CareerOneStopWageMetadata,
} from '../../helpers/careerOneStop.helpers';

const SOURCE_FIELDS = [
    'DataName',
    'DataSourceName',
    'DataSourceUrl',
    'DataLastUpdate',
    'DataVintageOrVersion',
    'DataDescription',
    'DataSourceCitation',
] as const;

// Supported attributions for OEWS-derived wages; all require the validated OEWS URL.
const OEWS_WAGE_SOURCE_NAMES = [
    'u.s. department of labor, bureau of labor statistics, occupational employment and wage statistics program',
    'u.s. department of labor, bureau of labor statistics, occupational employment and wage statistics (oews)',
    // Employment Projections publishes wage data from OEWS; retain its reported name.
    // https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm
    'u.s. department of labor, bureau of labor statistics, employment projections program',
];

// BLS explicitly identifies OEWS wage amounts as U.S. dollars. This evidence applies
// only to the positively identified OEWS source, not CareerOneStop data generally.
// https://www.bls.gov/opub/mlr/2026/article/skills-savvy-a-skills-based-look-at-occupational-data.htm
const OEWS_CURRENCY_EVIDENCE_URL =
    'https://www.bls.gov/opub/mlr/2026/article/skills-savvy-a-skills-based-look-at-occupational-data.htm';

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value : undefined;

const normalized = (value: string | undefined): string =>
    value?.trim().replace(/\s+/g, ' ').toLowerCase() ?? '';

const sourceUrl = (value: string): URL | undefined => {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url : undefined;
    } catch {
        return undefined;
    }
};

// DataVintageOrVersion may also be a version or a multi-year description. Interpret
// only an explicit year or English month/year; retain all other strings unchanged.
const referenceYear = (value: string | undefined): string | undefined =>
    value
        ?.trim()
        .match(
            /^(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+)?(\d{4})$/i
        )?.[1];

/**
 * Resolve one response's wage-specific metadata, without changing wage values or
 * interpreting provider sentinels. Missing envelopes leave legacy payloads unchanged.
 * WageYear belongs to the wage data; source vintage and update date remain distinct.
 */
export const normalizeCareerOneStopWageMetadata = (
    raw: unknown,
    wageYear?: unknown
): CareerOneStopWageMetadata | undefined => {
    if (raw === undefined || raw === null) return undefined;

    const metadata: CareerOneStopWageMetadata = {
        provider: 'CareerOneStop',
        sourceStatus: 'missing',
    };
    if (!isRecord(raw)) return { ...metadata, sourceStatus: 'malformed' };
    const publisher = text(raw.Publisher);
    if (publisher) metadata.publisher = publisher;
    if (raw.DataSource === undefined || raw.DataSource === null) return metadata;
    if (
        !Array.isArray(raw.DataSource) ||
        raw.DataSource.some(
            entry =>
                !isRecord(entry) ||
                (entry.DataName !== undefined &&
                    entry.DataName !== null &&
                    typeof entry.DataName !== 'string')
        )
    ) {
        return { ...metadata, sourceStatus: 'malformed' };
    }

    // DataName is the provider's category, not its publisher or array position.
    const candidates = raw.DataSource.filter(isRecord).filter(
        entry => normalized(text(entry.DataName)) === 'wages by occupation'
    );
    if (!candidates.length) return metadata;
    if (candidates.length !== 1) return { ...metadata, sourceStatus: 'ambiguous' };

    const candidate = candidates[0];
    const source: CareerOneStopWageDataSource = {};
    for (const field of SOURCE_FIELDS) {
        const value: unknown = candidate[field];
        if (value !== undefined && value !== null && typeof value !== 'string') {
            return { ...metadata, sourceStatus: 'malformed' };
        }
        const retained = text(value);
        if (retained) source[field] = retained;
    }
    const url = source.DataSourceUrl ? sourceUrl(source.DataSourceUrl) : undefined;
    if (source.DataSourceUrl && !url) return { ...metadata, sourceStatus: 'malformed' };

    metadata.source = source;
    metadata.sourceStatus = 'available';
    const oewsName = OEWS_WAGE_SOURCE_NAMES.includes(normalized(source.DataSourceName));
    const oewsUrl = Boolean(
        url &&
        !url.port &&
        (url.hostname === 'www.bls.gov' || url.hostname === 'bls.gov') &&
        (url.pathname === '/oes' || url.pathname.startsWith('/oes/'))
    );
    const year = referenceYear(text(wageYear));
    const vintageYear = referenceYear(source.DataVintageOrVersion);
    if (
        (source.DataSourceName && url && oewsName !== oewsUrl) ||
        (year && vintageYear && year !== vintageYear)
    ) {
        return { ...metadata, sourceStatus: 'conflicting' };
    }
    if (oewsName && oewsUrl) {
        metadata.currency = {
            code: 'USD',
            origin: 'documentation',
            evidenceUrl: OEWS_CURRENCY_EVIDENCE_URL,
        };
    }
    return metadata;
};
