import { isProfileFieldCategory } from '../config/profileFields';
import moment from 'moment';
import {
    UnsignedVC,
    VC,
    KnownAchievementType,
    AchievementCredentialValidator,
    UnsignedAchievementCredentialValidator,
    Image,
    Boost,
    Profile,
    VC2EvidenceValidator,
} from '@learncard/types';
import {
    LER_RS_TYPE_URI_V45,
    LEGACY_LER_RS_TYPE_URI_V44,
    LEGACY_LER_RS_TYPE_TOKEN,
} from '@learncard/ler-rs-plugin';
import { useKnownDIDRegistry } from 'learn-card-base/hooks/useRegistry';
import { SortedCredentials } from 'learn-card-base/stores/selectedCredsStore';
import { SyncCredentialsVCs } from 'learn-card-base/stores/syncSchoolStore';
import { walletStore } from 'learn-card-base/stores/walletStore';
import {
    EntryVC,
    CourseMetaVC,
    CredentialCategory,
    IndexMetadata,
} from 'learn-card-base/types/credentials';
import type { BespokeLearnCard } from 'learn-card-base/types/learn-card';
import { getSeason } from './dateHelpers';
import {
    getAchievementTypeFromCustomType,
    getCategoryTypeFromCustomType,
    isCustomBoostType,
    replaceUnderscoresWithWhiteSpace,
} from './boostCustomTypeHelpers';
import { CATEGORY_TO_SUBCATEGORY_LIST } from 'learn-card-base/components/boost/boostOptions/boostOptions';
import { LCN_APP_DID_WEB_REGEX, LCN_DID_WEB_REGEX } from 'learn-card-base/constants/regexes';
import {
    BoostCategoryOptionsEnum,
    CredentialCategoryEnum,
    boostCategoryMetadata,
} from 'learn-card-base';
import { VerifierState } from '@learncard/react';
import { getInfoFromCredential } from 'learn-card-base/components/CredentialBadge/CredentialVerificationDisplay';
import { VERIFIER_STATES } from '@learncard/react';
import { BoostCMSMediaAttachment, BoostEvidenceSpec } from 'learn-card-base/components/boost/boost';
import { getVideoMetadata } from './video.helpers';
import { getFileMetadata } from './attachment.helpers';
import { getEvidenceMimeType } from './credentials/clr/evidence';
import { getLogger } from '../logging/logger';
import { parseLcTags } from './displayTags.helpers';
import { getBespokeLearnCard } from './walletHelpers';
import { stringify } from './jsonHelpers';
const log = getLogger('credential-helpers');

type CredentialType =
    | 'MovieTicketCredential'
    | 'AlumniCredential'
    | 'PermanentResidentCard'
    // Vanilla VCDM examples types (see CREDENTIAL_TYPES.UNIVERSITY_DEGREE*).
    // Kept here so they are valid keys in CATEGORY_MAP below.
    | 'UniversityDegree'
    | 'UniversityDegreeCredential';

type KnownCredentialType = KnownAchievementType | CredentialType;

const CREDENTIAL_TYPES = {
    MOVIE_TICKET: 'MovieTicketCredential',
    ALUMNI_OF: 'AlumniCredential',
    PERM_RESIDENT: 'PermanentResidentCard',
    CERTIFIED_BOOST: 'CertifiedBoostCredential',
    LEGACY_CRED: 'LegacyOpenBadgeCredential',
    /**
     * Type used by the W3C VCDM example schema (and the bundled
     * walt.id sandbox). The formal example uses `UniversityDegreeCredential`
     * but a number of issuers in the wild (including walt.id's defaults)
     * mint the type as bare `UniversityDegree`. We accept both.
     */
    UNIVERSITY_DEGREE: 'UniversityDegreeCredential',
    UNIVERSITY_DEGREE_SHORT: 'UniversityDegree',
};

const CREDENTIAL_CONTEXTS = {
    ALUMNI_OF: 'https://playground.chapi.io/examples/alumni/alumni-v1.json',
    PERM_RESIDENT: 'https://w3id.org/citizenship/v1',
    MOVIE_TICKET: 'https://playground.chapi.io/examples/movieTicket/ticket-v1.json',
    /**
     * Canonical W3C VCDM examples context. Anything issued in this
     * shape (degree, alumniOf, etc. as plain credentialSubject fields)
     * matches the structures defined in the spec's example library:
     * https://www.w3.org/2018/credentials/examples/v1
     */
    W3C_VCDM_EXAMPLES_V1: 'https://www.w3.org/2018/credentials/examples/v1',
};

/**
 * Humanize a Pascal/Camel-case credential type into a display title.
 * `UniversityDegree` -> `University Degree`. Strips a trailing
 * `Credential` / `Card` suffix so titles read naturally as nouns
 * (`OpenBadgeCredential` -> `Open Badge`, not `Open Badge Credential`).
 * Returns `undefined` for empty input so callers can fall through.
 */
export const humanizeCredentialType = (type: string | undefined): string | undefined => {
    if (!type || typeof type !== 'string') return undefined;

    const spaced = type
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
        .trim();

    if (!spaced) return undefined;

    const stripped = spaced.replace(/\s+(Credential|Card)$/i, '').trim();
    return stripped.length > 0 ? stripped : spaced;
};

/**
 * Pick the most-specific entry from a VCDM `type` array. By spec the
 * array is `['VerifiableCredential', ...subtypes]` so the last non-VC
 * entry is the one we want for display. Returns `undefined` if the
 * array is missing or only contains the base `VerifiableCredential` type.
 */
const getMostSpecificCredentialType = (
    credentialTypes: string[] | undefined
): string | undefined => {
    if (!Array.isArray(credentialTypes)) return undefined;
    for (let i = credentialTypes.length - 1; i >= 0; i--) {
        const t = credentialTypes[i];
        if (typeof t === 'string' && t.length > 0 && t !== 'VerifiableCredential') {
            return t;
        }
    }
    return undefined;
};

const otherCredentialTypes = [
    CREDENTIAL_TYPES.MOVIE_TICKET,
    CREDENTIAL_TYPES.ALUMNI_OF,
    CREDENTIAL_TYPES.PERM_RESIDENT,
];

export const SELF_ASSIGNED_SKILLS_ACHIEVEMENT_TYPE = 'ext:SelfAssignedSkills';

export const SELF_ASSIGNED_SKILLS_BOOST_NAME = 'Self-Assigned Skills';

// obv3 achievementType spec -> https://1edtech.github.io/openbadges-specification/ob_v3p0.html#achievementtype-enumeration
// The type of achievement, for example 'Award' or 'Certification'.
// This is an extensible enumerated vocabulary. Extending the vocabulary makes use of a naming convention
// ! MUST ALIGN WITH -> learn-card-base/src/components/issueVC -> constants.ts -> { AchievementTypes }
export const CATEGORY_MAP: Record<
    KnownCredentialType | 'Student Buckcard' | `ext:${string}`,
    CredentialCategory
