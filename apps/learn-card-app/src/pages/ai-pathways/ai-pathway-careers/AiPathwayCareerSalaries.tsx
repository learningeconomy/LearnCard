import React from 'react';

import * as m from '../../../paraglide/messages.js';
import AiPathwayAvgSalaryDisplay from './AiPathwayAvgSalaryDisplay';
import AiPathwayCareerPipeChart from './AiPathwayCareerPipeChart';
import AiPathwayCareerSection from './AiPathwayCareerSection';
import { type OccupationDetailsResponse } from 'learn-card-base';
import { getYearlyWages } from './ai-pathway-careers.helpers';
import { buildWagePresentation } from './wage-presentation.helpers';

export const AiPathwayCareerSalaries: React.FC<{
    occupation: OccupationDetailsResponse;
    compact?: boolean;
}> = ({ occupation, compact = false }) => {
    const wages = occupation?.Wages;
    const yearly = getYearlyWages(wages?.NationalWagesList || []);
    const presentation = buildWagePresentation({
        origin: 'supplied',
        source: yearly ?? {},
        referenceYear: wages?.WageYear,
    });
    // The legacy histogram requires all five values. Its modeled counts, tails and
    // currency formatting are deferred to the chart replacement slice of LC-2291.
    const canShowLegacyChart =
        presentation.status === 'available' &&
        presentation.chart.status === 'available' &&
        Object.values(presentation.values).every(value => value.status === 'available');
    const sectionTitle = compact
        ? m['wagePresentation.compactTitle']()
        : m['wagePresentation.sectionTitle']({ occupation: occupation.OnetTitle });

    return (
        <div className="w-full max-w-[600px] mx-auto min-w-0 [&>div]:min-w-0">
            <AiPathwayCareerSection title={sectionTitle} compact={compact}>
                <AiPathwayAvgSalaryDisplay
                    presentation={presentation}
                    chart={
                        !compact && canShowLegacyChart ? (
                            <AiPathwayCareerPipeChart
                                wages={occupation.Wages}
                                estimatedEmployment={
                                    occupation.Projections?.Projections?.[0]?.EstimatedEmployment
                                }
                            />
                        ) : undefined
                    }
                />
            </AiPathwayCareerSection>
        </div>
    );
};

export default AiPathwayCareerSalaries;
