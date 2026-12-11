import { type WageItem } from 'learn-card-base';

export type AiPathwayCareer = {
    id: number;
    title: string;
    description: string;
    salary: number;
    salaryData: { bucket: number; value: number }[];
    skills: { id: number; name: string; description: string }[];
    qualitativeInsights: {
        jobSecurityScore: number;
        workLifeBalanceScore: number;
    };
    jobsCount: number;
    qualifications: {
        education: string;
        experience: string;
    };
    topPaidLocations: {
        location: string;
        salary: number;
    }[];
};

export const getWagesBySalaryType = (
    wages: WageItem[],
    salaryType: 'per_year' | 'per_hour' = 'per_year'
) => {
    const rateType = salaryType === 'per_hour' ? 'Hourly' : 'Annual';

    return wages.find(wage => wage.RateType === rateType);
};

export const getFirstAvailableKeywords = (
    pathways: { keywords?: { occupations?: string[]; jobs?: string[]; careers?: string[] } }[]
): string[] => {
    for (const pathway of pathways) {
        const keywords =
            (pathway.keywords?.occupations?.length && pathway.keywords.occupations) ||
            (pathway.keywords?.careers?.length && pathway.keywords.careers) ||
            (pathway.keywords?.jobs?.length && pathway.keywords.jobs) ||
            [];

        if (keywords && keywords.length > 0) {
            return keywords;
        }
    }

    return [];
};

export const getFirstAvailableFieldOfStudy = (
    pathways: { keywords?: { fieldOfStudy?: string } }[]
): string => {
    for (const pathway of pathways) {
        const fos = pathway.keywords?.fieldOfStudy;

        if (fos) return fos;
    }

    return '';
};

export const getAllKeywords = (
    pathways: { keywords?: { occupations?: string[]; jobs?: string[]; careers?: string[] } }[]
): string[] => {
    const allKeywords: string[] = [];

    for (const pathway of pathways) {
        if (pathway.keywords?.occupations?.length) {
            allKeywords.push(...pathway.keywords.occupations);
        }
        if (pathway.keywords?.careers?.length) {
            allKeywords.push(...pathway.keywords.careers);
        }
        if (pathway.keywords?.jobs?.length) {
            allKeywords.push(...pathway.keywords.jobs);
        }
    }

    // Remove duplicates while preserving order
    return [...new Set(allKeywords)];
};

export const getYearlyWages = (wages: WageItem[]) => {
    return getWagesBySalaryType(wages, 'per_year');
};

export type SalaryDistributionAnchor = {
    probability: number;
    value: number;
};

const toNumericValue = (value: string | number | undefined): number | null => {
    if (value === undefined || value === null || value === '') {
        return null;
    }

    const numericValue =
        typeof value === 'number' ? value : Number(String(value).replace(/[,+]/g, '').trim());

    return Number.isFinite(numericValue) ? numericValue : null;
};

export const getProbabilityAtValue = (
    value: number,
    anchors: SalaryDistributionAnchor[]
): number => {
    if (anchors.length === 0) {
        return 0;
    }

    if (value <= anchors[0].value) {
        return anchors[0].probability;
    }

    const lastAnchor = anchors[anchors.length - 1];

    if (value >= lastAnchor.value) {
        return lastAnchor.probability;
    }

    for (let index = 1; index < anchors.length; index += 1) {
        const previousAnchor = anchors[index - 1];
        const currentAnchor = anchors[index];

        if (value <= currentAnchor.value) {
            const valueSpan = currentAnchor.value - previousAnchor.value;

            if (valueSpan <= 0) {
                return currentAnchor.probability;
            }

            const ratio = (value - previousAnchor.value) / valueSpan;

            return (
                previousAnchor.probability +
                ratio * (currentAnchor.probability - previousAnchor.probability)
            );
        }
    }

    return lastAnchor.probability;
};

export const getSalaryDistributionAnchors = (
    wages: WageItem,
    _salaryType: 'per_year' | 'per_hour' = 'per_year'
): SalaryDistributionAnchor[] => {
    const pct10 = toNumericValue(wages.Pct10);
    const pct25 = toNumericValue(wages.Pct25);
    const median = toNumericValue(wages.Median);
    const pct75 = toNumericValue(wages.Pct75);
    const pct90 = toNumericValue(wages.Pct90);

    if (pct10 === null || pct25 === null || median === null || pct75 === null || pct90 === null) {
        return [];
    }

    const lowerTail = Math.max(0, pct10 - Math.max(pct25 - pct10, 1));
    const upperTail = Math.max(pct90 + Math.max(pct90 - pct75, 1), pct90 + 1);

    return [
        { probability: 0, value: lowerTail },
        { probability: 0.1, value: pct10 },
        { probability: 0.25, value: pct25 },
        { probability: 0.5, value: median },
        { probability: 0.75, value: pct75 },
        { probability: 0.9, value: pct90 },
        { probability: 1, value: upperTail },
    ];
};

export const getSalaryPercentileAtValue = (
    value: number,
    wages: WageItem,
    salaryType: 'per_year' | 'per_hour' = 'per_year'
): number | undefined => {
    const anchors = getSalaryDistributionAnchors(wages, salaryType);

    if (anchors.length === 0) {
        return undefined;
    }

    return getProbabilityAtValue(value, anchors) * 100;
};
