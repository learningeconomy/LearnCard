import {
    isDirectReferralProgram,
    ReferralOrgSpecValidator,
    ReferralVerifiableDataReferenceValidator,
    type ReferralOrgSpec,
} from '@learncard/types';
import { parseDocument, stringify } from 'yaml';

export const REFERRAL_SIGNING_AUTHORITY = 'outcomes';

export interface ReferralProfileDraft {
    profileId: string;
    displayName: string;
}

interface ReferralFieldDraft {
    key: string;
    required: boolean;
}

export interface ReferralProgramDraft {
    name: string;
    partner: ReferralProfileDraft;
    referrers: ReferralProfileDraft[];
    outcomeIssuer: ReferralProfileDraft;
    outcomeCategory: string;
    outcomeRequired: boolean;
    personalFields: ReferralFieldDraft[];
    verifiableDataFields: ReferralFieldDraft[];
    readable: boolean;
    webhookEnv: string;
    webhookUrl?: string;
}

interface ReferralSchemaOption {
    label: string;
    fields: Record<string, { label: string }>;
}

export interface ReferralFieldOption {
    key: string;
    label: string;
    schemaLabel: string;
}

export const createReferralProgramDraft = (): ReferralProgramDraft => ({
    name: '',
    partner: { profileId: '', displayName: '' },
    referrers: [{ profileId: '', displayName: '' }],
    outcomeIssuer: { profileId: '', displayName: '' },
    outcomeCategory: 'Achievement',
    outcomeRequired: false,
    personalFields: [],
    verifiableDataFields: [],
    readable: false,
    webhookEnv: '',
});

/** Offer whole schemas and individual fields defined by the tenant that will render consent. */
export const listReferralProgramFields = (
    tenantId: string,
    schemas: Record<string, ReferralSchemaOption> | undefined
): ReferralFieldOption[] => {
    if (tenantId.includes(':')) return [];
    return Object.entries(schemas ?? {}).flatMap(([schemaKey, schema]) => {
        const key = `${tenantId}:${schemaKey}`;
        if (
            schemaKey.includes(':') ||
            !ReferralVerifiableDataReferenceValidator.safeParse(key).success
        )
            return [];
        return [
            { key, label: schema.label, schemaLabel: schema.label },
            ...Object.entries(schema.fields).flatMap(([fieldKey, field]) => {
                const fieldReference = `${key}:${fieldKey}`;
                return ReferralVerifiableDataReferenceValidator.safeParse(fieldReference).success
                    ? [{ key: fieldReference, label: field.label, schemaLabel: schema.label }]
                    : [];
            }),
        ];
    });
};

const normalizeProfile = ({
    profileId,
    displayName,
}: ReferralProfileDraft): ReferralProfileDraft => ({
    profileId: profileId.trim(),
    displayName: displayName.trim() || profileId.trim(),
});

const serializeFields = (fields: ReferralFieldDraft[]) =>
    fields.map(({ key, required }) => (required ? { key, required } : key));

/** Build and validate the same org spec consumed by `learncard org apply`. */
export const validateReferralProgramDraft = (draft: ReferralProgramDraft) => {
    const partner = normalizeProfile(draft.partner);
    const referrers = draft.referrers.map(normalizeProfile);
    const issuer = normalizeProfile(draft.outcomeIssuer);
    const usesManagedIssuer =
        (issuer.profileId || issuer.displayName) && issuer.profileId !== partner.profileId;
    const personal = serializeFields(draft.personalFields);
    const verifiableData = serializeFields(draft.verifiableDataFields);
    const webhookEnv = draft.webhookEnv.trim();
    const webhookUrl = draft.webhookUrl?.trim();

    return ReferralOrgSpecValidator.safeParse({
        issuer: {
            ...partner,
            signingAuthority: { type: 'learncard-hosted', name: REFERRAL_SIGNING_AUTHORITY },
        },
        ...(usesManagedIssuer && {
            profileManager: { displayName: `${partner.displayName} issuers`, managed: [issuer] },
        }),
        referralRecipients: referrers,
        referralPrograms: [
            {
                name: draft.name,
                partner: partner.profileId,
                referrers: referrers.map(referrer => referrer.profileId),
                outcomes: {
                    issuer: usesManagedIssuer ? issuer.profileId : partner.profileId,
                    category: draft.outcomeCategory,
                    ...(draft.outcomeRequired && { required: true }),
                },
                ...((personal.length > 0 || verifiableData.length > 0) && {
                    asks: {
                        ...(personal.length > 0 && { personal }),
                        ...(verifiableData.length > 0 && { verifiableData }),
                    },
                }),
                ...((draft.readable || webhookEnv || webhookUrl) && {
                    delivery: {
                        ...(draft.readable && { readable: true }),
                        ...(webhookEnv && { webhookEnv }),
                        ...(webhookUrl && { webhook: webhookUrl }),
                    },
                }),
            },
        ],
    });
};

