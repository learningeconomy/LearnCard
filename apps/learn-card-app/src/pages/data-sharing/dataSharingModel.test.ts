import { describe, expect, it } from 'vitest';
import { CredentialCategoryEnum } from 'learn-card-base';
import type { HcpEntry, HcpEvent, HcpGrant } from 'learn-card-base/hcp/useHcp';

import {
    PASSPORT_CATEGORIES,
    MEMORY_AREAS,
    READ_DENIED_EVENT_TYPE,
    buildConnectedApps,
    buildPendingRequests,
    buildActivityItems,
    filterActivityItems,
    hasPendingRequestsForSource,
    defaultUniversalAreaSelection,
    computeUniversalSharingDiff,
    formatPermissionSummary,
    formatActivityTime,
    memoryProgressSegments,
    passportCategoryForContractKey,
    countUnreadActivity,
    type ConsentedContractRecord,
} from './dataSharingModel';

const makeGrant = (overrides: Partial<HcpGrant> = {}): HcpGrant =>
    ({
        grantId: 'grant-1',
        subject: { id: 'did:key:user' },
        client: { id: 'did:key:claude', name: 'Claude Code' },
        access: [
            {
                categories: ['general_preferences', 'education_learner_profile'],
                actions: ['read'],
                purposes: [
                    {
                        code: 'https://learncard.com/hcp/purposes/app-access',
                        description: 'Assist',
                    },
                ],
            },
        ],
        scopes: [],
        grantType: 'temporary',
        issuedAt: '2026-12-16T10:00:00.000Z',
        expiresAt: '2099-12-16T14:00:00.000Z',
        status: 'active',
        source: { type: 'direct' },
        canWrite: false,
        ...overrides,
    }) as HcpGrant;

const makeEntry = (overrides: Partial<HcpEntry> = {}): HcpEntry =>
    ({
        id: 'entry-1',
        schema: 'https://hcp.example/spec/entry/2.0',
        subject: { id: 'did:key:user' },
        content: {
            profile: 'https://hcp.example/spec/profiles/general-context/2.0',
            value: 'Keep answers short',
        },
        classification: { categories: ['general_preferences'] },
        assertion: { declarationType: 'person-declared' },
        record: {
            version: 1,
            status: 'active',
            provenance: { source: 'did:key:claude' },
        },
        ...overrides,
    }) as HcpEntry;

const makeEvent = (overrides: Partial<HcpEvent> = {}): HcpEvent =>
    ({
        eventId: 'ev-1',
        eventType: 'context.read',
        timestamp: '2026-12-16T15:04:00.000Z',
        participants: {
            initiator: { role: 'context-client', id: 'did:key:claude' },
            authorizingPrincipal: { id: 'did:key:user' },
            provider: { id: 'did:web:brain' },
        },
        entryId: null,
        categories: ['general_preferences'],
        purpose: 'Assist',
        purposeDescription: null,
        grantId: 'grant-1',
        data: {},
        ...overrides,
    }) as HcpEvent;

