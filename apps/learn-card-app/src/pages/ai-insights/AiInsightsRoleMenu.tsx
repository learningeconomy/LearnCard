import React, { useMemo, useState } from 'react';

import { m } from '../../paraglide/messages.js';

import {
    SearchInput,
    fetchOccupationDetailsForKeyword,
    useOccupationDetailsForKeyword,
} from 'learn-card-base';
import type { OccupationDetailsResponse } from 'learn-card-base';
import { useQueries } from '@tanstack/react-query';

import { useLocale } from '../../i18n';
import {
    formatWageAmount,
    getWageUnitLabel,
} from '../ai-pathways/ai-pathway-careers/wage-presentation.formatting';
import { getSuppliedWagePresentation } from '../ai-pathways/ai-pathway-careers/wage-presentation.selection';

type AiInsightsRoleMenuProps = {
    selectedOccupation: OccupationDetailsResponse | null;
    handleSelectOccupation: (occupation: OccupationDetailsResponse) => void;
    suggestedOccupations: OccupationDetailsResponse[];
    salaryType?: 'per_year' | 'per_hour';
    variant?: 'popover' | 'sheet';
};

const MORE_ROLE_KEYWORDS = [
    'accountant',
    'analyst',
    'architect',
    'assistant',
    'business',
    'chef',
    'construction',
    'designer',
    'developer',
    'driver',
    'educator',
    'engineer',
    'health',
    'law',
    'mechanic',
    'nurse',
    'office',
    'sales',
    'security',
    'teacher',
    'technician',
    'writer',
];

const MORE_ROLE_RESULTS_LIMIT = 12;

const sortOccupationsAlphabetically = (
    occupations: OccupationDetailsResponse[]
): OccupationDetailsResponse[] => {
    return [...occupations].sort((left, right) =>
        (left.OnetTitle || '').localeCompare(right.OnetTitle || '', undefined, {
            sensitivity: 'base',
        })
    );
};

const dedupeOccupations = (
    occupations: OccupationDetailsResponse[]
): OccupationDetailsResponse[] => {
    const byCode = new Map<string, OccupationDetailsResponse>();

    occupations.forEach(occupation => {
        if (!occupation?.OnetCode || byCode.has(occupation.OnetCode)) {
            return;
        }

        byCode.set(occupation.OnetCode, occupation);
    });

    return Array.from(byCode.values());
};

const useBrowseableRoles = (enabled: boolean) => {
    const queries = useQueries({
        queries: MORE_ROLE_KEYWORDS.map(keyword => ({
            queryKey: ['occupation-browse', keyword, MORE_ROLE_RESULTS_LIMIT],
            queryFn: async () => {
                return fetchOccupationDetailsForKeyword({
                    keyword,
                    limit: MORE_ROLE_RESULTS_LIMIT,
                });
            },
            enabled,
            staleTime: 1000 * 60 * 30,
            refetchOnWindowFocus: false,
        })),
    });

    const occupations = useMemo(() => {
        const merged = queries.flatMap(query => (query.data ?? []) as OccupationDetailsResponse[]);

        return sortOccupationsAlphabetically(dedupeOccupations(merged));
    }, [queries]);

    const isLoading = enabled && queries.some(query => query.isLoading || query.isFetching);

    return {
        occupations,
        isLoading,
    };
};

type RoleSectionProps = {
    title: string;
    occupations: OccupationDetailsResponse[];
    selectedOccupation: OccupationDetailsResponse | null;
    salaryType: 'per_year' | 'per_hour';
    onSelectOccupation: (occupation: OccupationDetailsResponse) => void;
    emptyMessage: string;
    loadingMessage?: string;
    isLoading?: boolean;
};

const RoleWage: React.FC<{
    occupation: OccupationDetailsResponse;
    salaryType: 'per_year' | 'per_hour';
}> = ({ occupation, salaryType }) => {
    const locale = useLocale();
    const presentation = getSuppliedWagePresentation(
        occupation.Wages?.NationalWagesList,
        salaryType,
        occupation.Wages?.WageYear,
        occupation.Wages?.Metadata
    );
    if (presentation.status !== 'available' || presentation.values.median.status !== 'available') {
        return (
            <span className="max-w-[48%] text-end text-xs text-grayscale-700">
                {m['wagePresentation.medianUnavailable']()}
                {!presentation.attribution.currencyCode && (
                    <span className="block text-xs leading-relaxed">
                        {m['wagePresentation.currencyUnavailable']()}
                    </span>
                )}
            </span>
        );
    }
    return (
        <span className="min-w-0 max-w-[52%] shrink-0 text-end text-grayscale-700">
            <span className="block text-xs">
                {presentation.rateType === 'Annual'
                    ? m['wagePresentation.medianAnnual']()
                    : m['wagePresentation.medianHourly']()}
            </span>
            <span className="text-[15px] font-medium break-words" aria-hidden="true">
                <bdi>
                    {formatWageAmount(
                        presentation.values.median.value,
                        presentation.rateType,
                        locale,
                        'display',
                        presentation.attribution.currencyCode
                    )}
                </bdi>
            </span>
            <span className="sr-only">
                {m['wagePresentation.amountWithUnit']({
                    value: formatWageAmount(
                        presentation.values.median.value,
                        presentation.rateType,
                        locale,
                        'full',
                        presentation.attribution.currencyCode
                    ),
                    unit: getWageUnitLabel(
                        presentation.rateType,
                        presentation.attribution.currencyCode
                    ),
                })}
            </span>
            {!presentation.attribution.currencyCode && (
                <span className="block text-xs leading-relaxed">
                    {m['wagePresentation.currencyUnavailable']()}
                </span>
            )}
        </span>
    );
};

