/**
 * Pure mapping from a verifiable credential to the HCP entry made from it (LC-2419).
 * The category is computed here from the credential's own type, never taken from a
 * client or from LearnCard display metadata such as `lc:category`.
 *
 * Shared by the brain (which maps again and verifies on add) and the wallet (which builds
 * My info suggestions on the device, so credentials stay there until the person picks Add).
 * Both must compute the same source key, so there is one copy.
 */
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

/** A registered HCP category slug or a custom category URI. */
type Category = string;

/** Custom category for credentials that fit no registered one (Draft 3 §4.5: high). */
export const HCP_CREDENTIAL_CATEGORY = 'https://learncard.com/hcp/categories/credential';

export const HCP_CREDENTIAL_CATEGORY_DESCRIPTION = {
    name: 'Credentials',
    description:
        'Statements drawn from verifiable credentials the person holds, such as IDs and memberships, that fit no registered category.',
    sensitivity: 'high',
    definer: 'https://learncard.com',
} as const;

/** The wallet family a credential type belongs to; decides category and suggestion. */
export type HcpCredentialGroup =
    | 'achievement'
    | 'learning'
    | 'accomplishment'
    | 'work'
    | 'qualification'
    | 'social'
    | 'merit'
    | 'id'
    | 'membership'
    | 'family'
    | 'accommodation'
    | 'clr'
    | 'other';

type GroupRule = {
    category: Category;
    /** Offered in the backfill's suggestions; otherwise added only on demand. */
    autoSuggest: boolean;
    /** The person confirms first: health information. */
    sensitive: boolean;
};

const EDUCATION = 'education_learner_profile';
const WORK = 'work_context';

export const HCP_GROUP_RULES: Record<HcpCredentialGroup, GroupRule> = {
    achievement: { category: EDUCATION, autoSuggest: true, sensitive: false },
    learning: { category: EDUCATION, autoSuggest: true, sensitive: false },
    accomplishment: { category: EDUCATION, autoSuggest: true, sensitive: false },
    work: { category: WORK, autoSuggest: true, sensitive: false },
    qualification: { category: WORK, autoSuggest: true, sensitive: false },
    social: { category: EDUCATION, autoSuggest: false, sensitive: false },
    merit: { category: EDUCATION, autoSuggest: false, sensitive: false },
    clr: { category: EDUCATION, autoSuggest: false, sensitive: false },
    id: { category: HCP_CREDENTIAL_CATEGORY, autoSuggest: false, sensitive: false },
    membership: { category: HCP_CREDENTIAL_CATEGORY, autoSuggest: false, sensitive: false },
    family: { category: HCP_CREDENTIAL_CATEGORY, autoSuggest: false, sensitive: false },
    accommodation: { category: 'health_context', autoSuggest: false, sensitive: true },
    other: { category: HCP_CREDENTIAL_CATEGORY, autoSuggest: false, sensitive: false },
};

const ext = (names: string): string[] => names.split(' ').map(name => `ext:${name}`);

/**
 * OBv3 achievement types and VC types, by group. Mirrors the wallet's own families
 * (learn-card-base CATEGORY_MAP) for the standard and `ext:` values it knows.
 */
