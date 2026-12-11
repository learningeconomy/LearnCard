import React, { useMemo } from 'react';
import * as m from '../../paraglide/messages.js';
import { useLocale } from '../../i18n';
import type { OccupationDetailsResponse } from 'learn-card-base';
import type { SkillProfileSalaryData } from '../ai-pathways/ai-pathways-skill-profile/SkillProfileStep3';
import {
    getSalaryPercentileAtValue,
    getWagesBySalaryType,
} from '../ai-pathways/ai-pathway-careers/ai-pathway-careers.helpers';
import { getSuppliedWagePresentation } from '../ai-pathways/ai-pathway-careers/wage-presentation.selection';
import { WageSourceInfo } from '../ai-pathways/ai-pathway-careers/WageSourceInfo';
import {
    formatWageAmount,
    getWageUnitLabel,
} from '../ai-pathways/ai-pathway-careers/wage-presentation.formatting';

type AiInsightsMarketComparisonBoxProps = {
    professionalTitle: string;
    occupation?: OccupationDetailsResponse;
    salaryData?: SkillProfileSalaryData;
    isLoading?: boolean;
    salaryType?: SkillProfileSalaryData['salaryType'];
};

const parseSalaryValue = (value: string | undefined): number | undefined => {
    if (!value) {
        return undefined;
    }

    const numericValue = Number(value.replace(/[$,+]/g, '').trim());

    return Number.isFinite(numericValue) ? numericValue : undefined;
};

const clampPercent = (value: number): number => {
    return Math.min(100, Math.max(0, value));
};

