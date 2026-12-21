import type {
    ConsentFlowContractDetails,
    ConsentFlowTerms,
    PaginatedConsentFlowTerms,
} from '@learncard/types';
import { hasOpenNewOptionsWindow } from '@learncard/helpers';
import { CredentialCategoryEnum, isLearnCardAiPassportContractUri } from 'learn-card-base';
import type { HcpEntry, HcpEvent, HcpGrant } from 'learn-card-base/hcp/useHcp';

import {
    AREA_CATEGORY,
    AREA_FILL_THRESHOLD,
    AREA_IDS,
    areaForCategory,
    isPrivateArea,
    normalizeEntryText,
    type AreaId,
} from '../hcp/your-info/areas';
import { categoryName, entryText, type RegisteredCategory } from '../hcp/hcpModel';
import {
    chosenHcpCategories,
    contractHcpAccess,
    contractHcpCategories,
    isOAuthClientContract,
} from '../consentFlow/hcpTerms';

export type ConsentedContractRecord = PaginatedConsentFlowTerms['records'][number];

export type WriteMode = 'off' | 'suggest' | 'direct';
export type GrantDurationOption = '1h' | '4h' | '24h' | 'ongoing';
export type AppGroupKey = 'ai' | 'school' | 'app';
export type ActivityTabKey = 'all' | 'actions' | 'requests';
export type RequestStatus = 'pending' | 'approved' | 'declined' | 'expired';
export type RequestDirection = 'read' | 'write' | 'read-write';
export type UniversalChoice = 'unchanged' | 'share-all' | 'stop-sharing';

export const READ_DENIED_EVENT_TYPE = 'https://learncard.com/hcp/v1/events/read-denied';
export const SUGGESTION_ACCEPTED_EVENT_TYPE =
    'https://learncard.com/hcp/v1/events/suggestion-accepted';
export const REFRESH_REUSE_EVENT_TYPE = 'https://learncard.com/hcp/v1/events/refresh-token-reuse';

// ---------------------------------------------------------------------------
// 1. Passport Categories (9 core + Qualifications appended, off by default)
// ---------------------------------------------------------------------------

export type PassportCategoryId =
    | 'badges'
    | 'achievements'
    | 'studies'
    | 'portfolio'
    | 'assistance'
    | 'experiences'
    | 'ids'
    | 'skills'
    | 'learningHistory'
    | 'qualifications';

export type PassportCategorySpec = {
    id: PassportCategoryId;
    label: string;
    enumKey: CredentialCategoryEnum;
    /** Alternative contract keys that map to this Passport category. */
    aliases: readonly string[];
    /** Tailwind shade-50 background + navy text per IMPLEMENTATION.md. */
    bgClass: string;
    iconColorClass: string;
    defaultEnabled: boolean;
};

export const PASSPORT_CATEGORIES: readonly PassportCategorySpec[] = [
    {
        id: 'badges',
        label: 'Badges',
        enumKey: CredentialCategoryEnum.socialBadge,
        aliases: ['Social Badge', 'Merit Badge'],
        bgClass: 'bg-blue-50',
        iconColorClass: 'text-blue-600',
        defaultEnabled: true,
    },
    {
        id: 'achievements',
        label: 'Achievements',
        enumKey: CredentialCategoryEnum.achievement,
        aliases: ['Achievement'],
        bgClass: 'bg-pink-50',
        iconColorClass: 'text-pink-600',
        defaultEnabled: true,
    },
    {
        id: 'studies',
        label: 'Studies',
        enumKey: CredentialCategoryEnum.course,
        aliases: ['Course'],
        bgClass: 'bg-emerald-50',
        iconColorClass: 'text-emerald-600',
        defaultEnabled: true,
    },
    {
        id: 'portfolio',
        label: 'Portfolio',
        enumKey: CredentialCategoryEnum.accomplishment,
        aliases: ['Accomplishment'],
        bgClass: 'bg-yellow-50',
        iconColorClass: 'text-amber-600',
        defaultEnabled: true,
    },
    {
        id: 'assistance',
        label: 'Assistance',
        enumKey: CredentialCategoryEnum.accommodation,
        aliases: ['Accommodation'],
        bgClass: 'bg-violet-50',
        iconColorClass: 'text-violet-600',
        defaultEnabled: true,
    },
    {
        id: 'experiences',
        label: 'Experiences',
        enumKey: CredentialCategoryEnum.workHistory,
        aliases: ['Work History', 'Experience', 'Resume'],
        bgClass: 'bg-cyan-50',
        iconColorClass: 'text-cyan-700',
        defaultEnabled: true,
    },
    {
        id: 'ids',
        label: 'IDs',
        enumKey: CredentialCategoryEnum.id,
        aliases: ['ID'],
        bgClass: 'bg-blue-50',
        iconColorClass: 'text-blue-600',
        defaultEnabled: true,
    },
    {
        id: 'skills',
        label: 'Skills',
        enumKey: CredentialCategoryEnum.skill,
        aliases: ['Skill', 'Self-Assigned Skills'],
        bgClass: 'bg-amber-50',
        iconColorClass: 'text-amber-600',
        defaultEnabled: true,
    },
    {
        id: 'learningHistory',
        label: 'Learning History',
        enumKey: CredentialCategoryEnum.learningHistory,
        aliases: ['Learning History'],
        bgClass: 'bg-teal-50',
        iconColorClass: 'text-teal-700',
        defaultEnabled: true,
    },
    {
        id: 'qualifications',
        label: 'Qualifications',
        enumKey: CredentialCategoryEnum.qualifications,
        aliases: ['Qualifications'],
        bgClass: 'bg-orange-50',
        iconColorClass: 'text-orange-600',
        defaultEnabled: false,
    },
] as const;

/**
 * Every credential category a contract offers, keyed by the contract's own key.
 * Unlike the PassportCategoryId maps, this keeps standard categories outside the
 * Passport map (WorkHistory, Membership, ...) and arbitrary custom categories.
 */
