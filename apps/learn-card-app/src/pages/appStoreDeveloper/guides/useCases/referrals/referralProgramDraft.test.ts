import { describe, expect, it } from 'vitest';
import { buildReferralConsentContract } from '@learncard/types';

import {
    createReferralProgramDraft,
    exportReferralProgramYaml,
    importReferralProgramYaml,
    listReferralProgramFields,
    validateReferralProgramDraft,
    type ReferralProgramDraft,
} from './referralProgramDraft';

const tenantSchemas = {
    'military-profile': {
        label: 'Military profile',
        fields: { branch: { label: 'Service branch' }, rank: { label: 'Rank' } },
    },
};

const makeDraft = (): ReferralProgramDraft => ({
    ...createReferralProgramDraft(),
    name: 'Career support: follow-up #1',
    partner: { profileId: 'career-partner', displayName: 'Career Partner' },
    referrers: [{ profileId: 'career-referrer', displayName: 'Career Referrer' }],
    outcomeIssuer: { profileId: 'career-issuer', displayName: 'Career Issuer' },
    personalFields: [{ key: 'email', required: false }],
    verifiableDataFields: [{ key: 'vetpass:military-profile:branch', required: true }],
    readable: true,
    webhookEnv: 'REFERRAL_WEBHOOK_URL',
});

describe('referral program draft', () => {
    it('exports and imports a valid program using the same schema and compiler as the CLI', () => {
        const draft = makeDraft();
        const { data: spec } = validateReferralProgramDraft(draft);
        expect(spec).toBeDefined();
        expect(spec?.issuer.signingAuthority).toEqual({
            type: 'learncard-hosted',
            name: 'outcomes',
        });
        expect(spec?.profileManager?.managed).toEqual([draft.outcomeIssuer]);
        expect(spec?.referralPrograms?.[0]?.delivery).toEqual({
            readable: true,
            webhookEnv: 'REFERRAL_WEBHOOK_URL',
        });

        const program = spec?.referralPrograms?.[0];
        expect(program).toBeDefined();
        const contract = buildReferralConsentContract(program!, { vetpass: tenantSchemas });
        expect(contract.read.personal).toEqual({ email: { required: false } });
        expect(contract.read.credentials.categories).toEqual({
            Achievement: { required: false },
            'VerifiableData:vetpass:military-profile:branch': { required: true },
        });
        expect(contract.write.credentials.categories).toEqual({ Achievement: { required: false } });
        expect(importReferralProgramYaml(exportReferralProgramYaml(spec!))).toEqual(draft);
    });

    it('defaults to the partner as issuer and validates canonical categories and distinct profiles', () => {
        const draft = makeDraft();
        draft.outcomeIssuer = { profileId: '', displayName: '' };
        draft.referrers[0]!.displayName = ' ';
        const { data: spec } = validateReferralProgramDraft(draft);
        expect(spec?.profileManager).toBeUndefined();
        expect(spec?.referralRecipients?.[0]?.displayName).toBe('career-referrer');
        expect(spec?.referralPrograms?.[0]?.outcomes).toMatchObject({
            issuer: draft.partner.profileId,
        });
        expect(
            validateReferralProgramDraft({ ...draft, outcomeCategory: 'WorkHistory' }).success
        ).toBe(false);
        expect(validateReferralProgramDraft({ ...draft, referrers: [draft.partner] }).success).toBe(
            false
        );
        expect(
            validateReferralProgramDraft({ ...draft, webhookEnv: 'https://example.com' }).success
        ).toBe(false);
    });

    it('lists whole schemas and matching tenant fields with valid reference keys', () => {
        expect(listReferralProgramFields('vetpass', tenantSchemas)).toEqual([
            {
                key: 'vetpass:military-profile',
                label: 'Military profile',
                schemaLabel: 'Military profile',
            },
            {
                key: 'vetpass:military-profile:branch',
                label: 'Service branch',
                schemaLabel: 'Military profile',
            },
            {
                key: 'vetpass:military-profile:rank',
                label: 'Rank',
                schemaLabel: 'Military profile',
            },
        ]);
        expect(listReferralProgramFields('invalid:tenant', tenantSchemas)).toEqual([]);
    });

    it('round-trips a CLI direct referral with whole-schema consent and an explicit receiver', () => {
        const draft = {
            ...makeDraft(),
            verifiableDataFields: [{ key: 'vetpass:military-profile', required: true }],
            webhookEnv: '',
            webhookUrl: 'https://example.invalid/learncard/referrals',
        };
        const spec = validateReferralProgramDraft(draft).data!;
        expect(importReferralProgramYaml(exportReferralProgramYaml(spec))).toEqual(draft);
        const contract = buildReferralConsentContract(spec.referralPrograms![0]!, {
            vetpass: tenantSchemas,
        });
        expect(contract.read.credentials.categories).toMatchObject({
            'VerifiableData:vetpass:military-profile:branch': { required: true },
            'VerifiableData:vetpass:military-profile:rank': { required: true },
        });
    });

    it('imports explicit defaults with the same meaning as the CLI', () => {
        const draft = {
            ...makeDraft(),
            outcomeCategory: 'Achievement' as const,
            verifiableDataFields: [],
            readable: false,
            webhookEnv: '',
        };
        const spec = validateReferralProgramDraft(draft).data!;
        const program = spec.referralPrograms![0]!;
        const yaml = exportReferralProgramYaml({
            ...spec,
            referralPrograms: [
                {
                    ...program,
                    outcomes: {
                        mode: 'direct',
                        issuer: draft.outcomeIssuer.profileId,
                        category: draft.outcomeCategory,
                        required: false,
                    },
                    asks: { personal: [{ key: 'email', required: false }], verifiableData: [] },
                    delivery: { readable: false },
                },
            ],
        });
        expect(importReferralProgramYaml(yaml)).toEqual(draft);
    });

    it('rejects imported YAML that would lose unsupported settings', () => {
        const { data: spec } = validateReferralProgramDraft(makeDraft());
        const program = spec!.referralPrograms![0]!;
        expect(() =>
            importReferralProgramYaml(
                exportReferralProgramYaml({
                    ...spec!,
                    referralPrograms: [program, { ...program, name: 'Second program' }],
                })
            )
        ).toThrow('unsupported_spec');
        expect(() =>
            importReferralProgramYaml(
                exportReferralProgramYaml({
                    ...spec!,
                    referralPrograms: [{ ...program, reason: 'A reason for a later update' }],
                })
            )
        ).toThrow('unsupported_spec');
        expect(() => importReferralProgramYaml('[invalid')).toThrow('invalid_yaml');
        expect(() => importReferralProgramYaml('a: &example [a]\nb: *example')).toThrow(
            'invalid_yaml'
        );
    });
});