export const exportReferralProgramYaml = (spec: ReferralOrgSpec): string =>
    stringify(spec, { lineWidth: 0, aliasDuplicateObjects: false });

export class ReferralProgramImportError extends Error {
    constructor(readonly code: 'invalid_yaml' | 'invalid_spec' | 'unsupported_spec') {
        super(code);
    }
}

const parseField = (field: string | ReferralFieldDraft): ReferralFieldDraft =>
    typeof field === 'string' ? { key: field, required: false } : field;

/** Restore one direct program without dropping settings the guide cannot edit. */
export const importReferralProgramYaml = (text: string): ReferralProgramDraft => {
    let input: unknown;
    try {
        const document = parseDocument(text);
        if (document.errors.length || document.warnings.length)
            throw new ReferralProgramImportError('invalid_yaml');
        input = document.toJS({ maxAliasCount: 0 });
    } catch {
        throw new ReferralProgramImportError('invalid_yaml');
    }
    const result = ReferralOrgSpecValidator.safeParse(input);
    if (!result.success)
        throw new ReferralProgramImportError(
            result.error.issues.every(issue => issue.code === 'unrecognized_keys')
                ? 'unsupported_spec'
                : 'invalid_spec'
        );
    const spec = result.data;
    const program = spec.referralPrograms?.[0];
    if (!program || spec.referralPrograms?.length !== 1 || !isDirectReferralProgram(program))
        throw new ReferralProgramImportError('unsupported_spec');
    const { outcomes } = program;

    const draft = createReferralProgramDraft();
    draft.name = program.name;
    draft.partner = { profileId: spec.issuer.profileId, displayName: spec.issuer.displayName };
    draft.referrers = program.referrers.map(profileId => {
        const declared = spec.referralRecipients?.find(
            recipient => recipient.profileId === profileId
        );
        if (!declared) throw new ReferralProgramImportError('unsupported_spec');
        return declared;
    });
    if (outcomes.issuer !== spec.issuer.profileId) {
        const declared = spec.profileManager?.managed.find(
            profile => profile.profileId === outcomes.issuer
        );
        if (!declared) throw new ReferralProgramImportError('unsupported_spec');
        draft.outcomeIssuer = { profileId: declared.profileId, displayName: declared.displayName };
    }
    draft.outcomeCategory = outcomes.category;
    draft.outcomeRequired = outcomes.required ?? false;
    draft.personalFields = (program.asks?.personal ?? []).map(parseField);
    draft.verifiableDataFields = (program.asks?.verifiableData ?? []).map(parseField);
    draft.readable = program.delivery?.readable ?? false;
    draft.webhookEnv = program.delivery?.webhookEnv ?? '';
    if (program.delivery?.webhook) draft.webhookUrl = program.delivery.webhook;

    const canonical = validateReferralProgramDraft(draft);
    const { mode: _mode, required, ...directOutcome } = outcomes;
    const personal = serializeFields(draft.personalFields);
    const verifiableData = serializeFields(draft.verifiableDataFields);
    const normalized = {
        ...spec,
        referralPrograms: [
            {
                ...program,
                outcomes: { ...directOutcome, ...(required && { required }) },
                asks:
                    personal.length || verifiableData.length
                        ? {
                              ...(personal.length && { personal }),
                              ...(verifiableData.length && { verifiableData }),
                          }
                        : undefined,
                delivery:
                    draft.readable || draft.webhookUrl || draft.webhookEnv
                        ? {
                              ...(draft.readable && { readable: true }),
                              ...(draft.webhookUrl && { webhook: draft.webhookUrl }),
                              ...(draft.webhookEnv && { webhookEnv: draft.webhookEnv }),
                          }
                        : undefined,
            },
        ],
    };
    if (!canonical.success || JSON.stringify(canonical.data) !== JSON.stringify(normalized))
        throw new ReferralProgramImportError('unsupported_spec');
    return draft;
};
