import React from 'react';
import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import {
    useSalariesForKeyword,
    type OccupationDetailsResponse,
    type CareerOneStopLocationResult,
} from 'learn-card-base';
import { getSuppliedWagePresentation } from './wage-presentation.selection';
import { formatWageAmount, getWageUnitLabel } from './wage-presentation.formatting';
import { resolveWageAttribution } from './wage-presentation.metadata';
import AiPathwayCareerSection from './AiPathwayCareerSection';

export const AiPathwayTopPayLocations: React.FC<{
    occupation: OccupationDetailsResponse;
    compact?: boolean;
    salaryType?: 'per_year' | 'per_hour';
}> = ({ occupation, compact = false, salaryType = 'per_year' }) => {
    const locale = useLocale();
    const { data, isLoading } = useSalariesForKeyword({ keyword: occupation.OnetTitle });
    const rateType = salaryType === 'per_hour' ? 'Hourly' : 'Annual';
    const topPaidLocations = ((data?.LocationsList ?? []) as CareerOneStopLocationResult[])
        .flatMap(location => {
            const presentation = getSuppliedWagePresentation(
                location.OccupationList?.[0]?.WageInfo,
                salaryType,
                undefined,
                data?.Metadata
            );
            return presentation.status === 'available' &&
                presentation.values.pct90.status === 'available'
                ? [
                      {
                          location: location.LocationName,
                          salary: presentation.values.pct90.value,
                          attribution: presentation.attribution,
                      },
                  ]
                : [];
        })
        .sort((a, b) => b.salary - a.salary);
    const currencyCode = resolveWageAttribution(data?.Metadata, {}, undefined).currencyCode;

    return (
        <AiPathwayCareerSection title={m['wagePresentation.topPayLocations']()} compact={compact}>
            {isLoading ? (
                <p className="text-sm text-grayscale-600">
                    {m['wagePresentation.loadingLocations']()}
                </p>
            ) : topPaidLocations.length > 0 ? (
                <div className="w-full min-w-0 flex flex-col items-start gap-[10px]">
                    <p className="text-xs text-grayscale-600">
                        {currencyCode
                            ? m['wagePresentation.unitWithCurrency']({
                                  unit: m['wagePresentation.locationPercentile90'](),
                                  currency: currencyCode,
                              })
                            : m['wagePresentation.locationPercentile90']()}
                    </p>
                    {topPaidLocations.map(location => {
                        const unit = getWageUnitLabel(rateType);
                        const accessibleUnit = getWageUnitLabel(
                            rateType,
                            location.attribution.currencyCode
                        );
                        return (
                            <div
                                key={location.location}
                                className="w-full min-w-0 flex flex-wrap items-center justify-between gap-2"
                            >
                                <p className="min-w-0 text-grayscale-900 text-[16px] leading-[20px]">
                                    {location.location}
                                </p>
                                <p className="text-grayscale-900 text-[14px] leading-[18px]">
                                    <span aria-hidden="true">
                                        <bdi>
                                            {formatWageAmount(
                                                location.salary,
                                                rateType,
                                                locale,
                                                'display',
                                                location.attribution.currencyCode
                                            )}
                                        </bdi>{' '}
                                        <span className="text-grayscale-600 text-xs">{unit}</span>
                                    </span>
                                    <span className="sr-only">
                                        {m['wagePresentation.amountWithUnit']({
                                            value: formatWageAmount(
                                                location.salary,
                                                rateType,
                                                locale,
                                                'full',
                                                location.attribution.currencyCode
                                            ),
                                            unit: accessibleUnit,
                                        })}
                                    </span>
                                </p>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <p className="text-sm text-grayscale-600">
                    {salaryType === 'per_hour'
                        ? m['wagePresentation.hourlyUnavailable']()
                        : m['wagePresentation.annualUnavailable']()}
                </p>
            )}
            {!isLoading && !currencyCode && (
                <p className="text-xs text-grayscale-700">
                    {m['wagePresentation.currencyUnavailable']()}
                </p>
            )}
        </AiPathwayCareerSection>
    );
};

export default AiPathwayTopPayLocations;