const TYPE_GROUPS: Record<string, HcpCredentialGroup> = Object.fromEntries(
    (
        [
            [
                'achievement',
                [
                    'Achievement',
                    'AchievementCredential',
                    'OpenBadgeCredential',
                    'Award',
                    'CommunityService',
                    'Certificate',
                    'Competency',
                    'Assessment',
                    'MicroCredential',
                    ...ext(
                        'CourseCompletion Attendance DeansList HonorsAward Fellowship LanguageProficiency Credential Language Upskilling ProfessionalCertification'
                    ),
                    'ext:Research Publication',
                ],
            ],
            [
                'learning',
                [
                    'Assignment',
                    'Degree',
                    'AssociateDegree',
                    'BachelorDegree',
                    'CertificateOfCompletion',
                    'Course',
                    'CoCurricular',
                    'Diploma',
                    'DoctoralDegree',
                    'GeneralEducationDevelopment',
                    'LearningProgram',
                    'Fieldwork',
                    'MasterDegree',
                    'ProfessionalDoctorate',
                    'QualityAssuranceCredential',
                    'ResearchDoctorate',
                    'SecondarySchoolDiploma',
                    'UniversityDegree',
                    'UniversityDegreeCredential',
                    ...ext(
                        'Class Module Program Study Training ReportCard MicroDegree Workshop Seminar Webinar Lecture Bootcamp StudyGroup TutoringSession Laboratory'
                    ),
                ],
            ],
            [
                'accomplishment',
                ext(
                    'Homework Presentation Content Practice Hacks Ideas Project Thesis Artwork Software BusinessPlan'
                ),
            ],
            [
                'work',
                [
                    ...ext(
                        'Job Club Internship Event Volunteering Freelance ResearchProject Apprenticeship Assistantship Conference SportsTeam ArtExhibition Production Volunteer Board'
                    ),
                    'ext:Study Abroad',
                ],
            ],
            [
                'qualification',
                [
                    'License',
                    'Certification',
                    'ApprenticeshipCertificate',
                    'JourneymanCertificate',
                    'MasterCertificate',
                ],
            ],
            ['social', ['Badge']],
            [
                'merit',
                ext(
                    'Archery Astronomy Chess DogCare Engineering Music NuclearScience Programming SpaceExploration WildernessSurvival'
                ),
            ],
            [
                'id',
                [
                    'PermanentResidentCard',
                    'AlumniCredential',
                    ...ext(
                        'EmployerID SchoolID CollegeID UniversityID ClubID AssociationID LibraryCard TaskforceID CommunityOfPracticeID EventID StudentID MemberID MemberNFTID DriversLicense StateOrNationalID Passport'
                    ),
                ],
            ],
            [
                'membership',
                [
                    'Membership',
                    ...ext(
                        'Group School College University Association Team Workgroup Taskforce Agency Company Organization NGO Legislative DAO Community Movement'
                    ),
                ],
            ],
            ['family', ['ext:Family']],
            [
                'accommodation',
                ext(
                    'Disability MedicalRecord PermissionSlip DietaryRequirements AllergyInformation MobilityAssistance ExamAdjustments SpecialEquipment NoteTakingServices SignLanguageInterpreter ExtendedDeadline HousingArrangement TransportationServices'
                ),
            ],
        ] as const
    ).flatMap(([group, types]) => types.map(type => [type, group]))
);

/** Self-declared, not issued to the person by someone else: never mapped. */
const SELF_DECLARED_TYPES = new Set(['ext:SelfAssignedSkills']);

export type HcpSkipReason = 'endorsement' | 'self-declared' | 'malformed';

export type HcpCredentialMapping = {
    kind: 'mapped';
    sourceKey: string;
    name: string;
    issuer: string;
    group: HcpCredentialGroup;
    category: Category;
    autoSuggest: boolean;
    sensitive: boolean;
    statement: string;
    validUntil: string | null;
    dimension: string | null;
    subjectIds: string[];
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;
const list = (value: unknown): unknown[] =>
    Array.isArray(value) ? value : value === undefined ? [] : [value];

/** Object keys sorted at every depth, so equal credentials hash equally. */
const canonical = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (isObject(value))
        return `{${Object.keys(value)
            .sort()
            .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
            .join(',')}}`;
    return JSON.stringify(value) ?? 'null';
};

/** The credential id; without one, a hash of the credential without its proof. */
export const hcpCredentialSourceKey = (credential: Json): string => {
    const id = text(credential.id);
    if (id && id.length <= 512) return id;
    const { proof: _proof, ...claims } = credential;
    return `sha256:${bytesToHex(sha256(utf8ToBytes(canonical(claims))))}`;
};