export type ContractCredentialCategory = {
    key: string;
    readOffered: boolean;
    readEnabled: boolean;
    writeOffered: boolean;
    writeMode: WriteMode;
    canDirectWrite: boolean;
};

const extractContractCredentialCategories = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContractDetails | undefined
): ContractCredentialCategory[] => {
    const offeredRead = contract?.contract?.read?.credentials?.categories ?? {};
    const offeredWrite = contract?.contract?.write?.credentials?.categories ?? {};
    const readTerms = terms?.read?.credentials?.categories ?? {};
    const writeTerms = terms?.write?.credentials?.categories ?? {};
    const canWriteTerms = terms?.write?.credentials?.canWrite ?? {};
    const keys = [...new Set([...Object.keys(offeredRead), ...Object.keys(offeredWrite)])];
    return keys.map(key => {
        const read = readTerms[key];
        const meta = offeredWrite[key] as { canWrite?: boolean } | undefined;
        const canDirectWrite = meta?.canWrite !== false;
        let writeMode: WriteMode = 'off';
        if (writeTerms[key]) {
            writeMode = canWriteTerms[key] === false || !canDirectWrite ? 'suggest' : 'direct';
        }
        return {
            key,
            readOffered: key in offeredRead,
            readEnabled: Boolean(
                read?.sharing || read?.shareAll || (read?.shared?.length ?? 0) > 0
            ),
            writeOffered: key in offeredWrite,
            writeMode,
            canDirectWrite,
        };
    });
};

export const passportCategoryForContractKey = (key: string): PassportCategorySpec | undefined =>
    PASSPORT_CATEGORIES.find(
        spec => spec.enumKey === key || spec.aliases.includes(key) || spec.id === key
    );

export const passportCategoryById = (id: PassportCategoryId): PassportCategorySpec =>
    PASSPORT_CATEGORIES.find(spec => spec.id === id) ?? PASSPORT_CATEGORIES[0];

// ---------------------------------------------------------------------------
// 2. Eight Portable Memory Areas (exact order, copy, colors, and prompts)
// ---------------------------------------------------------------------------

export type AreaPrompt = {
    question: string;
    suggestions: readonly [string, string, string];
};

export type MemoryAreaMeta = {
    id: AreaId;
    category: RegisteredCategory;
    title: string;
    subtitle: string;
    sharedSubtitle?: string;
    chips: readonly [string, string];
    badgeBg: string;
    badgeFg: string;
    prompts: readonly AreaPrompt[];
};

