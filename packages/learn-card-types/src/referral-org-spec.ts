import { z } from 'zod';

import {
    ConsentFlowContractValidator,
    ConsentRequestPersonalFieldValidator,
    ConsentRequestWalletCategoryValidator,
    IntegrationWebhookUrlValidator,
} from './lcn';

// Server constraint: `LCNProfileValidator.profileId` (packages/learn-card-types/src/lcn.ts).
const PROFILE_ID_PATTERN = /^[a-z0-9-]{3,40}$/;
// Server constraint: `LCNSigningAuthorityForUserValidator.relationship.name`.
const SIGNING_AUTHORITY_NAME_PATTERN = /^[a-z0-9-]+$/;

export const OrgProfileIdValidator = z
    .string()
    .regex(PROFILE_ID_PATTERN, 'must be 3-40 characters: lowercase letters, numbers, and hyphens');

const displayNameSchema = z.string().min(1, 'is required');

const signingAuthorityNameSchema = z
    .string()
    .max(15, 'must be at most 15 characters')
    .regex(SIGNING_AUTHORITY_NAME_PATTERN, 'must be lowercase letters, numbers, and hyphens');

const hostedSigningAuthoritySchema = z
    .object({
        type: z.literal('learncard-hosted'),
        name: signingAuthorityNameSchema,
    })
    .strict();

const selfHostedSigningAuthoritySchema = z
    .object({
        type: z.literal('self-hosted'),
        name: signingAuthorityNameSchema,
        endpoint: z
            .string()
            .url('must be a valid URL')
            .startsWith('https://', 'must be an https:// URL'),
        did: z.string().regex(/^did:/, 'must be a DID (did:web:..., did:key:...)'),
    })
    .strict();

export const OrgSigningAuthorityValidator = z.discriminatedUnion('type', [
    hostedSigningAuthoritySchema,
    selfHostedSigningAuthoritySchema,
]);

const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex color like #18224E');

