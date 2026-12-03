import { VERIFIABLE_DATA_FIELD_PREFIX } from '@learncard/types';
import type {
    ConsentFlowContract,
    ConsentFlowContractChangeKind,
    ConsentFlowContractHcp,
    ConsentFlowContractDetailChange,
    ConsentFlowContractDiff,
    ConsentFlowContractScope,
    ConsentFlowContractUpdatePreview,
} from '@learncard/types';

/** Whether a published optional-choice proposal window has not yet expired. */
export const hasOpenNewOptionsWindow = (
    newOptionsUntil: string | undefined,
    now = Date.now()
): boolean => Boolean(newOptionsUntil && Date.parse(newOptionsUntil) > now);

export type ConsentFlowContractSnapshot = {
    contract: ConsentFlowContract;
    name: string;
    subtitle?: string;
    description?: string;
    reasonForAccessing?: string;
    image?: string;
    needsGuardianConsent?: boolean;
    redirectUrl?: string;
    frontDoorBoostUri?: string;
    expiresAt?: string;
    /** Stable URI/id identity is preferred; URI/id-bearing objects are canonicalized. */
    autoboosts?: unknown[];
    writers?: string[];
};

const scopes = (contract: ConsentFlowContract): ConsentFlowContractScope[] => {
    const result: ConsentFlowContractScope[] = [];
    for (const area of ['read', 'write'] as const) {
        const access = contract[area];
        for (const [key, config] of Object.entries(access.credentials.categories)) {
            const canWrite = (config as { canWrite?: boolean }).canWrite;
            result.push({
                area,
                type: 'credential',
                key,
                required: config.required,
                reason: config.reason,
                ...(area === 'write' && canWrite !== undefined ? { canWrite } : {}),
            });
        }
        for (const [key, config] of Object.entries(access.personal)) {
            result.push({
                area,
                type: 'personal',
                key,
                required: config.required,
                reason: config.reason,
            });
        }
    }
    return result.sort((a, b) => scopeKey(a).localeCompare(scopeKey(b)));
};

/** Missing canWrite means direct write, so contracts from before LC-2423 keep it. */
const directWrite = (scope: ConsentFlowContractScope): boolean =>
    scope.area === 'write' && scope.type === 'credential' && scope.canWrite !== false;

const scopeKey = ({ area, type, key }: ConsentFlowContractScope): string =>
    `${area}:${type}:${key}`;

const diffScopes = (
    previous: ConsentFlowContractScope[],
    current: ConsentFlowContractScope[]
): ConsentFlowContractDiff => {
    const before = new Map(previous.map(scope => [scopeKey(scope), scope]));
    const after = new Map(current.map(scope => [scopeKey(scope), scope]));
    const added: ConsentFlowContractScope[] = [];
    const removed: ConsentFlowContractScope[] = [];
    const changed: ConsentFlowContractScope[] = [];
    for (const [key, scope] of after) {
        const old = before.get(key);
        if (!old) added.push(scope);
        else if (
            old.required !== scope.required ||
            old.reason !== scope.reason ||
            directWrite(old) !== directWrite(scope)
        )
            changed.push(scope);
    }
    for (const [key, scope] of before) if (!after.has(key)) removed.push(scope);
    const sort = (list: ConsentFlowContractScope[]) =>
        list.sort((a, b) => scopeKey(a).localeCompare(scopeKey(b)));
    return { added: sort(added), removed: sort(removed), changed: sort(changed) };
};

const DETAIL_FIELDS = [
    'name',
    'subtitle',
    'description',
    'reasonForAccessing',
    'image',
    'needsGuardianConsent',
    'redirectUrl',
    'frontDoorBoostUri',
    'expiresAt',
] as const;