> = {
    Achievement: 'Achievement',
    Award: 'Achievement',
    Badge: 'Social Badge',
    CommunityService: 'Achievement',
    MovieTicketCredential: 'Achievement',

    // extending ( Achievement ) category
    Certificate: 'Achievement',
    'ext:CourseCompletion': 'Achievement',
    'ext:Attendance': 'Achievement',
    'ext:DeansList': 'Achievement',
    'ext:HonorsAward': 'Achievement',
    'ext:Research Publication': 'Achievement',
    'ext:ProfessionalCertification': 'Achievement',
    'ext:Fellowship': 'Achievement',
    'ext:LanguageProficiency': 'Achievement',

    'ext:Credential': 'Achievement',
    'ext:Language': 'Achievement',
    'ext:Upskilling': 'Achievement',

    License: 'Qualifications',
    Membership: 'ID',
    'Student Buckcard': 'ID',
    PermanentResidentCard: 'ID',
    AlumniCredential: 'ID',

    // extending ( ID ) category

    'ext:EmployerID': 'ID',
    'ext:SchoolID': 'ID',
    'ext:CollegeID': 'ID',
    'ext:UniversityID': 'ID',
    'ext:ClubID': 'ID',
    'ext:AssociationID': 'ID',
    'ext:LibraryCard': 'ID',
    'ext:TaskforceID': 'ID',
    'ext:CommunityOfPracticeID': 'ID',
    'ext:EventID': 'ID',

    'ext:StudentID': 'ID',
    'ext:MemberID': 'ID',
    'ext:MemberNFTID': 'ID',
    'ext:DriversLicense': 'ID',
    'ext:StateOrNationalID': 'ID',
    'ext:Passport': 'ID',

    ApprenticeshipCertificate: 'Qualifications',
    JourneymanCertificate: 'Qualifications',
    MasterCertificate: 'Qualifications',

    // extending { Work History } category
    'ext:Job': 'Work History',
    'ext:Club': 'Work History',
    'ext:Internship': 'Work History',
    'ext:Event': 'Work History',
    'ext:Volunteering': 'Work History',
    'ext:Freelance': 'Work History',
    'ext:ResearchProject': 'Work History',
    'ext:Study Abroad': 'Work History',
    'ext:Apprenticeship': 'Work History',
    'ext:Assistantship': 'Work History',
    'ext:Conference': 'Work History',
    'ext:SportsTeam': 'Work History',
    'ext:ArtExhibition': 'Work History',
    'ext:Production': 'Work History',

    'ext:Volunteer': 'Work History',
    'ext:Board': 'Work History',

    Assignment: 'Learning History',
    Degree: 'Learning History',
    AssociateDegree: 'Learning History',
    BachelorDegree: 'Learning History',
    CertificateOfCompletion: 'Learning History',
    Course: 'Learning History',
    CoCurricular: 'Learning History',
    Diploma: 'Learning History',
    DoctoralDegree: 'Learning History',
    GeneralEducationDevelopment: 'Learning History',
    LearningProgram: 'Learning History',

    // extending ( Learning History ) category
    'ext:Class': 'Learning History',
    'ext:Module': 'Learning History',
    'ext:Program': 'Learning History',
    'ext:Study': 'Learning History',
    'ext:Training': 'Learning History',
    'ext:ReportCard': 'Learning History',
    'ext:MicroDegree': 'Learning History',
    'ext:Workshop': 'Learning History',
    'ext:Seminar': 'Learning History',
    'ext:Webinar': 'Learning History',
    'ext:Lecture': 'Learning History',
    'ext:Bootcamp': 'Learning History',
    'ext:StudyGroup': 'Learning History',
    'ext:TutoringSession': 'Learning History',
    'ext:Laboratory': 'Learning History',
    Fieldwork: 'Learning History',

    Competency: 'Achievement',
    Assessment: 'Achievement',
    Certification: 'Qualifications',
    MicroCredential: 'Achievement',

    MasterDegree: 'Learning History',
    ProfessionalDoctorate: 'Learning History',
    QualityAssuranceCredential: 'Learning History',
    ResearchDoctorate: 'Learning History',
    SecondarySchoolDiploma: 'Learning History',

    // Vanilla VCDM examples (walt.id sandbox, W3C VCDM examples context).
    // A degree is first and foremost an academic record, so it lives in
    // 'Studies' (Learning History) rather than the generic 'Achievement'
    // bucket where one-off awards and badges reside.
    UniversityDegree: 'Learning History',
    UniversityDegreeCredential: 'Learning History',

    // extending ( Social Badge ) category
    'ext:Opportunist': 'Social Badge',
    'ext:Risktaker': 'Social Badge',
    'ext:CoolCat': 'Social Badge',
    'ext:Tastemaker': 'Social Badge',
    'ext:Trailblazer': 'Social Badge',
    'ext:Influencer': 'Social Badge',
    'ext:Connector': 'Social Badge',
    'ext:Maven': 'Social Badge',
    'ext:Trendsetter': 'Social Badge',
    'ext:Organizer': 'Social Badge',
    'ext:Moderator': 'Social Badge',
    'ext:Leader': 'Social Badge',
    'ext:Catalyst': 'Social Badge',
    'ext:Expert': 'Social Badge',
    'ext:Enthusiast': 'Social Badge',
    'ext:Ambassador': 'Social Badge',
    'ext:Aficionado': 'Social Badge',
    'ext:Psychic': 'Social Badge',
    'ext:Magician': 'Social Badge',
    'ext:Charmer': 'Social Badge',
    'ext:Cowboy': 'Social Badge',
    'ext:Perfectionist': 'Social Badge',
    'ext:Enabler': 'Social Badge',
    'ext:Maverick': 'Social Badge',
    'ext:Informer': 'Social Badge',
    'ext:Wanderer': 'Social Badge',
    'ext:Propagator': 'Social Badge',
    'ext:HotShot': 'Social Badge',
    'ext:Sage': 'Social Badge',
    'ext:ChangeMaker': 'Social Badge',
    'ext:Challenger': 'Social Badge',
    'ext:TeamPlayer': 'Social Badge',
    'ext:Star': 'Social Badge',
    'ext:PartyAnimal': 'Social Badge',
    'ext:TroubleMaker': 'Social Badge',
    'ext:PartyPlanner': 'Social Badge',
    'ext:ChallengeMaker': 'Social Badge',
    'ext:Promoter': 'Social Badge',
    'ext:Doer': 'Social Badge',
    'ext:Entertainer': 'Social Badge',
    'ext:Connoisseur': 'Social Badge',

    // ScoutPass official Badges
    'ext:Adventurer': 'Social Badge',
    'ext:Unifier': 'Social Badge',
    'ext:Protector': 'Social Badge',
    'ext:Jester': 'Social Badge',
    'ext:Survivor': 'Social Badge',
    'ext:KnotMaster': 'Social Badge',
    // 'ext:ChangeMaker': 'Social Badge', // duplicate
    'ext:Diplomat': 'Social Badge',
    'ext:Optimist': 'Social Badge',
    'ext:MosquitoMagnet': 'Social Badge',
    'ext:Resilient': 'Social Badge',
    'ext:Stylist': 'Social Badge',
    'ext:Samaritan': 'Social Badge',
    'ext:Innovator': 'Social Badge',
    'ext:Prankster': 'Social Badge',
    'ext:Inspirer': 'Social Badge',
    // 'ext:Organizer': 'Social Badge', // duplicate
    'ext:Supporter': 'Social Badge',
    'ext:Rested': 'Social Badge',
    'ext:Celebrator': 'Social Badge',
    'ext:Trustworthy': 'Social Badge',
    'ext:KStar': 'Social Badge',
    // 'ext:Connector': 'Social Badge', // duplicate
    'ext:Polyglot': 'Social Badge',
    'ext:Trader': 'Social Badge',
    'ext:Bouncy': 'Social Badge', // ! deprecated
    'ext:FunMaker': 'Social Badge',
    'ext:TentMate': 'Social Badge',
    'ext:PackMaster': 'Social Badge',
    'ext:LaterBird': 'Social Badge',
    'ext:Snoozer': 'Social Badge',
    'ext:SubHero': 'Social Badge',
    // 'ext:Connoisseur': 'Social Badge', // duplicate
    'ext:SnoreMaster': 'Social Badge',
    'ext:Insomniac': 'Social Badge',
    'ext:EarlyBird': 'Social Badge',
    'ext:Chef': 'Social Badge',
    'ext:Griller': 'Social Badge',
    'ext:Foodie': 'Social Badge',
    'ext:Hydrator': 'Social Badge',
    'ext:Rescuer': 'Social Badge',
    'ext:ScoutInfluencer': 'Social Badge',
    'ext:SnapchatScout': 'Social Badge',
    'ext:InstaGuru': 'Social Badge',
    'ext:TickTrendSetter': 'Social Badge',

    // extending ( Social Badge ) category
    'ext:Group': 'Membership',
    // 'ext:Project': 'Membership', // duplicate
    // 'ext:Class': 'Membership', // duplicate
    'ext:School': 'Membership',
    'ext:College': 'Membership',
    'ext:University': 'Membership',
    'ext:Association': 'Membership',
    'ext:Team': 'Membership',
    'ext:Workgroup': 'Membership',
    'ext:Taskforce': 'Membership',
    'ext:Agency': 'Membership',
    'ext:Company': 'Membership',
    'ext:Organization': 'Membership',
    'ext:NGO': 'Membership',
    'ext:Legislative': 'Membership',
    'ext:DAO': 'Membership',
    'ext:Community': 'Membership',
    'ext:Movement': 'Membership',
    // 'ext:Club': 'Membership', // duplicate

    // troops 2.0 ID categories
    'ext:GlobalID': 'Global Admin ID',
    'ext:NetworkID': 'National Network Admin ID',
    'ext:TroopID': 'Troop Leader ID',
    'ext:ScoutID': 'Scout ID',
    // troops 2.0 ID categories

    // extending ( Accomplishment ) category
    'ext:Homework': 'Accomplishment',
    'ext:Presentation': 'Accomplishment',
    'ext:Content': 'Accomplishment',
    'ext:Practice': 'Accomplishment',
    'ext:Hacks': 'Accomplishment',
    'ext:Ideas': 'Accomplishment',
    'ext:Project': 'Accomplishment',
    'ext:Thesis': 'Accomplishment',
    'ext:Artwork': 'Accomplishment',
    'ext:Software': 'Accomplishment',
    'ext:BusinessPlan': 'Accomplishment',

    // extending ( Accommodation ) category
    'ext:Disability': 'Accommodation',
    'ext:MedicalRecord': 'Accommodation',
    'ext:PermissionSlip': 'Accommodation',
    'ext:DietaryRequirements': 'Accommodation',
    'ext:AllergyInformation': 'Accommodation',
    'ext:MobilityAssistance': 'Accommodation',
    'ext:ExamAdjustments': 'Accommodation',
    'ext:SpecialEquipment': 'Accommodation',
    'ext:NoteTakingServices': 'Accommodation',
    'ext:SignLanguageInterpreter': 'Accommodation',
    'ext:ExtendedDeadline': 'Accommodation',
    'ext:HousingArrangement': 'Accommodation',
    'ext:TransportationServices': 'Accommodation',

    // extending { Merit Badges } category
    'ext:Archery': 'Merit Badge',
    'ext:Astronomy': 'Merit Badge',
    'ext:Chess': 'Merit Badge',
    'ext:DogCare': 'Merit Badge',
    'ext:Engineering': 'Merit Badge',
    'ext:Music': 'Merit Badge',
    'ext:NuclearScience': 'Merit Badge',
    'ext:Programming': 'Merit Badge',
    'ext:SpaceExploration': 'Merit Badge',
    'ext:WildernessSurvival': 'Merit Badge',

    'ext:Family': 'Family',

    [SELF_ASSIGNED_SKILLS_ACHIEVEMENT_TYPE]: 'Skill', // ext:SelfAssignedSkills
};

