import * as m from '../../../paraglide/messages.js';
import type { WageRateType } from './wage-presentation.types';

/** Currency labels use only the resolved API metadata, never a currency default. */
export const getWageUnitLabel = (rateType: WageRateType, currencyCode?: 'USD'): string => {
    const unit =
        rateType === 'Annual' ? m['wagePresentation.perYear']() : m['wagePresentation.perHour']();
    return currencyCode
        ? m['wagePresentation.unitWithCurrency']({ unit, currency: currencyCode })
        : unit;
};

/** Symbols require verified currency. Display rounding only: annual amounts have no decimals; hourly amounts have at most two. */
export const formatWageAmount = (
    value: number,
    rateType: WageRateType,
    locale: string,
    precision: 'display' | 'full' = 'display',
    currencyCode?: 'USD'
): string =>
    new Intl.NumberFormat(locale, {
        ...(currencyCode === 'USD'
            ? {
                  style: 'currency',
                  currency: 'USD',
                  currencyDisplay: 'narrowSymbol',
                  minimumFractionDigits: 0,
              }
            : {}),
        ...(precision === 'full'
            ? { maximumSignificantDigits: 21 }
            : { maximumFractionDigits: rateType === 'Annual' ? 0 : 2 }),
    }).format(value);
