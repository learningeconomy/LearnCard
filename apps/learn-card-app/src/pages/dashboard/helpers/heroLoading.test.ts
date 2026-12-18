import { describe, expect, it } from 'vitest';

import { isHeroLoading } from './heroLoading';

const settled = {
    profileLoading: false,
    credentialCountLoading: false,
    credentialCountFetching: false,
    pathwaysEnabled: false,
    savedGoalsLoading: false,
};

describe('isHeroLoading', () => {
    it('is false once everything the hero depends on has loaded', () => {
        expect(isHeroLoading(settled)).toBe(false);
    });

    it('is true while the profile restores', () => {
        expect(isHeroLoading({ ...settled, profileLoading: true })).toBe(true);
    });

    it('is true while the credential count is being fetched', () => {
        expect(
            isHeroLoading({
                ...settled,
                credentialCountLoading: true,
                credentialCountFetching: true,
            })
        ).toBe(true);
    });

    it('is false when the count has no value but nothing is fetching (offline or failed)', () => {
        expect(
            isHeroLoading({
                ...settled,
                credentialCountLoading: true,
                credentialCountFetching: false,
            })
        ).toBe(false);
    });

    it('waits for the saved goals only when Pathways is off', () => {
        expect(isHeroLoading({ ...settled, savedGoalsLoading: true })).toBe(true);
        expect(isHeroLoading({ ...settled, savedGoalsLoading: true, pathwaysEnabled: true })).toBe(
            false
        );
    });
});