// unwrapBoost helper returns inner vc of boost or if normal vc returns vc
export const unwrapBoostCredential = (vc?: VC | UnsignedVC) => {
    if (
        Array.isArray(vc?.type) &&
        vc.type.includes('CertifiedBoostCredential') &&
        vc.boostCredential
    ) {
        return vc.boostCredential;
    } else {
        return vc;
    }
};

export const isBoostCredential = (vc: VC | UnsignedVC) => {
    if (
        Array.isArray(vc?.type) &&
        vc.type.includes('CertifiedBoostCredential') &&
        vc.boostCredential
    ) {
        return true;
    } else {
        return false;
    }
};

export const isClrCredential = (vc: VC | UnsignedVC) => {
    return Array.isArray(vc?.type) && vc.type.includes('ClrCredential');
};
export const isEndorsementCredential = (vc: VC | UnsignedVC) => {
    return vc?.type?.includes('EndorsementCredential');
};

export const getClrLinkedCredentials = (vc: any) => {
    return vc?.credentialSubject?.verifiableCredential || [];
};

export const getClrLinkedCredentialCounts = (vc: any) => {
    return Array.isArray(vc?.credentialSubject?.verifiableCredential)
        ? vc?.credentialSubject?.verifiableCredential?.length
        : 0;
};

export const getIssuerImageNonBoost = (vc: VC | UnsignedVC) => {
    if (vc?.issuer?.image) return vc.issuer.image;

    return;
};

export const getIssuerNameNonBoost = (vc: VC | UnsignedVC) => {
    if (vc?.issuer?.name) {
        return vc.issuer.name;
    }
    if (vc?.issuer?.id) {
        return vc?.issuer?.id;
    }

    if (vc?.issuer?.url) {
        return vc?.issuer?.url;
    }
    return;
};

//copied from react/learncard as these helpers are not exported currrently

export const getImageFromImage = (image: Image): string => {
    if (typeof image === 'string') return image;

    return image.id ?? '';
};

//copied from react/learncard as these helpers are not exported currrently
export const getNameFromProfile = (profile: Profile): string => {
    if (typeof profile === 'string') return profile;

    return profile.name || profile.displayName || '';
};

//copied from react/learncard as these helpers are not exported currrently
export const getImageFromProfile = (profile: Profile): string => {
    if (typeof profile === 'string') return '';

    return getImageFromImage(profile.image ?? '');
};

export const getVerifierState = (credential: VC | UnsignedVC) => {
    const {
        // oxlint-disable-next-line no-unused-vars
        title = '',
        // oxlint-disable-next-line no-unused-vars
        createdAt,
        issuer: _issuer = '',
        issuee: _issuee = '',
        credentialSubject,
    } = getInfoFromCredential(credential as VC, 'MMM dd, yyyy', { uppercaseDate: false });
    const profileID =
        typeof credential?.issuer === 'string' ? credential.issuer : credential?.issuer?.id;
    const { data: knownDIDRegistry } = useKnownDIDRegistry(profileID);

    const issuerDid =
        typeof credential.issuer === 'string' ? credential.issuer : credential.issuer.id;

    let verifierState: VerifierState;
    if (credentialSubject?.id === issuerDid && issuerDid && issuerDid !== 'did:example:123') {
        // the extra "&& issuerDid" is so that the credential preview doesn't say "Self Verified"
        // the did:example:123 condition is so that we don't show this status from the Manage Boosts tab
        verifierState = VERIFIER_STATES.selfVerified;
    } else {
        if (knownDIDRegistry?.source === 'trusted') {
            verifierState = VERIFIER_STATES.trustedVerifier;
        } else if (knownDIDRegistry?.source === 'untrusted') {
            verifierState = VERIFIER_STATES.untrustedVerifier;
        } else if (knownDIDRegistry?.source === 'unknown') {
            verifierState = VERIFIER_STATES.unknownVerifier;
        } else {
            verifierState = VERIFIER_STATES.unknownVerifier;
        }
    }

    return verifierState;
};

export const getDefaultCategoryForCredential = (
    credential: VC | UnsignedVC,
    options?: { skipValidation?: boolean }
): CredentialCategory => {
    const _credential = unwrapBoostCredential(credential);

    if (
        Array.isArray(_credential?.type) &&
        _credential.type.includes('VerifiableData') &&
        !Array.isArray(_credential.credentialSubject)
    ) {
        const key = _credential.credentialSubject?.dataKey;
        const issuer =
            typeof _credential.issuer === 'string' ? _credential.issuer : _credential.issuer?.id;
        if (
            typeof issuer === 'string' &&
            issuer.startsWith('did:') &&
            issuer === _credential.credentialSubject?.id &&
            isProfileFieldCategory(key)
        )
            return key as CredentialCategory;
    }

    // An explicit `lc:category` display-hint tag is a deliberate issuer choice and takes priority over all type inference below.
    const lcCategory = parseLcTags(getCredentialSubjectAchievement(_credential)?.tag).category;
    if (lcCategory && !lcCategory.startsWith('VerifiableData:'))
        return lcCategory as CredentialCategory;

    // course meta VC is a metaversity specific case for now
    if (isCourseMetaVC(_credential)) return 'Learning History';
    if (isEntryVC(_credential) && _credential.id.split('|')[0] === 'course') return 'Hidden';

    const verificationResult = UnsignedAchievementCredentialValidator.or(
        AchievementCredentialValidator
    ).safeParse(_credential);

    // Ai passport credentials
    try {
        if ('summaryInfo' in _credential) return 'AI Summary';
        if ('topicInfo' in _credential) return 'AI Topic';
        if ('learningPathway' in _credential) return 'AI Pathway';
        if ('assessment' in _credential) return 'AI Assessment';
    } catch (error) {
        log.debug(error);
    }

    const _isClrCredential = isClrCredential(_credential);
    const verifiableCredential = _credential?.credentialSubject?.verifiableCredential;
    if (
        _isClrCredential &&
        Array.isArray(verifiableCredential) &&
        verifiableCredential.length === 1
    ) {
        return CATEGORY_MAP[
            verifiableCredential[0]?.credentialSubject?.achievement?.achievementType
        ];
    } else if (
        _isClrCredential &&
        Array.isArray(verifiableCredential) &&
        verifiableCredential.length > 1
    ) {
        return 'Learning History';
    }

    // Vanilla VCDM type-based routing.
    // Before short-circuiting non-OBv3 credentials to 'Achievement', try
    // to match any entry of the credential's `type[]` against CATEGORY_MAP.
    // This lets well-known VCDM shapes (e.g. W3C examples `UniversityDegree`)
    // land in the correct category rather than being lumped under
    // 'Achievement' by default. Walks the array from most-specific to
    // least-specific and skips the base `VerifiableCredential` entry.
    const credentialTypes = _credential?.type;
    if (Array.isArray(credentialTypes)) {
        for (let i = credentialTypes.length - 1; i >= 0; i--) {
            const t = credentialTypes[i];
            if (typeof t !== 'string' || t === 'VerifiableCredential') continue;
            const mapped = (CATEGORY_MAP as Record<string, CredentialCategory>)[t];
            if (mapped) return mapped;
        }
    }

    // Strict validation can fail for reasons unrelated to categorization — e.g. a
    // reusable template whose numeric field holds a `{{mustache}}` placeholder, or
    // an LER embedded credential without full @context. In those cases the
    // achievementType is still the canonical category signal, so fall back to it
    // rather than discarding it and defaulting everything to Achievement.
    if (!verificationResult.success) {
        const fallbackAchievementType = Array.isArray(_credential?.credentialSubject)
            ? _credential.credentialSubject[0]?.achievement?.achievementType
            : _credential?.credentialSubject?.achievement?.achievementType;
        if (fallbackAchievementType && CATEGORY_MAP[fallbackAchievementType]) {
            return CATEGORY_MAP[fallbackAchievementType];
        }
        return 'Achievement';
    }

    const vc = verificationResult.data;
    const achievementType = Array.isArray(vc?.credentialSubject)
        ? vc.credentialSubject[0]?.achievement?.achievementType
        : vc?.credentialSubject?.achievement?.achievementType;

    // if there is no achievementType, default to Achievement
    if (!achievementType) return 'Achievement';

    if (otherCredentialTypes.includes(vc?.type[1])) {
        return CATEGORY_MAP[vc?.type[1]];
    }

    // handles custom boost types
    if (isCustomBoostType(achievementType)) {
        const customBoostCategory = getCategoryTypeFromCustomType?.(achievementType);
        return customBoostCategory;
    }

    // handle mapping an achievementType to a category
    const mappedAchievementType = CATEGORY_MAP[achievementType];
    // if the achievementType was mapped correctly , return its category
    if (mappedAchievementType) return mappedAchievementType;
    // if there is no valid achievementType mapping, default to Achievement
    return 'Achievement';
};