export const MEMORY_AREAS: readonly MemoryAreaMeta[] = [
    {
        id: 'howITalk',
        category: AREA_CATEGORY.howITalk,
        title: 'How I like to talk',
        subtitle: 'Style, format and language',
        chips: ['Keep answers short and skimmable', 'My first language is…'],
        badgeBg: '#e2f2ff',
        badgeFg: '#2386e7',
        prompts: [
            {
                question: 'How would you like apps to reply to you?',
                suggestions: [
                    'Start with the main point.',
                    'Use a friendly tone.',
                    'Give me a step-by-step answer.',
                ],
            },
            {
                question: 'What makes a long answer easier to read?',
                suggestions: [
                    'Use short paragraphs.',
                    'Use headings and bullets.',
                    'End with a quick recap.',
                ],
            },
            {
                question: 'What kind of feedback feels helpful?',
                suggestions: [
                    'Be direct and specific.',
                    'Start with what’s working.',
                    'Give me one thing to try next.',
                ],
            },
        ],
    },
    {
        id: 'goalsLimits',
        category: AREA_CATEGORY.goalsLimits,
        title: 'Goals & limits',
        subtitle: 'What I’m working toward and my time limits',
        chips: ['I want to practice daily', 'My next goal is…'],
        badgeBg: '#eee9ff',
        badgeFg: '#7960d9',
        prompts: [
            {
                question: 'What would you like to work toward right now?',
                suggestions: [
                    'I want to learn a new skill.',
                    'I’m preparing for an exam.',
                    'I want to build a portfolio.',
                ],
            },
            {
                question: 'How much time feels realistic for that?',
                suggestions: [
                    'I can spare 15 minutes a day.',
                    'I have an hour each weekend.',
                    'I need a flexible plan.',
                ],
            },
            {
                question: 'What helps you stick with a goal?',
                suggestions: [
                    'Break it into weekly milestones.',
                    'Celebrate small wins.',
                    'Give me a daily checklist.',
                ],
            },
        ],
    },
    {
        id: 'howILearn',
        category: AREA_CATEGORY.howILearn,
        title: 'How I learn',
        subtitle: 'Learning pace and preferences',
        chips: ['Show me examples before theory', 'I learn best when…'],
        badgeBg: '#ddfaf1',
        badgeFg: '#009b7a',
        prompts: [
            {
                question: 'When you’re learning something new, what helps it click?',
                suggestions: [
                    'Show me a worked example.',
                    'Let me try it myself.',
                    'Use diagrams when possible.',
                ],
            },
            {
                question: 'How would you like to check your progress?',
                suggestions: [
                    'Quiz me after each topic.',
                    'Ask me to explain it back.',
                    'Give me a small project.',
                ],
            },
            {
                question: 'What do you like to do when you get stuck?',
                suggestions: [
                    'Give me a hint first.',
                    'Try a different explanation.',
                    'Walk me through it step by step.',
                ],
            },
        ],
    },
    {
        id: 'myWork',
        category: AREA_CATEGORY.myWork,
        title: 'My work',
        subtitle: 'My role, tools and routines',
        chips: ['I work remotely', 'I use these tools…'],
        badgeBg: '#ffedef',
        badgeFg: '#d9587e',
        prompts: [
            {
                question: 'What kind of work fills most of your day?',
                suggestions: ['I work on creative projects.', 'I teach others.', 'I’m a student.'],
            },
            {
                question: 'What helps you stay organized at work?',
                suggestions: [
                    'I use a daily checklist.',
                    'I plan my week in a calendar.',
                    'I organize tasks by project.',
                ],
            },
            {
                question: 'When do you do your best work?',
                suggestions: [
                    'I need quiet time to focus.',
                    'I like brainstorming with others.',
                    'I prefer short bursts of work.',
                ],
            },
        ],
    },
    {
        id: 'whatICareAbout',
        category: AREA_CATEGORY.whatICareAbout,
        title: 'What I care about',
        subtitle: 'My values and boundaries',
        chips: ['Use inclusive language', 'Avoid topics like…'],
        badgeBg: '#eee9ff',
        badgeFg: '#7960d9',
        prompts: [
            {
                question: 'What matters most when you’re weighing options?',
                suggestions: [
                    'I value affordability.',
                    'I prefer sustainable options.',
                    'I like supporting local businesses.',
                ],
            },
            {
                question: 'What would you like apps to keep in mind?',
                suggestions: [
                    'Use inclusive language.',
                    'Avoid spoilers.',
                    'Offer free alternatives first.',
                ],
            },
            {
                question: 'What do you look for in a recommendation?',
                suggestions: [
                    'Show me a range of perspectives.',
                    'Explain the trade-offs.',
                    'Include sources I can check.',
                ],
            },
        ],
    },
    {
        id: 'mySchedule',
        category: AREA_CATEGORY.mySchedule,
        title: 'My schedule',
        subtitle: 'Availability and scheduling preferences',
        chips: ['Keep weekends free', 'I’m usually free…'],
        badgeBg: '#e2f2ff',
        badgeFg: '#2386e7',
        prompts: [
            {
                question: 'When do you usually have time to focus?',
                suggestions: [
                    'I focus best in the morning.',
                    'Afternoons work best for me.',
                    'I prefer evenings.',
                ],
            },
            {
                question: 'What time would you like to keep free?',
                suggestions: [
                    'Keep weekends free.',
                    'Leave lunch breaks open.',
                    'Avoid early meetings.',
                ],
            },
            {
                question: 'How do you like to plan your week?',
                suggestions: [
                    'Plan a few days ahead.',
                    'Leave time between meetings.',
                    'Keep my schedule flexible.',
                ],
            },
        ],
    },
    {
        id: 'whereIAm',
        category: AREA_CATEGORY.whereIAm,
        title: 'Where I am',
        subtitle: 'Places and travel limits',
        chips: ['I prefer online events', 'I can travel up to…'],
        badgeBg: '#ffedef',
        badgeFg: '#d9587e',
        prompts: [
            {
                question: 'Where do you prefer to take part in activities?',
                suggestions: [
                    'I prefer online events.',
                    'I like local events.',
                    'I’m open to hybrid options.',
                ],
            },
            {
                question: 'How far are you comfortable traveling?',
                suggestions: [
                    'Keep it within walking distance.',
                    'I can travel up to 30 minutes.',
                    'I need public transit nearby.',
                ],
            },
            {
                question: 'What makes a place easy for you to visit?',
                suggestions: [
                    'I prefer places near a bus stop.',
                    'I look for bike parking.',
                    'I like walkable neighborhoods.',
                ],
            },
        ],
    },
    {
        id: 'accessWellbeing',
        category: AREA_CATEGORY.accessWellbeing,
        title: 'Access & wellbeing',
        subtitle: 'Accessibility needs · Private by default',
        sharedSubtitle: 'Accessibility needs and support',
        chips: ['Include video captions', 'I need help with…'],
        badgeBg: '#ddfaf1',
        badgeFg: '#009b7a',
        prompts: [
            {
                question: 'What would make content easier for you to use?',
                suggestions: [
                    'Include video captions.',
                    'Use high contrast.',
                    'Offer a text version of audio.',
                ],
            },
            {
                question: 'What helps you stay comfortable while learning?',
                suggestions: [
                    'Remind me to take breaks.',
                    'Avoid flashing animations.',
                    'Let me work at my own pace.',
                ],
            },
            {
                question: 'What makes instructions easier to follow?',
                suggestions: [
                    'Give me one step at a time.',
                    'Pair words with pictures.',
                    'Let me set my own pace.',
                ],
            },
        ],
    },
] as const;

export const memoryAreaMeta = (id: AreaId): MemoryAreaMeta =>
    MEMORY_AREAS.find(a => a.id === id) ?? MEMORY_AREAS[0];

export const MAX_MEMORY_LENGTH = 300;

export const hasDuplicateInArea = (entries: readonly HcpEntry[], candidate: string): boolean => {
    const key = normalizeEntryText(candidate);
    if (!key) return false;
    return entries.some(entry => normalizeEntryText(entryText(entry)) === key);
};

/** 8-segment progress counts: full (>= 2 entries), partial (=== 1 entry), empty (0). */
export const memoryProgressSegments = (
    countsByArea: readonly number[]
): { full: number; partial: number; allFilled: boolean } => {
    const full = countsByArea.filter(c => c >= AREA_FILL_THRESHOLD).length;
    const partial = countsByArea.filter(c => c === 1).length;
    return { full, partial, allFilled: full === AREA_IDS.length };
};

// ---------------------------------------------------------------------------
// 3. Connected Apps Adapter (ConsentFlow contracts + direct HCP grants)
// ---------------------------------------------------------------------------

