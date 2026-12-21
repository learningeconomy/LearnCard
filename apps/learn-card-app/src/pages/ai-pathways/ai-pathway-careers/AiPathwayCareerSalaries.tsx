import React, { memo, useMemo } from 'react';
import { isEqual } from 'lodash';

import * as m from '../../../paraglide/messages.js';
import { useLocale } from '../../../i18n';
import AiPathwayAvgSalaryDisplay from './AiPathwayAvgSalaryDisplay';
import AiPathwayWagePercentileChart from './AiPathwayWagePercentileChart';
import AiPathwayCareerSection from './AiPathwayCareerSection';
import { type OccupationDetailsResponse } from 'learn-card-base';
import { getYearlyWages } from './ai-pathway-careers.helpers';
import { buildWagePresentation } from './wage-presentation.helpers';

export const AiPathwayCareerSalaries: React.FC<{
    occupation: OccupationDetailsResponse;
    compact?: boolean;
    tooltipFooterRef?: React.RefObject<HTMLElement | null>;
}> = memo(
    ({ occupation, compact = false, tooltipFooterRef }) => {
        // Locale changes must still update the section title through the memo boundary.
        useLocale();
        const wages = occupation?.Wages;
        const presentation = useMemo(
            () =>
                buildWagePresentation({
                    origin: 'supplied',
                    source: getYearlyWages(wages?.NationalWagesList || []) ?? {},
                    referenceYear: wages?.WageYear,
                    metadata: wages?.Metadata,
                }),
            [wages, occupation.OnetCode]
        );
        const sectionTitle = compact
            ? m['wagePresentation.compactTitle']()
            : m['wagePresentation.sectionTitle']({ occupation: occupation.OnetTitle });

        return (
            <div className="w-full max-w-[600px] mx-auto min-w-0 [&>div]:min-w-0">
                <AiPathwayCareerSection title={sectionTitle} compact={compact}>
                    <AiPathwayAvgSalaryDisplay
                        presentation={presentation}
                        compactAttribution={compact}
                        chart={
                            !compact ? (
                                <AiPathwayWagePercentileChart
                                    presentation={presentation}
                                    occupation={occupation.OnetTitle}
                                    tooltipFooterRef={tooltipFooterRef}
                                />
                            ) : undefined
                        }
                    />
                </AiPathwayCareerSection>
            </div>
        );
    },
    (previous, next) =>
        previous.compact === next.compact &&
        previous.tooltipFooterRef === next.tooltipFooterRef &&
        previous.occupation.OnetCode === next.occupation.OnetCode &&
        previous.occupation.OnetTitle === next.occupation.OnetTitle &&
        // Background refetches can return equivalent wages in newly allocated objects.
        isEqual(previous.occupation.Wages, next.occupation.Wages)
);

AiPathwayCareerSalaries.displayName = 'AiPathwayCareerSalaries';

export default AiPathwayCareerSalaries;