export const getUrlFromImage = (image: Image): string => {
    if (typeof image === 'string') return image;

    return image?.id;
};

export const getAchievementType = (vc: VC | Boost) => {
    // if (!vc) throw new Error('VC is required');

    const credentialSubject = getCredentialSubject(vc);

    const achievementType = Array.isArray(credentialSubject)
        ? credentialSubject[0]?.achievement?.achievementType
        : credentialSubject?.achievement?.achievementType;

    return achievementType ?? 'Achievement';
};

export const getCredentialSubjectAchievement = (credential: UnsignedVC) => {
    const credentialSubject = getCredentialSubject(credential);
    const achievement = Array.isArray(credentialSubject?.achievement)
        ? credentialSubject?.achievement[0]
        : credentialSubject?.achievement;

    return achievement;
};

export const getCredentialSubject = (credential: UnsignedVC) => {
    if (!credential) return;
    if (
        Array.isArray(credential.type) &&
        credential.type.includes(CREDENTIAL_TYPES.CERTIFIED_BOOST)
    ) {
        credential = credential?.boostCredential;
    }
    const credentialSubject = Array.isArray(credential?.credentialSubject)
        ? credential?.credentialSubject[0]
        : credential?.credentialSubject;

    return credentialSubject;
};

export const getCredentialSubjectAchievementData = (credential: UnsignedVC) => {
    let description, criteria, alignment;
    const credentialSubject = getCredentialSubject(credential);

    let achievementSubject;
    if (Array.isArray(credentialSubject?.achievementSubject)) {
        achievementSubject = credentialSubject.achievementSubject[0];
    } else {
        achievementSubject = credentialSubject?.achievementSubject;
    }

    const credentialDescription = credential?.description;
    const achievementSubjectDescription = achievementSubject?.description;

    if (credential?.type?.includes(CREDENTIAL_TYPES.LEGACY_CRED)) {
        description = credential?.legacyAssertion?.badge?.description;
        criteria = credential?.legacyAssertion?.badge?.narrative;
        alignment = credential?.legacyAssertion?.badge?.alignment;
    } else {
        const achievement = getCredentialSubjectAchievement(credential);
        if (credentialDescription !== undefined && credentialDescription !== null) {
            description = credentialDescription;
        } else if (
            achievementSubjectDescription !== undefined &&
            achievementSubjectDescription !== null
        ) {
            description = achievementSubjectDescription;
        } else {
            description = achievement?.description;
        }
        criteria = achievement?.criteria?.narrative;
        alignment = achievement?.alignment;
    }

    return {
        description,
        criteria,
        alignment,
    };
};

export const getSubjectImage = (credential: UnsignedVC) => {
    const subject = credential?.credentialSubject;

    if (!subject) return undefined;

    // handle array of subjects (rare but possible)
    const firstSubject = Array.isArray(subject) ? subject[0] : subject;

    if (typeof firstSubject?.image === 'string') {
        return firstSubject?.image;
    }

    if (typeof firstSubject?.image?.id === 'string') {
        return firstSubject?.image?.id;
    }

    return undefined;
};

export const getCredentialSubjectName = (credential: UnsignedVC) => {
    const credentialSubject = getCredentialSubject(credential);

    if (typeof credentialSubject?.name === 'string') return credentialSubject?.name;

    return credentialSubject?.id;
};

export const getIssuer = (credential: UnsignedVC) => {
    if (!credential) return;
    if (credential.type?.includes(CREDENTIAL_TYPES.CERTIFIED_BOOST)) {
        credential = credential.boostCredential;
    }

    return credential.issuer;
};

export const getIssuerDid = (credential: UnsignedVC) => {
    const issuer = getIssuer(credential);

    return typeof issuer === 'string' ? issuer : issuer?.id;
};

export const getIssuerName = (credential: UnsignedVC) => {
    const issuer = getIssuer(credential);

    return typeof issuer === 'string' ? issuer : issuer?.name;
};

export const getIssuerImage = (credential: UnsignedVC) => {
    const issuer = getIssuer(credential);
    if (typeof issuer !== 'string') {
        if (typeof issuer?.image === 'string') return issuer.image;
        if (typeof issuer?.image?.id === 'string') return issuer.image.id;
    }

    return undefined;
};

export const getProfileIdFromLCNDidWeb = (did?: string) => {
    return did?.match(LCN_DID_WEB_REGEX)?.[2];
};

export const getAppSlugFromDidWeb = (did?: string) => {
    return did?.match(LCN_APP_DID_WEB_REGEX)?.[1];
};

// Re-export isAppDidWeb from @learncard/helpers to maintain single source of truth
export { isAppDidWeb } from '@learncard/helpers';
export const getFallBackImage = (credCategory: string) => {
    if (credCategory === 'Skill') return 'https://cdn.filestackcontent.com/pzfIWTKQTAuuzvLrySGX';
    if (credCategory === 'Experiences')
        return 'https://cdn.filestackcontent.com/5r2T383T0mic3wrSbi3W';
    if (credCategory === 'ID') return 'https://cdn.filestackcontent.com/6uMNvtjIQwG1MmLeL5dH';
    if (credCategory === 'Achievement')
        return 'https://cdn.filestackcontent.com/Y9DCbjt6Q0CccrCDX46I';
    if (credCategory === 'Work History')
        return 'https://cdn.filestackcontent.com/5r2T383T0mic3wrSbi3W';
    if (credCategory === 'Social Badge')
        return 'https://cdn.filestackcontent.com/DRPwxXjSWKl6TTkd2OCF';
    if (credCategory === 'Learning History')
        return 'https://cdn.filestackcontent.com/OSTqZlxSCe6B62jwPm7O';
    if (credCategory === 'Accomplishment')
        return 'https://cdn.filestackcontent.com/F9yva92WQ0CPisIeQRmr';
    if (credCategory === 'Accommodation')
        return 'https://cdn.filestackcontent.com/cHt9WgJQdCMWMnLFFQh1';
    if (credCategory === 'Membership')
        return 'https://cdn.filestackcontent.com/EwXi4MnoT6eDgM6cmJuH';
    if (credCategory === 'Course') return 'https://cdn.filestackcontent.com/zBtHw5EqTJDb5r6Pw7cg';
    if (credCategory === 'Job') return 'https://cdn.filestackcontent.com/2eR985mSrur9mK4V4mzQ';
    if (credCategory === 'Family') return 'https://cdn.filestackcontent.com/9HELycBJSKGEhQtiu9Is';
};

