import { buildWagePresentation } from './wage-presentation.helpers';
import type { WagePresentation, WageSourceRow } from './wage-presentation.types';

/** Select one supplied row in the requested unit; never convert or fill from another row. */
export const getSuppliedWagePresentation = (
    rows: readonly WageSourceRow[] | undefined,
    salaryType: 'per_year' | 'per_hour' = 'per_year',
    referenceYear?: unknown,
    metadata?: unknown
): WagePresentation =>
    buildWagePresentation({
        origin: 'supplied',
        source:
            rows?.find(row => row.RateType === (salaryType === 'per_hour' ? 'Hourly' : 'Annual')) ??
            {},
        referenceYear,
        metadata,
    });