const RoleSection: React.FC<RoleSectionProps> = ({
    title,
    occupations,
    selectedOccupation,
    salaryType,
    onSelectOccupation,
    emptyMessage,
    loadingMessage,
    isLoading = false,
}) => {
    return (
        <section className="flex flex-col gap-[8px]">
            <p className="text-[12px] font-medium text-grayscale-700 leading-[16px] tracking-[0.72px] uppercase text-start">
                {title}
            </p>

            {isLoading ? (
                <div className="flex items-center justify-center gap-[10px] px-[10px] py-[10px] text-grayscale-600 min-h-[92px]">
                    <span className="h-[16px] w-[16px] shrink-0 animate-spin rounded-full border-2 border-grayscale-200 border-t-grayscale-900" />
                    <span className="text-[14px] leading-[20px]">
                        {loadingMessage || m['ai.loadingRoles']()}
                    </span>
                </div>
            ) : occupations.length > 0 ? (
                <div className="flex flex-col gap-[4px]">
                    {occupations.map(occupation => (
                        <button
                            type="button"
                            key={occupation.OnetCode}
                            onClick={() => onSelectOccupation(occupation)}
                            className={`flex items-center justify-between gap-[10px] w-full p-[10px] rounded-[12px] text-start hover:bg-grayscale-50 transition-colors cursor-pointer ${
                                selectedOccupation?.OnetCode === occupation.OnetCode
                                    ? 'bg-grayscale-100'
                                    : ''
                            }`}
                        >
                            <p className="min-w-0 flex-1 text-[15px] font-medium text-grayscale-900 leading-[22px] tracking-[0.25px] whitespace-normal break-words">
                                {occupation.OnetTitle}
                            </p>
                            <RoleWage occupation={occupation} salaryType={salaryType} />
                        </button>
                    ))}
                </div>
            ) : (
                <p className="px-[10px] py-[10px] text-[14px] leading-[20px] text-grayscale-600">
                    {emptyMessage}
                </p>
            )}
        </section>
    );
};

const AiInsightsRoleMenu: React.FC<AiInsightsRoleMenuProps> = ({
    selectedOccupation,
    handleSelectOccupation,
    suggestedOccupations,
    salaryType = 'per_year',
    variant = 'popover',
}) => {
    const [search, setSearch] = useState('');
    const isSheet = variant === 'sheet';
    const searchTerm = search.trim();
    const isSearchActive = searchTerm.length >= 2;
    const {
        data: searchedOccupations = [],
        isLoading: searchLoading,
        isFetching: searchFetching,
    } = useOccupationDetailsForKeyword(isSearchActive ? searchTerm : '');
    const occupationsToDisplay = useMemo(
        () => (isSearchActive ? searchedOccupations : suggestedOccupations),
        [isSearchActive, searchedOccupations, suggestedOccupations]
    );
    const isLoadingSearchResults = isSearchActive && (searchLoading || searchFetching);
    const { occupations: moreRoles, isLoading: moreRolesLoading } =
        useBrowseableRoles(!isSearchActive);

    return (
        <div
            className={
                isSheet
                    ? 'flex w-full flex-col overflow-hidden rounded-[20px] bg-white max-h-[min(72vh,640px)]'
                    : 'flex flex-col overflow-hidden rounded-[20px] border border-grayscale-200 bg-white shadow-bottom-2-4 max-h-[420px]'
            }
        >
            <div className="min-h-0 overflow-y-auto hide-scrollbar">
                <div className="sticky top-0 z-10 border-b border-grayscale-100 bg-white/95 px-[12px] py-[12px] backdrop-blur-sm">
                    <SearchInput
                        placeholder={m['aiInsights.searchRoles']()}
                        value={search}
                        onChange={setSearch}
                        className="w-full text-start"
                        autoFocus
                    />
                </div>

                <div className="flex flex-col gap-[12px] px-[12px] py-[12px]">
                    {searchTerm.length > 0 && !isSearchActive ? (
                        <p className="px-[10px] py-[10px] text-[14px] leading-[20px] text-grayscale-600">
                            {m['aiInsights.typeToSearch']()}
                        </p>
                    ) : isLoadingSearchResults ? (
                        <div className="flex items-center justify-center gap-[10px] px-[10px] py-[10px] text-grayscale-600 min-h-[125px]">
                            <span className="h-[16px] w-[16px] shrink-0 animate-spin rounded-full border-2 border-grayscale-200 border-t-grayscale-900" />
                            <span className="text-[14px] leading-[20px]">
                                {m['aiInsights.searchingRoles']()}
                            </span>
                        </div>
                    ) : isSearchActive ? (
                        <RoleSection
                            title={m['aiInsights.searchResults']()}
                            occupations={occupationsToDisplay}
                            selectedOccupation={selectedOccupation}
                            salaryType={salaryType}
                            onSelectOccupation={handleSelectOccupation}
                            emptyMessage={m['aiInsights.noRolesFound']()}
                        />
                    ) : (
                        <>
                            <RoleSection
                                title={m['aiInsights.suggestedRoles']()}
                                occupations={suggestedOccupations}
                                selectedOccupation={selectedOccupation}
                                salaryType={salaryType}
                                onSelectOccupation={handleSelectOccupation}
                                emptyMessage={m['aiInsights.noSuggestedRoles']()}
                            />

                            <RoleSection
                                title={m['aiInsights.moreRoles']()}
                                occupations={moreRoles}
                                selectedOccupation={selectedOccupation}
                                salaryType={salaryType}
                                onSelectOccupation={handleSelectOccupation}
                                emptyMessage={m['aiInsights.noAdditionalRoles']()}
                                loadingMessage={m['aiInsights.loadingMoreRoles']()}
                                isLoading={moreRolesLoading}
                            />
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AiInsightsRoleMenu;
