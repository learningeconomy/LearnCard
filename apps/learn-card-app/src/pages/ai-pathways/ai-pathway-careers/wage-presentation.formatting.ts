import type { WageRateType } from './wage-presentation.types';

/** Display rounding only: annual amounts have no decimals; hourly amounts have at most two. */
export const formatWageAmount = (
    value: number,
    rateType: WageRateType,
    locale: string,
    precision: 'display' | 'full' = 'display'
): string =>
    new Intl.NumberFormat(
        locale,
        precision === 'full'
            ? { maximumSignificantDigits: 21 }
            : { maximumFractionDigits: rateType === 'Annual' ? 0 : 2 }
    ).format(value);
