import React from 'react';

import * as m from '../../../paraglide/messages.js';
import AiPathwayAvgSalaryDisplay from './AiPathwayAvgSalaryDisplay';
import AiPathwayWagePercentileChart from './AiPathwayWagePercentileChart';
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
        metadata: wages?.Metadata,
    });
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
                            />
                        ) : undefined
                    }
                />
            </AiPathwayCareerSection>
        </div>
    );
};

export default AiPathwayCareerSalaries;
