import type { GrantDuration } from 'learn-card-base/hcp/grantDuration';
import { describe, expect, it } from 'vitest';
import type { ConsentFlowContract, ConsentFlowTerms } from '@learncard/types';

import {
    APP_AREAS,
    applyEdits,
    appAuditEvents,
    areaRows,
    areaTitle,
    areaTitlesFor,
    credentialWriteRows,
    heldGrantDuration,
    hcpAccessEndsAt,
    withArea,
    withWriteMode,
    yourInfoWriteMode,
} from './appDetailModel';
import { appDetailPath } from './appDetailRoute';

const contract = {
    read: { credentials: { categories: {} }, personal: {} },
    write: {
        credentials: {
            categories: {
                Achievement: { required: false },
                'AI Insight': { required: true, canWrite: false },
            },
        },
        personal: {},
    },
    hcp: {
        agents: ['did:web:agent'],
        categories: [
            'general_preferences',
            'coordination_context',
            'purchase_history_preferences',
            'health_context',
        ],
        actions: ['read'],
        categoryActions: { coordination_context: ['read', 'write'] },
        purposes: [
            { id: 'https://learncard.com/hcp/purposes/app-access', description: 'Use your info' },
        ],
        duration: '24h',
    },
} as unknown as ConsentFlowContract;

const terms = (
    hcp: string[],
    write: Record<string, boolean> = {},
    canWrite?: Record<string, boolean>
) =>
    ({
        read: { credentials: { categories: {} }, personal: {} },
        write: { credentials: { categories: write, canWrite }, personal: {} },
        hcp: { categories: hcp },
    }) as ConsentFlowTerms;

describe('app detail areas', () => {
    it('lists the eight areas in order with the agreed names and no Shopping', () => {
        expect(APP_AREAS.map(area => areaTitle(area.id))).toEqual([
            'How I like to talk',
            'Goals & limits',
            'How I learn',
            'My work',
            'What I care about',
            'My schedule',
            'Where I am',
            'Access & wellbeing',
        ]);
        expect(APP_AREAS.map(area => area.category)).not.toContain('purchase_history_preferences');
        expect(APP_AREAS.filter(area => area.private).map(area => area.id)).toEqual([
            'accessWellbeing',
        ]);
    });

    it('marks what the contract asks for and what the person turned on', () => {
        const rows = areaRows(terms(['coordination_context']), contract);
        expect(rows).toHaveLength(8);
        expect(rows.filter(row => row.requested).map(row => row.id)).toEqual([
            'howITalk',
            'mySchedule',
            'accessWellbeing',
        ]);
        expect(rows.filter(row => row.on).map(row => row.id)).toEqual(['mySchedule']);
    });

    it('switches an area on in contract order and keeps a hidden Shopping choice', () => {
        const before = terms(['purchase_history_preferences', 'health_context']);
        const row = areaRows(before, contract).find(item => item.id === 'howITalk')!;
        expect(withArea(before, contract, row, true).hcp?.categories).toEqual([
            'general_preferences',
            'purchase_history_preferences',
            'health_context',
        ]);
        const health = areaRows(before, contract).find(item => item.id === 'accessWellbeing')!;
        expect(withArea(before, contract, health, false).hcp?.categories).toEqual([
            'purchase_history_preferences',
        ]);
    });

    it('never turns on an area the contract did not ask for', () => {
        const before = terms([]);
        const row = areaRows(before, contract).find(item => item.id === 'myWork')!;
        expect(row.requested).toBe(false);
        expect(withArea(before, contract, row, true)).toBe(before);
    });

    it('names HCP categories by area, skipping ones with no area', () => {
        expect(
            areaTitlesFor(['location_context', 'purchase_history_preferences', 'values_and_ethics'])
        ).toEqual(['Where I am', 'What I care about']);
    });

    it('shows Suggest only for Your info only when a chosen area may suggest', () => {
        expect(yourInfoWriteMode(terms(['coordination_context']), contract)).toBe('suggest');
        expect(yourInfoWriteMode(terms(['general_preferences']), contract)).toBe('off');
    });
});