const iso = (value: unknown): string | null => {
    const raw = text(value);
    if (!raw) return null;
    const time = Date.parse(raw);
    return Number.isNaN(time) ? null : new Date(time).toISOString();
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const monthYear = (value: string | null): string | undefined => {
    if (!value) return undefined;
    const date = new Date(value);
    return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
};

/** `ext:CourseCompletion` → `Course completion`; LearnCard custom types keep their name. */
const typeLabel = (type: string): string => {
    const custom = /^ext:LCA_CUSTOM:[^:]*:(.+)$/.exec(type);
    const raw = (custom?.[1] ?? type.replace(/^ext:/, '')).replace(/_/g, ' ');
    const words = raw
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim()
        .toLowerCase();
    return words ? words[0]!.toUpperCase() + words.slice(1) : type;
};

const truncate = (value: string, max: number): string =>
    value.length <= max ? value : `${value.slice(0, max - 1).trimEnd()}…`;

const groupOf = (types: string[], achievementType: string | undefined): HcpCredentialGroup => {
    if (types.includes('ClrCredential')) return 'clr';
    // The achievement type is the specific one: unknown means other, not the VC type.
    if (achievementType) return TYPE_GROUPS[achievementType] ?? 'other';
    for (const type of types) if (TYPE_GROUPS[type]) return TYPE_GROUPS[type]!;
    return 'other';
};

/**
 * Maps a credential to the entry it would make, or says why it makes none. Pure: no
 * verification and no lookups (see service.ts for those).
 */
export const mapHcpCredential = (
    credential: unknown
): HcpCredentialMapping | { kind: 'skipped'; reason: HcpSkipReason } => {
    if (!isObject(credential)) return { kind: 'skipped', reason: 'malformed' };
    const types = list(credential.type).filter((t): t is string => typeof t === 'string');
    const subjects = list(credential.credentialSubject).filter(isObject);
    if (types.length === 0 || subjects.length === 0)
        return { kind: 'skipped', reason: 'malformed' };
    if (types.includes('EndorsementCredential')) return { kind: 'skipped', reason: 'endorsement' };

    const subject = subjects[0]!;
    const achievement = isObject(subject.achievement) ? subject.achievement : undefined;
    const achievementType = text(achievement?.achievementType);
    if (achievementType && SELF_DECLARED_TYPES.has(achievementType))
        return { kind: 'skipped', reason: 'self-declared' };

    const issuerValue = credential.issuer;
    const issuerId = isObject(issuerValue) ? text(issuerValue.id) : text(issuerValue);
    if (!issuerId) return { kind: 'skipped', reason: 'malformed' };
    const issuerName = (isObject(issuerValue) && text(issuerValue.name)) || issuerId;
    const issuerDisplayName = isObject(issuerValue) ? text(issuerValue.name) : undefined;
    // An issuer known only by a raw DID gets no "from …": a DID says nothing to the reader.
    const issuerPhrase =
        !issuerDisplayName && issuerId.startsWith('did:')
            ? ''
            : ` from ${truncate(issuerName, 300)}`;

    const subjectIds = subjects.map(s => text(s.id)).filter((id): id is string => Boolean(id));
    if (subjectIds.includes(issuerId)) return { kind: 'skipped', reason: 'self-declared' };

    const group = groupOf(types, achievementType);
    const rule = HCP_GROUP_RULES[group];
    const shownType = achievementType ?? types.find(t => t !== 'VerifiableCredential') ?? types[0]!;
    const name =
        text(credential.name) ??
        text(achievement?.name) ??
        text(subject.name) ??
        typeLabel(shownType);
    const description = text(achievement?.description) ?? text(credential.description);
    const issued = iso(credential.validFrom) ?? iso(credential.issuanceDate);
    const when = monthYear(issued);

    const statement = truncate(
        [
            `Earned "${truncate(name, 300)}" (${typeLabel(shownType)})${issuerPhrase}${when ? `, ${when}` : ''}.`,
            description ? truncate(description, 1000) : undefined,
        ]
            .filter(Boolean)
            .join(' '),
        2000
    );

    const alignment = list(achievement?.alignment).find(isObject);
    const dimension = text(alignment?.targetUrl) ?? text(achievement?.id) ?? null;

    return {
        kind: 'mapped',
        sourceKey: hcpCredentialSourceKey(credential),
        name,
        issuer: issuerName,
        group,
        ...rule,
        statement,
        validUntil: iso(credential.validUntil) ?? iso(credential.expirationDate),
        dimension: dimension && dimension.length <= 512 ? dimension : null,
        subjectIds,
    };
};