export type ConnectedApp = {
    id: string;
    name: string;
    purpose: string;
    image?: string;
    group: AppGroupKey;
    status: 'active' | 'expired';
    expiresAt: string | null;
    isOAuthClient: boolean;
    /** Underlying ConsentFlow record, when contract-backed. */
    contract?: ConsentedContractRecord;
    /** Underlying active HCP grant(s) for this app. */
    hcpGrants: HcpGrant[];
    /** Direct (non-contract) HCP client DID when standalone. */
    directClientDid?: string;
    /** Portable Memory areas this app can currently read. */
    memoryReadAreas: AreaId[];
    /** Portable Memory areas this app is eligible to read (contract-offered, or all 8 for direct). */
    eligibleMemoryReadAreas: AreaId[];
    /** Portable Memory write mode. */
    memoryWriteMode: WriteMode;
    /** Whether the backend supports direct HCP writes for this connection (false for contracts). */
    canDirectWriteMemory: boolean;
    /** Whether this app can write/suggest to Portable Memory at all. */
    supportsMemoryWrite: boolean;
    /** Passport categories currently readable. */
    passportRead: PassportCategoryId[];
    /** Passport categories offered for reading by the contract. */
    eligiblePassportRead: PassportCategoryId[];
    /** Passport categories write modes. */
    passportWrite: Partial<Record<PassportCategoryId, WriteMode>>;
    /** Passport categories offered for writing by the contract, with whether direct write is allowed. */
    eligiblePassportWrite: Partial<Record<PassportCategoryId, { canDirectWrite: boolean }>>;
    /** Every credential category the contract offers, by original contract key. */
    credentialCategories: ContractCredentialCategory[];
    /** Count-first summary totals. */
    readCount: number;
    writeCount: number;
    pendingCount: number;
    /** Whether referral outcome submission is supported. */
    supportsOutcomes: boolean;
    outcomeCount: number;
};

const SCHOOL_PATTERN = /school|universit|college|academ|district|campus|education|institute|k-?12/i;
const AI_PATTERN = /\bai\b|gpt|claude|assistant|copilot|chatbot|\bbot\b|mcp/i;

export const classifyAppGroup = (name: string, uri?: string): AppGroupKey => {
    if ((uri && isLearnCardAiPassportContractUri(uri)) || AI_PATTERN.test(name)) return 'ai';
    if (SCHOOL_PATTERN.test(name)) return 'school';
    return 'app';
};

export const APP_GROUP_ORDER: readonly AppGroupKey[] = ['ai', 'school', 'app'];

export const APP_GROUP_LABELS: Record<AppGroupKey, string> = {
    ai: 'AI & assistants',
    school: 'Schools',
    app: 'Apps',
};

const extractPassportRead = (terms: ConsentFlowTerms | undefined): PassportCategoryId[] => {
    const categories = terms?.read?.credentials?.categories ?? {};
    const found = new Set<PassportCategoryId>();
    for (const [key, val] of Object.entries(categories)) {
        if (val?.sharing || val?.shareAll || (val?.shared?.length ?? 0) > 0) {
            const spec = passportCategoryForContractKey(key);
            if (spec) found.add(spec.id);
        }
    }
    return PASSPORT_CATEGORIES.map(c => c.id).filter(id => found.has(id));
};

const extractEligiblePassportRead = (
    contract: ConsentFlowContractDetails | undefined
): PassportCategoryId[] => {
    const categories = contract?.contract?.read?.credentials?.categories ?? {};
    const found = new Set<PassportCategoryId>();
    for (const key of Object.keys(categories)) {
        const spec = passportCategoryForContractKey(key);
        if (spec) found.add(spec.id);
    }
    return PASSPORT_CATEGORIES.map(c => c.id).filter(id => found.has(id));
};

const extractPassportWrite = (
    terms: ConsentFlowTerms | undefined,
    contract: ConsentFlowContractDetails | undefined
): {
    modes: Partial<Record<PassportCategoryId, WriteMode>>;
    eligible: Partial<Record<PassportCategoryId, { canDirectWrite: boolean }>>;
} => {
    const offered = contract?.contract?.write?.credentials?.categories ?? {};
    const chosen = terms?.write?.credentials?.categories ?? {};
    const chosenCanWrite = terms?.write?.credentials?.canWrite ?? {};
    const modes: Partial<Record<PassportCategoryId, WriteMode>> = {};
    const eligible: Partial<Record<PassportCategoryId, { canDirectWrite: boolean }>> = {};

    for (const [key, meta] of Object.entries(offered)) {
        const spec = passportCategoryForContractKey(key);
        if (!spec) continue;
        // Contract category canWrite defaults to true unless explicitly false.
        const contractAllowsDirect =
            (meta as { canWrite?: boolean } | undefined)?.canWrite !== false;
        eligible[spec.id] = { canDirectWrite: contractAllowsDirect };

        if (!chosen[key]) {
            modes[spec.id] = 'off';
        } else if (chosenCanWrite[key] === false || !contractAllowsDirect) {
            modes[spec.id] = 'suggest';
        } else {
            modes[spec.id] = 'direct';
        }
    }

    return { modes, eligible };
};

const areasFromHcpGrant = (grant: HcpGrant, action: 'read' | 'write'): AreaId[] => {
    const found = new Set<AreaId>();
    for (const detail of grant.access) {
        if (!detail.actions.includes(action)) continue;
        for (const cat of detail.categories) {
            const area = areaForCategory(cat);
            if (area) found.add(area);
        }
    }
    return AREA_IDS.filter(id => found.has(id));
};