export const getImageUrlFromCredential = (
    credential: VC,
    credCategory?: string
): string | undefined => {
    const credSubject = getCredentialSubject(credential);

    // Try to get image from various sources in order of preference
    let imgSrc: string | undefined;

    if (credential?.type?.includes(CREDENTIAL_TYPES.LEGACY_CRED)) {
        const image = credential.legacyAssertion?.image;

        if (typeof image === 'string') return image;
        if (image?.id) return image.id;
        if (!image && credCategory) {
            return getFallBackImage(credCategory);
        }
        return '';
    }

    if (credential?.image) {
        imgSrc = credential.image;
    } else if (credSubject?.image) {
        imgSrc = credSubject.image;
    } else if (Array.isArray(credSubject?.achievement)) {
        imgSrc = credSubject.achievement[0]?.image;
    } else if (credSubject?.achievement?.image) {
        imgSrc = credSubject?.achievement?.image;
    } else if (credential?.issuer?.image) {
        imgSrc = credential?.issuer?.image;
    }

    // Convert the found image to URL if it exists
    const imgUrl = getUrlFromImage(imgSrc);

    // If no image URL was found and we have a category, use fallback
    if (!imgUrl && credCategory) {
        return getFallBackImage(credCategory);
    }

    return imgUrl;
};

/**
 * Checks if a credential is a LER-RS (Resume Builder) credential by inspecting
 * the credential's type array and credentialSubject type fields.
 */
export const isResumeBuilderCredential = (credential: VC): boolean => {
    const LER_RS_TYPES = [
        LEGACY_LER_RS_TYPE_TOKEN,
        LEGACY_LER_RS_TYPE_URI_V44,
        LER_RS_TYPE_URI_V45,
    ];

    const typeList = Array.isArray(credential?.type) ? credential.type : [credential?.type];
    if (typeList.some(type => typeof type === 'string' && LER_RS_TYPES.includes(type))) {
        return true;
    }

    const credentialSubject = getCredentialSubject(credential);
    if (!credentialSubject) return false;

    const inlineType = credentialSubject.type;
    if (typeof inlineType === 'string' && LER_RS_TYPES.includes(inlineType)) {
        return true;
    }

    const nestedType = (credentialSubject.lerrsType as Record<string, unknown> | undefined)?.type;
    return typeof nestedType === 'string' && LER_RS_TYPES.includes(nestedType);
};

export const getCredentialName = (credential: VC): string => {
    const credentialTypes = getCredentialType(credential);
    const name = getPotentialNameFieldsFromType(credentialTypes, credential);
    const credentialSubjectAchievementName = getCredentialSubject(credential)?.achievement?.name;

    // Generic VCDM-shape fallback: humanize the most-specific entry of
    // the `type` array so a credential without an explicit `name` or
    // `achievement.name` still gets a sensible title rather than being
    // rendered nameless. Critical for vanilla VCDM credentials issued
    // via OID4VCI by issuers that don't ship a learncard-flavored
    // achievement payload (e.g. the walt.id sandbox `UniversityDegree`).
    const humanizedType = humanizeCredentialType(getMostSpecificCredentialType(credentialTypes));

    return (
        credential?.name ||
        name ||
        credentialSubjectAchievementName ||
        (isResumeBuilderCredential(credential) ? 'Resume Builder' : humanizedType) ||
        ''
    );
};

export const getCredentialType = (credential: VC) => {
    return credential?.type;
};

export const getPotentialNameFieldsFromType = (credentialTypes: string[], credential: VC) => {
    let name;
    const credentialSubject = getCredentialSubject(credential);
    if (credentialTypes?.includes(CREDENTIAL_TYPES.MOVIE_TICKET)) {
        name =
            // oxlint-disable-next-line no-constant-binary-expression
            `${credentialSubject?.owns?.type} ${credentialSubject?.owns?.ticketNumber}` ||
            credential?.description;
    }
    if (credentialTypes?.includes(CREDENTIAL_TYPES.CERTIFIED_BOOST)) {
        name = credentialSubject?.achievement?.name;
    }
    if (credentialTypes?.includes(CREDENTIAL_TYPES.LEGACY_CRED)) {
        name = credential?.legacyAssertion?.badge?.name || 'Open Badge';
    }
    // W3C VCDM examples shape: claims live under credentialSubject.degree
    // (e.g. {type: 'BachelorDegree', name: 'Bachelor of Science and Arts'}).
    // Prefer the explicit degree name; if absent, leave undefined so the
    // generic type-name fallback in `getCredentialName` picks up
    // `UniversityDegree` -> `University Degree`.
    if (
        credentialTypes?.includes(CREDENTIAL_TYPES.UNIVERSITY_DEGREE) ||
        credentialTypes?.includes(CREDENTIAL_TYPES.UNIVERSITY_DEGREE_SHORT)
    ) {
        const degreeName = credentialSubject?.degree?.name;
        if (typeof degreeName === 'string' && degreeName.length > 0) {
            name = degreeName;
        }
    }
    return name;
};

export type DetailsFieldType = {
    fieldName: string;
    fieldValue: string;
};

const generateFieldDisplayObj = (
    fieldName: string,
    fieldValue: string
): DetailsFieldType | undefined => {
    if (!fieldName || !fieldValue) return;
    return {
        fieldName,
        fieldValue,
    };
};

// todo rewrite to use fields from a defined schema for these credential types
export const getDetailsFromCredential = (credential: VC) => {
    let detailFieldsData = <any>[];
    const credentialSubject = getCredentialSubject(credential);
    const _credentialTypes = getCredentialType(credential);
    const credentialContexts = credential?.['@context'];

    //default case
    const defaultDesc = generateFieldDisplayObj(
        'Description',
        credential?.details || credentialSubject?.achievement?.description
    );
    const defaultIssuer = generateFieldDisplayObj(
        'Issuer',
        credential?.issuer?.name || credential?.issuer?.id || credential?.issuer?.toString()
    );
    const defaultCriteria = generateFieldDisplayObj(
        'Criteria',
        credentialSubject?.achievement?.criteria?.narrative
    );
    detailFieldsData = [defaultDesc, defaultIssuer, defaultCriteria];

    // MOVIE TICKET
    if (credentialContexts?.includes(CREDENTIAL_CONTEXTS.MOVIE_TICKET)) {
        const description = generateFieldDisplayObj('Description', credential?.description);
        const ticketNumber = generateFieldDisplayObj(
            'Ticket Number',
            credentialSubject?.owns?.ticketNumber
        );
        const ticketDate = generateFieldDisplayObj(
            'Ticket Date',
            credentialSubject?.owns?.startDate
        );
        detailFieldsData = [description, ticketNumber, ticketDate, defaultIssuer];
    }

    // PERMANENT RESIDENT
    if (credentialContexts?.includes(CREDENTIAL_CONTEXTS.PERM_RESIDENT)) {
        const description = generateFieldDisplayObj('Description', credential?.description);
        const identifier = generateFieldDisplayObj('Identifier', credential?.identifier);
        const expirationDate = generateFieldDisplayObj(
            'Expiration Date',
            credential?.expirationDate
        );
        const subjectName = generateFieldDisplayObj(
            'Name',
            `${credentialSubject?.givenName} ${credentialSubject?.familyName}`
        );
        detailFieldsData = [identifier, description, expirationDate, subjectName];
    }

    // ALUMNI CREDENTIAL
    if (credentialContexts?.includes(CREDENTIAL_CONTEXTS.ALUMNI_OF)) {
        const description = generateFieldDisplayObj('Description', credential?.description);
        const issuanceDate = generateFieldDisplayObj('Issue Date', credential?.issuanceDate);
        const alumniOf = generateFieldDisplayObj(
            'Alumni Of',
            `${credentialSubject?.alumniOf?.name}`
        );
        detailFieldsData = [description, issuanceDate, alumniOf, defaultIssuer];
    }

    // UNIVERSITY DEGREE (W3C VCDM examples)
    // Surfaces the `degree.name` and a humanized `degree.type` so the
    // details modal reads as `Degree | Bachelor of Science and Arts`,
    // `Degree Type | Bachelor Degree` rather than falling back to the
    // generic Description/Criteria triplet (which would all be empty for
    // this shape).
    const isUniversityDegreeShape =
        credentialContexts?.includes(CREDENTIAL_CONTEXTS.W3C_VCDM_EXAMPLES_V1) &&
        (_credentialTypes?.includes(CREDENTIAL_TYPES.UNIVERSITY_DEGREE) ||
            _credentialTypes?.includes(CREDENTIAL_TYPES.UNIVERSITY_DEGREE_SHORT));
    if (isUniversityDegreeShape) {
        const degreeName = generateFieldDisplayObj('Degree', credentialSubject?.degree?.name);
        const degreeType = generateFieldDisplayObj(
            'Degree Type',
            humanizeCredentialType(credentialSubject?.degree?.type)
        );
        const issuanceDate = generateFieldDisplayObj('Issue Date', credential?.issuanceDate);
        detailFieldsData = [degreeName, degreeType, issuanceDate, defaultIssuer];
    }

    return detailFieldsData;
};