describe('app detail credential write modes', () => {
    it('hides Add directly unless it already applies, and drops Off when required', () => {
        expect(
            credentialWriteRows(terms([], { Achievement: false, 'AI Insight': true }), contract)
        ).toEqual([
            { category: 'Achievement', required: false, mode: 'off', options: ['off', 'suggest'] },
            { category: 'AI Insight', required: true, mode: 'suggest', options: ['suggest'] },
        ]);
        const [direct] = credentialWriteRows(terms([], { Achievement: true }), contract);
        expect(direct.mode).toBe('direct');
        expect(direct.options).toEqual(['off', 'suggest', 'direct']);
    });

    it('writes the chosen mode to the terms', () => {
        const next = withWriteMode(terms([], { Achievement: false }), 'Achievement', 'suggest');
        expect(next.write.credentials.categories.Achievement).toBe(true);
        expect(next.write.credentials.canWrite?.Achievement).toBe(false);
        const off = withWriteMode(next, 'Achievement', 'off');
        expect(off.write.credentials.categories.Achievement).toBe(false);
    });
});

describe('appDetailPath', () => {
    it('keeps the terms URI in one path segment', () => {
        expect(appDetailPath('lc:network:localhost%3A4000/trpc:terms:abc')).toBe(
            '/privacy-and-data/apps/lc%3Anetwork%3Alocalhost%253A4000%2Ftrpc%3Aterms%3Aabc'
        );
    });
});

describe('app detail areas: reading and suggesting', () => {
    const writeOnly = {
        ...contract,
        hcp: { ...contract.hcp, categoryActions: { coordination_context: ['write'] } },
    } as unknown as ConsentFlowContract;
    const row = (rows: ReturnType<typeof areaRows>, id: string) =>
        rows.find(item => item.id === id)!;

    it('never shows a suggest-only area as on or lets it be switched here', () => {
        const before = terms(['general_preferences', 'coordination_context']);
        const schedule = row(areaRows(before, writeOnly), 'mySchedule');
        expect(schedule).toMatchObject({ requested: false, suggestOnly: true, on: false });
        expect(withArea(before, writeOnly, schedule, false)).toBe(before);
        // Its choice stands, so the app can still suggest there.
        expect(yourInfoWriteMode(before, writeOnly)).toBe('suggest');
    });

    it('turning off a read area leaves a suggest-only area chosen', () => {
        const before = terms(['general_preferences', 'coordination_context']);
        const talk = row(areaRows(before, writeOnly), 'howITalk');
        expect(withArea(before, writeOnly, talk, false).hcp?.categories).toEqual([
            'coordination_context',
        ]);
    });

    it('marks the areas where the app reads and suggests', () => {
        const rows = areaRows(terms(['coordination_context']), contract);
        expect(rows.filter(item => item.alsoSuggests).map(item => item.id)).toEqual(['mySchedule']);
        expect(rows.some(item => item.suggestOnly)).toBe(false);
    });
});

describe('hcpAccessEndsAt', () => {
    const CONTRACT = 'lc:network:x:contract:a';
    const grant = (contractUri: string, expiresAt: string | null) => ({
        source: { type: 'consentflow' as const, contractUri, contractVersion: 1 },
        expiresAt,
    });

    it('is undefined when no grant comes from the contract', () => {
        expect(hcpAccessEndsAt(undefined, CONTRACT)).toBeUndefined();
        expect(
            hcpAccessEndsAt(
                [
                    grant('lc:network:x:contract:b', null),
                    { source: { type: 'direct' }, expiresAt: null },
                ],
                CONTRACT
            )
        ).toBeUndefined();
    });

    it("is the grant's end, the last one with several agents, and null when one is ongoing", () => {
        const early = '2026-12-15T18:00:00.000Z';
        const late = '2026-12-15T21:00:00.000Z';
        expect(hcpAccessEndsAt([grant(CONTRACT, early)], CONTRACT)).toBe(early);
        expect(hcpAccessEndsAt([grant(CONTRACT, late), grant(CONTRACT, early)], CONTRACT)).toBe(
            late
        );
        expect(
            hcpAccessEndsAt([grant(CONTRACT, early), grant(CONTRACT, null)], CONTRACT)
        ).toBeNull();
    });
});

