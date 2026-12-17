import { describe, expect, it } from 'vitest';
import { CredentialCategoryEnum } from 'learn-card-base';

import { buildConnectedApps, type ConsentedContractRecord } from './dataSharingModel';
import {
    buildUpdatedContractTerms,
    durationFromExpiresAt,
    initialDraftForApp,
    isDraftDirty,
} from './useAppPermissionsMutations';

const makeContract = (): ConsentedContractRecord =>
    ({
        uri: 'lc:terms:1',
        status: 'live',
        terms: {
            read: {
                credentials: {
                    categories: {
                        [CredentialCategoryEnum.socialBadge]: { sharing: true, shareAll: true },
                        [CredentialCategoryEnum.learningHistory]: { sharing: false },
                    },
                },
                personal: {},
            },
            write: {
                credentials: {
                    categories: {
                        [CredentialCategoryEnum.socialBadge]: true,
                        [CredentialCategoryEnum.achievement]: true,
                    },
                    canWrite: {
                        [CredentialCategoryEnum.socialBadge]: true,
                        [CredentialCategoryEnum.achievement]: false,
                    },
                },
                personal: {},
            },
            hcp: { categories: ['general_preferences'] },
        },
        contract: {
            uri: 'lc:contract:brookfield',
            name: 'Brookfield College',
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
                            [CredentialCategoryEnum.socialBadge]: { required: false },
                            [CredentialCategoryEnum.achievement]: {
                                required: false,
                                canWrite: false,
                            },
                        },
                    },
                    personal: {},
                },
                hcp: {
                    categories: ['general_preferences', 'education_learner_profile'],
                    actions: ['read', 'write'],
                },
            },
        },
    }) as unknown as ConsentedContractRecord;

describe('useAppPermissionsMutations helpers', () => {
    it('tracks draft dirtiness and maps Off / Suggest only / Add directly to ConsentFlowTerms', () => {
        const [app] = buildConnectedApps({ contracts: [makeContract()], grants: [] });
        const draft = initialDraftForApp(app);
        expect(isDraftDirty(app, draft)).toBe(false);

        const edited = {
            ...draft,
            memoryReadAreas: ['howITalk', 'howILearn'] as typeof draft.memoryReadAreas,
            passportRead: ['badges', 'learningHistory'] as typeof draft.passportRead,
            passportWrite: {
                ...draft.passportWrite,
                badges: 'suggest' as const,
                achievements: 'direct' as const, // contract has canWrite: false -> must stay false
            },
        };
        expect(isDraftDirty(app, edited)).toBe(true);

        const updated = buildUpdatedContractTerms(app, edited);
        expect(updated.hcp?.categories).toEqual([
            'general_preferences',
            'education_learner_profile',
        ]);
        expect(
            updated.read.credentials.categories[CredentialCategoryEnum.learningHistory]?.sharing
        ).toBe(true);
        expect(updated.write.credentials.categories[CredentialCategoryEnum.socialBadge]).toBe(true);
        expect(updated.write.credentials.canWrite?.[CredentialCategoryEnum.socialBadge]).toBe(
            false
        );
        // Contract forbids direct write on achievements -> canWrite must remain false
        expect(updated.write.credentials.canWrite?.[CredentialCategoryEnum.achievement]).toBe(
            false
        );
    });

    it('infers duration buckets from expiresAt', () => {
        expect(durationFromExpiresAt(null)).toBe('ongoing');
        expect(durationFromExpiresAt(new Date(Date.now() + 45 * 60 * 1000).toISOString())).toBe(
            '1h'
        );
        expect(durationFromExpiresAt(new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString())).toBe(
            '4h'
        );
        expect(
            durationFromExpiresAt(new Date(Date.now() + 20 * 60 * 60 * 1000).toISOString())
        ).toBe('24h');
    });
});
