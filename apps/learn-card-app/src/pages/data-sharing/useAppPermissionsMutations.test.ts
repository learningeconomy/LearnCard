import { describe, expect, it } from 'vitest';
import { CredentialCategoryEnum } from 'learn-card-base';

import {
    buildConnectedApps,
    type ConnectedApp,
    type ConsentedContractRecord,
} from './dataSharingModel';
import {
    buildUpdatedContractTerms,
    canEditDuration,
    durationFromExpiresAt,
    initialDraftForApp,
    isDraftDirty,
    resolveDirectGrantExpiry,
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
            credentialRead: {
                ...draft.credentialRead,
                [CredentialCategoryEnum.learningHistory]: true,
            },
            credentialWrite: {
                ...draft.credentialWrite,
                [CredentialCategoryEnum.socialBadge]: 'suggest' as const,
                [CredentialCategoryEnum.achievement]: 'direct' as const,
            },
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

    it('preserves exact grantType and expiresAt unless duration was explicitly edited (45m and >25h)', () => {
        const now = Date.parse('2026-12-18T20:00:00.000Z');
        const exp45m = new Date(now + 45 * 60 * 1000).toISOString();
        const exp72h = new Date(now + 72 * 60 * 60 * 1000).toISOString();

        // 45 minutes left -> rounded bucket is '1h', but without duration edit exact expiry is preserved
        expect(
            resolveDirectGrantExpiry({
                template: { grantType: 'temporary', expiresAt: exp45m },
                draft: { duration: '1h', durationEdited: false },
                now,
            })
        ).toEqual({ grantType: 'temporary', expiresAt: exp45m });

        // >25 hours left -> rounded bucket is 'ongoing', but without duration edit stays temporary with exact expiry
        expect(
            resolveDirectGrantExpiry({
                template: { grantType: 'temporary', expiresAt: exp72h },
                draft: { duration: 'ongoing', durationEdited: false },
                now,
            })
        ).toEqual({ grantType: 'temporary', expiresAt: exp72h });

        // Explicit duration edit applies the chosen duration
        expect(
            resolveDirectGrantExpiry({
                template: { grantType: 'temporary', expiresAt: exp72h },
                draft: { duration: '1h', durationEdited: true },
                now,
            })
        ).toEqual({
            grantType: 'temporary',
            expiresAt: new Date(now + 60 * 60 * 1000).toISOString(),
        });
    });

    it('disables duration editing for contract-backed and OAuth apps, allows it for direct grants', () => {
        const contractApp = { isOAuthClient: false, contract: {} } as unknown as ConnectedApp;
        const oauthApp = { isOAuthClient: true, contract: undefined } as unknown as ConnectedApp;
        const directApp = {
            isOAuthClient: false,
            contract: undefined,
            directClientDid: 'did:key:claude',
        } as unknown as ConnectedApp;

        expect(canEditDuration(contractApp)).toBe(false);
        expect(canEditDuration(oauthApp)).toBe(false);
        expect(canEditDuration(directApp)).toBe(true);
    });
});