// used to reshape raw credential list into object
// with keys being achievement type with an array of those type vcs
// ** This has logic that's Metaversity specific
export const getSortedCredentials = async (credentials: VC[]) => {
    const sortedCredentials: SyncCredentialsVCs = {
        ids: [],
        courses: [],
        courseEntries: [],
        achievements: [],
        skills: [],
        socialBadges: [],
        workHistory: [],
        memberships: [],
        qualifications: [],
        families: [],
    };

    if (credentials) {
        // sort credentials by credential category
        await Promise.all(
            credentials.map(async vc => {
                const category = getDefaultCategoryForCredential(vc);

                if (isCourseMetaVC(vc)) sortedCredentials.courses.push(vc);
                if (vc.id?.split('|')[0] === 'course' && isEntryVC(vc)) {
                    sortedCredentials.courseEntries.push(vc);
                }
                if (category === 'Skill') sortedCredentials.skills.push(vc);
                if (category === 'ID') sortedCredentials.ids.push(vc);
                if (category === 'Achievement') sortedCredentials.achievements.push(vc);
                if (category === 'Work History') sortedCredentials.workHistory.push(vc);
                if (category === CredentialCategoryEnum.qualifications)
                    sortedCredentials.qualifications.push(vc);
                if (category === 'Social Badge') sortedCredentials.socialBadges.push(vc);
                if (category === 'Membership') sortedCredentials.memberships.push(vc);
                if (category === 'Accomplishment') sortedCredentials.memberships.push(vc);
                if (category === 'Accommodation') sortedCredentials.memberships.push(vc);
                if (category === 'Family') sortedCredentials.families.push(vc);
            })
        );
    }

    return sortedCredentials;
};

export const getAllSortedCredentials = async (
    credentials: VC[],
    resolveCategory: (credential: VC) => Promise<string> | string = getDefaultCategoryForCredential
) => {
    const sortedCredentials: SortedCredentials = {
        ids: [],
        courses: [],
        workHistory: [],
        achievements: [],
        skills: [],
        socialBadges: [],
        qualifications: [],
        memberships: [],
        families: [],
    };

    if (credentials) {
        // sort credentials by credential category
        await Promise.all(
            credentials.map(async vc => {
                const category = await resolveCategory(vc);

                if (category === 'Learning History') sortedCredentials.courses.push(vc);
                if (category === 'Work History') {
                    sortedCredentials.workHistory.push(vc);
                }
                if (category === 'Skill') sortedCredentials.skills.push(vc);
                if (category === 'ID') sortedCredentials.ids.push(vc);
                if (category === 'Achievement') sortedCredentials.achievements.push(vc);
                if (category === CredentialCategoryEnum.qualifications)
                    sortedCredentials.qualifications.push(vc);
                if (category === 'Social Badge') sortedCredentials.socialBadges.push(vc);
                if (category === 'Membership') sortedCredentials.memberships.push(vc);
                if (category === 'Accomplishment') sortedCredentials.memberships.push(vc);
                if (category === 'Accommodation') sortedCredentials.memberships.push(vc);
                if (category === 'Family') sortedCredentials.families.push(vc);
            })
        );
    }

    return sortedCredentials;
};

export const isCourseMetaVC = (vc: UnsignedVC): vc is CourseMetaVC => {
    return Boolean(
        vc?.credentialSubject &&
        typeof vc.credentialSubject === 'object' &&
        'potentialVCs' in vc.credentialSubject
    );
};

export const isEntryVC = (vc: UnsignedVC): vc is EntryVC => {
    if (isCourseMetaVC(vc)) return false;
    if (Array.isArray(vc?.credentialSubject)) return false;

    if (
        !UnsignedAchievementCredentialValidator.or(AchievementCredentialValidator).safeParse(vc)
            .success
    ) {
        return false;
    }

    if ((vc?.credentialSubject?.achievement?.alignment?.length ?? 0) !== 1) return false;

    const idParts = vc.id?.split('|');

    return idParts?.[1] === 'enrollment' || idParts?.[1] === 'completion';
};

export const getCourseIdFromEntryVC = (vc: VC): string | false => {
    if (!isEntryVC(vc)) return false;

    return vc?.credentialSubject?.achievement?.alignment?.[0]?.targetCode;
};

export const getEntriesForCourseMetaVC = async (
    vc: CourseMetaVC,
    wallet = walletStore.get.wallet()
): Promise<EntryVC[]> => {
    if (!wallet || !isCourseMetaVC(vc)) return [];

    const id = vc.id ?? '';

    if (!id) return [];

    const vcs = await wallet.index.all.get<IndexMetadata>();

    return (
        await Promise.all(
            vcs.filter(vc => vc.courseId === id).map(async vc => wallet.read.get(vc.uri))
        )
    ).filter(isEntryVC);
};

export const getBestCourseEntry = (entries: EntryVC[]): EntryVC | undefined => {
    return (
        entries.find(
            vc => vc.id?.split('|')[0] === 'course' && vc.id?.split('|')[1] === 'completion'
        ) ||
        entries.find(
            vc => vc.id?.split('|')[0] === 'course' && vc.id?.split('|')[1] === 'enrollment'
        )
    );
};

// TODO: Get term from CAPI
export const getEnrollmentStatus = (
    entries: EntryVC[]
): { status: 'Unenrolled' | 'Enrolled' | 'Completed'; term?: string } => {
    const completionVc = entries.find(
        vc => vc.id?.split('|')[0] === 'course' && vc.id?.split('|')[1] === 'completion'
    );

    if (completionVc) {
        const endDate = completionVc?.credentialSubject?.activityEndDate;

        return {
            status: 'Completed',
            ...(endDate
                ? { term: `${getSeason(endDate)} ${new Date(endDate).getFullYear()}` }
                : {}),
        };
    }

    const enrollmentVc = entries.find(
        vc => vc.id?.split('|')[0] === 'course' && vc.id?.split('|')[1] === 'enrollment'
    );

    if (enrollmentVc) {
        const startDate = enrollmentVc?.credentialSubject?.activityStartDate;

        return {
            status: 'Enrolled',
            ...(startDate
                ? { term: `${getSeason(startDate)} ${new Date(startDate).getFullYear()}` }
                : {}),
        };
    }

    return { status: 'Unenrolled' };
};

export const getSkillsForCourse = (entries: EntryVC[]): EntryVC[] => {
    return entries.filter(
        vc =>
            vc.id?.split('|')[0] === 'assessment' && getDefaultCategoryForCredential(vc) === 'Skill'
    );
};

export const getAchievementsForCourse = (entries: EntryVC[]): EntryVC[] => {
    return entries.filter(
        vc =>
            vc.id?.split('|')[0] === 'assessment' &&
            getDefaultCategoryForCredential(vc) === 'Achievement'
    );
};

/**
 * Returns the issuance date of a credential, checking both VC 1.1 (`issuanceDate`)
 * and VC 2.0 (`validFrom`) fields. Uses `||` so empty strings fall through.
 */
export const getIssuanceDate = (credential?: VC): string | undefined => {
    if (credential?.boostCredential) {
        return credential?.boostCredential?.issuanceDate || credential?.boostCredential?.validFrom;
    }
    return credential?.issuanceDate || credential?.validFrom;
};

/**
 * Formats a credential's issuance date using the provided format string.
 * Returns empty string if no valid date is found.
 */
export const formatCredentialDate = (credential?: VC, format: string = 'MMMM DD, YYYY'): string => {
    const dateValue = getIssuanceDate(credential);
    return dateValue ? moment(dateValue).format(format) : '';
};