export const buildConnectedApps = (params: {
    contracts: readonly ConsentedContractRecord[];
    grants: readonly HcpGrant[];
    pendingCountByAppId?: Readonly<Record<string, number>>;
}): ConnectedApp[] => {
    const { contracts, grants, pendingCountByAppId = {} } = params;
    const grantsByContractUri = new Map<string, HcpGrant[]>();
    const directGrantsByClient = new Map<string, HcpGrant[]>();

    for (const grant of grants) {
        if (grant.source.type === 'consentflow') {
            const uri = grant.source.contractUri;
            grantsByContractUri.set(uri, [...(grantsByContractUri.get(uri) ?? []), grant]);
        } else {
            const did = grant.client.id;
            directGrantsByClient.set(did, [...(directGrantsByClient.get(did) ?? []), grant]);
        }
    }

    const apps: ConnectedApp[] = [];

    for (const record of contracts) {
        if (record.status === 'withdrawn') continue;
        const contractUri = record.contract.uri;
        const linkedGrants = grantsByContractUri.get(contractUri) ?? [];
        const activeLinkedGrants = linkedGrants.filter(g => g.status === 'active');
        const hcpOffered = contractHcpAccess(record.contract.contract);
        const hcpChosen = chosenHcpCategories(record.terms, record.contract.contract);

        const eligibleMemoryReadAreas = AREA_IDS.filter(id =>
            hcpOffered.read.includes(AREA_CATEGORY[id])
        );
        const memoryReadAreas = AREA_IDS.filter(id => {
            const cat = AREA_CATEGORY[id];
            if (linkedGrants.length > 0) {
                return activeLinkedGrants.some(g => areasFromHcpGrant(g, 'read').includes(id));
            }
            return hcpOffered.read.includes(cat) && hcpChosen.includes(cat);
        });

        const supportsMemoryWrite = hcpOffered.suggest.length > 0;
        const hasMemoryWrite =
            supportsMemoryWrite &&
            (linkedGrants.length > 0
                ? activeLinkedGrants.some(g => areasFromHcpGrant(g, 'write').length > 0)
                : hcpOffered.suggest.some(cat => hcpChosen.includes(cat)));

        const passportRead = extractPassportRead(record.terms);
        const eligiblePassportRead = extractEligiblePassportRead(record.contract);
        const { modes: passportWrite, eligible: eligiblePassportWrite } = extractPassportWrite(
            record.terms,
            record.contract
        );

        // Count every contract credential category, including unmapped and custom keys.
        const credentialCategories = extractContractCredentialCategories(
            record.terms,
            record.contract
        );
        const credentialReadCount = credentialCategories.filter(c => c.readEnabled).length;
        const credentialWriteCount = credentialCategories.filter(
            c => c.writeOffered && c.writeMode !== 'off'
        ).length;
        const readCount = memoryReadAreas.length + credentialReadCount;
        const writeCount = credentialWriteCount + (hasMemoryWrite ? 1 : 0);

        const expiresAt =
            activeLinkedGrants.find(g => g.expiresAt)?.expiresAt ??
            (linkedGrants.length === 0 ? (record.expiresAt ?? null) : null);
        // The contract's own expiry ends all access. An expired HCP grant only ends the
        // app when no Passport permission is left either.
        const contractExpired = Boolean(
            record.expiresAt && Date.parse(record.expiresAt) <= Date.now()
        );
        const hasPassportAccess = credentialCategories.some(
            c => c.readEnabled || (c.writeOffered && c.writeMode !== 'off')
        );
        const hcpGrantExpired = linkedGrants.length > 0 && activeLinkedGrants.length === 0;
        const isExpired =
            contractExpired ||
            Boolean(expiresAt && Date.parse(expiresAt) <= Date.now()) ||
            (hcpGrantExpired && !hasPassportAccess);

        const id = contractUri;
        apps.push({
            id,
            name: record.contract.name || 'Connected app',
            purpose: record.contract.subtitle || record.contract.description || '',
            image: record.contract.image,
            group: classifyAppGroup(record.contract.name || '', contractUri),
            status: isExpired ? 'expired' : 'active',
            expiresAt,
            isOAuthClient: isOAuthClientContract(record.contract),
            contract: record,
            hcpGrants: linkedGrants,
            memoryReadAreas,
            eligibleMemoryReadAreas,
            memoryWriteMode: hasMemoryWrite ? 'suggest' : 'off',
            // Contract grants never write directly per brain-service CreateGrantInputSchema
            canDirectWriteMemory: false,
            supportsMemoryWrite,
            passportRead,
            eligiblePassportRead,
            passportWrite,
            eligiblePassportWrite,
            credentialCategories,
            readCount,
            writeCount,
            pendingCount: pendingCountByAppId[id] ?? 0,
            // Same rule as the previous Edit Access view: any live consent can attach outcomes.
            supportsOutcomes: record.status === 'live',
            outcomeCount: record.terms?.outcomes?.length ?? 0,
        });
    }

    for (const [clientDid, clientGrants] of directGrantsByClient.entries()) {
        const activeOrLatest = clientGrants[0];
        if (!activeOrLatest) continue;
        const memoryReadSet = new Set<AreaId>();
        let memoryWriteMode: WriteMode = 'off';
        for (const g of clientGrants) {
            if (g.status !== 'active') continue;
            for (const area of areasFromHcpGrant(g, 'read')) memoryReadSet.add(area);
            if (areasFromHcpGrant(g, 'write').length > 0) {
                memoryWriteMode = g.canWrite ? 'direct' : 'suggest';
            }
        }
        const memoryReadAreas = AREA_IDS.filter(id => memoryReadSet.has(id));
        const name = activeOrLatest.client.name || clientDid;
        const expiresAt = clientGrants.find(g => g.status === 'active')?.expiresAt ?? null;
        const allExpired = clientGrants.every(g => g.status === 'expired');

        apps.push({
            id: clientDid,
            name,
            purpose:
                activeOrLatest.access[0]?.purposes[0]?.description ?? 'Portable Memory connection',
            group: classifyAppGroup(name),
            status: allExpired ? 'expired' : 'active',
            expiresAt,
            isOAuthClient: false,
            hcpGrants: clientGrants,
            directClientDid: clientDid,
            memoryReadAreas,
            eligibleMemoryReadAreas: [...AREA_IDS],
            memoryWriteMode,
            canDirectWriteMemory: true,
            supportsMemoryWrite: true,
            passportRead: [],
            eligiblePassportRead: [],
            passportWrite: {},
            eligiblePassportWrite: {},
            credentialCategories: [],
            readCount: memoryReadAreas.length,
            writeCount: memoryWriteMode === 'off' ? 0 : 1,
            pendingCount: pendingCountByAppId[clientDid] ?? 0,
            supportsOutcomes: false,
            outcomeCount: 0,
        });
    }

    return apps;
};

/** Count-first permission summary parts, omitting zero counts. */
export const formatPermissionSummary = (readCount: number, writeCount: number): string => {
    const parts: string[] = [];
    if (readCount > 0) parts.push(`${readCount} Read`);
    if (writeCount > 0) parts.push(`${writeCount} Write`);
    return parts.length > 0 ? parts.join(' • ') : 'No access';
};