describe('heldGrantDuration', () => {
    const at = '2026-12-15T12:00:00.000Z';
    const after = (hours: number) => new Date(Date.parse(at) + hours * 3600_000).toISOString();
    const grant = (expiresAt: string | null, duration: GrantDuration | null = null) => ({
        issuedAt: at,
        expiresAt,
        duration,
    });

    it('maps a timed grant to the nearest length on offer', () => {
        expect(heldGrantDuration([grant(after(1))], '24h')).toBe('1h');
        expect(heldGrantDuration([grant(after(3.5))], '24h')).toBe('4h');
        expect(heldGrantDuration([grant(after(20))], '24h')).toBe('24h');
    });

    it('takes the longest grant held, and ongoing for a grant with no end', () => {
        expect(heldGrantDuration([grant(after(1)), grant(after(4))], '24h')).toBe('4h');
        expect(heldGrantDuration([grant(after(1)), grant(null)], 'ongoing')).toBe('ongoing');
    });

    it('takes the stored pick over the span, and infers only for a legacy grant', () => {
        // A re-issue keeps its predecessor's end: 30 minutes left of a 24 hour pick.
        expect(heldGrantDuration([grant(after(0.5), '24h')], 'ongoing')).toBe('24h');
        expect(heldGrantDuration([grant(after(0.5))], 'ongoing')).toBe('1h');
        expect(heldGrantDuration([grant(after(0.5), '4h'), grant(after(1))], '24h')).toBe('4h');
    });

    it('never picks longer than the contract offers', () => {
        expect(heldGrantDuration([grant(after(24))], '4h')).toBe('4h');
        expect(heldGrantDuration([grant(null)], '4h')).toBe('4h');
    });
});

describe('applyEdits', () => {
    const base = {
        read: { personal: { name: 'Ada' }, credentials: { categories: { A: { sharing: true } } } },
        hcp: { categories: ['general_preferences', 'coordination_context'] },
    };

    it('applies only what the editor changed onto the latest terms', () => {
        const latest = { ...base, hcp: { categories: ['coordination_context'] } };
        const edited = { ...base, read: { ...base.read, personal: { name: 'Ada L.' } } };
        expect(applyEdits(latest, base, edited)).toEqual({
            read: {
                personal: { name: 'Ada L.' },
                credentials: { categories: { A: { sharing: true } } },
            },
            hcp: { categories: ['coordination_context'] },
        });
    });

    it('returns the latest terms untouched when nothing was edited', () => {
        const latest = { ...base, hcp: { categories: [] as string[] } };
        expect(applyEdits(latest, base, structuredClone(base))).toBe(latest);
    });

    it('drops a key the editor removed and takes a changed list whole', () => {
        const edited = { read: base.read, hcp: { categories: ['general_preferences'] } };
        const initial = { ...base, extra: 1 } as typeof base & { extra?: number };
        const out = applyEdits({ ...initial }, initial, edited as typeof initial);
        expect(out).not.toHaveProperty('extra');
        expect(out.hcp.categories).toEqual(['general_preferences']);
    });
});

describe('appAuditEvents', () => {
    it("keeps the events under grants from this app's contract", () => {
        const grant = (grantId: string, contractUri: string) => ({
            grantId,
            source: { type: 'consentflow' as const, contractUri, contractVersion: 1 },
        });
        const event = (eventId: string, grantId: string | null) =>
            ({ eventId, grantId }) as unknown as Parameters<typeof appAuditEvents>[0][number];
        const events = [event('a', 'g1'), event('b', 'g2'), event('c', null), event('d', 'g3')];
        const kept = appAuditEvents(
            events,
            [grant('g1', 'c:mine'), grant('g2', 'c:other'), grant('g3', 'c:mine')],
            'c:mine'
        );
        expect(kept.map(item => item.eventId)).toEqual(['a', 'd']);
    });
});