/** Display the Open Badges award date separately from credential issuance. */
export const formatCredentialAwardedDate = (
    credential?: VC,
    format: string = 'MMMM DD, YYYY'
): string => {
    const unwrapped = credential?.boostCredential ?? credential;
    const awardedDate = unwrapped?.awardedDate;
    // Spreadsheet date editing uses UTC; keep the displayed day consistent with it.
    if (awardedDate && moment.utc(awardedDate, moment.ISO_8601, true).isValid()) {
        return moment.utc(awardedDate).format(format);
    }
    const issued = getIssuanceDate(credential);
    return issued && moment(issued, moment.ISO_8601, true).isValid()
        ? moment(issued).format(format)
        : '';
};

export const getAchievementTypeDisplayText = (
    achievementType: string,
    boostType: BoostCategoryOptionsEnum,
    fallbackText: string = ''
) => {
    let displayText;

    if (isCustomBoostType(achievementType)) {
        displayText = replaceUnderscoresWithWhiteSpace(
            getAchievementTypeFromCustomType(achievementType)
        );
    } else {
        displayText =
            CATEGORY_TO_SUBCATEGORY_LIST?.[boostType]?.find(
                (options: { title: string; type: string }) => options?.type === achievementType
            )?.title ?? '';

        // 'Achievement' is the OBv3 base achievement type — it has no specific subtype and
        //   maps to the meaningless label 'Generic'. Treat it like the no-type case: clear the
        //   'Generic' lookup so we fall back to the credential title when a caller provides one
        //   (e.g. the badge), otherwise to the boostType display text via the fail-safe below
        //   (matching how unmatched/empty types already behave).
        if (!achievementType || achievementType === 'Achievement') {
            displayText = fallbackText || '';
        }
    }

    if (!displayText) {
        // Fail safe
        // achievementType is probably in a form we don't expect (e.g. not "ext:Ambassador", might just be a plain string)
        //   (arbitrarily) default to boostType here, since it's at least generally accurate and properly formatted for display
        //   otherwise, just display whatever was passed in for achievementType.
        //   fallbackText if we need it
        const boostTypeDisplayText = boostCategoryMetadata?.[boostType]?.title;
        if (boostTypeDisplayText) displayText = boostTypeDisplayText;

        displayText = boostTypeDisplayText || achievementType || fallbackText;
    }

    return displayText;
};

export const getCategoryPrimaryColor = (category = CredentialCategoryEnum.achievement) => {
    switch (category) {
        case CredentialCategoryEnum.socialBadge:
            return 'cyan';
        case CredentialCategoryEnum.skill:
        case CredentialCategoryEnum.selfAssignedSkills:
            return 'indigo';
        case CredentialCategoryEnum.achievement:
            return 'spice';
        case CredentialCategoryEnum.qualifications:
            return 'orange';
        case CredentialCategoryEnum.learningHistory:
            return 'emerald';
        case CredentialCategoryEnum.id:
            return 'yellow';
        case CredentialCategoryEnum.workHistory:
        case CredentialCategoryEnum.resume:
            return 'blue';
        // case CredentialCategoryEnum.job:
        //     return 'rose';
        // case CredentialCategoryEnum.course:
        //     return 'emerald';
        case CredentialCategoryEnum.currency:
            return 'cyan';
        case CredentialCategoryEnum.membership:
            return 'teal';
        case CredentialCategoryEnum.accommodation:
            return 'amber';
        case CredentialCategoryEnum.accomplishment:
            return 'lime';
        default:
            return 'spice';
    }
};

export const getCategoryDarkColor = (category = CredentialCategoryEnum.achievement) => {
    if (category === CredentialCategoryEnum.meritBadge) {
        return 'sp-purple-base';
    }

    return `${getCategoryPrimaryColor(category)}-700`;
};

const sha256 = async (value: string): Promise<string> => {
    const bytes = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', bytes);

    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
};

/**
 * Returns the stable identifier used to link endorsements to a credential.
 *
 * W3C credential IDs are optional. Idless credentials use a content-addressed
 * identifier derived from the exact credential shared with the endorser.
 */
export const getEndorsementTargetId = async (credential: VC): Promise<string> => {
    if (credential.id) return credential.id;

    const sharedCredential = { ...credential } as VC & { boostID?: unknown };
    delete sharedCredential.boostID;

    return `urn:sha256:${await sha256(stringify(sharedCredential))}`;
};

const sharedCredentialRequests = new Map<string, Promise<VC | undefined>>();

const loadSharedCredential = async (sharedUri: string): Promise<VC | undefined> => {
    const { seed, pin, uri } = parseShareLinkParams(sharedUri);
    if (!seed || !pin || !uri) return undefined;

    try {
        const sharedWallet = await getBespokeLearnCard(`${seed}${pin}`);
        const presentation = await sharedWallet.read.get(uri);
        const credentials = presentation?.verifiableCredential;

        return Array.isArray(credentials) ? credentials[0] : credentials;
    } catch (error) {
        log.warn('Unable to resolve shared credential', error);
        return undefined;
    }
};

export const resolveSharedCredential = (sharedUri?: string): Promise<VC | undefined> => {
    if (!sharedUri) return Promise.resolve(undefined);

    const pendingRequest = sharedCredentialRequests.get(sharedUri);
    if (pendingRequest) return pendingRequest;

    const request = loadSharedCredential(sharedUri);
    sharedCredentialRequests.set(sharedUri, request);
    void request.finally(() => {
        if (sharedCredentialRequests.get(sharedUri) === request) {
            sharedCredentialRequests.delete(sharedUri);
        }
    });

    return request;
};