export const formatPendingCount = (count: number): string =>
    count === 1 ? '1 Pending request' : `${count} Pending requests`;

// ---------------------------------------------------------------------------
// 4. Pending Requests & Activity Feed Adapter
// ---------------------------------------------------------------------------

export type ContractRequestSummary = {
    requestId?: string | null;
    contractUri?: string | null;
    contractName?: string | null;
    contract?: { uri?: string | null; name?: string | null } | null;
    profile?: { displayName?: string | null; profileId?: string | null } | null;
    status?: 'pending' | 'accepted' | 'denied' | 'cancelled' | null;
    readStatus?: 'unseen' | 'seen' | null;
    createdAt?: string | null;
    updatedAt?: string | null;
    expiresAt?: string | null;
    requestedBy?: string | null;
};

export type PendingRequest =
    | {
          id: string;
          kind: 'invitation';
          appId: string;
          appName: string;
          description: string;
          timestamp: number;
          direction: RequestDirection;
          contractUri: string;
          requestId: string;
      }
    | {
          id: string;
          kind: 'memory-suggestion';
          appId: string;
          appName: string;
          description: string;
          timestamp: number;
          direction: 'write';
          entry: HcpEntry;
          areaId: AreaId | undefined;
          category: string;
      }
    | {
          id: string;
          kind: 'scope-change';
          appId: string;
          appName: string;
          description: string;
          timestamp: number;
          direction: RequestDirection;
          contract: ConsentedContractRecord;
      }
    | {
          id: string;
          kind: 'missing-access';
          appId: string;
          appName: string;
          description: string;
          timestamp: number;
          direction: 'read';
          event: HcpEvent;
          areaId: AreaId | undefined;
          category: string;
      };

export type ActivityItem = {
    id: string;
    timestamp: number;
    dateOnly?: boolean;
    message: string;
    tab: 'action' | 'request';
    requestStatus?: RequestStatus;
    requestDirection?: RequestDirection;
    initiator: 'user' | 'app';
    actorName: string;
    appId?: string;
    appName?: string;
    /** Linked pending request when still actionable. */
    pendingRequest?: PendingRequest;
    /** Linked HCP audit event, when sourced from audit.list. */
    auditEvent?: HcpEvent;
    /** Linked withdrawn memory ID for in-session Undo removal. */
    withdrawnEntryId?: string;
};

const toMillis = (iso?: string | null): number => {
    if (!iso) return 0;
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? ms : 0;
};

/**
 * Formats an event instant as "Dec 16 · 3:04 PM" in the viewer's local time,
 * or date-only when no time is present.
 */
export const formatActivityTime = (timestampMs: number, dateOnly = false): string => {
    if (!timestampMs || !Number.isFinite(timestampMs)) return '';
    const instant = new Date(timestampMs);
    const date = instant.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (dateOnly) return date;
    const time = instant.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
    });
    return `${date} · ${time}`;
};

const areaTitleForCategory = (cat: string): string => {
    const area = areaForCategory(cat);
    return area ? memoryAreaMeta(area).title : categoryName(cat);
};

export const buildPendingRequests = (params: {
    contractRequests: readonly ContractRequestSummary[];
    suggestedEntries: readonly HcpEntry[];
    contracts: readonly ConsentedContractRecord[];
    auditEvents: readonly HcpEvent[];
    apps: readonly ConnectedApp[];
}): PendingRequest[] => {
    const { contractRequests, suggestedEntries, contracts, auditEvents, apps } = params;
    const items: PendingRequest[] = [];
    const appNameById = new Map<string, string>();
    for (const app of apps) {
        appNameById.set(app.id, app.name);
        if (app.directClientDid) appNameById.set(app.directClientDid, app.name);
        for (const g of app.hcpGrants) appNameById.set(g.client.id, app.name);
    }

    // 1. Pending contract invitations
    for (const req of contractRequests) {
        const contractUri = req.contract?.uri ?? req.contractUri;
        if (req.status !== 'pending' || !req.requestId || !contractUri) continue;
        if (req.expiresAt && toMillis(req.expiresAt) <= Date.now()) continue;
        const appName =
            req.contract?.name ||
            req.contractName ||
            req.profile?.displayName ||
            req.profile?.profileId ||
            'App';
        items.push({
            id: `invite:${req.requestId}`,
            kind: 'invitation',
            appId: contractUri,
            appName,
            description: 'Wants to connect to LearnCard',
            timestamp: toMillis(req.createdAt || req.updatedAt),
            direction: 'read',
            contractUri,
            requestId: req.requestId,
        });
    }

    // 2. Pending HCP memory suggestions
    for (const entry of suggestedEntries) {
        if (entry.record.status !== 'suggested') continue;
        const category = entry.classification.categories[0] ?? 'general_preferences';
        const areaId = areaForCategory(category);
        const writerDid = entry.record.provenance?.source ?? '';
        const appName = appNameById.get(writerDid) ?? (writerDid || 'Connected app');
        items.push({
            id: `suggestion:${entry.id}`,
            kind: 'memory-suggestion',
            appId: writerDid || entry.id,
            appName,
            description: `Suggested a memory in ${areaTitleForCategory(category)}`,
            timestamp: toMillis(entry.record.provenance.recordedAt),
            direction: 'write',
            entry,
            areaId,
            category,
        });
    }

    // 3. Pending contract scope-change updates
    for (const record of contracts) {
        if (record.status === 'withdrawn') continue;
        if (!hasOpenNewOptionsWindow(record.newOptionsUntil)) continue;
        items.push({
            id: `scope:${record.contract.uri}`,
            kind: 'scope-change',
            appId: record.contract.uri,
            appName: record.contract.name || 'Connected app',
            description: 'Requested additional permissions',
            timestamp: Date.now(),
            direction: 'read',
            contract: record,
        });
    }

    // 4. Unresolved READ_DENIED_EVENT requests where the app still cannot read the category
    const seenDenied = new Set<string>();
    for (const event of auditEvents) {
        if (event.eventType !== READ_DENIED_EVENT_TYPE) continue;
        const clientDid = event.participants.initiator.id;
        const category = event.categories[0];
        if (!category) continue;
        const areaId = areaForCategory(category);
        const app = apps.find(
            a => a.directClientDid === clientDid || a.hcpGrants.some(g => g.client.id === clientDid)
        );
        // If app already has read access to this area, the denial is resolved.
        if (areaId && app?.memoryReadAreas.includes(areaId)) continue;
        const dedupeKey = `${clientDid}:${category}`;
        if (seenDenied.has(dedupeKey)) continue;
        seenDenied.add(dedupeKey);
        const appName = app?.name ?? appNameById.get(clientDid) ?? 'Connected app';
        items.push({
            id: `denied:${event.eventId}`,
            kind: 'missing-access',
            appId: app?.id ?? clientDid,
            appName,
            description: `Asked to read ${areaTitleForCategory(category)}`,
            timestamp: toMillis(event.timestamp),
            direction: 'read',
            event,
            areaId,
            category,
        });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp);
};