export const diffContractChange = (
    prev: ConsentFlowContractSnapshot,
    next: ConsentFlowContractSnapshot
): ConsentFlowContractDiff => {
    const details: ConsentFlowContractDetailChange[] = [];
    for (const field of DETAIL_FIELDS) {
        const before = field === 'needsGuardianConsent' ? !!prev[field] : prev[field];
        const after = field === 'needsGuardianConsent' ? !!next[field] : next[field];
        if (before !== after) details.push({ field, before, after });
    }
    for (const field of ['writers', 'autoboosts'] as const) {
        const before = [...set(prev[field])].sort();
        const after = [...set(next[field])].sort();
        if (
            before.length !== after.length ||
            before.some((value, index) => value !== after[index])
        ) {
            details.push({ field, before, after });
        }
    }
    return {
        ...diffScopes(scopes(prev.contract), scopes(next.contract)),
        ...(details.length ? { details } : {}),
    };
};

const expiryIsStricter = (previous?: string, next?: string): boolean => {
    if (!next) return false;
    if (!previous) return true;
    const oldTime = Date.parse(previous);
    const newTime = Date.parse(next);
    return Number.isFinite(oldTime) && Number.isFinite(newTime) && newTime < oldTime;
};

const canonicalIdentity = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (value && typeof value === 'object') {
        if (Array.isArray(value)) return `[${value.map(canonicalIdentity).join(',')}]`;
        const record = value as Record<string, unknown>;
        const identity = record.uri ?? record.id ?? record.boostUri;
        if (typeof identity === 'string') return identity;
        return `{${Object.keys(record)
            .sort()
            .map(key => `${JSON.stringify(key)}:${canonicalIdentity(record[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value) ?? String(value);
};

const set = (values?: unknown[]) => new Set((values ?? []).map(canonicalIdentity));

export const classifyContractChange = (
    prev: ConsentFlowContractSnapshot,
    next: ConsentFlowContractSnapshot
): ConsentFlowContractChangeKind => {
    const previousScopes = scopes(prev.contract);
    const diff = diffScopes(previousScopes, scopes(next.contract));
    const before = new Map(previousScopes.map(scope => [scopeKey(scope), scope]));
    let requiresConsent =
        next.name !== prev.name ||
        next.reasonForAccessing !== prev.reasonForAccessing ||
        (!prev.needsGuardianConsent && !!next.needsGuardianConsent) ||
        expiryIsStricter(prev.expiresAt, next.expiresAt) ||
        next.writers?.some(writer => !prev.writers?.includes(writer)) === true;
    let expandedOptional = false;
    for (const scope of diff.added) {
        if (scope.required) requiresConsent = true;
        else expandedOptional = true;
    }
    for (const scope of diff.changed) {
        const previous = before.get(scopeKey(scope));
        if (scope.reason !== previous?.reason || (scope.required && !previous?.required))
            requiresConsent = true;
        // LC-2423: letting the app add directly instead of only suggesting is a new
        // option holders choose; taking it away (true -> false) only narrows, so relaxed.
        if (previous && directWrite(scope) && !directWrite(previous)) expandedOptional = true;
    }
    const oldBoosts = set(prev.autoboosts);
    if ([...set(next.autoboosts)].some(boost => !oldBoosts.has(boost))) requiresConsent = true;
    if (requiresConsent) return 'requires_consent';
    if (expandedOptional) return 'expanded_optional';
    return 'relaxed';
};

export type ContractWriteMode = 'write' | 'suggest' | 'refused';

/**
 * The effective write mode for one credential category (LC-2423). The terms category
 * flag means the app may at least suggest; direct write also needs both the holder's
 * and the contract's canWrite, each defaulting to true when missing. `mode: 'suggest'`
 * lets a sender ask for a suggestion even where it could write. The brain enforces the
 * same rule in Cypher (`contractWriteActionCypher`).
 */
export const contractWriteMode = ({
    contract,
    terms,
    category,
    mode,
}: {
    contract: Pick<ConsentFlowContract, 'write'>;
    terms: {
        write: {
            credentials: {
                categories: Record<string, boolean>;
                canWrite?: Record<string, boolean>;
            };
        };
    };
    category: string;
    mode?: 'suggest';
}): ContractWriteMode => {
    if (terms.write.credentials.categories[category] !== true) return 'refused';
    if (mode === 'suggest') return 'suggest';
    if (terms.write.credentials.canWrite?.[category] === false) return 'suggest';
    if (contract.write.credentials.categories[category]?.canWrite === false) return 'suggest';
    return 'write';
};

const HCP_DURATION_HOURS: Record<ConsentFlowContractHcp['duration'], number> = {
    '1h': 1,
    '4h': 4,
    '24h': 24,
    ongoing: Number.POSITIVE_INFINITY,
};

const widens = (before: readonly string[], after: readonly string[]): boolean =>
    after.some(value => !before.includes(value));

/**
 * Classifies a change to a contract's HCP section (LC-2421) in the LC-2194 change
 * kinds. Kept apart from `classifyContractChange`: HCP grants are not ConsentFlow
 * terms, so an HCP change never moves terms holders. Anything that reaches further
 * (a new agent, category, action or purpose, a changed purpose description, a
 * longer duration, or a section that did not exist) is `requires_consent`; HCP has
 * no optional access, so `expanded_optional` never applies. Narrowing, or removing
 * the section, is `relaxed`.
 */
export const classifyHcpChange = (
    prev: ConsentFlowContractHcp | undefined,
    next: ConsentFlowContractHcp | undefined
): ConsentFlowContractChangeKind => {
    if (!next) return 'relaxed';
    if (!prev) return 'requires_consent';
    const descriptions = new Map(prev.purposes.map(p => [p.code, p.description]));
    const reaches =
        widens(prev.agents, next.agents) ||
        widens(prev.categories, next.categories) ||
        widens(prev.actions, next.actions) ||
        next.purposes.some(p => descriptions.get(p.code) !== p.description) ||
        HCP_DURATION_HOURS[next.duration] > HCP_DURATION_HOURS[prev.duration];
    return reaches ? 'requires_consent' : 'relaxed';
};

const CANONICAL_SCOPE_COPY: Record<
    string,
    { messageKey: string; label: string; description: string }
> = {
    TRANSCRIPT: {
        messageKey: 'transcripts',
        label: 'Transcripts',
        description: 'Records of completed courses and learning.',
    },
    TRANSCRIPTS: {
        messageKey: 'transcripts',
        label: 'Transcripts',
        description: 'Records of completed courses and learning.',
    },
    CERTIFICATE: {
        messageKey: 'certificates',
        label: 'Certificates',
        description: 'Credentials recognizing qualifications or completed learning.',
    },
    CERTIFICATES: {
        messageKey: 'certificates',
        label: 'Certificates',
        description: 'Credentials recognizing qualifications or completed learning.',
    },
    ACHIEVEMENT: {
        messageKey: 'achievements',
        label: 'Achievements',
        description: 'Milestones earned through effort, skill, or perseverance.',
    },
    ACHIEVEMENTS: {
        messageKey: 'achievements',
        label: 'Achievements',
        description: 'Milestones earned through effort, skill, or perseverance.',
    },
    SKILL: {
        messageKey: 'skills',
        label: 'Skills',
        description: 'Abilities developed through training, practice, or experience.',
    },
    SKILLS: {
        messageKey: 'skills',
        label: 'Skills',
        description: 'Abilities developed through training, practice, or experience.',
    },
    'WORK HISTORY': {
        messageKey: 'workHistory',
        label: 'Work History',
        description: 'Professional roles and activities over time.',
    },
    'LEARNING HISTORY': {
        messageKey: 'learningHistory',
        label: 'Learning History',
        description: 'Structured programs of learning.',
    },
    ID: { messageKey: 'ids', label: 'IDs', description: 'Credentials used to verify identity.' },
    'SOCIAL BADGE': {
        messageKey: 'socialBadges',
        label: 'Social Badges',
        description: 'Digital labels recognizing participation or group membership.',
    },
    'SOCIAL BADGES': {
        messageKey: 'socialBadges',
        label: 'Social Badges',
        description: 'Digital labels recognizing participation or group membership.',
    },
    MEMBERSHIP: {
        messageKey: 'memberships',
        label: 'Memberships',
        description: 'Records of memberships.',
    },
    MEMBERSHIPS: {
        messageKey: 'memberships',
        label: 'Memberships',
        description: 'Records of memberships.',
    },
    ACCOMPLISHMENT: {
        messageKey: 'accomplishments',
        label: 'Accomplishments',
        description: 'Collections of work that showcase skills and experience.',
    },
    ACCOMPLISHMENTS: {
        messageKey: 'accomplishments',
        label: 'Accomplishments',
        description: 'Collections of work that showcase skills and experience.',
    },
    EXPERIENCES: {
        messageKey: 'experiences',
        label: 'Experiences',
        description: 'Knowledge and skills gained through professional roles and activities.',
    },
    ACCOMMODATION: {
        messageKey: 'accommodations',
        label: 'Accommodations',
        description: 'Adjustments made to support accessibility.',
    },
    ACCOMMODATIONS: {
        messageKey: 'accommodations',
        label: 'Accommodations',
        description: 'Adjustments made to support accessibility.',
    },
    FAMILY: {
        messageKey: 'family',
        label: 'Family',
        description: 'Family profiles connected through shared learning journeys.',
    },
    QUALIFICATIONS: {
        messageKey: 'qualifications',
        label: 'Qualifications',
        description: 'Education, training, and professional qualifications.',
    },
    GOALS: {
        messageKey: 'goals',
        label: 'Goals',
        description: 'Learning and career goals you want to achieve.',
    },
    'PROFESSIONAL TITLE': {
        messageKey: 'professionalTitle',
        label: 'Professional title',
        description: 'The title that describes your professional role.',
    },
    'ROLE EXPERIENCE': {
        messageKey: 'roleExperience',
        label: 'Role experience',
        description: 'Experience gained in a particular professional role.',
    },
    'WORK EXPERIENCE': {
        messageKey: 'workExperience',
        label: 'Work experience',
        description: 'Your work activities, responsibilities, and experience.',
    },
    'PAY RATE': {
        messageKey: 'payRate',
        label: 'Pay rate',
        description: 'Your pay amount and payment period.',
    },
    'WORK LIFE BALANCE': {
        messageKey: 'workLifeBalance',
        label: 'Work-life balance',
        description: 'Your preferences for balancing work and personal life.',
    },
    'JOB STABILITY': {
        messageKey: 'jobStability',
        label: 'Job stability',
        description: 'Your preferences for job security and stability.',
    },
    'SELF-ASSIGNED SKILLS': {
        messageKey: 'selfAssignedSkills',
        label: 'Self-assigned skills',
        description: 'Skills you have added to your own profile.',
    },
    'AI-SUMMARY': {
        messageKey: 'aiSummaries',
        label: 'AI summaries',
        description: 'Summaries of your AI-assisted learning sessions.',
    },
    'AI-TOPIC': {
        messageKey: 'aiTopics',
        label: 'AI topics',
        description: 'Topics explored in your AI-assisted learning.',
    },
    'AI-ASSESSMENT': {
        messageKey: 'aiAssessments',
        label: 'AI assessments',
        description: 'Assessments from your AI-assisted learning.',
    },
    'AI INSIGHT': {
        messageKey: 'aiInsights',
        label: 'AI insights',
        description: 'Insights about your learning progress and skills.',
    },
    'LEARNING-PATHWAY': {
        messageKey: 'learningPathways',
        label: 'Learning pathways',
        description: 'Plans and steps toward your learning goals.',
    },
};

const PERSONAL_SCOPE_COPY: Record<
    string,
    { messageKey: string; label: string; description: string }
> = {
    NAME: { messageKey: 'name', label: 'Name', description: 'Your name.' },
    EMAIL: { messageKey: 'email', label: 'Email', description: 'Your email address.' },
    IMAGE: {
        messageKey: 'profilePhoto',
        label: 'Profile photo',
        description: 'Your profile photo.',
    },
    'PROFILE IMAGE': {
        messageKey: 'profilePhoto',
        label: 'Profile photo',
        description: 'Your profile photo.',
    },
    'PROFILE PHOTO': {
        messageKey: 'profilePhoto',
        label: 'Profile photo',
        description: 'Your profile photo.',
    },
};

const scopeCopy = (
    scope: ConsentFlowContractScope,
    translate?: (key: string, values?: Record<string, unknown>) => string
) => {
    const copy = (scope.type === 'personal' ? PERSONAL_SCOPE_COPY : CANONICAL_SCOPE_COPY)[
        scope.key.toUpperCase()
    ];
    if (!copy) return { label: scope.key, description: '' };
    if (!translate) return copy;
    const prefix = `consentUpdate.scope.${copy.messageKey}`;
    return {
        label: translate(`${prefix}.label`),
        description: translate(`${prefix}.description`),
    };
};

export const buildContractUpdatePreview = ({
    name,
    kind,
    diff,
    status,
    translate,
    getCredentialLabel,
}: {
    name: string;
    kind: ConsentFlowContractChangeKind;
    diff: ConsentFlowContractDiff;
    status?: string;
    /** Clients localize structured changes; the API retains canonical English copy. */
    translate?: (key: string, values?: Record<string, unknown>) => string;
    /** Apps can supply a label from their active tenant without changing the scope key. */
    getCredentialLabel?: (category: string) => string | undefined;
}): ConsentFlowContractUpdatePreview => {
    const text = (key: string, fallback: string, values?: Record<string, unknown>) =>
        translate?.(`consentUpdate.${key}`, values) ?? fallback;
    const displayCopy = (scope: ConsentFlowContractScope) => {
        if (scope.type === 'credential' && scope.key.startsWith(VERIFIABLE_DATA_FIELD_PREFIX)) {
            return {
                label: getCredentialLabel?.(scope.key) ?? 'profile information',
                description: '',
            };
        }
        return scopeCopy(scope, translate);
    };
    const label = (scope: ConsentFlowContractScope) => displayCopy(scope).label;
    const addedScopeCount = diff.added.length;
    const onlyAddedScopes = diff.changed.length === 0 && !diff.details?.length;
    let headline: string;
    let subhead: string;
    let primaryLabel: string;
    if (status === 'suspended') {
        headline = text('headline.paused', `${name}'s access is paused`, { name });
        subhead = text('subhead.reconnect', 'Approve the update to reconnect.');
        primaryLabel = text('action.reconnect', 'Reconnect');
    } else if (kind === 'requires_consent' && addedScopeCount === 1 && onlyAddedScopes) {
        const scope = diff.added[0]!;
        const values = { name, label: label(scope) };
        headline =
            scope.area === 'read'
                ? text('headline.read', `${name} is asking to see your ${values.label}`, values)
                : text(
                      'headline.write',
                      `${name} is asking to add ${values.label} to your account`,
                      values
                  );
        subhead = '';
        primaryLabel = text('action.allow', 'Allow');
    } else if (kind === 'requires_consent' && addedScopeCount > 1 && onlyAddedScopes) {
        headline = text('headline.multiple', `${name} is asking for more access`, { name });
        subhead = text('subhead.newItems', `${addedScopeCount} new items`, {
            count: addedScopeCount,
        });
        primaryLabel = text('action.allowAccess', 'Allow access');
    } else if (kind === 'requires_consent') {
        headline = text('headline.changed', `${name} changed its request`, { name });
        subhead = text('subhead.review', "Review what's different.");
        primaryLabel = text('action.allow', 'Allow');
    } else if (kind === 'expanded_optional') {
        headline = text('headline.optional', `${name} has a new option`, { name });
        subhead = text(
            'subhead.optional',
            'Turn it on if you want. Nothing changes unless you do.'
        );
        primaryLabel = text('action.continue', 'Continue');
    } else {
        const removed = diff.removed[0];
        headline = removed
            ? text('headline.removed', `${name} now sees less`, { name })
            : text('headline.changed', `${name} changed its request`, { name });
        subhead = removed
            ? text('subhead.removed', `Stopped asking for ${label(removed)}.`, {
                  label: label(removed),
              })
            : text('subhead.changed', 'Its request has changed.');
        primaryLabel = text('action.done', 'Done');
    }
    const row = (scope: ConsentFlowContractScope, change: 'added' | 'removed' | 'changed') => {
        const copy = displayCopy(scope);
        return { scope, change, label: copy.label, subtitle: scope.reason || copy.description };
    };
    return {
        headline,
        subhead,
        rows: [
            ...diff.added.map(scope => row(scope, 'added')),
            ...diff.removed.map(scope => row(scope, 'removed')),
            ...diff.changed.map(scope => row(scope, 'changed')),
        ],
        primaryLabel,
    };
};