const AiInsightsMarketComparisonBox: React.FC<AiInsightsMarketComparisonBoxProps> = ({
    professionalTitle,
    occupation,
    salaryData,
    isLoading = false,
    salaryType = 'per_year',
}) => {
    const locale = useLocale();
    const selectedWages = useMemo(
        () => getWagesBySalaryType(occupation?.Wages?.NationalWagesList ?? [], salaryType),
        [occupation, salaryType]
    );
    const presentation = useMemo(
        () =>
            getSuppliedWagePresentation(
                occupation?.Wages?.NationalWagesList,
                salaryType,
                occupation?.Wages?.WageYear,
                occupation?.Wages?.Metadata
            ),
        [occupation, salaryType]
    );
    const values = presentation.status === 'available' ? presentation.values : undefined;
    const marketLow = values?.pct10.status === 'available' ? values.pct10.value : undefined;
    const marketMedian = values?.median.status === 'available' ? values.median.value : undefined;
    const marketHigh = values?.pct90.status === 'available' ? values.pct90.value : undefined;
    const rateType = salaryType === 'per_hour' ? 'Hourly' : 'Annual';
    const unit =
        rateType === 'Hourly' ? m['wagePresentation.perHour']() : m['wagePresentation.perYear']();
    const wageUnit = getWageUnitLabel(rateType);
    const accessibleWageUnit = getWageUnitLabel(rateType, presentation.attribution.currencyCode);
    const providerAmount = (value: number): string =>
        formatWageAmount(value, rateType, locale, 'display', presentation.attribution.currencyCode);
    const amount = (value: number): string => formatWageAmount(value, rateType, locale);
    const fullAmount = (value: number): string => formatWageAmount(value, rateType, locale, 'full');
    const formatScaleLabel = (value: number): string =>
        salaryType === 'per_year'
            ? amount(value / 1000)
            : new Intl.NumberFormat(locale, {
                  minimumFractionDigits: value === 0 ? 0 : 2,
                  maximumFractionDigits: 2,
              }).format(value);
    // Keep personal-pay parsing, the comparison algorithm, and the numeric scale unchanged.
    const currentSalary = useMemo(() => parseSalaryValue(salaryData?.salary), [salaryData?.salary]);
    const scaleMax = useMemo(
        () => Math.max(marketHigh ?? 0, currentSalary ?? 0, 1),
        [marketHigh, currentSalary]
    );
    const getPositionFromValue = (value: number): number => clampPercent((value / scaleMax) * 100);
    const markerLeft =
        currentSalary !== undefined ? getPositionFromValue(currentSalary) : undefined;
    // The legacy percentile calculation needs all five consistent, supplied values.
    // Its availability must not control the independently usable wage statistics.
    // Profile pay is collected explicitly in USD by SkillProfileStep3; it has no currency selector.
    const hasMatchingCurrency = presentation.attribution.currencyCode === 'USD';
    const canCompare =
        hasMatchingCurrency &&
        presentation.status === 'available' &&
        presentation.chart.status === 'available' &&
        Object.values(presentation.values).every(value => value.status === 'available');
    const comparisonPercent =
        currentSalary !== undefined && selectedWages && canCompare
            ? getSalaryPercentileAtValue(currentSalary, selectedWages, salaryType)
            : undefined;
    const comparisonPercentLabel =
        comparisonPercent !== undefined
            ? new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
                  Math.round(comparisonPercent)
              )
            : undefined;
    const selectedTitle = occupation?.OnetTitle?.trim() || professionalTitle.trim();
    const usesSocWages = occupation?.Wages?.SocData === 'Yes';
    const reportedTitle = occupation?.Wages?.SocWageInfo?.SocTitle;
    const wageGroupTitle =
        usesSocWages && typeof reportedTitle === 'string' ? reportedTitle.trim() : '';
    const title =
        wageGroupTitle ||
        (usesSocWages ? m['wagePresentation.comparisonReportedGroup']() : selectedTitle);
    const coverageText = usesSocWages
        ? wageGroupTitle
            ? wageGroupTitle !== selectedTitle
                ? m['wagePresentation.comparisonWageGroup']({
                      occupation: selectedTitle,
                      group: wageGroupTitle,
                  })
                : undefined
            : m['wagePresentation.comparisonWageGroupUnknown']({ occupation: selectedTitle })
        : undefined;
    const matchingPercentiles =
        presentation.status === 'available' && presentation.chart.status === 'available'
            ? presentation.chart.markers.filter(marker => marker.value === currentSalary)
            : [];
    const percentileNumber = (value: number): string =>
        new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(value);
    let comparisonText: string | undefined;
    if (
        comparisonPercentLabel !== undefined &&
        currentSalary !== undefined &&
        marketLow !== undefined &&
        marketHigh !== undefined
    ) {
        // Exact reported thresholds (including ties) do not establish a strict rank.
        if (matchingPercentiles.length > 1) {
            comparisonText = m['wagePresentation.comparisonTiedPercentiles']({
                lower: percentileNumber(matchingPercentiles[0].percentile),
                upper: percentileNumber(
                    matchingPercentiles[matchingPercentiles.length - 1].percentile
                ),
                occupation: title,
            });
        } else if (matchingPercentiles.length === 1) {
            comparisonText = m['wagePresentation.comparisonExactPercentile']({
                percentile: percentileNumber(matchingPercentiles[0].percentile),
                occupation: title,
            });
        } else if (currentSalary < marketLow) {
            comparisonText = m['wagePresentation.comparisonBelowP10']({ occupation: title });
        } else if (currentSalary > marketHigh) {
            comparisonText = m['wagePresentation.comparisonAboveP90']({ occupation: title });
        } else {
            comparisonText = m['wagePresentation.comparisonEstimate']({
                percent: comparisonPercentLabel,
                occupation: title,
            });
        }
    }
    const unavailableComparison =
        presentation.status === 'available' && !hasMatchingCurrency
            ? m['wagePresentation.comparisonCurrencyUnavailable']()
            : m['wagePresentation.comparisonUnavailable']();
    const label = (value: number | undefined): string =>
        value === undefined ? m['wagePresentation.unavailable']() : fullAmount(value);
    const marketComparisonAriaLabel = m['wagePresentation.comparisonDescription']({
        occupation: title,
        value: label(currentSalary),
        lower: label(marketLow),
        median: label(marketMedian),
        upper: label(marketHigh),
        unit,
        currency:
            presentation.attribution.currencyCode ?? m['wagePresentation.currencyUnavailable'](),
        comparison: comparisonText ?? unavailableComparison,
    });
    const tickValues = [0, scaleMax * 0.25, scaleMax * 0.5, scaleMax * 0.75, scaleMax];

    return (
        <div className="w-full min-w-0 font-poppins flex flex-col gap-4">
            <div className="flex flex-col gap-[10px]">
                <h3 className="text-[17px] font-bold text-grayscale-900 leading-[24px] text-start">
                    {m['aiInsights.yourMarketComparison']()}
                </h3>
                <p className="text-[14px] text-grayscale-600 leading-[18px] text-start">
                    {isLoading
                        ? m['aiInsights.findingMarketData']()
                        : comparisonText !== undefined
                          ? comparisonText
                          : currentSalary === undefined
                            ? m['aiInsights.addSalaryToCompare']()
                            : unavailableComparison}
                </p>
                {!isLoading && coverageText && (
                    <p className="text-xs text-grayscale-600">{coverageText}</p>
                )}
            </div>
            {!isLoading && presentation.status !== 'available' && (
                <p className="text-sm text-grayscale-600">
                    {salaryType === 'per_hour'
                        ? m['wagePresentation.hourlyUnavailable']()
                        : m['wagePresentation.annualUnavailable']()}
                </p>
            )}
            {!isLoading && comparisonPercent !== undefined && (
                <div className="space-y-v3-2" dir="ltr" data-testid="market-comparison-scale">
                    <p className="text-xs text-grayscale-600">
                        {salaryType === 'per_hour'
                            ? m['wagePresentation.hourlyScale']()
                            : m['wagePresentation.annualScale']()}
                    </p>
                    <div className="relative h-[16px] px-[15px]" aria-hidden="true">
                        {tickValues.map((tickValue, index) => (
                            <span
                                key={`${tickValue}-${index}`}
                                className={`absolute top-0 whitespace-nowrap text-[14px] leading-[14px] tracking-[0.32px] text-grayscale-600 ${
                                    index === 0
                                        ? 'translate-x-0 text-left'
                                        : index === tickValues.length - 1
                                          ? '-translate-x-full text-right'
                                          : index === 2
                                            ? '-translate-x-1/2 text-center'
                                            : '-translate-x-1/2 text-center'
                                }`}
                                style={{ left: `${getPositionFromValue(tickValue)}%` }}
                            >
                                {formatScaleLabel(tickValue)}
                            </span>
                        ))}
                    </div>

                    <div
                        className="relative h-4 rounded-full bg-grayscale-200 overflow-visible"
                        role="img"
                        aria-label={[marketComparisonAriaLabel, coverageText]
                            .filter(Boolean)
                            .join(' ')}
                    >
                        <div
                            className="absolute inset-y-0 left-0 rounded-full bg-[linear-gradient(90deg,#D8E0FF_0%,#C8C3FF_55%,#4F46E5_100%)]"
                            style={{ width: '100%' }}
                            aria-hidden="true"
                        />

                        {markerLeft !== undefined && (
                            <div
                                data-testid="market-pay-marker"
                                className="absolute top-1/2 z-10 -translate-y-1/2"
                                style={{
                                    left: `${markerLeft}%`,
                                    transform:
                                        markerLeft <= 0
                                            ? 'translate(0, -50%)'
                                            : markerLeft >= 100
                                              ? 'translate(calc(-100% + 4px), -50%)'
                                              : 'translate(-50%, -50%)',
                                }}
                                aria-hidden="true"
                            >
                                <div className="relative flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-xs">
                                    <div className="h-4 w-4 rounded-full border-4 border-emerald-500 bg-white" />
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
            {!isLoading && presentation.status === 'available' && (
                <>
                    <dl className="grid grid-cols-3 gap-3 text-center">
                        {[
                            { label: m['wagePresentation.percentile10'](), value: marketLow },
                            {
                                label: m['wagePresentation.percentileMedian'](),
                                value: marketMedian,
                            },
                            { label: m['wagePresentation.percentile90'](), value: marketHigh },
                        ].map(stat => (
                            <div key={stat.label} className="min-w-0">
                                <dt className="text-xs font-semibold text-grayscale-600">
                                    {stat.label}
                                </dt>
                                <dd className="text-xs font-bold text-grayscale-900 break-words">
                                    {stat.value === undefined ? (
                                        m['wagePresentation.unavailable']()
                                    ) : (
                                        <>
                                            <span aria-hidden="true">
                                                <bdi>{providerAmount(stat.value)}</bdi>
                                                <span className="block font-normal">
                                                    {wageUnit}
                                                </span>
                                            </span>
                                            <span className="sr-only">
                                                {m['wagePresentation.amountWithUnit']({
                                                    value: fullAmount(stat.value),
                                                    unit: accessibleWageUnit,
                                                })}
                                            </span>
                                        </>
                                    )}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </>
            )}
            {!isLoading && <WageSourceInfo attribution={presentation.attribution} />}
        </div>
    );
};

export default AiInsightsMarketComparisonBox;
