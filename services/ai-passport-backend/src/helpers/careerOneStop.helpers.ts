export type CareerOneStopOccupation = {
    occupationDescription: string;
    OnetCode: string;
    OnetTitle: string;
};

export type OccupationDetailsOptions = {
    training?: boolean;
    interest?: boolean;
    videos?: boolean;
    tasks?: boolean;
    dwas?: boolean;
    wages?: boolean;
    alternateOnetTitles?: boolean;
    projectedEmployment?: boolean;
    ooh?: boolean;
    stateLMILinks?: boolean;
    relatedOnetTitles?: boolean;
    skills?: boolean;
    knowledge?: boolean;
    ability?: boolean;
    trainingPrograms?: boolean;
    industryEmpPattern?: boolean;
    toolsAndTechnology?: boolean;
    workValues?: boolean;
    enableMetaData?: boolean;
};

/* ---------------------------------------------
 * Root Response
 * --------------------------------------------- */

export interface OccupationDetailsResponse {
    OnetTitle: string;
    OnetCode: string;
    OnetDescription: string;

    Wages: Wages;

    BrightOutlook: 'Bright' | 'Average' | 'Below Average' | string;
    BrightOutlookCategory: string | null;
    Green: 'Yes' | 'No';

    COSVideoURL: string | null;

    EducationTraining: EducationTraining;

    Tasks: TaskItem[];
    Dwas: DwaItem[];

    AlternateTitles: string[] | null;
    RelatedOnetTitles: Record<string, string> | null;

    StFips: string;
    Location: string;

    Video: VideoItem[] | null;

    InterestDataList: ElementScore[] | null;
    SkillsDataList: ElementScore[] | null;
    KnowledgeDataList: ElementScore[] | null;
    AbilityDataList: ElementScore[] | null;

    SocInfo: SocInfo;
    Projections: Projections;

    TrainingPrograms: string[] | null;

    ToolsAndTechOccupationDetails: ToolsAndTechnologyDetails | null;

    WorkValuesOccupationDetails?: WorkValuesOccupationDetails;
}

export interface Wages {
    /** Optional metadata for this wage response; never inferred from another response. */
    Metadata?: CareerOneStopWageMetadata;
    NationalWagesList: WageItem[];
    StateWagesList: WageItem[];
    BLSAreaWagesList: WageItem[];

    WageYear: string;
    SocData: 'Yes' | 'No';

    SocWageInfo: {
        SocCode: string;
        SocTitle: string;
        SocDescription: string | null;
    };
}

/** Whitelisted fields from the provider's wage-specific MetaData.DataSource entry. */
export interface CareerOneStopWageDataSource {
    DataName?: string;
    DataSourceName?: string;
    DataSourceUrl?: string;
    DataLastUpdate?: string;
    DataVintageOrVersion?: string;
    DataDescription?: string;
    DataSourceCitation?: string;
}

export interface CareerOneStopWageMetadata {
    provider: 'CareerOneStop';
    publisher?: string;
    /** Available means one source entry was selected; individual fields may still be absent. */
    sourceStatus: 'available' | 'missing' | 'malformed' | 'ambiguous' | 'conflicting';
    /** Retained for inspection even when its association with the wages conflicts. */
    source?: CareerOneStopWageDataSource;
    currency?: {
        code: 'USD';
        origin: 'documentation';
        evidenceUrl: string;
    };
}

export interface WageItem {
    RateType: 'Hourly' | 'Annual';
    Pct10: string;
    Pct25: string;
    Median: string;
    Pct75: string;
    Pct90: string;
    StFips: string;
    Area: string;
    AreaName: string;
}

export interface EducationTraining {
    EducationType: {
        EducationLevel: string;
        Value: string;
    }[];

    EducationCode: string;
    EducationTitle: string;

    ExperienceCode: string;
    ExperienceTitle: string;

    TrainingCode: string;
    TrainingTitle: string;

    OccupationTitle: string;

    MatOccupation: {
        MatOccCode: string;
        MatOccTitle: string;
    };
}

export interface TaskItem {
    TaskDescription: string;
    TaskId: string;
    DataValue: string;
}

export interface DwaItem {
    DwaTitle: string;
    DwaId: string;
    DataValue: string;
    TaskId: string;
}

export interface ElementScore {
    ElementId: string;
    ElementName: string;
    ElementDescription: string;
    DataValue: string;
    Importance: string | null;
}

export interface SocInfo {
    SocCode: string;
    SocTitle: string;
    SocDescription: string;
}

export interface Projections {
    EstimatedYear: string;
    ProjectedYear: string;
    OccupationTitle: string;

    Projections: EmploymentProjection[];
    IndustryOccEmplt: IndustryEmployment[];
}

export interface EmploymentProjection {
    StateName: string;
    Stfips: string;
    EstimatedEmployment: string;
    ProjectedEmployment: string;
    PerCentChange: string;
    ProjectedAnnualJobOpening: string;
    EstimatedYear: string;
    ProjectedYear: string;
}

export interface IndustryEmployment {
    Industry: string;
    Pctestocc: number;
    MatInCode: string;
    PercentChange: number;
    EstimatedEmployment: number;
    NumberChanged: number;
    ProjectEmployment: number;
    IagCode: string;
}
export interface ToolsAndTechnologyDetails {
    OnetCode: string | null;
    OnetTitle: string | null;

    Tools: {
        Categories: ToolCategory[];
    };

    Technology: {
        CategoryList: TechnologyCategory[];
    };
}

export interface ToolCategory {
    Title: string;
    Examples: ToolExample[];
}

export interface ToolExample {
    Name: string;
    Hot_Technology?: 'Y' | 'N' | '';
    In_Demand?: 'Y' | 'N' | '';
}

export interface TechnologyCategory {
    Title: string;
    Examples: TechnologyExample[];
}

export interface TechnologyExample {
    Name: string;
    Hot_Technology: 'Y' | 'N';
    In_Demand: 'Y' | 'N';
}

export interface VideoItem {
    VideoCode: string;
    VideoTitle: string;
    VideoType: string;
}

export interface WorkValuesOccupationDetails {
    WorkValue: string;
    Characteristics: string[];
}