describe('dataSharingModel', () => {
    it('maps all 10 Passport categories with Qualifications off by default', () => {
        expect(PASSPORT_CATEGORIES).toHaveLength(10);
        expect(passportCategoryForContractKey(CredentialCategoryEnum.socialBadge)?.id).toBe(
            'badges'
        );
        expect(passportCategoryForContractKey(CredentialCategoryEnum.skill)?.id).toBe('skills');
        expect(passportCategoryForContractKey(CredentialCategoryEnum.learningHistory)?.id).toBe(
            'learningHistory'
        );
        expect(passportCategoryForContractKey(CredentialCategoryEnum.course)?.id).toBe('studies');
        const qual = passportCategoryForContractKey(CredentialCategoryEnum.qualifications);
        expect(qual?.id).toBe('qualifications');
        expect(qual?.defaultEnabled).toBe(false);
    });

    it('preserves Amy’s 8 memory areas in exact order and computes progress segments', () => {
        expect(MEMORY_AREAS.map(a => a.title)).toEqual([
            'How I like to talk',
            'Goals & limits',
            'How I learn',
            'My work',
            'What I care about',
            'My schedule',
            'Where I am',
            'Access & wellbeing',
        ]);
        expect(memoryProgressSegments([3, 1, 2, 0, 0, 0, 0, 0])).toEqual({
            full: 2,
            partial: 1,
            allFilled: false,
        });
        expect(memoryProgressSegments([2, 2, 2, 2, 2, 2, 2, 2]).allFilled).toBe(true);
    });

    it('builds connected apps from contracts + direct grants and classifies groups', () => {
        const contractRecord = {
            uri: 'lc:terms:1',
            status: 'live',
            terms: {
                read: {
                    credentials: {
                        categories: {
                            [CredentialCategoryEnum.socialBadge]: { sharing: true },
                            [CredentialCategoryEnum.learningHistory]: { sharing: true },
                        },
                    },
                    personal: {},
                },
                write: {
                    credentials: {
                        categories: {
                            [CredentialCategoryEnum.achievement]: true,
                            [CredentialCategoryEnum.socialBadge]: true,
                        },
                        canWrite: {
                            [CredentialCategoryEnum.achievement]: false,
                            [CredentialCategoryEnum.socialBadge]: true,
                        },
                    },
                    personal: {},
                },
                hcp: { categories: ['education_learner_profile'] },
            },
            contract: {
                uri: 'lc:contract:riverside',
                name: 'Riverside Community College',
                subtitle: 'Student records',
                contract: {
                    read: {
                        credentials: {
                            categories: {
                                [CredentialCategoryEnum.socialBadge]: { required: false },
                                [CredentialCategoryEnum.learningHistory]: { required: false },
                            },
                        },
                        personal: {},
                    },
                    write: {
                        credentials: {
                            categories: {
                                [CredentialCategoryEnum.achievement]: { required: false },
                                [CredentialCategoryEnum.socialBadge]: { required: false },
                            },
                        },
                        personal: {},
                    },
                    hcp: {
                        categories: ['education_learner_profile', 'work_context'],
                        actions: ['read'],
                    },
                },
            },
        } as unknown as ConsentedContractRecord;

        const apps = buildConnectedApps({
            contracts: [contractRecord],
            grants: [makeGrant()],
        });

        expect(apps).toHaveLength(2);
        const school = apps.find(a => a.id === 'lc:contract:riverside')!;
        expect(school.group).toBe('school');
        expect(school.passportRead).toEqual(['badges', 'learningHistory']);
        expect(school.passportWrite.achievements).toBe('suggest');
        expect(school.passportWrite.badges).toBe('direct');
        expect(school.memoryReadAreas).toEqual(['howILearn']);
        expect(school.canDirectWriteMemory).toBe(false);
        // Consent has no referral marker; live consents still offer outcome sharing.
        expect(contractRecord.referral).toBeUndefined();
        expect(school.supportsOutcomes).toBe(true);
        expect(formatPermissionSummary(school.readCount, school.writeCount)).toBe(
            '3 Read • 2 Write'
        );

        const claude = apps.find(a => a.id === 'did:key:claude')!;
        expect(claude.group).toBe('ai');
        expect(claude.memoryReadAreas).toEqual(['howITalk', 'howILearn']);
        expect(claude.canDirectWriteMemory).toBe(true);
    });

    it('excludes Access & wellbeing by default in Universal Sharing and computes exact diff', () => {
        const defaults = defaultUniversalAreaSelection();
        expect(defaults.accessWellbeing).toBe(false);
        expect(defaults.howITalk).toBe(true);

        const apps = buildConnectedApps({ contracts: [], grants: [makeGrant()] });
        const diff = computeUniversalSharingDiff(apps, defaults, {
            'did:key:claude': 'share-all',
        });
        expect(diff).toHaveLength(1);
        expect(diff[0].allow).toBe(true);
        // Claude already has howITalk and howILearn; accessWellbeing is excluded -> 5 remaining areas
        expect(diff[0].areaIds).toEqual([
            'goalsLimits',
            'myWork',
            'whatICareAbout',
            'mySchedule',
            'whereIAm',
        ]);
    });

    it('sorts Requests tab pending-first and All tab strictly chronologically', () => {
        const apps = buildConnectedApps({ contracts: [], grants: [makeGrant()] });
        const suggested = makeEntry({
            id: 'sug-1',
            classification: { categories: ['coordination_context'], dimension: null },
            record: {
                version: 1,
                status: 'suggested',
                provenance: {
                    assertedBy: { id: 'did:key:claude', assurance: 'authenticated' },
                    assertedAt: '2026-12-15T10:00:00.000Z',
                    source: 'did:key:claude',
                    submittedByClient: { id: 'did:key:claude', name: 'Claude Code' },
                    authorizedUnder: null,
                    recordedByProvider: 'did:web:brain',
                    recordedAt: '2026-12-15T10:00:00.000Z',
                },
            },
        });
        const denied = makeEvent({
            eventId: 'ev-denied',
            eventType: READ_DENIED_EVENT_TYPE,
            timestamp: '2026-12-16T11:00:00.000Z',
            categories: ['coordination_context'],
        });
        const readEv = makeEvent({
            eventId: 'ev-read',
            eventType: 'context.read',
            timestamp: '2026-12-17T12:00:00.000Z',
        });

        const pending = buildPendingRequests({
            contractRequests: [
                {
                    requestId: 'req-done',
                    contractUri: 'lc:contract:northside',
                    contractName: 'Northside Academy',
                    status: 'denied',
                    updatedAt: '2026-12-17T15:00:00.000Z',
                },
            ],
            suggestedEntries: [suggested],
            contracts: [],
            auditEvents: [denied, readEv],
            apps,
        });

        const items = buildActivityItems({
            auditEvents: [denied, readEv],
            contractRequests: [
                {
                    requestId: 'req-done',
                    contractUri: 'lc:contract:northside',
                    contractName: 'Northside Academy',
                    status: 'denied',
                    updatedAt: '2026-12-17T15:00:00.000Z',
                },
            ],
            pendingRequests: pending,
            apps,
        });

        const reqTab = filterActivityItems(items, 'requests', 'all');
        // Pending items come BEFORE the newer declined invitation!
        expect(reqTab[0].requestStatus).toBe('pending');
        expect(reqTab[1].requestStatus).toBe('pending');
        expect(reqTab[2].requestStatus).toBe('declined');
        expect(hasPendingRequestsForSource(items, 'all')).toBe(true);

        const allTab = filterActivityItems(items, 'all', 'all');
        expect(allTab[0].id).toBe('invite-history:req-done');
        expect(allTab[1].id).toBe('audit:ev-read');
    });

    it('formats activity timestamps with middle dot and computes unread counts', () => {
        const formatted = formatActivityTime(Date.UTC(2026, 11, 16, 20, 4));
        expect(formatted).toContain(' · ');
        const dateOnly = formatActivityTime(Date.UTC(2026, 11, 16, 20, 4), true);
        expect(dateOnly).not.toContain(' · ');

        const mockItems = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as unknown as Parameters<
            typeof countUnreadActivity
        >[0];
        expect(countUnreadActivity(mockItems, null)).toBe(3);
        expect(countUnreadActivity(mockItems, 'a')).toBe(0);
        expect(countUnreadActivity(mockItems, 'c')).toBe(2);
    });

    it('derives contract access only from active grants and retains expired grants for history', () => {
        const contractRecord = {
            uri: 'lc:terms:mixed',
            status: 'live',
            terms: {
                read: { credentials: { categories: {} }, personal: {} },
                write: { credentials: { categories: {} }, personal: {} },
                hcp: { categories: ['general_preferences', 'work_context'] },
            },
            contract: {
                uri: 'lc:contract:mixed',
                name: 'Mixed App',
                contract: {
                    read: { credentials: { categories: {} }, personal: {} },
                    write: { credentials: { categories: {} }, personal: {} },
                    hcp: {
                        categories: ['general_preferences', 'work_context'],
                        actions: ['read'],
                    },
                },
            },
        } as unknown as ConsentedContractRecord;

        const expiredGrant = {
            grantId: 'g-exp',
            status: 'expired',
            grantType: 'temporary',
            expiresAt: '2026-12-01T00:00:00.000Z',
            canWrite: false,
            client: { id: 'did:key:mixed', name: 'Mixed App' },
            source: { type: 'consentflow', contractUri: 'lc:contract:mixed', contractVersion: 1 },
            access: [
                {
                    categories: ['work_context'],
                    actions: ['read'],
                    purposes: [{ code: 'p', description: 'Work' }],
                },
            ],
        } as unknown as HcpGrant;

        const activeGrant = {
            grantId: 'g-act',
            status: 'active',
            grantType: 'temporary',
            expiresAt: '2026-12-30T00:00:00.000Z',
            canWrite: false,
            client: { id: 'did:key:mixed', name: 'Mixed App' },
            source: { type: 'consentflow', contractUri: 'lc:contract:mixed', contractVersion: 1 },
            access: [
                {
                    categories: ['general_preferences'],
                    actions: ['read'],
                    purposes: [{ code: 'p', description: 'Talk' }],
                },
            ],
        } as unknown as HcpGrant;

        const [mixed] = buildConnectedApps({
            contracts: [contractRecord],
            grants: [expiredGrant, activeGrant],
        });
        expect(mixed.status).toBe('active');
        expect(mixed.memoryReadAreas).toEqual(['howITalk']);
        expect(mixed.expiresAt).toBe('2026-12-30T00:00:00.000Z');
        expect(mixed.hcpGrants).toHaveLength(2);

        const [expiredOnly] = buildConnectedApps({
            contracts: [contractRecord],
            grants: [expiredGrant],
        });
        expect(expiredOnly.status).toBe('expired');
        expect(expiredOnly.memoryReadAreas).toEqual([]);
        expect(expiredOnly.hcpGrants).toHaveLength(1);
    });
});
