import { describe, expect, it } from 'vitest';

import { REGISTERED_CATEGORY_IDS } from '../hcpModel';
import {
    AREA_CATEGORY,
    AREA_IDS,
    appsThatSee,
    areaForCategory,
    buildYourInfo,
    isDuplicateText,
    isPrivateArea,
    normalizeEntryText,
    targetForNewEntry,
} from './areas';
import { testEntry, testGrant } from './testFixtures';

describe('area mapping', () => {
    it('maps each area to a different registered category', () => {
        const categories = AREA_IDS.map(area => AREA_CATEGORY[area]);
        expect(new Set(categories).size).toBe(8);
        for (const category of categories) expect(REGISTERED_CATEGORY_IDS).toContain(category);
    });

    it('uses the confirmed mapping for values, schedule and places', () => {
        expect(areaForCategory('values_and_ethics')).toBe('whatICareAbout');
        expect(areaForCategory('coordination_context')).toBe('mySchedule');
        expect(areaForCategory('location_context')).toBe('whereIAm');
        expect(areaForCategory('health_context')).toBe('accessWellbeing');
    });

    it('leaves Shopping without an area', () => {
        expect(areaForCategory('purchase_history_preferences')).toBeUndefined();
    });

    it('marks only Access & wellbeing private', () => {
        expect(AREA_IDS.filter(isPrivateArea)).toEqual(['accessWellbeing']);
    });
});

describe('buildYourInfo', () => {
    it('fills an area at two saved entries and counts the meter', () => {
        const model = buildYourInfo([
            testEntry('1', 'goals_and_constraints', 'Finish my CS certificate by June'),
            testEntry('2', 'goals_and_constraints', 'I have about 20 minutes a day'),
            testEntry('3', 'general_preferences', 'Keep answers short'),
        ]);
        expect(model.filledCount).toBe(1);
        expect(model.savedCount).toBe(3);
        expect(model.areasWithEntries).toEqual(['howITalk', 'goalsLimits']);
        expect(model.areas.find(area => area.id === 'goalsLimits')?.filled).toBe(true);
        expect(model.areas.find(area => area.id === 'howITalk')?.filled).toBe(false);
    });

    it('keeps suggestions out of the areas and the meter', () => {
        const model = buildYourInfo([
            testEntry('1', 'education_learner_profile', 'I like visuals'),
            testEntry('2', 'education_learner_profile', 'I am learning about Computer Vision', {
                status: 'suggested',
                app: 'Claude Code',
            }),
        ]);
        expect(model.filledCount).toBe(0);
        expect(model.savedCount).toBe(1);
        expect(model.suggestions).toHaveLength(1);
        expect(model.suggestions[0]?.area).toBe('howILearn');
    });

    it('leaves Shopping out and shows custom categories as their own groups', () => {
        const model = buildYourInfo([
            testEntry('1', 'purchase_history_preferences', 'I buy used books'),
            testEntry('2', 'purchase_history_preferences', 'Suggested', { status: 'suggested' }),
            testEntry('3', 'https://example.org/categories/hobbies', 'I knit'),
        ]);
        expect(model.savedCount).toBe(0);
        expect(model.suggestions).toEqual([]);
        expect(model.other.map(group => group.category)).toEqual([
            'https://example.org/categories/hobbies',
        ]);
    });

    it('returns eight empty areas for no entries', () => {
        const model = buildYourInfo([]);
        expect(model.areas.map(area => area.id)).toEqual([...AREA_IDS]);
        expect(model.filledCount).toBe(0);
        expect(model.suggestions).toEqual([]);
    });
});

describe('duplicates', () => {
    it('normalizes case, spaces, quotes and the ellipsis', () => {
        expect(normalizeEntryText('  I\u2019m  new to\u2026 ')).toBe("i'm new to...");
        expect(normalizeEntryText('\u201cHi\u201d')).toBe('"hi"');
    });

    it('matches saved entries only, and skips the entry being edited', () => {
        const saved = [
            testEntry('1', 'general_preferences', 'Keep answers short'),
            testEntry('2', 'general_preferences', 'Use bullet points', { status: 'suggested' }),
        ];
        expect(
            isDuplicateText(saved, targetForNewEntry('general_preferences', 'keep   ANSWERS short'))
        ).toBe(true);
        expect(
            isDuplicateText(saved, targetForNewEntry('general_preferences', 'Use bullet points'))
        ).toBe(false);
        expect(
            isDuplicateText(
                saved,
                targetForNewEntry('general_preferences', 'Keep answers short'),
                '1'
            )
        ).toBe(false);
        expect(isDuplicateText(saved, targetForNewEntry('general_preferences', '   '))).toBe(false);
    });
});

describe('appsThatSee', () => {
    it('names each app whose grant reads the category once', () => {
        const grants = [
            testGrant('Claude Code', ['general_preferences', 'education_learner_profile']),
            testGrant('Nice Robot', ['education_learner_profile']),
        ];
        expect(appsThatSee(grants, 'education_learner_profile')).toEqual([
            'Claude Code',
            'Nice Robot',
        ]);
        expect(appsThatSee(grants, 'health_context')).toEqual([]);
    });
});

// Review 6344483058 regressions.
describe('review: duplicates ignore inactive entries', () => {
    it('does not count an expired or otherwise inactive entry as a duplicate', () => {
        for (const status of [
            'expired',
            'deprecated',
            'revoked',
            'suspended',
            'conflicted',
        ] as const) {
            const saved = [testEntry('1', 'general_preferences', 'Keep answers short', { status })];
            expect(
                isDuplicateText(
                    saved,
                    targetForNewEntry('general_preferences', 'Keep answers short')
                )
            ).toBe(false);
        }
    });
});

describe('review: write-only grants are not Seen by', () => {
    it('lists only apps whose grant has a read action on the category', () => {
        const grants = [
            testGrant('Reader', ['general_preferences'], ['read']),
            testGrant('Writer', ['general_preferences'], ['write']),
            testGrant('Both', ['general_preferences'], ['read', 'write']),
            testGrant(
                'Split',
                ['health_context'],
                ['read'],
                [{ categories: ['general_preferences'], actions: ['write'] }]
            ),
        ];
        expect(appsThatSee(grants, 'general_preferences')).toEqual(['Reader', 'Both']);
    });
});