const imageUrlSchema = z.string().superRefine((value, ctx) => {
    if (/^https:\/\//.test(value)) return;
    ctx.addIssue({
        code: 'custom',
        message: /^(\.{1,2}\/|\/|[a-zA-Z]:\\)/.test(value)
            ? 'local files are not uploaded yet — host the image and use its https:// URL'
            : 'must be an https:// URL',
    });
});

const displaySchema = z
    .object({
        backgroundColor: hexColorSchema.optional(),
        backgroundImage: imageUrlSchema.optional(),
        fadeBackgroundImage: z.boolean().optional(),
        repeatBackgroundImage: z.boolean().optional(),
        fontColor: hexColorSchema.optional(),
        accentColor: hexColorSchema.optional(),
        accentFontColor: hexColorSchema.optional(),
        idBackgroundImage: imageUrlSchema.optional(),
        fadeIdBackgroundImage: z.boolean().optional(),
        idBackgroundColor: hexColorSchema.optional(),
        repeatIdBackgroundImage: z.boolean().optional(),
    })
    .strict();

export const OrgBrandingValidator = z
    .object({
        image: imageUrlSchema.optional(),
        heroImage: imageUrlSchema.optional(),
        shortBio: z.string().max(280, 'must be at most 280 characters').optional(),
        bio: z.string().optional(),
        websiteLink: z.string().url('must be a valid URL').optional(),
        type: z.enum(['organization', 'service', 'person']).optional(),
        display: displaySchema.optional(),
    })
    .strict();

export type OrgBranding = z.infer<typeof OrgBrandingValidator>;

const OrgIssuerValidator = z
    .object({
        profileId: OrgProfileIdValidator,
        displayName: displayNameSchema,
        branding: OrgBrandingValidator.optional(),
        signingAuthority: OrgSigningAuthorityValidator,
    })
    .strict();

export const OrgManagedProfileValidator = z
    .object({
        profileId: OrgProfileIdValidator,
        displayName: displayNameSchema,
        branding: OrgBrandingValidator.optional(),
    })
    .strict();

const OrgProfileManagerValidator = z
    .object({
        displayName: displayNameSchema,
        managed: z.array(OrgManagedProfileValidator).default([]),
    })
    .strict();

const fieldRequest = <T extends z.ZodString | z.ZodEnum>(key: T) =>
    z.union([key, z.object({ key, required: z.boolean() }).strict()]);

export const ReferralVerifiableDataReferenceValidator = z
    .string()
    .regex(
        /^[A-Za-z][A-Za-z0-9_-]{0,63}:[A-Za-z][A-Za-z0-9_-]{0,63}(:[A-Za-z][A-Za-z0-9_-]{0,63})?$/
    );
export const ReferralProgramValidator = z
    .object({
        name: z.string().trim().min(1).max(100),
        partner: OrgProfileIdValidator,
        // Profile IDs registered as consent contract recipients so they can receive shared referral outcomes.
        referrers: z.array(OrgProfileIdValidator).min(1).max(50),
        outcomes: z.discriminatedUnion('mode', [
            z
                .object({
                    mode: z.literal('direct').optional(),
                    issuer: OrgProfileIdValidator,
                    category: ConsentRequestWalletCategoryValidator,
                    required: z.boolean().optional(),
                })
                .strict(),
            z
                .object({
                    mode: z.literal('learner-uploaded'),
                    expectedIssuers: ConsentFlowContractValidator.shape.expectedIssuers,
                })
                .strict(),
        ]),
        asks: z
            .object({
                personal: z.array(fieldRequest(ConsentRequestPersonalFieldValidator)).optional(),
                verifiableData: z
                    .array(fieldRequest(ReferralVerifiableDataReferenceValidator))
                    .optional(),
            })
            .strict()
            .optional(),
        delivery: z
            .object({
                readable: z.boolean().optional(),
                webhook: IntegrationWebhookUrlValidator.refine(
                    url => url.startsWith('https://'),
                    'use an HTTPS webhook'
                ).optional(),
                webhookEnv: z
                    .string()
                    .regex(/^[A-Z][A-Z0-9_]*$/)
                    .optional(),
            })
            .strict()
            .refine(value => !(value.webhook && value.webhookEnv), 'Choose webhook or webhookEnv')
            .optional(),
        reason: z.string().trim().min(1).max(140).optional(),
    })
    .strict()
    .superRefine((program, ctx) => {
        if (program.outcomes.mode === 'learner-uploaded' && program.delivery?.readable === false)
            ctx.addIssue({
                code: 'custom',
                path: ['delivery', 'readable'],
                message: 'Learner-uploaded outcomes require readable delivery v2.',
            });
        if (
            program.referrers.includes(program.partner) ||
            new Set(program.referrers).size !== program.referrers.length
        )
            ctx.addIssue({
                code: 'custom',
                path: ['referrers'],
                message: 'List unique recipients distinct from the partner.',
            });
    });
export type ReferralProgram = z.infer<typeof ReferralProgramValidator>;
export type DirectReferralProgram = ReferralProgram & {
    outcomes: Exclude<ReferralProgram['outcomes'], { mode: 'learner-uploaded' }>;
};

export const isDirectReferralProgram = (
    program: ReferralProgram
): program is DirectReferralProgram => program.outcomes.mode !== 'learner-uploaded';

/**
 * Referral setup fields shared by the Developer Portal and the CLI org spec.
 * The CLI extends this with settings unrelated to referrals.
 */
export const ReferralOrgSpecValidator = z
    .object({
        issuer: OrgIssuerValidator,
        referralPrograms: z.array(ReferralProgramValidator).optional(),
        // Direct organization management is required for readable delivery.
        referralRecipients: z
            .array(OrgManagedProfileValidator.pick({ profileId: true, displayName: true }))
            .optional(),
        profileManager: OrgProfileManagerValidator.optional(),
    })
    .strict()
    .superRefine((spec, ctx) => {
        const managedIds = new Set(spec.profileManager?.managed.map(entry => entry.profileId));
        const programs = new Set<string>();
        const recipients = new Set<string>();
        for (const recipient of spec.referralRecipients ?? []) {
            if (
                recipients.has(recipient.profileId) ||
                managedIds.has(recipient.profileId) ||
                recipient.profileId === spec.issuer.profileId
            )
                ctx.addIssue({
                    code: 'custom',
                    path: ['referralRecipients'],
                    message: 'Recipient profile declarations must be unique.',
                });
            recipients.add(recipient.profileId);
        }
        // Readable delivery delegates a recipient profile across its contracts.
        const uploadRecipients = new Set(
            spec.referralPrograms
                ?.filter(program => !isDirectReferralProgram(program))
                .flatMap(program => program.referrers)
        );
        for (const program of spec.referralPrograms ?? []) {
            const writer = isDirectReferralProgram(program) ? program.outcomes.issuer : undefined;
            if (
                writer &&
                !program.delivery?.readable &&
                program.referrers.some(id => uploadRecipients.has(id))
            )
                ctx.addIssue({
                    code: 'custom',
                    path: ['referralPrograms'],
                    message:
                        'Use a separate recipient for programs that do not delegate readable delivery.',
                });
            if (programs.has(program.name))
                ctx.addIssue({
                    code: 'custom',
                    path: ['referralPrograms'],
                    message: 'Use unique program names.',
                });
            programs.add(program.name);
            for (const id of writer ? [program.partner, writer] : [program.partner]) {
                if (id !== spec.issuer.profileId && !managedIds.has(id))
                    ctx.addIssue({
                        code: 'custom',
                        path: ['referralPrograms'],
                        message: `Partner and writer must be the issuer or one of its declared managed profiles: ${id}`,
                    });
            }
            if (
                writer &&
                writer !== spec.issuer.profileId &&
                spec.issuer.signingAuthority.type !== 'learncard-hosted'
            )
                ctx.addIssue({
                    code: 'custom',
                    path: ['referralPrograms'],
                    message: 'Managed outcome writers require a hosted signing authority.',
                });
        }
    });

export type ReferralOrgSpec = z.infer<typeof ReferralOrgSpecValidator>;