const getMatchingEndorsementRecords = async (
    wallet: BespokeLearnCard | null,
    vc: VC,
    visibility?: 'public' | 'private'
) => {
    if (!wallet) return [];

    const credentialId = await getEndorsementTargetId(vc);
    const [canonicalRecords = [], credentialRecords = []] = await Promise.all([
        wallet.index.LearnCloud.get({ originalCredentialId: credentialId }),
        wallet.index.LearnCloud.get({ credentialId }),
    ]);

    const currentRecords = [...canonicalRecords, ...credentialRecords];
    const currentRecordKeys = new Set(currentRecords.map(record => record.id ?? record.uri));
    const subjectId = getCredentialSubject(vc)?.id;
    const legacyRecords = subjectId
        ? await wallet.index.LearnCloud.get({ endorsedId: subjectId })
        : [];
    const unresolvedLegacyRecords = (legacyRecords ?? []).filter(
        record => !currentRecordKeys.has(record.id ?? record.uri)
    );
    const verifiedLegacyRecords = await Promise.all(
        unresolvedLegacyRecords.map(async record => {
            const sharedCredential = await resolveSharedCredential(record.sharedUri);
            if (!sharedCredential) return undefined;

            const sharedCredentialId = await getEndorsementTargetId(sharedCredential);
            return sharedCredentialId === credentialId ? record : undefined;
        })
    );

    const seen = new Set<string>();
    return [...currentRecords, ...verifiedLegacyRecords]
        .filter(record => record !== undefined)
        .filter(record => !visibility || record.visibility === visibility)
        .filter(record => {
            const key = record.id ?? record.uri;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
};

export type CredentialEndorsement = {
    endorsement: VC | undefined;
    metadata: {
        id?: string;
        uri: string;
        sharedUri?: string;
        visibility?: 'public' | 'private';
        [key: string]: unknown;
    };
};

// (Owner POV)
export const getEndorsements = async (
    wallet = walletStore.get.wallet(),
    vc: VC
): Promise<CredentialEndorsement[]> => {
    const idxEndorsements = await getMatchingEndorsementRecords(wallet, vc);
    if (idxEndorsements.length === 0) return [];

    const endorsementPromises = idxEndorsements.map(async endorsement => {
        const resolvedEndorsement = await wallet?.read?.get(endorsement.uri);
        return { endorsement: resolvedEndorsement, metadata: endorsement };
    });

    return Promise.all(endorsementPromises);
};

// (Owner POV)
export const getEndorsementsForVC = async (
    wallet = walletStore.get.wallet(),
    vc: VC,
    visibility: 'public' | 'private' = 'public'
): Promise<VC[]> => {
    const filteredEndorsements = await getMatchingEndorsementRecords(wallet, vc, visibility);
    if (filteredEndorsements.length === 0) return [];

    const endorsementPromises = filteredEndorsements.map(async endorsement => {
        return wallet?.read?.get(endorsement.uri);
    });

    return Promise.all(endorsementPromises);
};

export const getEndorsementsFromPresentations = (VCs: VC[]) => {
    if (!Array.isArray(VCs)) return [];

    const endorsements = VCs.filter(vc => vc.type.includes('EndorsementCredential')) as VC[];

    return endorsements;
};

export const hasEndorsedCredential = (endorsements: VC[], currentUserDid: string): boolean => {
    return endorsements?.some(endorsement => endorsement?.issuer === currentUserDid);
};

export const parseShareLinkParams = (shareLink: string) => {
    const params = new URLSearchParams(shareLink);
    return {
        seed: params.get('seed'),
        pin: params.get('pin'),
        uri: params.get('uri'),
    };
};
export const PDF_DATA_URL_PATTERN = /^data:application\/pdf(?:;[^,]+)?,/i;
export const PDF_BASE64_PREFIX = 'JVBERi0';

export const isPdfAttachmentSource = (value?: string | null): boolean => {
    if (typeof value !== 'string') return false;

    const trimmedValue = value.trim();

    return PDF_DATA_URL_PATTERN.test(trimmedValue) || trimmedValue.startsWith(PDF_BASE64_PREFIX);
};

const EVIDENCE_ATTACHMENT_TYPES = ['photo', 'video', 'document', 'link', 'text'] as const;
type EvidenceAttachmentType = (typeof EVIDENCE_ATTACHMENT_TYPES)[number];

export const normalizeEvidenceGenreType = (
    genre?: string | null
): EvidenceAttachmentType | undefined => {
    const normalized = genre?.toLowerCase();

    return EVIDENCE_ATTACHMENT_TYPES.find(type => type === normalized);
};

/** Classify evidence conservatively: unknown metadata is not evidence of a video. */
export const getEvidenceAttachmentType = async (url: string): Promise<EvidenceAttachmentType> => {
    const mimeType = getEvidenceMimeType(url);
    if (isPdfAttachmentSource(url) || mimeType === 'application/pdf') return 'document';
    if (mimeType?.startsWith('image/')) return 'photo';
    try {
        const source = new URL(url);
        if (
            ['http:', 'https:'].includes(source.protocol) &&
            /\.(mp4|mov|webm)$/i.test(source.pathname)
        ) {
            return 'video';
        }
    } catch {
        // Text evidence has no URL pathname to classify.
    }

    const [videoMetadata, docMetadata] = await Promise.all([
        getVideoMetadata(url),
        getFileMetadata(url),
    ]);
    if (docMetadata) {
        if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(docMetadata.fileExtension ?? '')) {
            return 'photo';
        }
        if (['docx', 'doc', 'ppt', 'pptx', 'pdf'].includes(docMetadata.fileExtension ?? '')) {
            return 'document';
        }
        if (['mp4', 'mov', 'webm'].includes(docMetadata.fileExtension ?? '')) {
            return 'video';
        }
    }
    // The video helper always returns an object, even for an unknown URL. Drive
    // also returns an embed for any file, so it cannot establish a video type.
    if (
        ['youtube', 'vimeo', 'loom'].includes(videoMetadata.type) &&
        videoMetadata.videoId &&
        videoMetadata.embedUrl
    ) {
        return 'video';
    }

    try {
        return ['http:', 'https:'].includes(new URL(url).protocol) ? 'link' : 'text';
    } catch {
        return 'text';
    }
};

export const getEvidenceAttachments = async (evidence: BoostEvidenceSpec[]) => {
    if (!evidence) return;

    const result = await Promise.all(
        evidence.map(async ev => {
            let url;
            let type;

            // Trust an explicit genre (e.g. Filestack URLs carry no file extension,
            // so URL sniffing can't classify them). 'link' still goes through
            // detection so e.g. YouTube URLs render as video.
            const genreType = normalizeEvidenceGenreType(ev?.genre);
            const trustedGenreType = genreType !== 'link' ? genreType : undefined;

            if (ev?.url) {
                url = ev?.url;
                type = trustedGenreType ?? (await getEvidenceAttachmentType(ev?.url));
            } else if (isPdfAttachmentSource(ev?.id)) {
                url = ev?.id;
                type = 'document';
            } else if (ev?.type?.includes('EvidenceFile')) {
                url = ev?.id;
                type = ev?.genre;
            } else {
                url = ev?.id;
                type = trustedGenreType ?? (await getEvidenceAttachmentType(ev?.id));
            }

            return {
                title: ev?.name ?? '',
                url,
                description: ev?.description ?? '',
                narrative: ev?.narrative ?? '',
                type,
            };
        })
    );

    return result;
};

export const convertEvidenceToAttachments = (evidence: BoostEvidenceSpec[]): BoostAttachment[] => {
    return evidence.map(evidence => {
        const evidenceUrl = (evidence as BoostEvidenceSpec & { url?: string })?.url;
        const url =
            (typeof evidenceUrl === 'string' && evidenceUrl) ||
            (typeof evidence?.id === 'string' && evidence.id) ||
            '';

        return {
            type: evidence?.genre ?? '',
            title: evidence?.name ?? '',
            url,
            fileName: evidence?.fileName ?? '',
            fileSize: evidence?.fileSize ?? '',
            fileType: evidence?.fileType ?? '',
        };
    });
};

type RawArtifactAttachmentSource = {
    data?: unknown;
    fileName?: unknown;
    fileSize?: unknown;
    fileType?: unknown;
};

const convertRawArtifactToAttachment = (
    rawArtifact: unknown
): BoostCMSMediaAttachment | undefined => {
    if (!rawArtifact || typeof rawArtifact !== 'object') return undefined;

    const artifact = rawArtifact as RawArtifactAttachmentSource;
    if (typeof artifact.data !== 'string' || artifact.data.length === 0) return undefined;

    const fileName = typeof artifact.fileName === 'string' ? artifact.fileName : undefined;
    const fileSize = typeof artifact.fileSize === 'string' ? artifact.fileSize : undefined;
    const fileType = typeof artifact.fileType === 'string' ? artifact.fileType : undefined;
    const normalizedFileType = fileType?.toUpperCase();
    const type = ['PNG', 'JPG', 'JPEG', 'WEBP'].includes(normalizedFileType ?? '')
        ? 'photo'
        : 'document';

    return {
        title: fileName ?? null,
        fileName,
        fileSize,
        fileType,
        type,
        url: artifact.data,
    };
};

/**
 * Returns published attachments first, then legacy evidence, and finally an embedded raw artifact.
 */
export const getExistingAttachmentsOrEvidence = (
    attachments: BoostCMSMediaAttachment[],
    evidence: BoostEvidenceSpec[],
    rawArtifact?: unknown
): BoostCMSMediaAttachment[] => {
    if (attachments?.length > 0) return attachments;
    if (evidence?.length > 0) return convertEvidenceToAttachments(evidence);

    const rawArtifactAttachment = convertRawArtifactToAttachment(rawArtifact);
    return rawArtifactAttachment ? [rawArtifactAttachment] : [];
};

/**
 * Derives display-only media from untrusted issuer evidence without changing the signed input.
 * Accepts validator-valid singleton evidence objects as well as evidence arrays.
 * Only absolute HTTP(S) URLs are allowed: inline data, blob and relative URLs must never reach
 * the attachment opener through this fallback. Existing attachments use their existing policy.
 */
export const getRenderableEvidenceAttachments = (evidence: unknown): BoostCMSMediaAttachment[] => {
    const evidenceItems = Array.isArray(evidence)
        ? evidence
        : [evidence].filter(
              (item): item is BoostEvidenceSpec => VC2EvidenceValidator.safeParse(item).success
          );

    return convertEvidenceToAttachments(evidenceItems)
        .map(attachment => ({
            ...attachment,
            type:
                normalizeEvidenceGenreType(
                    typeof attachment.type === 'string' ? attachment.type : undefined
                ) ?? '',
            title: typeof attachment.title === 'string' ? attachment.title : '',
        }))
        .filter(attachment => {
            const { type, url } = attachment;
            if (typeof type !== 'string' || !['photo', 'video', 'document', 'link'].includes(type))
                return false;
            if (typeof url !== 'string' || !/^https?:\/\/[^/\\]/i.test(url) || /[\s\\]/.test(url))
                return false;

            try {
                const parsed = new URL(url);
                return ['http:', 'https:'].includes(parsed.protocol) && Boolean(parsed.hostname);
            } catch {
                return false;
            }
        });
};