const describeAuditEvent = (
    event: HcpEvent,
    appName: string | undefined
): {
    message: string;
    tab: 'action' | 'request';
    requestStatus?: RequestStatus;
    requestDirection?: RequestDirection;
} => {
    const label = appName || 'an app';
    const areaLabel = event.categories[0]
        ? areaTitleForCategory(event.categories[0])
        : 'your memory';
    switch (event.eventType) {
        case 'context.created':
            if (event.participants.initiator.role === 'context-client') {
                return {
                    message: `${label} suggested a memory in ${areaLabel}`,
                    tab: 'request',
                    requestStatus: 'approved',
                    requestDirection: 'write',
                };
            }
            return { message: `You added a memory to ${areaLabel}`, tab: 'action' };
        case 'context.revised':
            return { message: `You edited a memory in ${areaLabel}`, tab: 'action' };
        case 'context.withdrawn':
            return { message: `You removed a memory from ${areaLabel}`, tab: 'action' };
        case 'context.read':
            return { message: `${label} read ${areaLabel}`, tab: 'action' };
        case 'context.expired':
            return { message: `A memory in ${areaLabel} expired`, tab: 'action' };
        case 'context.exported':
            return { message: 'You exported your Portable Memory', tab: 'action' };
        case 'grant.issued':
            return { message: `You updated access for ${label}`, tab: 'action' };
        case 'grant.revoked':
            return { message: `You revoked access for ${label}`, tab: 'action' };
        case 'grant.expired':
            return { message: `Access expired for ${label}`, tab: 'action' };
        case SUGGESTION_ACCEPTED_EVENT_TYPE:
            return { message: `You accepted a suggestion in ${areaLabel}`, tab: 'action' };
        case READ_DENIED_EVENT_TYPE:
            return {
                message: `${label} asked to read ${areaLabel}`,
                tab: 'request',
                requestStatus: 'pending',
                requestDirection: 'read',
            };
        case REFRESH_REUSE_EVENT_TYPE:
            return { message: `Session token reset for ${label}`, tab: 'action' };
        default:
            return { message: `Activity with ${label}`, tab: 'action' };
    }
};

export const buildActivityItems = (params: {
    auditEvents: readonly HcpEvent[];
    contractRequests: readonly ContractRequestSummary[];
    pendingRequests: readonly PendingRequest[];
    apps: readonly ConnectedApp[];
}): ActivityItem[] => {
    const { auditEvents, contractRequests, pendingRequests, apps } = params;
    const appByDidOrId = new Map<string, ConnectedApp>();
    for (const app of apps) {
        appByDidOrId.set(app.id, app);
        if (app.directClientDid) appByDidOrId.set(app.directClientDid, app);
        for (const g of app.hcpGrants) appByDidOrId.set(g.client.id, app);
    }

    const pendingById = new Map<string, PendingRequest>();
    const pendingDeniedByEventId = new Map<string, PendingRequest>();
    for (const req of pendingRequests) {
        pendingById.set(req.id, req);
        if (req.kind === 'missing-access') {
            pendingDeniedByEventId.set(req.event.eventId, req);
        }
    }

    const items: ActivityItem[] = [];

    // Pending requests that don't come from audit events (invitations, suggestions, scope changes)
    for (const req of pendingRequests) {
        if (req.kind === 'missing-access') continue;
        items.push({
            id: req.id,
            timestamp: req.timestamp,
            message: `${req.appName} · ${req.description}`,
            tab: 'request',
            requestStatus: 'pending',
            requestDirection: req.direction,
            initiator: 'app',
            actorName: req.appName,
            appId: req.appId,
            appName: req.appName,
            pendingRequest: req,
        });
    }

    // Resolved contract requests (approved / declined / expired)
    for (const req of contractRequests) {
        if (!req.requestId || !req.contractUri) continue;
        if (req.status === 'pending') {
            if (req.expiresAt && toMillis(req.expiresAt) <= Date.now()) {
                const appName = req.contractName || 'App';
                items.push({
                    id: `invite-expired:${req.requestId}`,
                    timestamp: toMillis(req.expiresAt),
                    message: `${appName} · Connection request expired`,
                    tab: 'request',
                    requestStatus: 'expired',
                    requestDirection: 'read',
                    initiator: 'app',
                    actorName: appName,
                    appId: req.contract?.uri ?? req.contractUri ?? undefined,
                    appName,
                });
            }
            continue;
        }
        const appName = req.contractName || 'App';
        const requestStatus: RequestStatus =
            req.status === 'accepted'
                ? 'approved'
                : req.status === 'denied'
                  ? 'declined'
                  : 'expired';
        items.push({
            id: `invite-history:${req.requestId}`,
            timestamp: toMillis(req.updatedAt || req.createdAt),
            message: `${appName} · Wants to connect to LearnCard`,
            tab: 'request',
            requestStatus,
            requestDirection: 'read',
            initiator: 'app',
            actorName: appName,
            appId: req.contract?.uri ?? req.contractUri ?? undefined,
            appName,
        });
    }

    // HCP audit events
    for (const event of auditEvents) {
        const initiatorRole = event.participants.initiator.role;
        const initiator: 'user' | 'app' = initiatorRole === 'management-client' ? 'user' : 'app';
        const linkedApp =
            appByDidOrId.get(event.participants.initiator.id) ??
            (event.grantId
                ? apps.find(a => a.hcpGrants.some(g => g.grantId === event.grantId))
                : undefined);
        const appName = linkedApp?.name;
        const described = describeAuditEvent(event, appName);
        const pendingDenied = pendingDeniedByEventId.get(event.eventId);

        const requestStatus =
            event.eventType === READ_DENIED_EVENT_TYPE
                ? pendingDenied
                    ? 'pending'
                    : 'approved'
                : described.requestStatus;

        items.push({
            id: `audit:${event.eventId}`,
            timestamp: toMillis(event.timestamp),
            message: described.message,
            tab: described.tab,
            requestStatus,
            requestDirection: described.requestDirection,
            initiator,
            actorName: initiator === 'user' ? 'You' : (appName ?? 'Connected app'),
            appId: linkedApp?.id,
            appName,
            pendingRequest: pendingDenied,
            auditEvent: event,
            withdrawnEntryId:
                event.eventType === 'context.withdrawn' ? (event.entryId ?? undefined) : undefined,
        });
    }

    return items.sort((a, b) => b.timestamp - a.timestamp);
};

