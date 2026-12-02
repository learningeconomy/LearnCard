import { describe, expect, it } from 'vitest';

import { isCustomCategory } from '../schemas';
import { CREDENTIAL_CATEGORY, credentialSourceKey, mapCredential } from './mapping';
import { badge, HOLDER } from './test-fixtures';

describe('mapCredential', () => {
    it('writes a plain statement and takes category from the credential type', () => {
        expect(mapCredential(badge())).toEqual({
            kind: 'mapped',
            sourceKey: 'urn:uuid:11111111-1111-4111-8111-111111111111',
            name: 'Intro to Python',
            issuer: 'Example School',
            group: 'learning',
            category: 'education_learner_profile',
            autoSuggest: true,
            sensitive: false,
            statement:
                'Earned "Intro to Python" (Course) from Example School, Mar 2025. Completed a 10-week Python course.',
            validUntil: null,
            dimension: 'https://school.example/achievements/python',
            subjectIds: [HOLDER],
        });
    });

    it.each([
        ['ext:Job', 'work_context', true],
        ['License', 'work_context', true],
        ['ext:Homework', 'education_learner_profile', true],
        ['Badge', 'education_learner_profile', false],
        ['ext:StudentID', CREDENTIAL_CATEGORY, false],
        ['ext:Family', CREDENTIAL_CATEGORY, false],
        ['ext:LCA_CUSTOM:Learning History:Robotics', CREDENTIAL_CATEGORY, false],
        ['ext:SomethingNew', CREDENTIAL_CATEGORY, false],
    ])('%s maps to %s (auto-suggest %s)', (achievementType, category, autoSuggest) => {
        expect(mapCredential(badge({}, { achievementType }))).toMatchObject({
            category,
            autoSuggest,
            sensitive: false,
        });
    });

    it('ignores lc:category and other display metadata', () => {
        const mapped = mapCredential(
            badge({ display: { 'lc:category': 'Work History' }, 'lc:category': 'ID' })
        );
        expect(mapped).toMatchObject({ category: 'education_learner_profile' });
    });

    it('sends accommodations to health_context, confirmed and never auto-suggested', () => {
        expect(mapCredential(badge({}, { achievementType: 'ext:ExamAdjustments' }))).toMatchObject({
            category: 'health_context',
            autoSuggest: false,
            sensitive: true,
        });
    });

    it('holds a CLR whole, on demand', () => {
        const clr = badge({ type: ['VerifiableCredential', 'ClrCredential'] });
        expect(mapCredential(clr)).toMatchObject({
            group: 'clr',
            category: 'education_learner_profile',
            autoSuggest: false,
        });
    });

    it('skips endorsements, self-declared skills, self-issued and malformed credentials', () => {
        expect(
            mapCredential(badge({ type: ['VerifiableCredential', 'EndorsementCredential'] }))
        ).toEqual({ kind: 'skipped', reason: 'endorsement' });
        expect(mapCredential(badge({}, { achievementType: 'ext:SelfAssignedSkills' }))).toEqual({
            kind: 'skipped',
            reason: 'self-declared',
        });
        expect(mapCredential(badge({ issuer: HOLDER }))).toEqual({
            kind: 'skipped',
            reason: 'self-declared',
        });
        expect(mapCredential(badge({ credentialSubject: [] }))).toEqual({
            kind: 'skipped',
            reason: 'malformed',
        });
        expect(mapCredential('not a credential')).toEqual({ kind: 'skipped', reason: 'malformed' });
    });

    it('carries validUntil from VC 2.0 or 1.1 expiry', () => {
        expect(mapCredential(badge({ validUntil: '2027-01-01T00:00:00Z' }))).toMatchObject({
            validUntil: '2027-01-01T00:00:00.000Z',
        });
        expect(mapCredential(badge({ expirationDate: '2028-06-30T00:00:00Z' }))).toMatchObject({
            validUntil: '2028-06-30T00:00:00.000Z',
        });
    });

    it('prefers the first alignment as dimension', () => {
        const mapped = mapCredential(
            badge({}, { alignment: [{ targetUrl: 'https://case.example/python' }] })
        );
        expect(mapped).toMatchObject({ dimension: 'https://case.example/python' });
    });

    it('declares a custom category v1 accepts', () => {
        expect(isCustomCategory(CREDENTIAL_CATEGORY)).toBe(true);
    });
});

describe('credentialSourceKey', () => {
    it('is the credential id when there is one', () => {
        expect(credentialSourceKey(badge())).toBe('urn:uuid:11111111-1111-4111-8111-111111111111');
    });

    it('otherwise hashes the claims, ignoring key order and proof', () => {
        const { id: _id, ...noId } = badge();
        const reordered = Object.fromEntries(Object.entries(noId).reverse());
        const key = credentialSourceKey(noId);
        expect(key).toMatch(/^sha256:[0-9a-f]{64}$/);
        expect(credentialSourceKey({ ...reordered, proof: { jws: 'x' } })).toBe(key);
        expect(credentialSourceKey({ ...noId, name: 'Other' })).not.toBe(key);
    });
});