/**
 * Filters and sorts Activity items:
 * - All: chronological (newest first)
 * - Actions: tab === 'action', newest first
 * - Requests: tab === 'request', pending first (newest first), then resolved (newest first)
 * - sourceFilter: 'all' | 'you' | appId
 */
export const filterActivityItems = (
    items: readonly ActivityItem[],
    tab: ActivityTabKey,
    sourceFilter: string
): ActivityItem[] => {
    const bySource = items.filter(item => {
        if (sourceFilter === 'all') return true;
        if (sourceFilter === 'you') return item.initiator === 'user';
        return item.appId === sourceFilter || item.appName === sourceFilter;
    });

    const byTab =
        tab === 'all'
            ? bySource
            : tab === 'actions'
              ? bySource.filter(i => i.tab === 'action')
              : bySource.filter(i => i.tab === 'request');

    if (tab === 'requests') {
        return [...byTab].sort((a, b) => {
            const aPending = a.requestStatus === 'pending' ? 1 : 0;
            const bPending = b.requestStatus === 'pending' ? 1 : 0;
            if (aPending !== bPending) return bPending - aPending;
            return b.timestamp - a.timestamp;
        });
    }

    return [...byTab].sort((a, b) => b.timestamp - a.timestamp);
};

export const hasPendingRequestsForSource = (
    items: readonly ActivityItem[],
    sourceFilter = 'all'
): boolean =>
    filterActivityItems(items, 'requests', sourceFilter).some(
        item => item.requestStatus === 'pending'
    );

// ---------------------------------------------------------------------------
// 5. Universal Sharing Defaults Diffing
// ---------------------------------------------------------------------------

/** Seven non-private areas included by default; Access & wellbeing is excluded by default. */
export const defaultUniversalAreaSelection = (): Record<AreaId, boolean> => {
    const result = {} as Record<AreaId, boolean>;
    for (const id of AREA_IDS) {
        result[id] = !isPrivateArea(id);
    }
    return result;
};

export type UniversalSharingUpdate = {
    app: ConnectedApp;
    allow: boolean;
    areaIds: AreaId[];
};

export const computeUniversalSharingDiff = (
    apps: readonly ConnectedApp[],
    includedAreas: Readonly<Record<AreaId, boolean>>,
    choices: Readonly<Record<string, UniversalChoice>>
): UniversalSharingUpdate[] => {
    const selectedIds = AREA_IDS.filter(id => includedAreas[id]);
    if (selectedIds.length === 0) return [];

    const updates: UniversalSharingUpdate[] = [];
    for (const app of apps) {
        const choice = choices[app.id] ?? 'unchanged';
        if (choice === 'unchanged') continue;
        const allow = choice === 'share-all';
        const changedAreas = selectedIds.filter(areaId => {
            // Never grant an area that the app's contract does not offer.
            if (allow && !app.eligibleMemoryReadAreas.includes(areaId)) return false;
            const currentlyShared = app.memoryReadAreas.includes(areaId);
            return currentlyShared !== allow;
        });
        if (changedAreas.length > 0) {
            updates.push({ app, allow, areaIds: changedAreas });
        }
    }
    return updates;
};

// ---------------------------------------------------------------------------
// 6. Per-Profile-DID Unread Activity Cursor
// ---------------------------------------------------------------------------

const UNREAD_KEY_PREFIX = 'lc_data_sharing_last_seen:';

export const getLastSeenActivityId = (profileDid: string | undefined | null): string | null => {
    if (!profileDid) return null;
    try {
        return window.localStorage.getItem(`${UNREAD_KEY_PREFIX}${profileDid}`);
    } catch {
        return null;
    }
};

export const setLastSeenActivityId = (
    profileDid: string | undefined | null,
    eventId: string | undefined
): void => {
    if (!profileDid || !eventId) return;
    try {
        window.localStorage.setItem(`${UNREAD_KEY_PREFIX}${profileDid}`, eventId);
    } catch {
        // Storage may be unavailable in restricted WebViews.
    }
};

export const countUnreadActivity = (
    items: readonly ActivityItem[],
    lastSeenId: string | null
): number => {
    if (items.length === 0) return 0;
    if (!lastSeenId) return items.length;
    const idx = items.findIndex(item => item.id === lastSeenId);
    return idx === -1 ? items.length : idx;
};
