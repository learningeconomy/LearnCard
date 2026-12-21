import type {} from 'zod-openapi';
import { z } from 'zod/v4';

import { ReadableDeliveryDisclosureVersionValidator } from './readable-delivery';
import { PaginationResponseValidator } from './mongo';
import { BaseStringQuery, StringQuery } from './queries';
import { UnsignedVCValidator, VCValidator, VPValidator } from './vc';
import {
    BitstringStatusListEntryValidator,
    BitstringStatusPurposeValidator,
} from './bitstring-status-list';
import {
    ManagedCredentialRefreshReceiptValidator,
    InboxCredentialRefreshReceiptValidator,
    ManagedCredentialRefreshServiceValidator,
} from './credential-refresh';

export const LCNProfileDisplayValidator = z.object({
    backgroundColor: z.string().optional(),
    backgroundImage: z.string().optional(),
    fadeBackgroundImage: z.boolean().optional(),
    repeatBackgroundImage: z.boolean().optional(),
    fontColor: z.string().optional(),
    accentColor: z.string().optional(),
    accentFontColor: z.string().optional(),
    idBackgroundImage: z.string().optional(),
    fadeIdBackgroundImage: z.boolean().optional(),
    idBackgroundColor: z.string().optional(),
    repeatIdBackgroundImage: z.boolean().optional(),
});
export type LCNProfileDisplay = z.infer<typeof LCNProfileDisplayValidator>;

export const ProfileVisibilityEnum = z.enum(['public', 'connections_only', 'private']);
export type ProfileVisibility = z.infer<typeof ProfileVisibilityEnum>;

export const AllowConnectionRequestsEnum = z.enum(['anyone', 'invite_only']);
export type AllowConnectionRequests = z.infer<typeof AllowConnectionRequestsEnum>;

export const LCNProfileValidator = z.object({
    profileId: z.string().min(3).max(40).describe('Unique, URL-safe identifier for the profile.'),
    displayName: z.string().default('').describe('Human-readable display name for the profile.'),
    shortBio: z.string().default('').describe('Short bio for the profile.'),
    bio: z.string().default('').describe('Longer bio for the profile.'),
    did: z.string().describe('Decentralized Identifier for the profile. (auto-assigned)'),
    isPrivate: z
        .boolean()
        .optional()
        .describe('Whether the profile is private or not and shows up in search results.'),
    profileVisibility: ProfileVisibilityEnum.default('public')
        .optional()
        .describe("Profile visibility: 'public', 'connections_only', or 'private'."),
    showEmail: z
        .boolean()
        .default(false)
        .optional()
        .describe('Whether to show email to connections.'),
    allowConnectionRequests: AllowConnectionRequestsEnum.default('anyone')
        .optional()
        .describe("Who can send connection requests: 'anyone' or 'invite_only'."),
    email: z.string().optional().describe('Contact email address for the profile. (deprecated)'),
    image: z.string().optional().describe('Profile image URL for the profile.'),
    heroImage: z.string().optional().describe('Hero image URL for the profile.'),
    linkedInOrganizationId: z
        .string()
        .regex(/^\d+$/)
        .optional()
        .describe('Numeric LinkedIn organization ID.'),
    websiteLink: z.string().optional().describe('Website link for the profile.'),
    isServiceProfile: z
        .boolean()
        .default(false)
        .optional()
        .describe('Whether the profile is a service profile or not.'),
    type: z.string().optional().describe('Profile type: e.g. "person", "organization", "service".'),
    notificationsWebhook: z
        .string()
        .url()
        .startsWith('http')
        .optional()
        .describe('URL to send notifications to.'),
    display: LCNProfileDisplayValidator.optional().describe('Display settings for the profile.'),
    highlightedCredentials: z
        .array(z.string())
        .max(5)
        .optional()
        .describe('Up to 5 unique boost URIs to highlight on the profile.'),
    role: z
        .string()
        .default('')
        .optional()
        .describe('Role of the profile: e.g. "teacher", "student".'),
    dob: z
        .string()
        .default('')
        .optional()
        .describe('Date of birth of the profile: e.g. "1990-01-01".'),
    country: z.string().optional().describe('Country for the profile.'),
    locale: z
        .string()
        .optional()
        .describe(
            "BCP-47 language tag (e.g. 'es', 'fr', 'ar') — the user's preferred language for server-sent notifications and emails."
        ),
    approved: z.boolean().optional().describe('Approval status for the profile.'),
});
export type LCNProfile = z.infer<typeof LCNProfileValidator>;

export const LCNPublicProfileValidator = LCNProfileValidator.pick({
    profileId: true,
    displayName: true,
    shortBio: true,
    image: true,
    heroImage: true,
    linkedInOrganizationId: true,
    type: true,
    isServiceProfile: true,
    display: true,
});
export type LCNPublicProfile = z.infer<typeof LCNPublicProfileValidator>;

export const LCNConnectionPromptStatusValidator = z.enum(['PENDING', 'SKIPPED', 'CONNECTED']);
export type LCNConnectionPromptStatus = z.infer<typeof LCNConnectionPromptStatusValidator>;

export const LCNConnectionPromptSurfaceValidator = z.enum(['POST_CLAIM', 'NOTIFICATION']);
export type LCNConnectionPromptSurface = z.infer<typeof LCNConnectionPromptSurfaceValidator>;

export const LCNConnectionPromptActionStatusValidator = z.enum([
    'PENDING',
    'SKIPPED',
    'CONNECTED',
    'STALE',
]);
export type LCNConnectionPromptActionStatus = z.infer<
    typeof LCNConnectionPromptActionStatusValidator
>;

export const LCNConnectionPromptValidator = z.object({
    promptId: z.string().uuid(),
    status: LCNConnectionPromptStatusValidator,
    surface: LCNConnectionPromptSurfaceValidator,
    triggerId: z.string(),
    triggeredAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    counterpart: LCNPublicProfileValidator,
});
export type LCNConnectionPrompt = z.infer<typeof LCNConnectionPromptValidator>;

export const LCNConnectionPromptActionResultValidator = z.object({
    promptId: z.string().uuid(),
    status: LCNConnectionPromptActionStatusValidator,
});
export type LCNConnectionPromptActionResult = z.infer<
    typeof LCNConnectionPromptActionResultValidator
>;

export const LCNConnectionPromptMetadataValidator = z.object({
    promptId: z.string().uuid(),
    counterpartProfileId: z.string(),
});
export type LCNConnectionPromptMetadata = z.infer<typeof LCNConnectionPromptMetadataValidator>;

export const LCNAuthedProfileValidator = LCNPublicProfileValidator.extend({
    bio: LCNProfileValidator.shape.bio,
    websiteLink: LCNProfileValidator.shape.websiteLink,
    role: LCNProfileValidator.shape.role,
    highlightedCredentials: LCNProfileValidator.shape.highlightedCredentials,
    did: LCNProfileValidator.shape.did,
});
export type LCNAuthedProfile = z.infer<typeof LCNAuthedProfileValidator>;

export const LCNConnectionProfileValidator = LCNAuthedProfileValidator.extend({
    email: LCNProfileValidator.shape.email,
    connectedAt: z.iso
        .datetime()
        .optional()
        .describe('When the viewer and this profile became connected.'),
});
export type LCNConnectionProfile = z.infer<typeof LCNConnectionProfileValidator>;

export const LCNVisibleProfileValidator = z.union([
    LCNConnectionProfileValidator.strict(),
    LCNAuthedProfileValidator.strict(),
    LCNPublicProfileValidator.strict(),
    LCNProfileValidator,
]);
export type LCNVisibleProfile = z.infer<typeof LCNVisibleProfileValidator>;

export const LCNProfileQueryValidator = z
    .object({
        profileId: StringQuery,
        displayName: StringQuery,
        shortBio: StringQuery,
        bio: StringQuery,
        email: StringQuery,
        websiteLink: StringQuery,
        isServiceProfile: z.boolean(),
        type: StringQuery,
    })
    .partial();
export type LCNProfileQuery = z.infer<typeof LCNProfileQueryValidator>;

export const PaginatedLCNProfilesValidator = PaginationResponseValidator.extend({
    records: LCNProfileValidator.array(),
});
export type PaginatedLCNProfiles = z.infer<typeof PaginatedLCNProfilesValidator>;

export const PaginatedVisibleLCNProfilesValidator = PaginationResponseValidator.extend({
    records: LCNVisibleProfileValidator.array(),
});
export type PaginatedVisibleLCNProfiles = z.infer<typeof PaginatedVisibleLCNProfilesValidator>;

export const LCNProfileConnectionStatusEnum = z.enum([
    'CONNECTED',
    'PENDING_REQUEST_SENT',
    'PENDING_REQUEST_RECEIVED',
    'NOT_CONNECTED',
]);
export type LCNProfileConnectionStatusEnum = z.infer<typeof LCNProfileConnectionStatusEnum>;

export const LCNProfileManagerValidator = z.object({
    id: z.string(),
    created: z.string(),
    displayName: z.string().default('').optional(),
    shortBio: z.string().default('').optional(),
    bio: z.string().default('').optional(),
    email: z.string().optional(),
    image: z.string().optional(),
    heroImage: z.string().optional(),
});
export type LCNProfileManager = z.infer<typeof LCNProfileManagerValidator>;

export const PaginatedLCNProfileManagersValidator = PaginationResponseValidator.extend({
    records: LCNProfileManagerValidator.extend({ did: z.string() }).array(),
});
export type PaginatedLCNProfileManagers = z.infer<typeof PaginatedLCNProfileManagersValidator>;

export const LCNProfileManagerQueryValidator = z
    .object({
        id: StringQuery,
        displayName: StringQuery,
        shortBio: StringQuery,
        bio: StringQuery,
        email: StringQuery,
    })
    .partial();
export type LCNProfileManagerQuery = z.infer<typeof LCNProfileManagerQueryValidator>;

export const PaginatedLCNProfilesAndManagersValidator = PaginationResponseValidator.extend({
    records: z
        .object({
            profile: LCNProfileValidator,
            manager: LCNProfileManagerValidator.extend({ did: z.string() }).optional(),
        })
        .array(),
});
export type PaginatedLCNProfilesAndManagers = z.infer<
    typeof PaginatedLCNProfilesAndManagersValidator
>;

export const SentCredentialInfoValidator = z.object({
    uri: z.string(),
    to: z.string(),
    from: z.string(),
    sent: z.iso.datetime(),
    received: z.iso.datetime().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
});
export type SentCredentialInfo = z.infer<typeof SentCredentialInfoValidator>;

export const BoostPermissionsValidator = z.object({
    role: z.string(),
    canView: z.boolean().default(true),
    canEdit: z.boolean(),
    canIssue: z.boolean(),
    canRevoke: z.boolean(),
    canManagePermissions: z.boolean(),
    canIssueChildren: z.string(),
    canCreateChildren: z.string(),
    canEditChildren: z.string(),
    canRevokeChildren: z.string(),
    canManageChildrenPermissions: z.string(),
    canManageChildrenProfiles: z.boolean().optional(),
    canViewAnalytics: z.boolean(),
});
export type BoostPermissions = z.infer<typeof BoostPermissionsValidator>;

export const BoostPermissionsQueryValidator = z
    .object({
        role: StringQuery,
        canView: z.boolean(),
        canEdit: z.boolean(),
        canIssue: z.boolean(),
        canRevoke: z.boolean(),
        canManagePermissions: z.boolean(),
        canIssueChildren: StringQuery,
        canCreateChildren: StringQuery,
        canEditChildren: StringQuery,
        canRevokeChildren: StringQuery,
        canManageChildrenPermissions: StringQuery,
        canManageChildrenProfiles: z.boolean(),
        canViewAnalytics: z.boolean(),
    })
    .partial();
export type BoostPermissionsQuery = z.infer<typeof BoostPermissionsQueryValidator>;

export const ClaimHookTypeValidator = z.enum(['GRANT_PERMISSIONS', 'ADD_ADMIN', 'AUTO_CONNECT']);
export type ClaimHookType = z.infer<typeof ClaimHookTypeValidator>;

export const ClaimHookValidator = z.discriminatedUnion('type', [
    z.object({
        type: z.literal(ClaimHookTypeValidator.enum.GRANT_PERMISSIONS),
        data: z.object({
            claimUri: z.string(),
            targetUri: z.string(),
            permissions: BoostPermissionsValidator.partial(),
        }),
    }),
    z.object({
        type: z.literal(ClaimHookTypeValidator.enum.ADD_ADMIN),
        data: z.object({ claimUri: z.string(), targetUri: z.string() }),
    }),
    z.object({
        type: z.literal(ClaimHookTypeValidator.enum.AUTO_CONNECT),
        data: z.object({ claimUri: z.string(), targetUri: z.string() }),
    }),
]);
export type ClaimHook = z.infer<typeof ClaimHookValidator>;

export const ClaimHookQueryValidator = z.object({
    type: StringQuery,
    data: z
        .object({
            claimUri: StringQuery,
            targetUri: StringQuery,
            permissions: BoostPermissionsQueryValidator.partial(),
        })
        .partial(),
});
export type ClaimHookQuery = z.infer<typeof ClaimHookQueryValidator>;

export const FullClaimHookValidator = z
    .object({ id: z.string(), createdAt: z.string(), updatedAt: z.string() })
    .and(ClaimHookValidator);
export type FullClaimHook = z.infer<typeof FullClaimHookValidator>;

export const PaginatedClaimHooksValidator = PaginationResponseValidator.extend({
    records: FullClaimHookValidator.array(),
});
export type PaginatedClaimHooksType = z.infer<typeof PaginatedClaimHooksValidator>;

/**
 * Status states for Boosts that control what actions can be performed.
 *
 * - **DRAFT**: Work in progress. Can edit all fields, but cannot send or generate claim links.
 * - **PROVISIONAL**: Active but iterating. Can both edit all fields AND send/issue credentials. Ideal for testing in production or soft launches.
 * - **LIVE**: Official/finalized. Can only edit meta and defaultPermissions. Core properties are locked for consistency.
 *
 * @example
 * ```typescript
 * // Create a provisional boost for testing
 * const boostUri = await learnCard.invoke.createBoost(credential, {
 *   status: 'PROVISIONAL',
 * });
 * ```
 */
export const LCNBoostStatus = z.enum(['DRAFT', 'PROVISIONAL', 'LIVE']);
export type LCNBoostStatusEnum = z.infer<typeof LCNBoostStatus>;

export const BoostValidator = z.object({
    uri: z.string(),
    name: z.string().optional(),
    type: z.string().optional(),
    category: z.string().optional(),
    created: z.string().optional(),
    status: LCNBoostStatus.optional(),
    autoConnectRecipients: z.boolean().optional(),
    meta: z.record(z.string(), z.any()).optional(),
    claimPermissions: BoostPermissionsValidator.optional(),
    defaultPermissions: BoostPermissionsValidator.optional(),
    allowAnyoneToCreateChildren: z.boolean().optional(),
});
export type Boost = z.infer<typeof BoostValidator>;

const BaseBoostQueryValidator = z
    .object({
        uri: StringQuery,
        name: StringQuery,
        type: StringQuery,
        category: StringQuery,
        meta: z.record(z.string(), StringQuery),
        status: LCNBoostStatus.or(z.object({ $in: LCNBoostStatus.array() })),
        autoConnectRecipients: z.boolean(),
    })
    .partial();

export const BoostQueryValidator = z.union([
    z.object({
        $or: BaseBoostQueryValidator.array(),
    }),
    BaseBoostQueryValidator,
]);
export type BoostQuery = z.infer<typeof BoostQueryValidator>;

/** A paginated boost is omitted if its name or category matches an exclusion. */
export const BoostExclusionValidator = z.object({
    name: BaseStringQuery.optional(),
    category: BaseStringQuery.optional(),
});
export type BoostExclusion = z.infer<typeof BoostExclusionValidator>;

export const PaginatedBoostsValidator = PaginationResponseValidator.extend({
    records: BoostValidator.array(),
});
export type PaginatedBoostsType = z.infer<typeof PaginatedBoostsValidator>;

export const BoostRecipientValidator = z.object({
    to: LCNVisibleProfileValidator,
    from: z.string(),
    received: z.string().optional(),
    uri: z.string().optional(),
    status: z.enum(['active', 'revoked', 'suspended']).optional(),
});
export type BoostRecipientInfo = z.infer<typeof BoostRecipientValidator>;

export const PaginatedBoostRecipientsValidator = PaginationResponseValidator.extend({
    records: BoostRecipientValidator.array(),
});
export type PaginatedBoostRecipientsType = z.infer<typeof PaginatedBoostRecipientsValidator>;

export const BoostRecipientWithChildrenValidator = z.object({
    to: LCNVisibleProfileValidator,
    from: z.string(),
    received: z.string().optional(),
    boostUris: z.array(z.string()),
    credentialUris: z.array(z.string()).optional(),
    status: z.enum(['active', 'revoked', 'suspended']).optional(),
});
export type BoostRecipientWithChildrenInfo = z.infer<typeof BoostRecipientWithChildrenValidator>;

export const PaginatedBoostRecipientsWithChildrenValidator = PaginationResponseValidator.extend({
    records: BoostRecipientWithChildrenValidator.array(),
});
export type PaginatedBoostRecipientsWithChildrenType = z.infer<
    typeof PaginatedBoostRecipientsWithChildrenValidator
>;

export const LCNBoostClaimLinkSigningAuthorityValidator = z.object({
    endpoint: z.string(),
    name: z.string(),
    did: z.string().optional(),
});
export type LCNBoostClaimLinkSigningAuthorityType = z.infer<
    typeof LCNBoostClaimLinkSigningAuthorityValidator
>;

export const LCNBoostClaimLinkOptionsValidator = z.object({
    ttlSeconds: z.number().optional(),
    totalUses: z.number().optional(),
});
export type LCNBoostClaimLinkOptionsType = z.infer<typeof LCNBoostClaimLinkOptionsValidator>;

/** Confirmed terminal claim-link conditions; missing historical metadata is unavailable, not expired. */
export const ClaimLinkTerminalReasonValidator = z.enum(['expired', 'exhausted', 'unavailable']);
export type ClaimLinkTerminalReason = z.infer<typeof ClaimLinkTerminalReasonValidator>;

/** Reconciliation always precedes repeating an interrupted claim mutation. */
export const ClaimLinkRequestStatusValidator = z.discriminatedUnion('status', [
    z.object({ status: z.literal('absent') }),
    z.object({ status: z.literal('pending') }),
    z.object({ status: z.literal('complete'), credentialUri: z.string() }),
    z.object({ status: z.literal('terminal'), reason: ClaimLinkTerminalReasonValidator }),
]);
export type ClaimLinkRequestStatus = z.infer<typeof ClaimLinkRequestStatusValidator>;

export const LCNSigningAuthorityValidator = z.object({
    endpoint: z.string(),
});
export type LCNSigningAuthorityType = z.infer<typeof LCNSigningAuthorityValidator>;

export const LCNSigningAuthorityForUserValidator = z.object({
    signingAuthority: LCNSigningAuthorityValidator,
    relationship: z.object({
        name: z
            .string()
            .max(15)
            .regex(/^[a-z0-9-]+$/, {
                message:
                    'The input string must contain only lowercase letters, numbers, and hyphens.',
            }),
        did: z.string(),
        isPrimary: z.boolean().optional(),
    }),
});
export type LCNSigningAuthorityForUserType = z.infer<typeof LCNSigningAuthorityForUserValidator>;

export const AutoBoostConfigValidator = z.object({
    boostUri: z.string(),
    signingAuthority: z.object({
        endpoint: z.string(),
        name: z.string(),
    }),
});
export type AutoBoostConfig = z.infer<typeof AutoBoostConfigValidator>;

/** Public metadata: never include private credential claims in these fields. */
export const CredentialDisplayValidator = z.object({
    name: z.string().trim().min(1).max(280).optional(),
    category: z.string().max(280).optional(),
    image: z
        .string()
        .max(2048)
        .url()
        .refine(url => url.startsWith('https://'), { message: 'Image URL must use https' })
        .optional(),
});
export type CredentialDisplay = z.infer<typeof CredentialDisplayValidator>;

export const SendBoostTemplateValidator = BoostValidator.partial()
    .omit({ uri: true, claimPermissions: true })
    .extend({
        credential: VCValidator.or(UnsignedVCValidator),
        claimPermissions: BoostPermissionsValidator.partial().optional(),
        skills: z
            .array(
                z.object({
                    frameworkId: z.string(),
                    id: z.string(),
                    proficiencyLevel: z.number().optional(),
                })
            )
            .min(1)
            .optional(),
    });

// Branding options for email/SMS delivery (used when recipient is email/phone)
export const SendBrandingOptionsValidator = z.object({
    issuerName: z.string().optional().describe('Name of the issuing organization'),
    issuerLogoUrl: z.string().url().optional().describe('Logo URL of the issuing organization'),
    credentialName: z.string().optional().describe('Display name for the credential'),
    recipientName: z.string().optional().describe('Name of the recipient for personalization'),
});
export type SendBrandingOptions = z.infer<typeof SendBrandingOptionsValidator>;

export const GuardianStatusValidator = z.enum([
    'AWAITING_GUARDIAN',
    'GUARDIAN_APPROVED',
    'GUARDIAN_REJECTED',
]);
export type GuardianStatus = z.infer<typeof GuardianStatusValidator>;

export const GuardianApprovalEmailStatusValidator = z
    .enum(['not_requested', 'sending', 'accepted', 'failed', 'unknown'])
    .describe(
        'Outcome of the latest account-level guardian approval email. "accepted" means the email provider accepted the message; it does not confirm delivery.'
    );
export type GuardianApprovalEmailStatus = z.infer<typeof GuardianApprovalEmailStatusValidator>;

export const GuardianApprovalRequestStatusValidator = z.object({
    pendingApproval: z.boolean(),
    status: GuardianApprovalEmailStatusValidator,
    guardianEmail: z.string().optional(),
    updatedAt: z.string().optional(),
    linkExpiresAt: z.string().optional(),
    resendAvailableAt: z.string().optional(),
    attemptsRemaining: z.number().int().nonnegative(),
});
export type GuardianApprovalRequestStatus = z.infer<typeof GuardianApprovalRequestStatusValidator>;

// Options for send method (applies when recipient is email/phone, routes to Universal Inbox)
export const SendOptionsValidator = z.object({
    webhookUrl: z.string().url().optional().describe('Webhook URL to receive claim notifications'),
    suppressDelivery: z
        .boolean()
        .optional()
        .describe('If true, returns claimUrl without sending email/SMS'),
    branding: SendBrandingOptionsValidator.optional().describe('Branding for email/SMS delivery'),
    guardianEmail: z
        .string()
        .email()
        .optional()
        .describe('Guardian email that must approve before student can claim'),
    expiresInDays: z
        .number()
        .int()
        .min(1)
        .max(720)
        .optional()
        .describe(
            'How many days the credential stays claimable in the Universal Inbox (default 30). Does not change the credential validity period.'
        ),
});
export type SendOptions = z.infer<typeof SendOptionsValidator>;

// Route-level validator (TRPC requires ZodObject, not discriminatedUnion)
export const SendBoostInputValidator = z
    .object({
        type: z.literal('boost'),
        recipient: z.string().describe('Profile ID, DID, email, or phone number (auto-detected)'),
        contractUri: z.string().optional(),
        templateUri: z.string().optional(),
        template: SendBoostTemplateValidator.optional(),
        signedCredential: VCValidator.optional(),
        display: CredentialDisplayValidator.optional().describe(
            "Public display metadata for managed and signed-only sends. Nothing is inferred from credential content; omitted names use generic copy. The exception is category: when display.category is omitted for an inline template, the template's category is copied, since consent-flow write authorization is keyed on it."
        ),
        statusPurposes: z.array(BitstringStatusPurposeValidator).optional(),
        options: SendOptionsValidator.optional().describe(
            'Options for email/phone recipients (Universal Inbox)'
        ),
        templateData: z.record(z.string(), z.unknown()).optional(),
        integrationId: z.string().optional().describe('Integration ID for activity tracking'),
        refresh: z
            .boolean()
            .optional()
            .describe(
                'Request managed credential refresh for this send. Profile/DID recipients use immediate issuance; email/phone recipients use deferred Universal Inbox signing and bind the holder at claim.'
            ),
        idempotencyKey: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
                'Caller-chosen key that makes a managed refresh send (refresh: true) safe to retry as a whole: retries with the same key reuse the same boost, refresh allocation and result. Reusing a key for a different request is rejected. With signedCredential, requires prior tRPC prepareRefreshableSend; direct REST callers omit the key and retry the exact signed credential and templateUri.'
            ),
    })
    .refine(data => data.templateUri || data.template || data.signedCredential, {
        message: 'Either templateUri, template, or signedCredential must be provided.',
        path: ['templateUri'],
    })
    .refine(
        data => {
            if (data.options?.guardianEmail) {
                return data.options.guardianEmail.toLowerCase() !== data.recipient.toLowerCase();
            }
            return true;
        },
        {
            message: 'guardianEmail must differ from recipient (self-approval not allowed)',
            path: ['options', 'guardianEmail'],
        }
    )
    .refine(data => !data.idempotencyKey || data.refresh === true, {
        message: 'idempotencyKey is only supported with refresh: true.',
        path: ['idempotencyKey'],
    });
export type SendBoostInput = z.infer<typeof SendBoostInputValidator>;

// Inbox-specific response fields (only present when sent via email/phone)
export const SendInboxResponseValidator = z.object({
    refresh: InboxCredentialRefreshReceiptValidator.optional(),
    issuanceId: z.string(),
    status: z.enum(['PENDING', 'ISSUED', 'EXPIRED', 'DELIVERED', 'CLAIMED']),
    claimUrl: z.string().url().optional().describe('Present when suppressDelivery=true'),
    guardianStatus: GuardianStatusValidator.optional().describe(
        'Present when guardianEmail was specified'
    ),
});
export type SendInboxResponse = z.infer<typeof SendInboxResponseValidator>;

/** Where public status is controlled; not part of the holder's signed refresh receipt. */
export const StatusManagementValidator = z.enum(['network', 'external', 'mixed', 'none']);
export type StatusManagement = z.infer<typeof StatusManagementValidator>;

export const SendBoostResponseValidator = z.object({
    /** Public status providers for a managed send; external entries require provider-side updates. */
    statusManagement: StatusManagementValidator.optional(),
    type: z.literal('boost'),
    credentialUri: z.string(),
    uri: z.string(),
    activityId: z.string().describe('Links to the activity lifecycle for this issuance'),
    inbox: SendInboxResponseValidator.optional().describe(
        'Present when sent via email/phone (Universal Inbox)'
    ),
    refresh: ManagedCredentialRefreshReceiptValidator.optional().describe(
        'Present when managed refresh was requested: issuance metadata the issuer keeps to publish future updates'
    ),
});
export type SendBoostResponse = z.infer<typeof SendBoostResponseValidator>;

export const PrepareRefreshableSendInputValidator = z
    .object({
        /** Opt in to signing the server-bound statusEntries; omission preserves client allocation. */
        statusBinding: z.literal('server').optional(),
        statusPurposes: z.array(BitstringStatusPurposeValidator).optional(),
        recipient: z.string(),
        templateUri: z.string().optional(),
        template: SendBoostTemplateValidator.optional(),
        display: CredentialDisplayValidator.optional().describe('Public display metadata only'),
        contractUri: z.string().optional(),
        templateData: z.record(z.string(), z.unknown()).optional(),
        integrationId: z.string().optional(),
        /** Credential ID to allocate for; generated server-side when omitted. */
        credentialId: z.string().min(1).optional(),
        idempotencyKey: z.string().min(1).max(200).optional(),
        /**
         * `'holder'` requests student-only encryption (LC-2345): the SDK signs and
         * encrypts locally and the server never receives plaintext. Requires a
         * profile or DID recipient; rejected for signedCredential-only sends and for
         * inbox (email/phone) recipients. Defaults to `'network'`.
         */
        encryption: z.enum(['network', 'holder']).optional(),
    })
    .refine(data => !(data.templateUri && data.template), {
        message: 'Provide at most one of templateUri or template.',
    });
export type PrepareRefreshableSendInput = z.infer<typeof PrepareRefreshableSendInputValidator>;

export const PrepareRefreshableSendResultValidator = z.object({
    /** Public status providers known at preparation; final send reports the signed entries. */
    statusManagement: StatusManagementValidator.optional(),
    statusEntries: z.array(BitstringStatusListEntryValidator).optional(),
    boostUri: z.string(),
    credentialId: z.string(),
    refreshId: z.string(),
    refreshService: ManagedCredentialRefreshServiceValidator,
    /** The DID to use as credentialSubject.id (recipient DID, or the profile's did:web). */
    holderDid: z.string(),
    /** Present when this idempotencyKey already completed: return it without signing. */
    completed: SendBoostResponseValidator.optional(),
    /**
     * Present only when `encryption: 'holder'` was requested: the exact
     * key-agreement verification-method ids (holder + current managers) the SDK
     * must encrypt to. Recomputed on every call, so a later manager change can
     * make a previously-prepared set stale (see `credentialRefresh.sendHolderEncryptedRefreshable`
     * and `credentialRefresh.getEncryptionRecipients`).
     */
    recipientKeyIds: z.array(z.string()).optional(),
});
export type PrepareRefreshableSendResult = z.infer<typeof PrepareRefreshableSendResultValidator>;

// Plugin-level discriminated union (for extensibility)
export const SendInputValidator = z.discriminatedUnion('type', [SendBoostInputValidator]);
export type SendInput = z.infer<typeof SendInputValidator>;

export const SendResponseValidator = z.discriminatedUnion('type', [SendBoostResponseValidator]);
export type SendResponse = z.infer<typeof SendResponseValidator>;

export const ConsentFlowTermsStatusValidator = z.enum([
    'live',
    'consumed',
    'withdrawn',
    'needs_reconsent',
    'suspended',
]);
export type ConsentFlowTermsStatus = z.infer<typeof ConsentFlowTermsStatusValidator>;

/** Stable machine-readable reason for an explicit contract-update approval handoff. */
export const CONTRACT_APPROVAL_REQUIRED = 'CONTRACT_APPROVAL_REQUIRED';

export const ConsentFlowContractChangeKindValidator = z.enum([
    'relaxed',
    'expanded_optional',
    'requires_consent',
]);
export type ConsentFlowContractChangeKind = z.infer<typeof ConsentFlowContractChangeKindValidator>;

export const ConsentFlowContractScopeValidator = z.object({
    area: z.enum(['read', 'write']),
    type: z.enum(['credential', 'personal']),
    key: z.string(),
    required: z.boolean(),
    reason: z.string().optional(),
    /** Write credential categories only: false means the app may only suggest (LC-2423). */
    canWrite: z.boolean().optional(),
});
export type ConsentFlowContractScope = z.infer<typeof ConsentFlowContractScopeValidator>;

const ConsentFlowContractDetailValueValidator = z.union([
    z.string(),
    z.boolean(),
    z.string().array(),
]);

export const ConsentFlowContractDetailChangeValidator = z.object({
    field: z.enum([
        'name',
        'subtitle',
        'description',
        'reasonForAccessing',
        'image',
        'needsGuardianConsent',
        'redirectUrl',
        'frontDoorBoostUri',
        'expiresAt',
        'writers',
        'autoboosts',
    ]),
    before: ConsentFlowContractDetailValueValidator.optional(),
    after: ConsentFlowContractDetailValueValidator.optional(),
});
export type ConsentFlowContractDetailChange = z.infer<
    typeof ConsentFlowContractDetailChangeValidator
>;

export const ConsentFlowContractDiffValidator = z.object({
    added: ConsentFlowContractScopeValidator.array(),
    removed: ConsentFlowContractScopeValidator.array(),
    changed: ConsentFlowContractScopeValidator.array(),
    details: ConsentFlowContractDetailChangeValidator.array().optional(),
});
export type ConsentFlowContractDiff = z.infer<typeof ConsentFlowContractDiffValidator>;

export const ConsentFlowContractUpdatePreviewValidator = z.object({
    headline: z.string(),
    subhead: z.string(),
    rows: z.array(
        z.object({
            scope: ConsentFlowContractScopeValidator,
            change: z.enum(['added', 'removed', 'changed']),
            label: z.string(),
            subtitle: z.string(),
        })
    ),
    primaryLabel: z.string(),
});
export type ConsentFlowContractUpdatePreview = z.infer<
    typeof ConsentFlowContractUpdatePreviewValidator
>;

export const ConsentFlowContractStatusValidator = z.enum(['active', 'retired']);
export type ConsentFlowContractStatus = z.infer<typeof ConsentFlowContractStatusValidator>;

export const ConsentFlowContractVersionValidator = z.object({
    version: z.number().int().positive(),
    createdAt: z.string(),
    reason: z.string().optional(),
    kind: ConsentFlowContractChangeKindValidator.optional(),
});
export type ConsentFlowContractVersion = z.infer<typeof ConsentFlowContractVersionValidator>;

export const ConsentFlowContractUpdateResultValidator = z.object({
    version: z.number().int().positive(),
    kind: ConsentFlowContractChangeKindValidator,
    affectedUsers: z.number().int().nonnegative(),
    preview: ConsentFlowContractUpdatePreviewValidator,
});
export type ConsentFlowContractUpdateResult = z.infer<
    typeof ConsentFlowContractUpdateResultValidator
>;

export const ConsentFlowConsentStatusValidator = z.object({
    status: ConsentFlowTermsStatusValidator.or(z.literal('not_consented')),
    consentedVersion: z.number().int().positive().optional(),
    currentVersion: z.number().int().positive(),
    needsReconsent: z.boolean(),
    reviewUrl: z.string().optional(),
});
export type ConsentFlowConsentStatus = z.infer<typeof ConsentFlowConsentStatusValidator>;

export const ConsentFlowContractNotificationDataValidator = z.object({
    contractUri: z.string(),
    contractName: z.string().optional(),
    fromVersion: z.number().int().positive(),
    toVersion: z.number().int().positive(),
    kind: ConsentFlowContractChangeKindValidator,
    reason: z.string().optional(),
    diff: ConsentFlowContractDiffValidator,
    reconsentDeadline: z.string().optional(),
    reviewUrl: z.string(),
    preview: ConsentFlowContractUpdatePreviewValidator.optional(),
});
export type ConsentFlowContractNotificationData = z.infer<
    typeof ConsentFlowContractNotificationDataValidator
>;

/**
 * Optional HCP (Human Context Protocol) section of a ConsentFlow contract (LC-2421).
 * The contract owner names the agent DIDs that may act under it and the HCP access a
 * person can grant when they allow it. The person's own choice among `categories` lives
 * in their ConsentFlow terms (`terms.hcp`), which the HCP grant follows. Changing this
 * section never moves terms holders to another version on its own.
 */
export const ConsentFlowContractHcpValidator = z.object({
    /** DIDs of the agents (Context Clients) allowed to act under this contract. */
    agents: z.array(z.string().min(1).max(2048)).min(1).max(50),
    /** HCP categories: registered ids or custom absolute URIs. */
    categories: z.array(z.string().min(1).max(2048)).min(1).max(20),
    /**
     * `read`, and `write` to suggest additions: an entry from a client with `write` lands
     * as a suggestion until the person accepts it (LC-2423). It never writes directly.
     */
    actions: z.array(z.enum(['read', 'write'])).min(1),
    /**
     * Actions per category, for a section whose categories are not all offered the same
     * actions. A category not listed here gets `actions`.
     */
    categoryActions: z.record(z.string(), z.array(z.enum(['read', 'write'])).min(1)).optional(),
    purposes: z
        .array(
            z.object({
                code: z.string().min(1).max(2048),
                description: z.string().min(1).max(1000),
            })
        )
        .min(1)
        .max(50),
    /** How long a grant lasts: 1h/4h/24h temporary, or ongoing (persistent). */
    duration: z.enum(['1h', '4h', '24h', 'ongoing']),
});
export type ConsentFlowContractHcp = z.infer<typeof ConsentFlowContractHcpValidator>;

/**
 * A write credential category. `canWrite: false` lets the app only suggest credentials
 * in this category; missing means true so existing contracts keep direct write (LC-2423).
 */
export const ConsentFlowContractWriteCategoryValidator = z.object({
    required: z.boolean(),
    defaultEnabled: z.boolean().optional(),
    reason: z.string().optional(),
    canWrite: z.boolean().optional(),
});
export type ConsentFlowContractWriteCategory = z.infer<
    typeof ConsentFlowContractWriteCategoryValidator
>;

export const ConsentFlowContractValidator = z.object({
    /** Additional outcome issuers accepted by the contract owner. */
    expectedIssuers: z
        .array(
            z
                .string()
                .regex(/^did:[a-z0-9]+:[^\s]+$/)
                .max(2048)
        )
        .max(50)
        .optional(),
    read: z
        .object({
            anonymize: z.boolean().optional(),
            credentials: z
                .object({
                    categories: z
                        .record(
                            z.string(),
                            z.object({
                                required: z.boolean(),
                                defaultEnabled: z.boolean().optional(),
                                reason: z.string().optional(),
                            })
                        )
                        .default({}),
                })
                .prefault({ categories: {} }),
            personal: z
                .record(
                    z.string(),
                    z.object({
                        required: z.boolean(),
                        defaultEnabled: z.boolean().optional(),
                        reason: z.string().optional(),
                    })
                )
                .default({}),
        })
        .prefault({ credentials: { categories: {} }, personal: {} }),
    write: z
        .object({
            credentials: z
                .object({
                    categories: z
                        .record(z.string(), ConsentFlowContractWriteCategoryValidator)
                        .default({}),
                })
                .prefault({ categories: {} }),
            personal: z
                .record(
                    z.string(),
                    z.object({
                        required: z.boolean(),
                        defaultEnabled: z.boolean().optional(),
                        reason: z.string().optional(),
                    })
                )
                .default({}),
        })
        .prefault({ credentials: { categories: {} }, personal: {} }),
    hcp: ConsentFlowContractHcpValidator.optional(),
});
export type ConsentFlowContract = z.infer<typeof ConsentFlowContractValidator>;
export type ConsentFlowContractInput = z.input<typeof ConsentFlowContractValidator>;
const ConsentFlowContractScopePatchValidator = z
    .object({
        required: z.boolean(),
        defaultEnabled: z.boolean().optional(),
        reason: z.string().optional(),
    })
    .nullable();
const ConsentFlowContractWriteCategoryPatchValidator =
    ConsentFlowContractWriteCategoryValidator.nullable();

export const ConsentFlowContractChangesValidator = z.object({
    contract: z
        .object({
            expectedIssuers: z
                .array(
                    z
                        .string()
                        .regex(/^did:[a-z0-9]+:[^\s]+$/)
                        .max(2048)
                )
                .max(50)
                .optional(),
            read: z
                .object({
                    anonymize: z.boolean().optional(),
                    credentials: z
                        .object({
                            categories: z
                                .record(z.string(), ConsentFlowContractScopePatchValidator)
                                .optional(),
                        })
                        .optional(),
                    personal: z
                        .record(z.string(), ConsentFlowContractScopePatchValidator)
                        .optional(),
                })
                .optional(),
            write: z
                .object({
                    credentials: z
                        .object({
                            categories: z
                                .record(z.string(), ConsentFlowContractWriteCategoryPatchValidator)
                                .optional(),
                        })
                        .optional(),
                    personal: z
                        .record(z.string(), ConsentFlowContractScopePatchValidator)
                        .optional(),
                })
                .optional(),
            /** Replaces the whole HCP section; null removes it. */
            hcp: ConsentFlowContractHcpValidator.nullable().optional(),
        })
        .optional(),
    name: z.string().optional(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    reasonForAccessing: z.string().optional(),
    image: z.string().optional(),
    needsGuardianConsent: z.boolean().optional(),
    redirectUrl: z.string().optional(),
    frontDoorBoostUri: z.string().optional(),
    expiresAt: z.string().nullable().optional(),
    autoboosts: AutoBoostConfigValidator.array().optional(),
    writers: z.string().array().optional(),
    recipients: z.string().array().optional(),
});
export type ConsentFlowContractChanges = z.input<typeof ConsentFlowContractChangesValidator>;

/** Owner-only inspection or atomic replacement of a referral's pre-consent audience. */
export const ReferralAudienceInputValidator = z.object({
    contractUri: z.string(),
    recipients: z.array(z.string().min(1)).max(50),
    dryRun: z.boolean().default(true),
    // Guard membership rather than disclosure-version changes to the same recipients.
    expectedRecipients: z.array(z.string().min(1)).optional(),
});
export type ReferralAudienceInput = z.input<typeof ReferralAudienceInputValidator>;
// The versioned update may also replace an unchanged, pre-consent referral audience.
export const ReferralAudienceContractUpdateValidator = ReferralAudienceInputValidator.pick({
    recipients: true,
}).extend({
    expectedRecipients: z.array(z.string().min(1)),
    allowReconsent: z.boolean().default(false),
});
export type ReferralAudienceContractUpdate = z.input<
    typeof ReferralAudienceContractUpdateValidator
>;
export const ReferralAudienceResultValidator = z.object({
    changed: z.boolean(),
    frozen: z.boolean(),
    writers: z.array(z.string()),
});
export type ReferralAudienceResult = z.infer<typeof ReferralAudienceResultValidator>;

export const ConsentFlowContractDetailsValidator = z.object({
    readableDeliveryRecipients: z
        .array(
            z.object({
                profileId: z.string(),
                displayName: z.string(),
                agentDid: z.string(),
                enabled: z.boolean(),
                disclosureVersion: ReadableDeliveryDisclosureVersionValidator,
            })
        )
        .optional(),
    referralProgram: z.string().optional(),
    contract: ConsentFlowContractValidator,
    owner: LCNProfileValidator,
    name: z.string(),
    subtitle: z.string().optional(),
    description: z.string().optional(),
    reasonForAccessing: z.string().optional(),
    image: z.string().optional(),
    uri: z.string(),
    needsGuardianConsent: z.boolean().optional(),
    redirectUrl: z.string().optional(),
    frontDoorBoostUri: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
    expiresAt: z.string().optional(),
    autoBoosts: z.string().array().optional(),
    writers: z.array(LCNProfileValidator).optional(),
    recipients: z.array(LCNPublicProfileValidator.extend({ did: z.string() })).optional(),
    audienceVersion: z.number().int().nonnegative().optional(),
    version: z.number().int().positive(),
    status: ConsentFlowContractStatusValidator.optional(),
    latestUpdate: z
        .object({
            fromVersion: z.number().int().positive(),
            toVersion: z.number().int().positive(),
            kind: ConsentFlowContractChangeKindValidator,
            reason: z.string().optional(),
            diff: ConsentFlowContractDiffValidator,
            reconsentDeadline: z.string().optional(),
            createdAt: z.string(),
            preview: ConsentFlowContractUpdatePreviewValidator,
        })
        .optional(),
});
export type ConsentFlowContractDetails = z.infer<typeof ConsentFlowContractDetailsValidator>;
export type ConsentFlowContractDetailsInput = z.input<typeof ConsentFlowContractDetailsValidator>;

export const ContractRequestStatusValueValidator = z.enum([
    'pending',
    'accepted',
    'denied',
    'cancelled',
    'expired',
]);
export type ContractRequestStatusValue = z.infer<typeof ContractRequestStatusValueValidator>;

export const ConsentFlowContractRequestStatusValidator =
    ContractRequestStatusValueValidator.nullable();
export type ConsentFlowContractRequestStatus = z.infer<
    typeof ConsentFlowContractRequestStatusValidator
>;

export const ConsentFlowContractRequestReadStatusValidator = z.enum(['unseen', 'seen']).nullable();
export type ConsentFlowContractRequestReadStatus = z.infer<
    typeof ConsentFlowContractRequestReadStatusValidator
>;

/** Durable referral identity captured on consent history and correlated events. */
export const ConsentFlowReferralValidator = z.object({
    requestId: z.string(),
    requestedBy: z.string(),
    externalReferenceId: z.string().max(256).optional(),
});
export type ConsentFlowReferral = z.infer<typeof ConsentFlowReferralValidator>;

export const ContractRequestFieldsValidator = ConsentFlowReferralValidator.partial().extend({
    requestedAt: z.string().optional(),
    message: z.string().max(500).optional(),
});
export type ContractRequestFields = z.infer<typeof ContractRequestFieldsValidator>;

/** Send to a profile (`targetProfileId`, a profile ID or DID) or to an email (`targetEmail`). */
export const SendContractRequestValidator = z
    .object({
        contractUri: z.string(),
        targetProfileId: z.string().optional(),
        targetEmail: z.string().trim().email().max(320).optional(),
        externalReferenceId: z.string().trim().min(1).max(256).optional(),
        message: z.string().trim().max(500).optional(),
    })
    .refine(value => Boolean(value.targetProfileId) !== Boolean(value.targetEmail), {
        message: 'Provide exactly one of targetProfileId or targetEmail',
    });
export type SendContractRequest = z.infer<typeof SendContractRequestValidator>;

export const ConsentFlowWebhookMetadataValidator = z.object({
    eventId: z.string(),
    deliveryKey: z.string(),
    event: z.enum([
        'request_sent',
        'request_accepted',
        'request_denied',
        'request_cancelled',
        'consent_created',
        'consent_updated',
        'consent_withdrawn',
        'credentials_synced',
    ]),
    contractUri: z.string(),
    termsUri: z.string().optional(),
    requestId: z.string().optional(),
    requestedBy: z.string().optional(),
    externalReferenceId: z.string().optional(),
    recipientRole: z.enum(['owner', 'recipient', 'requester', 'target']),
});
export type ConsentFlowWebhookMetadata = z.infer<typeof ConsentFlowWebhookMetadataValidator>;

export const ConsentFlowContractRequestForProfileValidator = ContractRequestFieldsValidator.extend({
    referralOnly: z.boolean().optional(),
    profile: LCNProfileValidator,
    status: ConsentFlowContractRequestStatusValidator,
    readStatus: ConsentFlowContractRequestReadStatusValidator.optional(),
});
export type ConsentFlowContractRequestForProfile = z.infer<
    typeof ConsentFlowContractRequestForProfileValidator
>;

export const ConsentFlowContractRequestForProfileListValidator = z.array(
    ConsentFlowContractRequestForProfileValidator
);
export type ConsentFlowContractRequestForProfileList = z.infer<
    typeof ConsentFlowContractRequestForProfileListValidator
>;

/** Result of `sendContractRequest`. Email-addressed sends always answer `pending`. */
export const SendContractRequestResultValidator = z.object({
    requestId: z.string(),
    status: ContractRequestStatusValueValidator,
});
export type SendContractRequestResult = z.infer<typeof SendContractRequestResultValidator>;

/** Who a request is addressed to. An email-addressed request shows only the email until accepted. */
export const ContractRequestTargetValidator = z.union([
    z.object({ email: z.string() }),
    z.object({ profile: LCNProfileValidator }),
]);
export type ContractRequestTarget = z.infer<typeof ContractRequestTargetValidator>;

/** One request read by its request ID. */
export const ContractRequestValidator = z.object({
    requestId: z.string(),
    status: ContractRequestStatusValueValidator,
    externalReferenceId: z.string().optional(),
    requestedAt: z.string().optional(),
    expiresAt: z.string().optional(),
    target: ContractRequestTargetValidator,
});
export type ContractRequest = z.infer<typeof ContractRequestValidator>;

/** A row of `getContractSentRequests`. `profile` is absent for email-addressed requests until accepted. */
export const ContractSentRequestValidator = ContractRequestFieldsValidator.extend({
    profile: LCNProfileValidator.optional(),
    target: ContractRequestTargetValidator.optional(),
    expiresAt: z.string().optional(),
    status: ConsentFlowContractRequestStatusValidator,
    readStatus: ConsentFlowContractRequestReadStatusValidator.optional(),
});
export type ContractSentRequest = z.infer<typeof ContractSentRequestValidator>;

export const PaginatedContractSentRequestsValidator = PaginationResponseValidator.extend({
    records: ContractSentRequestValidator.array(),
});
export type PaginatedContractSentRequests = z.infer<typeof PaginatedContractSentRequestsValidator>;

export const PaginatedConsentFlowContractsValidator = PaginationResponseValidator.extend({
    records: ConsentFlowContractDetailsValidator.omit({ owner: true }).array(),
});
export type PaginatedConsentFlowContracts = z.infer<typeof PaginatedConsentFlowContractsValidator>;

export const ConsentFlowContractDataValidator = z.object({
    credentials: z.object({
        categories: z.record(z.string(), z.string().array()).default({}),
        /** Individually attached referral outcomes, independent of category grants. */
        selected: z
            .object({ category: z.literal('Outcome'), uri: z.string() })
            .array()
            .optional(),
    }),
    personal: z.record(z.string(), z.string()).default({}),
    date: z.string(),
});
export type ConsentFlowContractData = z.infer<typeof ConsentFlowContractDataValidator>;

export const PaginatedConsentFlowDataValidator = PaginationResponseValidator.extend({
    records: ConsentFlowContractDataValidator.array(),
});
export type PaginatedConsentFlowData = z.infer<typeof PaginatedConsentFlowDataValidator>;

/**
 * Clock-independent, fixed-width server revision and opaque source digest.
 * Legacy ISO generations sort below every reserved revision and remain readable.
 */
export const ProfileFieldGenerationValidator = z.string().refine(value => {
    if (/^r:\d{16}:[0-9a-f]{64}$/.test(value)) {
        const revision = Number(value.slice(2, 18));
        return Number.isSafeInteger(revision) && revision > 0;
    }
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z:[0-9a-f]{64}$/.test(value)) return false;
    const timestamp = value.slice(0, 24);
    const date = new Date(timestamp);
    return Number.isFinite(date.getTime()) && date.toISOString() === timestamp;
}, 'Invalid profile field generation');

export const ConsentFlowTermValidator = z.object({
    sharing: z.boolean().optional(),
    shared: z.string().array().optional(),
    shareAll: z.boolean().optional(),
    shareUntil: z.string().optional(),
    fieldGeneration: ProfileFieldGenerationValidator.optional(),
});
export type ConsentFlowTerm = z.infer<typeof ConsentFlowTermValidator>;

/** Opaque external consent reference; it never grants additional network permissions. */
export const ConsentFlowExternalGrantValidator = z.strictObject({
    issuer: z.string().min(1).max(2048).regex(/^\S+$/),
    ref: z.string().min(1).max(2048).regex(/^\S+$/),
    revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    hash: z.string().min(1).max(512).regex(/^\S+$/),
});
export type ConsentFlowExternalGrant = z.infer<typeof ConsentFlowExternalGrantValidator>;

export const ConsentFlowExternalGrantExpectationValidator = ConsentFlowExternalGrantValidator.pick({
    revision: true,
    hash: true,
});
export type ConsentFlowExternalGrantExpectation = z.infer<
    typeof ConsentFlowExternalGrantExpectationValidator
>;

/** Bind a staged referral test suggestion to the accepted request and reviewed terms. */
export const ReferralSelfTestIssuanceValidator = z.strictObject({
    requestId: z.string().min(1).max(200),
    termsUri: z.string().min(1).max(2048),
    contractVersion: z.number().int().positive(),
    audienceVersion: z.number().int().nonnegative(),
});
export type ReferralSelfTestIssuance = z.infer<typeof ReferralSelfTestIssuanceValidator>;

/**
 * The person's choice among a contract's `hcp.categories` (LC-2421). Missing means the
 * terms say nothing about HCP; an empty list means the person chose none.
 */
export const ConsentFlowTermsHcpValidator = z.object({
    categories: z.array(z.string().min(1).max(2048)).max(20),
});
export type ConsentFlowTermsHcp = z.infer<typeof ConsentFlowTermsHcpValidator>;

export const ConsentFlowTermsValidator = z.object({
    externalGrant: ConsentFlowExternalGrantValidator.optional(),
    outcomes: z.string().array().optional(),
    read: z
        .object({
            anonymize: z.boolean().optional(),
            credentials: z
                .object({
                    shareAll: z.boolean().optional(),
                    sharing: z.boolean().optional(),
                    categories: z.record(z.string(), ConsentFlowTermValidator).default({}),
                })
                .prefault({ categories: {} }),
            personal: z.record(z.string(), z.string()).default({}),
        })
        .prefault({ credentials: { categories: {} }, personal: {} }),
    write: z
        .object({
            credentials: z
                .object({
                    /** On means the app may at least suggest credentials in this category. */
                    categories: z.record(z.string(), z.boolean()).default({}),
                    /**
                     * Per category: false keeps the app to suggestions; missing means true.
                     * Direct write also needs the contract category's canWrite (LC-2423).
                     */
                    canWrite: z.record(z.string(), z.boolean()).optional(),
                })
                .prefault({ categories: {} }),
            personal: z.record(z.string(), z.boolean()).default({}),
        })
        .prefault({ credentials: { categories: {} }, personal: {} }),
    deniedWriters: z.array(z.string()).optional(),
    /** The HCP categories the person allows under the contract's `hcp` section. */
    hcp: ConsentFlowTermsHcpValidator.optional(),
});
export type ConsentFlowTerms = z.infer<typeof ConsentFlowTermsValidator>;
export type ConsentFlowTermsInput = z.input<typeof ConsentFlowTermsValidator>;
export const PaginatedConsentFlowTermsValidator = PaginationResponseValidator.extend({
    records: z
        .object({
            expiresAt: z.string().optional(),
            oneTime: z.boolean().optional(),
            terms: ConsentFlowTermsValidator,
            referral: ConsentFlowReferralValidator.optional(),
            contract: ConsentFlowContractDetailsValidator,
            uri: z.string(),
            consenter: LCNProfileValidator,
            status: ConsentFlowTermsStatusValidator,
            consentedVersion: z.number().int().positive(),
            lastReviewedVersion: z.number().int().positive().optional(),
            reconsentDeadline: z.string().optional(),
            newOptionsUntil: z.string().optional(),
            cumulativeUpdate: ConsentFlowContractDetailsValidator.shape.latestUpdate,
        })
        .array(),
});
export type PaginatedConsentFlowTerms = z.infer<typeof PaginatedConsentFlowTermsValidator>;

export const ConsentFlowGuardianApprovalValidator = z.object({
    guardianProfileId: z.string(),
    guardianDid: z.string(),
    approvedAt: z.string().datetime(),
    contractUpdatedAt: z.string(),
});
export type ConsentFlowGuardianApproval = z.infer<typeof ConsentFlowGuardianApprovalValidator>;

export const ConsentFlowContractDataForDidValidator = z.object({
    credentials: z.object({ category: z.string(), uri: z.string() }).array(),
    personal: z.record(z.string(), z.string()).default({}),
    date: z.string(),
    createdAt: z.string().optional(),
    contractUpdatedAt: z.string(),
    contractExpiresAt: z.string().optional(),
    reasonForAccessing: z.string().optional(),
    guardian: z.object({
        required: z.boolean(),
        approved: z.boolean(),
        approval: ConsentFlowGuardianApprovalValidator.optional(),
    }),
    contractUri: z.string(),
    termsUri: z.string(),
    status: ConsentFlowTermsStatusValidator,
    expiresAt: z.string().optional(),
    terms: ConsentFlowTermsValidator,
});
export type ConsentFlowContractDataForDid = z.infer<typeof ConsentFlowContractDataForDidValidator>;

export const PaginatedConsentFlowDataForDidValidator = PaginationResponseValidator.extend({
    records: ConsentFlowContractDataForDidValidator.array(),
});
export type PaginatedConsentFlowDataForDid = z.infer<
    typeof PaginatedConsentFlowDataForDidValidator
>;

export const ConsentFlowContractQueryValidator = z.object({
    read: z
        .object({
            anonymize: z.boolean().optional(),
            credentials: z
                .object({
                    categories: z
                        .record(z.string(), z.object({ required: z.boolean().optional() }))
                        .optional(),
                })
                .optional(),
            personal: z
                .record(z.string(), z.object({ required: z.boolean().optional() }))
                .optional(),
        })
        .optional(),
    write: z
        .object({
            credentials: z
                .object({
                    categories: z
                        .record(z.string(), z.object({ required: z.boolean().optional() }))
                        .optional(),
                })
                .optional(),
            personal: z
                .record(z.string(), z.object({ required: z.boolean().optional() }))
                .optional(),
        })
        .optional(),
});
export type ConsentFlowContractQuery = z.infer<typeof ConsentFlowContractQueryValidator>;
export type ConsentFlowContractQueryInput = z.input<typeof ConsentFlowContractQueryValidator>;

export const ConsentFlowDataQueryValidator = z.object({
    anonymize: z.boolean().optional(),
    credentials: z.object({ categories: z.record(z.string(), z.boolean()).optional() }).optional(),
    personal: z.record(z.string(), z.boolean()).optional(),
});
export type ConsentFlowDataQuery = z.infer<typeof ConsentFlowDataQueryValidator>;
export type ConsentFlowDataQueryInput = z.input<typeof ConsentFlowDataQueryValidator>;

export const ConsentFlowDataForDidQueryValidator = z.object({
    credentials: z.object({ categories: z.record(z.string(), z.boolean()).optional() }).optional(),
    personal: z.record(z.string(), z.boolean()).optional(),
    id: StringQuery.optional(),
});
export type ConsentFlowDataForDidQuery = z.infer<typeof ConsentFlowDataForDidQueryValidator>;
export type ConsentFlowDataForDidQueryInput = z.input<typeof ConsentFlowDataForDidQueryValidator>;

export const ConsentFlowTermsQueryValidator = z.object({
    read: z
        .object({
            anonymize: z.boolean().optional(),
            credentials: z
                .object({
                    shareAll: z.boolean().optional(),
                    sharing: z.boolean().optional(),
                    categories: z
                        .record(z.string(), ConsentFlowTermValidator.optional())
                        .optional(),
                })
                .optional(),
            personal: z.record(z.string(), z.string()).optional(),
        })
        .optional(),
    write: z
        .object({
            credentials: z
                .object({ categories: z.record(z.string(), z.boolean()).optional() })
                .optional(),
            personal: z.record(z.string(), z.boolean()).optional(),
        })
        .optional(),
});
export type ConsentFlowTermsQuery = z.infer<typeof ConsentFlowTermsQueryValidator>;
export type ConsentFlowTermsQueryInput = z.input<typeof ConsentFlowTermsQueryValidator>;

export const ConsentFlowTransactionActionValidator = z.enum([
    'consent',
    'update',
    'sync',
    'withdraw',
    'write',
    'reconsent',
    'suggest',
    'dismiss',
    'referral',
]);
export type ConsentFlowTransactionAction = z.infer<typeof ConsentFlowTransactionActionValidator>;

export const ConsentFlowTransactionsQueryValidator = z.object({
    terms: ConsentFlowTermsQueryValidator.optional(),
    action: ConsentFlowTransactionActionValidator.or(
        ConsentFlowTransactionActionValidator.array()
    ).optional(),
    date: z
        .object({ $gt: z.string() })
        .or(z.object({ $lt: z.string() }))
        .or(z.object({ $eq: z.string() }))
        .optional(),
    expiresAt: z
        .object({ $gt: z.string() })
        .or(z.object({ $lt: z.string() }))
        .or(z.object({ $eq: z.string() }))
        .optional(),
    oneTime: z.boolean().optional(),
});
export type ConsentFlowTransactionsQuery = z.infer<typeof ConsentFlowTransactionsQueryValidator>;
export type ConsentFlowTransactionsQueryInput = z.input<
    typeof ConsentFlowTransactionsQueryValidator
>;

export const MAX_REFERRAL_OUTCOMES = 100;

export const ConsentFlowTransactionValidator = z.object({
    expiresAt: z.string().optional(),
    oneTime: z.boolean().optional(),
    terms: ConsentFlowTermsValidator.optional(),
    outcomeChange: z.object({ uri: z.string(), remove: z.boolean() }).optional(),
    guardianApproval: ConsentFlowGuardianApprovalValidator.optional(),
    referral: ConsentFlowReferralValidator.optional(),
    id: z.string(),
    action: ConsentFlowTransactionActionValidator,
    kind: ConsentFlowContractChangeKindValidator.optional(),
    date: z.string(),
    uris: z.string().array().optional(),
    consentedVersion: z.number().int().positive().optional(),
    reconsentDeadline: z.string().optional(),
    newOptionsUntil: z.string().optional(),
});
export type ConsentFlowTransaction = z.infer<typeof ConsentFlowTransactionValidator>;

export const HolderExportConsentRecordValidator = z.object({
    termsUri: z.string(),
    status: ConsentFlowTermsStatusValidator,
    contract: ConsentFlowContractDetailsValidator,
    terms: ConsentFlowTermsValidator,
    referral: ConsentFlowReferralValidator.optional(),
    consentedVersion: z.number().int().positive(),
    reconsentDeadline: z.string().optional(),
    newOptionsUntil: z.string().optional(),
    cumulativeUpdate: ConsentFlowContractDetailsValidator.shape.latestUpdate,
    transactions: ConsentFlowTransactionValidator.array(),
});

export const HolderExportMetadataValidator = z.object({
    consentRecords: HolderExportConsentRecordValidator.array(),
    truncated: z.boolean().optional(),
    warnings: z.string().array().optional(),
    limits: z
        .object({
            maxConsentRecords: z.number(),
            maxTransactionsPerConsentRecord: z.number(),
        })
        .optional(),
});
export type HolderExportMetadata = z.infer<typeof HolderExportMetadataValidator>;

export const PaginatedConsentFlowTransactionsValidator = PaginationResponseValidator.extend({
    records: ConsentFlowTransactionValidator.array(),
});
export type PaginatedConsentFlowTransactions = z.infer<
    typeof PaginatedConsentFlowTransactionsValidator
>;

// Skill Frameworks: Query + Paginated types
const BaseSkillFrameworkQueryValidator = z
    .object({
        id: StringQuery,
        name: StringQuery,
        description: StringQuery,
        sourceURI: StringQuery,
        status: StringQuery,
    })
    .partial();

export const SkillFrameworkQueryValidator = z.union([
    z.object({ $or: BaseSkillFrameworkQueryValidator.array() }),
    BaseSkillFrameworkQueryValidator,
]);
export type SkillFrameworkQuery = z.infer<typeof SkillFrameworkQueryValidator>;

// moved below SkillFrameworkValidator

export const ContractCredentialValidator = z.object({
    credentialUri: z.string(),
    termsUri: z.string(),
    contractUri: z.string(),
    boostUri: z.string(),
    category: z.string().optional(),
    date: z.string(),
    /** 'suggest' records wait for the holder to accept; missing means 'write'. */
    action: z.enum(['write', 'suggest']).optional(),
});
export type ContractCredential = z.infer<typeof ContractCredentialValidator>;

export const PaginatedContractCredentialsValidator = PaginationResponseValidator.extend({
    records: ContractCredentialValidator.array(),
});
export type PaginatedContractCredentials = z.infer<typeof PaginatedContractCredentialsValidator>;

export const LCNNotificationTypeEnumValidator = z.enum([
    'CONNECTION_REQUEST',
    'CONNECTION_REQUEST_EXPIRED_INVITE',
    'CONNECTION_ACCEPTED',
    'CREDENTIAL_RECEIVED',
    'CREDENTIAL_ACCEPTED',
    'BOOST_RECEIVED',
    'BOOST_ACCEPTED',
    'PRESENTATION_REQUEST',
    'PRESENTATION_RECEIVED',
    'CONSENT_FLOW_TRANSACTION',
    'ISSUANCE_CLAIMED',
    'ISSUANCE_DELIVERED',
    'ISSUANCE_ERROR',
    'PROFILE_PARENT_APPROVED',
    'APP_LISTING_SUBMITTED',
    'APP_LISTING_APPROVED',
    'APP_LISTING_REJECTED',
    'APP_LISTING_WITHDRAWN',
    'DEVICE_LINK_REQUEST',
    'GUARDIAN_APPROVAL_PENDING',
    'GUARDIAN_APPROVED',
    'GUARDIAN_REJECTED',
    'APP_NOTIFICATION',
    'ANNOUNCEMENT',
    'CREDENTIAL_REVOKED',
    'CREDENTIAL_SUSPENDED',
    'CREDENTIAL_UNSUSPENDED',
    'CREDENTIAL_REFRESHED',
    'CONSENT_FLOW_CONTRACT_UPDATED',
    'CREDENTIAL_SUGGESTED',
    'RECOGNITION_REVIEW_PENDING',
    'RECOGNITION_AUTOMATIC_APPROVALS',
    'RECOGNITION_CLAIM_READY',
]);

export type LCNNotificationTypeEnum = z.infer<typeof LCNNotificationTypeEnumValidator>;

export const LCNNotificationMessageValidator = z.object({
    title: z.string().optional(),
    body: z.string().optional(),
});

export type LCNNotificationMessage = z.infer<typeof LCNNotificationMessageValidator>;

export const LCNInboxContactMethodValidator = z.object({
    type: z.string(),
    value: z.string(),
});

export type LCNInboxContactMethod = z.infer<typeof LCNInboxContactMethodValidator>;

export const LCNInboxStatusEnumValidator = z.enum([
    'PENDING',
    'ISSUED',
    'EXPIRED',
    /* DEPRECATED — use ISSUED */ 'DELIVERED',
    /* DEPRECATED — use ISSUED */ 'CLAIMED',
]);
export type LCNInboxStatusEnum = z.infer<typeof LCNInboxStatusEnumValidator>;

export const LCNNotificationInboxValidator = z.object({
    issuanceId: z.string(),
    status: LCNInboxStatusEnumValidator,
    recipient: z.object({
        contactMethod: LCNInboxContactMethodValidator.optional(),
        learnCardId: z.string().optional(),
    }),
    timestamp: z.iso.datetime().optional(),
});

export type LCNNotificationInbox = z.infer<typeof LCNNotificationInboxValidator>;

export const CONTRACT_REFERRAL_UPDATED_NOTIFICATION = 'contract-referral-updated';

export const LCNNotificationMetadataValidator = z
    .object({
        connectionPrompt: LCNConnectionPromptMetadataValidator.optional(),
        campaignId: z
            .string()
            .regex(/^[a-z0-9-]{3,64}$/)
            .optional(),
        campaignCreatedAt: z.iso.datetime().optional(),
        campaignHasInApp: z.boolean().optional(),
        campaignTestId: z.uuid().optional(),
        recognitionBatchId: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
        recognitionDraftId: z.uuid().optional(),
    })
    .catchall(z.unknown());
export type LCNNotificationMetadata = z.infer<typeof LCNNotificationMetadataValidator>;

export const LCNNotificationDataValidator = z
    .object({
        vcUris: z.array(z.string()).optional(),
        vpUris: z.array(z.string()).optional(),
        transaction: ConsentFlowTransactionValidator.optional(),
        contractUri: z.string().optional(),
        contractName: z.string().optional(),
        fromVersion: z.number().int().positive().optional(),
        toVersion: z.number().int().positive().optional(),
        kind: ConsentFlowContractChangeKindValidator.optional(),
        reason: z.string().optional(),
        diff: ConsentFlowContractDiffValidator.optional(),
        reconsentDeadline: z.string().optional(),
        reviewUrl: z.string().optional(),
        preview: ConsentFlowContractUpdatePreviewValidator.optional(),
        inbox: LCNNotificationInboxValidator.optional(),
        metadata: LCNNotificationMetadataValidator.optional(),
    })
    .loose();
export type LCNNotificationData = z.infer<typeof LCNNotificationDataValidator>;

export const LCNNotificationValidator = z.object({
    type: LCNNotificationTypeEnumValidator,
    to: LCNProfileValidator.partial().and(z.object({ did: z.string() })),
    from: z.union([z.string(), LCNProfileValidator.partial().and(z.object({ did: z.string() }))]),
    message: LCNNotificationMessageValidator.optional(),
    data: LCNNotificationDataValidator.optional(),
    sent: z.iso.datetime().optional(),
    webhookUrl: z.string().optional(),
});

export type LCNNotification = z.infer<typeof LCNNotificationValidator>;

export const isReferralUpdateNotification = (notification: LCNNotification): boolean =>
    notification.type === 'CONSENT_FLOW_TRANSACTION' &&
    notification.data?.metadata?.type === CONTRACT_REFERRAL_UPDATED_NOTIFICATION;

export const AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX = 'auth-grant:';
export const ACT_AS_HEADER = 'X-LearnCard-Act-As';
export const RECOGNITION_DRAFT_GRANT_HEADER = 'x-learncard-recognition-draft-grant-id';
export const RECOGNITION_FRIDAY_RUN_HEADER = 'x-learncard-recognition-friday-run';
export const RecognitionFridayRunSecretValidator = z.string().regex(/^[0-9a-f]{64}$/);
export const RECOGNITION_AUTHOR_GRANT_HEADER = 'x-learncard-recognition-author-grant-id';
export const RECOGNITION_SESSION_DESIGN_GRANT_HEADER =
    'x-learncard-recognition-session-design-grant-id';

export const ACHIEVEMENT_TEMPLATE_REFERENCE_PATTERN = /^(https?:\/\/|urn:)/i;
export const ACHIEVEMENT_TEMPLATE_CTID_PATTERN =
    /^ce-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RecognitionTemplateText = z.string().trim().min(1);
const RecognitionTemplateCriteria = z.strictObject({
    narrative: RecognitionTemplateText,
    id: z.url().optional(),
});
const RecognitionTemplateAlignment = z.strictObject({
    targetName: RecognitionTemplateText,
    targetUrl: z.url(),
    targetFramework: RecognitionTemplateText.optional(),
    targetCode: RecognitionTemplateText.optional(),
});

export const RecognitionTemplatePreviewInputValidator = z.strictObject({
    name: z.string().trim(),
    description: RecognitionTemplateText,
    criteria: RecognitionTemplateCriteria,
    image: z.url({ protocol: /^https?$/ }).optional(),
    alignment: z.array(RecognitionTemplateAlignment).optional(),
    ctid: RecognitionTemplateText.optional(),
});
export type RecognitionTemplatePreviewInput = z.infer<
    typeof RecognitionTemplatePreviewInputValidator
>;

const RecognitionTemplateReference = z
    .url()
    .pipe(z.string().regex(ACHIEVEMENT_TEMPLATE_REFERENCE_PATTERN));
export const RecognitionTemplatePreviewValidator = RecognitionTemplatePreviewInputValidator.extend({
    name: RecognitionTemplateText,
    criteria: RecognitionTemplateCriteria.extend({ id: RecognitionTemplateReference.optional() }),
    alignment: z
        .array(RecognitionTemplateAlignment.extend({ targetUrl: RecognitionTemplateReference }))
        .optional(),
    ctid: RecognitionTemplateText.pipe(
        z.string().regex(ACHIEVEMENT_TEMPLATE_CTID_PATTERN)
    ).optional(),
});

export const RecognitionTemplatePreviewResultValidator = z.discriminatedUnion('valid', [
    z.object({
        valid: z.literal(true),
        preview: RecognitionTemplatePreviewValidator,
    }),
    z.object({
        valid: z.literal(false),
        errors: z
            .array(
                z.object({
                    path: z.string(),
                    code: z.enum(['invalid_field', 'name_required', 'invalid_url', 'invalid_ctid']),
                    message: z.string(),
                })
            )
            .min(1),
    }),
]);
export type RecognitionTemplatePreviewResult = z.infer<
    typeof RecognitionTemplatePreviewResultValidator
>;

export const RecognitionAuthorTemplateInputValidator = z.strictObject({
    template: RecognitionTemplatePreviewInputValidator,
});
export type RecognitionAuthorTemplateInput = z.infer<
    typeof RecognitionAuthorTemplateInputValidator
>;

export const RecognitionAuthorTemplateIdValidator = z.strictObject({ boostId: z.uuid() });
export type RecognitionAuthorTemplateId = z.infer<typeof RecognitionAuthorTemplateIdValidator>;

export const RecognitionPublishTemplateInputValidator = RecognitionAuthorTemplateIdValidator.extend(
    {
        lock: z.boolean().optional(),
    }
);
export type RecognitionPublishTemplateInput = z.infer<
    typeof RecognitionPublishTemplateInputValidator
>;

export const RecognitionAuthorTemplateReceiptValidator = z.object({
    boostId: z.uuid(),
    boostUri: z.string(),
    name: z.string(),
    status: LCNBoostStatus,
});
export type RecognitionAuthorTemplateReceipt = z.infer<
    typeof RecognitionAuthorTemplateReceiptValidator
>;

export const RecognitionAutonomousBadgeInputValidator = z.strictObject({
    assessmentId: z.uuid().toLowerCase(),
    assessmentEvidence: RecognitionTemplateText.max(500),
    template: z.strictObject({
        name: RecognitionTemplateText.max(80),
        description: RecognitionTemplateText.max(400),
        criteria: z.strictObject({ narrative: RecognitionTemplateText.max(500) }),
    }),
});
export type RecognitionAutonomousBadgeInput = z.infer<
    typeof RecognitionAutonomousBadgeInputValidator
>;

export const RecognitionAutonomousBadgeReceiptValidator = z.strictObject({
    draftId: z.uuid(),
    badgeName: RecognitionTemplateText.max(80),
    expiresAt: z.iso.datetime(),
});
export type RecognitionAutonomousBadgeReceipt = z.infer<
    typeof RecognitionAutonomousBadgeReceiptValidator
>;

export const RecognitionDraftInputValidator = z.strictObject({
    boostId: z.uuid(),
    recipientProfileId: LCNProfileValidator.shape.profileId,
    idempotencyKey: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    evidenceRefs: z.array(z.string().min(1).max(2048)).max(20),
});
export type RecognitionDraftInput = z.infer<typeof RecognitionDraftInputValidator>;

export const RecognitionPersonalProfileIdValidator = z
    .string()
    .regex(/^(?!sample-)[a-z0-9_-]{3,40}$/u);

export const RecognitionPersonalWalletDidValidator = z
    .string()
    .regex(/^did:key:z[1-9A-HJ-NP-Za-km-z]+$/u);

const RecognitionPersonalBadgeProposalBaseValidator = z.strictObject({
    proposalId: z.uuid(),
    senderProfileId: RecognitionPersonalProfileIdValidator,
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().min(1).max(400),
    expiresAt: z.int().positive(),
});

export const RecognitionPersonalArtworkOriginValidator = z
    .url({ protocol: /^https$/u })
    .refine(value => {
        const url = URL.parse(value);
        return Boolean(url && (value === url.origin || value === url.origin + '/'));
    }, 'Use a public HTTPS origin without a path, query, or credentials.')
    .transform(value => new URL(value).origin);

export const RecognitionPersonalTemplateValidator = z.strictObject({
    name: RecognitionPersonalBadgeProposalBaseValidator.shape.name,
    description: RecognitionPersonalBadgeProposalBaseValidator.shape.description,
    criteria: RecognitionTemplateText.max(500),
    image: z
        .url({ protocol: /^https$/u })
        .max(2048)
        .refine(value => {
            if (!URL.canParse(value)) return false;
            const { username, password } = new URL(value);
            return !username && !password;
        }, 'Use an HTTPS artwork URL without credentials.')
        .optional(),
});

export const RecognitionPersonalTemplateReceiptValidator = z.strictObject({
    templateId: z.uuid(),
    template: RecognitionPersonalTemplateValidator,
});

export const RecognitionPersonalEmailRecipientValidator = z
    .string()
    .trim()
    .max(254)
    .pipe(z.email());

export const RecognitionPersonalBadgeProposalValidator =
    RecognitionPersonalBadgeProposalBaseValidator.extend({
        senderFingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
        recipientProfileId: RecognitionPersonalProfileIdValidator,
    });
export type RecognitionPersonalBadgeProposal = z.infer<
    typeof RecognitionPersonalBadgeProposalValidator
>;

export const RecognitionPersonalEmailBadgeProposalValidator =
    RecognitionPersonalBadgeProposalBaseValidator.extend({
        recipientEmail: RecognitionPersonalEmailRecipientValidator,
    });
export type RecognitionPersonalEmailBadgeProposal = z.infer<
    typeof RecognitionPersonalEmailBadgeProposalValidator
>;

export const RecognitionPersonalEmailBadgeEnvelopeValidator =
    RecognitionPersonalEmailBadgeProposalValidator.extend({
        senderDid: RecognitionPersonalWalletDidValidator,
    });

export const RecognitionDraftReceiptValidator = z.object({
    draftId: z.uuid(),
    expiresAt: z.iso.datetime(),
});
export type RecognitionDraftReceipt = z.infer<typeof RecognitionDraftReceiptValidator>;

export const RECOGNITION_BATCH_LIMIT = 20;

export const RecognitionBatchInputValidator = z.strictObject({
    draftIds: z.array(z.uuid()).min(1).max(RECOGNITION_BATCH_LIMIT),
});
export type RecognitionBatchInput = z.infer<typeof RecognitionBatchInputValidator>;

export const RecognitionBatchIdValidator = z.strictObject({
    batchId: z.string().regex(/^[0-9a-f]{64}$/),
});
export type RecognitionBatchId = z.infer<typeof RecognitionBatchIdValidator>;

const recognitionApprovalHash = z.string().regex(/^[0-9a-f]{64}$/);

export const RECOGNITION_AUTOMATIC_WEEKLY_LIMIT = 50;

export const RecognitionScheduleApprovalPolicyValidator = z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('manual') }),
    z.strictObject({
        mode: z.literal('automatic'),
        templateUris: z
            .array(z.string().min(1).max(512))
            .min(1)
            .max(RECOGNITION_AUTOMATIC_WEEKLY_LIMIT)
            .refine(uris => new Set(uris).size === uris.length),
        recipientProfileIds: z
            .array(LCNProfileValidator.shape.profileId)
            .min(1)
            .max(RECOGNITION_AUTOMATIC_WEEKLY_LIMIT)
            .refine(ids => new Set(ids).size === ids.length),
        weeklyLimit: z.number().int().min(1).max(RECOGNITION_AUTOMATIC_WEEKLY_LIMIT),
    }),
]);
export type RecognitionScheduleApprovalPolicy = z.infer<
    typeof RecognitionScheduleApprovalPolicyValidator
>;

const recognitionApprovalSource = z.literal('session').optional();

export const RecognitionScheduleApprovalSettingsInputValidator =
    RecognitionBatchIdValidator.partial().extend({
        source: recognitionApprovalSource,
        templateCursor: z.uuid().optional(),
    });
export type RecognitionScheduleApprovalSettingsInput = z.infer<
    typeof RecognitionScheduleApprovalSettingsInputValidator
>;

export const RecognitionSetScheduleApprovalPolicyInputValidator =
    RecognitionBatchIdValidator.partial().extend({
        source: recognitionApprovalSource,
        policy: RecognitionScheduleApprovalPolicyValidator,
        expectedRevision: z.uuid().nullable(),
        templateReviews: z
            .array(
                z.strictObject({
                    uri: z.string().min(1).max(512),
                    reviewDigest: recognitionApprovalHash,
                })
            )
            .max(RECOGNITION_AUTOMATIC_WEEKLY_LIMIT)
            .refine(reviews => new Set(reviews.map(review => review.uri)).size === reviews.length)
            .optional(),
        recipientReviews: z
            .array(
                z.strictObject({
                    profileId: LCNProfileValidator.shape.profileId,
                    reviewDigest: recognitionApprovalHash,
                })
            )
            .max(RECOGNITION_AUTOMATIC_WEEKLY_LIMIT)
            .refine(
                reviews => new Set(reviews.map(review => review.profileId)).size === reviews.length
            )
            .optional(),
    });
export type RecognitionSetScheduleApprovalPolicyInput = z.infer<
    typeof RecognitionSetScheduleApprovalPolicyInputValidator
>;

export const RecognitionScheduleApprovalSettingsValidator = z.strictObject({
    source: recognitionApprovalSource,
    canManage: z.boolean(),
    policy: RecognitionScheduleApprovalPolicyValidator.nullable(),
    revision: z.uuid().nullable(),
    eligibleTemplates: z
        .strictObject({
            uri: z.string().min(1).max(512),
            name: z.string().optional(),
            description: z.string().optional(),
            criteria: z.string().optional(),
            reviewDigest: recognitionApprovalHash,
            needsReview: z.boolean(),
        })
        .array(),
    nextTemplateCursor: z.uuid().nullable(),
    eligibleRecipients: z
        .strictObject({
            profileId: LCNProfileValidator.shape.profileId,
            displayName: z.string(),
            reviewDigest: recognitionApprovalHash.nullable(),
            needsReview: z.boolean(),
        })
        .array(),
});
export type RecognitionScheduleApprovalSettings = z.infer<
    typeof RecognitionScheduleApprovalSettingsValidator
>;

export const RecognitionScheduleApprovalPolicyResultValidator = z.strictObject({
    policy: RecognitionScheduleApprovalPolicyValidator,
    revision: z.uuid(),
});
export type RecognitionScheduleApprovalPolicyResult = z.infer<
    typeof RecognitionScheduleApprovalPolicyResultValidator
>;

export const RecognitionBatchSelectionValidator = z
    .array(z.strictObject({ draftId: z.uuid(), reviewDigest: recognitionApprovalHash }))
    .min(1)
    .max(RECOGNITION_BATCH_LIMIT)
    .refine(selected => new Set(selected.map(item => item.draftId)).size === selected.length);

export const RecognitionAuthorizeCardApprovalInputValidator = RecognitionBatchIdValidator.extend({
    challenge: recognitionApprovalHash,
    selected: RecognitionBatchSelectionValidator,
});

export const RecognitionCardApprovalInputValidator = RecognitionBatchIdValidator.extend({
    verifier: recognitionApprovalHash,
    selectedDraftIds: RecognitionBatchInputValidator.shape.draftIds.refine(
        ids => new Set(ids).size === ids.length
    ),
});
export type RecognitionCardApprovalInput = z.infer<typeof RecognitionCardApprovalInputValidator>;

export const RecognitionBatchStatusValidator = RecognitionBatchIdValidator.extend({
    expiresAt: z.iso.datetime(),
    draftCount: z.number().int().positive().max(RECOGNITION_BATCH_LIMIT),
    nominations: z.array(
        z.object({
            draftId: z.uuid(),
            recipientProfileId: LCNProfileValidator.shape.profileId,
            badgeName: z.string().optional(),
            status: z.enum(['pending', 'approved']),
            approvalSource: recognitionApprovalSource,
        })
    ),
});
export type RecognitionBatchStatus = z.infer<typeof RecognitionBatchStatusValidator>;

export const RecognitionBatchCardValidator = RecognitionBatchStatusValidator.extend({
    reviewUrl: z.url({ protocol: /^https?$/ }),
    claimUrl: z.url({ protocol: /^https?$/ }).optional(),
});

export const RecognitionTemplateValidator = z.object({
    boostId: z.uuid(),
    name: z.string().optional(),
    status: LCNBoostStatus.exclude(['DRAFT']),
});
export type RecognitionTemplate = z.infer<typeof RecognitionTemplateValidator>;

export const RecognitionTemplateListInputValidator = z
    .strictObject({
        cursor: z.number().int().nonnegative().optional(),
        limit: z.number().int().min(1).max(50).default(20),
    })
    .default({ limit: 20 });
export type RecognitionTemplateListInput = z.input<typeof RecognitionTemplateListInputValidator>;

export const RecognitionTemplateListValidator = z.object({
    records: RecognitionTemplateValidator.array(),
    nextCursor: z.number().int().positive().optional(),
});
export type RecognitionTemplateList = z.infer<typeof RecognitionTemplateListValidator>;

export const AuthGrantValidator = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    challenge: z
        .string()
        .startsWith(AUTH_GRANT_AUDIENCE_DOMAIN_PREFIX)
        .min(10, { message: 'Challenge is too short' })
        .max(100, { message: 'Challenge is too long' }),
    status: z.enum(['revoked', 'active'], {
        error: issue => {
            if (issue.code === 'invalid_value') return 'Status must be either active or revoked';
            return 'Status is required';
        },
    }),
    scope: z.string(),
    actAs: z.string().optional(),
    createdAt: z.iso.datetime({ error: 'createdAt must be a valid ISO 8601 datetime string' }),
    expiresAt: z.iso
        .datetime({ error: 'expiresAt must be a valid ISO 8601 datetime string' })
        .nullish()
        .optional(),
});
export type AuthGrantType = z.infer<typeof AuthGrantValidator>;

export const FlatAuthGrantValidator = z.object({ id: z.string() }).catchall(z.any());
export type FlatAuthGrantType = z.infer<typeof FlatAuthGrantValidator>;

export const AuthGrantStatusValidator = z.enum(['active', 'revoked']);

export type AuthGrantStatus = z.infer<typeof AuthGrantStatusValidator>;

export const AuthGrantQueryValidator = z
    .object({
        id: StringQuery,
        name: StringQuery,
        description: StringQuery,
        status: AuthGrantStatusValidator,
    })
    .partial();

export type AuthGrantQuery = z.infer<typeof AuthGrantQueryValidator>;

// Contact Methods
const contactMethodBase = z.object({
    id: z.string(),
    isVerified: z.boolean(),
    verifiedAt: z.string().optional(),
    isPrimary: z.boolean(),
    createdAt: z.string(),
});

export const ContactMethodValidator = z.discriminatedUnion('type', [
    z
        .object({
            type: z.literal('email'),
            value: z.string().email(),
        })
        .merge(contactMethodBase),
    z
        .object({
            type: z.literal('phone'),
            value: z.string(), // Can be improved with a regex later
        })
        .merge(contactMethodBase),
]);

export type ContactMethodType = z.infer<typeof ContactMethodValidator>;

const createContactMethodBase = z.object({
    isVerified: z.boolean().optional(),
    isPrimary: z.boolean().optional(),
});

export const ContactMethodCreateValidator = z.discriminatedUnion('type', [
    z
        .object({
            type: z.literal('email'),
            value: z.string().email(),
        })
        .merge(createContactMethodBase),
    z
        .object({
            type: z.literal('phone'),
            value: z.string(),
        })
        .merge(createContactMethodBase),
]);

export type ContactMethodCreateType = z.infer<typeof ContactMethodCreateValidator>;

export const ContactMethodQueryValidator = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('email'),
        value: z.string().email(),
    }),
    z.object({
        type: z.literal('phone'),
        value: z.string(),
    }),
]);

export type ContactMethodQueryType = z.infer<typeof ContactMethodQueryValidator>;

export const ContactMethodVerificationRequestValidator = z.object({
    value: z.string(),
    type: z.enum(['email', 'phone']),
});

export type ContactMethodVerificationRequestType = z.infer<
    typeof ContactMethodVerificationRequestValidator
>;

export const ContactMethodVerificationValidator = z.object({
    token: z.string(),
});

export type ContactMethodVerificationType = z.infer<typeof ContactMethodVerificationValidator>;

export const SetPrimaryContactMethodValidator = z.object({
    contactMethodId: z.string(),
});

export type SetPrimaryContactMethodType = z.infer<typeof SetPrimaryContactMethodValidator>;

// Create Inbox Claim Session for a Contact Method
export const CreateContactMethodSessionValidator = z.object({
    contactMethod: ContactMethodVerificationRequestValidator,
    otpChallenge: z.string(),
});

export type CreateContactMethodSessionType = z.infer<typeof CreateContactMethodSessionValidator>;

export const CreateContactMethodSessionResponseValidator = z.object({
    sessionJwt: z.string(),
});

export type CreateContactMethodSessionResponseType = z.infer<
    typeof CreateContactMethodSessionResponseValidator
>;

// Inbox Credentials
export const InboxCredentialValidator = z.object({
    refresh: InboxCredentialRefreshReceiptValidator.optional(),
    refreshId: z.string().optional(),
    id: z.string(),
    credential: z.string().optional(),
    isSigned: z.boolean(),
    currentStatus: LCNInboxStatusEnumValidator,
    isAccepted: z.boolean().optional(),
    expiresAt: z.string(),
    createdAt: z.string(),
    finalizedAt: z.string().optional(),
    expiredAt: z.string().optional(),
    credentialName: z.string().optional(),
    achievementType: z.string().optional(),
    issuerDid: z.string(),
    webhookUrl: z.string().optional(),
    boostUri: z.string().optional(),
    activityId: z.string().optional(),
    integrationId: z.string().optional(),
    signingAuthority: z
        .object({
            endpoint: z.string().optional(),
            name: z.string().optional(),
        })
        .optional(),
    // Guardian gate fields (all optional — absent on pre-existing credentials)
    guardianEmail: z.string().email().optional(),
    guardianStatus: GuardianStatusValidator.optional(),
    guardianApprovedAt: z.string().optional(),
    guardianApprovedByDid: z.string().optional(),
});

export type InboxCredentialType = z.infer<typeof InboxCredentialValidator>;

export const PaginatedInboxCredentialsValidator = z.object({
    hasMore: z.boolean(),
    records: z.array(InboxCredentialValidator),
    cursor: z.string().optional(),
});

export type PaginatedInboxCredentialsType = z.infer<typeof PaginatedInboxCredentialsValidator>;

export const InboxCredentialQueryValidator = z
    .object({
        currentStatus: LCNInboxStatusEnumValidator,
        id: z.string(),
        isSigned: z.boolean(),
        isAccepted: z.boolean().optional(),
        issuerDid: z.string(),
        boostUri: z.string(),
    })
    .partial();

export type InboxCredentialQuery = z.infer<typeof InboxCredentialQueryValidator>;

export const IssueInboxSigningAuthorityValidator = z.object({
    endpoint: z.string().url(),
    name: z.string(),
});

export type IssueInboxSigningAuthority = z.infer<typeof IssueInboxSigningAuthorityValidator>;

export const IssueInboxCredentialValidator = z
    .object({
        // === CORE DATA (Required) ===
        // WHAT is being sent and WHO is it for?
        recipient: ContactMethodQueryValidator.describe('The recipient of the credential'),

        // Either credential OR templateUri must be provided
        credential: VCValidator.or(VPValidator)
            .or(UnsignedVCValidator)
            .optional()
            .describe(
                'The credential to issue. If not signed, the users default signing authority will be used, or the specified signing authority in the configuration.'
            ),
        templateUri: z
            .string()
            .optional()
            .describe(
                'URI of a boost template to use for issuance. The boost credential will be resolved and used. Mutually exclusive with credential field.'
            ),

        refresh: z
            .boolean()
            .optional()
            .describe(
                'Allocate managed refresh before signing. Requires unsigned content and a registered signing authority; binds the holder on claim.'
            ),
        idempotencyKey: z
            .string()
            .min(1)
            .max(200)
            .optional()
            .describe(
                'Issuer-scoped replay key. Ordinary issuance uses the durable inbox queue: confirmed results replay for 24 hours; uncertain outcomes remain blocked for reconciliation. Managed refresh retains its existing lifecycle.'
            ),
        // === OPTIONAL FEATURES ===
        // Add major, distinct features at the top level.
        //consentRequest: ConsentRequestValidator.optional(),

        // === PROCESS CONFIGURATION (Optional) ===
        // HOW should this issuance be handled?
        configuration: z
            .object({
                guardianEmail: z
                    .string()
                    .email()
                    .optional()
                    .describe(
                        'Require approval from this guardian before the recipient can claim. Must differ from the recipient email.'
                    ),
                signingAuthority: IssueInboxSigningAuthorityValidator.optional().describe(
                    'The signing authority to use for the credential. If not provided, the users default signing authority will be used if the credential is not signed.'
                ),
                webhookUrl: z
                    .string()
                    .url()
                    .optional()
                    .describe('The webhook URL to receive credential issuance events.'),
                expiresInDays: z
                    .number()
                    .int()
                    .min(1)
                    .max(720)
                    .optional()
                    .describe(
                        'How many days the encrypted inbox payload remains claimable. This does not change the credential validity period.'
                    ),
                templateData: z
                    .record(z.string(), z.unknown())
                    .optional()
                    .describe(
                        'Template data to render into the boost credential template using Mustache syntax. Only used when boostUri is provided.'
                    ),
                // --- For User-Facing Delivery (Email/SMS) ---
                delivery: z
                    .object({
                        suppress: z
                            .boolean()
                            .optional()
                            .default(false)
                            .describe(
                                'Whether to suppress delivery of the credential to the recipient. If true, the email/sms will not be sent to the recipient. Useful if you would like to manually send claim link to your users.'
                            ),
                        template: z
                            .object({
                                id: z
                                    .enum(['universal-inbox-claim'])
                                    .optional()
                                    .describe(
                                        'The template ID to use for the credential delivery. If not provided, the default template will be used.'
                                    ),
                                model: z
                                    .object({
                                        issuer: z
                                            .object({
                                                name: z
                                                    .string()
                                                    .optional()
                                                    .describe(
                                                        'The name of the organization (e.g., "State University").'
                                                    ),
                                                logoUrl: z
                                                    .string()
                                                    .url()
                                                    .optional()
                                                    .describe(
                                                        "The URL of the organization's logo."
                                                    ),
                                            })
                                            .optional(),
                                        credential: z
                                            .object({
                                                name: z
                                                    .string()
                                                    .optional()
                                                    .describe(
                                                        'The name of the credential (e.g., "Bachelor of Science").'
                                                    ),
                                                type: z
                                                    .string()
                                                    .optional()
                                                    .describe(
                                                        'The type of the credential (e.g., "degree", "certificate").'
                                                    ),
                                            })
                                            .optional(),
                                        recipient: z
                                            .object({
                                                name: z
                                                    .string()
                                                    .optional()
                                                    .describe(
                                                        'The name of the recipient (e.g., "John Doe").'
                                                    ),
                                            })
                                            .optional(),
                                    })
                                    .describe(
                                        'The template model to use for the credential delivery. Injects via template variables into email/sms templates. If not provided, the default template will be used.'
                                    ),
                            })
                            .optional()
                            .describe(
                                'The template to use for the credential delivery. If not provided, the default template will be used.'
                            ),
                    })
                    .optional()
                    .describe(
                        'Configuration for the credential delivery i.e. email or SMS. When credentials are sent to a user who has a verified email or phone associated with their account, delivery is skipped, and the credential will be sent using in-app notifications. If not provided, the default configuration will be used.'
                    ),
            })
            .optional()
            .describe(
                'Configuration for the credential issuance. If not provided, the default configuration will be used.'
            ),
    })
    .refine(data => data.credential || data.templateUri, {
        message: 'Either credential or templateUri must be provided.',
        path: ['credential'],
    })
    .refine(
        data =>
            !data.configuration?.guardianEmail ||
            data.recipient.type !== 'email' ||
            data.configuration.guardianEmail.toLowerCase() !== data.recipient.value.toLowerCase(),
        {
            message: 'guardianEmail must differ from recipient (self-approval not allowed)',
            path: ['configuration', 'guardianEmail'],
        }
    );

export type IssueInboxCredentialType = z.infer<typeof IssueInboxCredentialValidator>;

export const IssueInboxCredentialResponseValidator = z.object({
    refresh: InboxCredentialRefreshReceiptValidator.optional(),
    issuanceId: z.string(),
    status: LCNInboxStatusEnumValidator,
    recipient: ContactMethodQueryValidator,
    claimUrl: z.string().url().optional(),
    recipientDid: z.string().optional(),
});

// Do not apply delivery defaults before merging: omitted per-item fields inherit batch defaults.
const InboxBatchConfigurationValidator = IssueInboxCredentialValidator.shape.configuration
    .unwrap()
    .extend({
        refresh: IssueInboxCredentialValidator.shape.refresh.describe(
            'Enable managed refresh by default. An item configuration.refresh overrides this value, including false.'
        ),
        delivery: IssueInboxCredentialValidator.shape.configuration
            .unwrap()
            .shape.delivery.unwrap()
            .extend({ suppress: z.boolean().optional() })
            .optional(),
    });

const InboxBatchItemConfigurationValidator = InboxBatchConfigurationValidator.extend({
    guardianEmail: InboxBatchConfigurationValidator.shape.guardianEmail
        .nullable()
        .describe(
            'Require guardian approval, or set null to clear a batch-level guardianEmail for this item.'
        ),
});

export const IssueInboxCredentialBatchItemValidator = z
    .object({
        ...IssueInboxCredentialValidator.shape,
        configuration: InboxBatchItemConfigurationValidator.optional(),
        idempotencyKey: z.string().max(256).optional(),
    })
    .refine(data => data.credential || data.templateUri, {
        message: 'Either credential or templateUri must be provided.',
        path: ['credential'],
    })
    .describe(
        'One issuance: provide credential or templateUri. Invalid input is rejected at submission with its item index.'
    );

export const IssueInboxCredentialBatchValidator = z
    .object({
        requestId: z.string().min(1).max(256).optional(),
        items: z.array(IssueInboxCredentialBatchItemValidator).min(1).max(100),
        configuration: InboxBatchConfigurationValidator.optional(),
    })
    .superRefine((batch, ctx) => {
        batch.items.forEach((item, index) => {
            const itemGuardian = item.configuration?.guardianEmail;
            const guardian =
                itemGuardian === null
                    ? undefined
                    : (itemGuardian ?? batch.configuration?.guardianEmail);
            if (
                guardian &&
                item.recipient.type === 'email' &&
                guardian.toLowerCase() === item.recipient.value.toLowerCase()
            ) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['items', index, 'configuration', 'guardianEmail'],
                    message: 'guardianEmail must differ from recipient (self-approval not allowed)',
                });
            }
        });
    });
export type IssueInboxCredentialBatch = z.infer<typeof IssueInboxCredentialBatchValidator>;

export const InboxBatchErrorReasonValidator = z.enum([
    'DUPLICATE_KEY',
    'IDEMPOTENCY_MISMATCH',
    'IN_PROGRESS',
    'UNCONFIRMED',
]);
export type InboxBatchErrorReason = z.infer<typeof InboxBatchErrorReasonValidator>;

export const IssueInboxCredentialBatchItemResultValidator = z.discriminatedUnion('success', [
    IssueInboxCredentialResponseValidator.extend({
        success: z.literal(true),
        index: z.number().int().nonnegative(),
        deduplicated: z.boolean().optional(),
        guardianStatus: GuardianStatusValidator.optional(),
        idempotencyKey: z.string().optional(),
    }),
    z.object({
        success: z.literal(false),
        index: z.number().int().nonnegative(),
        idempotencyKey: z.string().optional(),
        recipient: ContactMethodQueryValidator.optional(),
        error: z.object({
            code: z.string(),
            message: z.string(),
            reason: InboxBatchErrorReasonValidator.optional(),
        }),
        issuanceId: z
            .string()
            .optional()
            .describe(
                'Present when issuance completed but replay storage could not be confirmed. Reconcile this issuance; do not issue again with a new key.'
            ),
        claimUrl: z
            .string()
            .url()
            .optional()
            .describe(
                'Claim URL of the completed issuance, if available, when replay storage could not be confirmed.'
            ),
    }),
]);
export type IssueInboxCredentialBatchItemResult = z.infer<
    typeof IssueInboxCredentialBatchItemResultValidator
>;

export const IssueInboxCredentialBatchResponseValidator = z.object({
    results: z.array(IssueInboxCredentialBatchItemResultValidator),
    summary: z.object({
        total: z.number(),
        succeeded: z.number(),
        failed: z.number(),
        deduplicated: z.number(),
    }),
});
export type IssueInboxCredentialBatchResponse = z.infer<
    typeof IssueInboxCredentialBatchResponseValidator
>;

/** Submission acknowledges durable storage, not completed credential delivery. */
export const InboxBatchReceiptValidator = z.object({
    batchId: z.string(),
    status: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'NEEDS_RECONCILIATION']),
    createdAt: z.string(),
});
export type InboxBatchReceipt = z.infer<typeof InboxBatchReceiptValidator>;

export const InboxBatchStatusValidator = z.object({
    batchId: z.string(),
    createdAt: z.string(),
    done: z
        .boolean()
        .describe(
            'True when no queued or processing items remain, including unconfirmed outcomes.'
        ),
    status: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'NEEDS_RECONCILIATION']),
    items: z.array(
        z.object({
            index: z.number().int().nonnegative(),
            state: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'NEEDS_RECONCILIATION']),
            result: IssueInboxCredentialBatchItemResultValidator.optional(),
        })
    ),
    summary: IssueInboxCredentialBatchResponseValidator.shape.summary.extend({
        completed: z.number(),
        pending: z.number(),
        unconfirmed: z.number(),
    }),
});
export type InboxBatchStatus = z.infer<typeof InboxBatchStatusValidator>;

export type IssueInboxCredentialResponseType = z.infer<
    typeof IssueInboxCredentialResponseValidator
>;

/** A simple name reference that the server resolves to a boost template */
export const CredentialNameRefValidator = z.object({ name: z.string() }).passthrough();

export const ClaimInboxCredentialValidator = z.object({
    credential: VCValidator.or(VPValidator)
        .or(UnsignedVCValidator)
        .or(CredentialNameRefValidator)
        .describe('The credential to issue, or a { name } reference to resolve a boost template.'),
    configuration: z
        .object({
            publishableKey: z.string(),
            expiresInDays: z
                .number()
                .int()
                .min(1)
                .max(720)
                .optional()
                .describe(
                    'Inbox claim window in days. Defaults to 720; use a shorter window for sensitive records.'
                ),
            signingAuthorityName: z.string().optional(),
            listingId: z.string().optional(),
            listingSlug: z.string().optional(),
        })
        .optional(),
});

export type ClaimInboxCredentialType = z.infer<typeof ClaimInboxCredentialValidator>;

// Integrations
export const LCNDomainOrOriginValidator = z.union([
    z
        .string()
        .regex(
            /^(?:(?:[a-zA-Z0-9-]{1,63}\.)+[a-zA-Z]{2,63}|localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/,
            {
                message:
                    'Must be a valid domain (incl. subdomains), localhost, or IPv4, optionally with port',
            }
        ),
    z
        .string()
        .regex(
            /^https?:\/\/(?:(?:[a-zA-Z0-9-]{1,63}\.)+[a-zA-Z]{2,63}|localhost|\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/,
            { message: 'Must be a valid http(s) origin' }
        ),
]);

export const LCNIntegrationStatusEnum = z.enum(['setup', 'active', 'paused']);
export type LCNIntegrationStatus = z.infer<typeof LCNIntegrationStatusEnum>;

export const LCNIntegrationValidator = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    publishableKey: z.string(),
    whitelistedDomains: z.array(LCNDomainOrOriginValidator).default([]),

    // Contract event webhook and change feed (LC-2370). Encrypted secrets are never exposed.
    webhookUrl: z.string().optional(),
    hasWebhookSecret: z.boolean().optional(),
    contractEventsEnabledAt: z.string().optional(),

    // Setup/onboarding status
    status: LCNIntegrationStatusEnum.default('setup'),
    guideType: z.string().optional(),
    guideState: z.record(z.string(), z.any()).optional(),

    // Timestamps
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export type LCNIntegration = z.infer<typeof LCNIntegrationValidator>;

export const LCNIntegrationCreateValidator = z.object({
    name: z.string(),
    description: z.string().optional(),
    whitelistedDomains: z.array(LCNDomainOrOriginValidator).default([]),
    guideType: z.string().optional(),
});

export type LCNIntegrationCreateType = z.infer<typeof LCNIntegrationCreateValidator>;

/**
 * URL of an Integration's contract-event webhook: an absolute URL whose scheme is exactly
 * `http` or `https`, at most 2048 characters, without a username or password (the delivery
 * transport refuses those, so they would be stored and then never delivered).
 */
export const IntegrationWebhookUrlValidator = z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .refine(
        value => {
            try {
                const url = new URL(value);

                return url.username === '' && url.password === '';
            } catch {
                return false;
            }
        },
        { message: 'Webhook URL must not contain a username or password' }
    );

export const LCNIntegrationUpdateValidator = z.object({
    name: z.string().optional(),
    description: z.string().optional(),
    whitelistedDomains: z.array(LCNDomainOrOriginValidator).optional(),
    rotatePublishableKey: z.boolean().optional(),

    // Contract event change feed (LC-2370). The webhook URL is set with setIntegrationWebhook.
    contractEventsEnabled: z
        .boolean()
        .optional()
        .describe('true enables the contract event feed without a webhook; false disables it.'),

    // Setup/onboarding updates
    status: LCNIntegrationStatusEnum.optional(),
    guideType: z.string().optional(),
    guideState: z.record(z.string(), z.any()).optional(),
});

export type LCNIntegrationUpdateType = z.infer<typeof LCNIntegrationUpdateValidator>;

export const LCNIntegrationQueryValidator = z
    .object({
        id: StringQuery,
        name: StringQuery,
        description: StringQuery,
        status: StringQuery,
        guideType: StringQuery,
    })
    .partial();

export type LCNIntegrationQueryType = z.infer<typeof LCNIntegrationQueryValidator>;

export const PaginatedLCNIntegrationsValidator = PaginationResponseValidator.extend({
    records: LCNIntegrationValidator.array(),
});

export type PaginatedLCNIntegrationsType = z.infer<typeof PaginatedLCNIntegrationsValidator>;

// Integration change feed and signed webhooks (LC-2370)
export const IntegrationEventTypeValidator = z.enum([
    'request_sent',
    'request_accepted',
    'request_denied',
    'request_cancelled',
    'request_expired',
    'referral_attached',
    'consent_created',
    'consent_updated',
    'consent_withdrawn',
    'credentials_synced',
    'contract_retired',
    'consent_paused',
    'consent_suspended',
    'consent_expired',
    'integration.test',
]);
export type IntegrationEventType = z.infer<typeof IntegrationEventTypeValidator>;

export const IntegrationEventRoleValidator = z.enum(['owner', 'writer', 'recipient', 'requester']);
export type IntegrationEventRole = z.infer<typeof IntegrationEventRoleValidator>;

export const IntegrationEventSubjectValidator = z.object({
    profileId: z.string(),
    did: z.string(),
    didKey: z.string(),
});
export type IntegrationEventSubject = z.infer<typeof IntegrationEventSubjectValidator>;

/**
 * One record in an integration's change feed. The same object is the exact body of the signed
 * webhook. It carries identifiers only: no shared credentials and no personal fields.
 */
export const IntegrationEventValidator = z.object({
    eventId: z.string(),
    deliveryKey: z.string(),
    sequence: z.number().int().nonnegative(),
    type: IntegrationEventTypeValidator,
    contractUri: z.string(),
    termsUri: z.string().optional(),
    subject: IntegrationEventSubjectValidator.optional(),
    requestId: z.string().optional(),
    externalReferenceId: z.string().optional(),
    reason: z.string().optional(),
    /** Credential category the event is about. Set for `reason: "share_until_passed"`. */
    category: z.string().optional(),
    role: IntegrationEventRoleValidator,
    occurredAt: z.string(),
});
export type IntegrationEvent = z.infer<typeof IntegrationEventValidator>;

export const IntegrationEventsResponseValidator = z.object({
    records: IntegrationEventValidator.array(),
    cursor: z.string().optional(),
    latestCursor: z.string(),
    hasMore: z.boolean(),
});
export type IntegrationEventsResponse = z.infer<typeof IntegrationEventsResponseValidator>;

/** Webhook delivery state and correlation identifiers for one retained Integration event. */
export const IntegrationEventDeliveryValidator = IntegrationEventValidator.pick({
    deliveryKey: true,
    type: true,
    contractUri: true,
    termsUri: true,
    requestId: true,
}).extend({
    state: z.enum(['none', 'pending', 'delivered', 'rejected', 'failed']),
});
export type IntegrationEventDelivery = z.infer<typeof IntegrationEventDeliveryValidator>;

/** Compare the reviewed configuration atomically before changing the URL or signing secret. */
export const IntegrationWebhookExpectedConfigValidator = z.strictObject({
    webhookUrl: z.string().max(2048).nullable(),
    secretVersion: z.number().int().nonnegative(),
    contractEventsEnabledAt: z.string().nullable().optional(),
});
export type IntegrationWebhookExpectedConfig = z.infer<
    typeof IntegrationWebhookExpectedConfigValidator
>;

/**
 * Result of setting, replacing or removing an Integration's webhook URL. `secret` is the
 * plaintext signing secret and is only present when this call created the Integration's first
 * secret; it is never returned again.
 */
export const IntegrationWebhookRegistrationValidator = z.object({
    webhookUrl: z.string().nullable(),
    secret: z.string().optional(),
    contractEventsEnabledAt: z.string().optional(),
});
export type IntegrationWebhookRegistration = z.infer<
    typeof IntegrationWebhookRegistrationValidator
>;

export const IntegrationWebhookStateValidator = z.enum(['active', 'failing', 'disabled']);
export type IntegrationWebhookState = z.infer<typeof IntegrationWebhookStateValidator>;

/**
 * Configuration and delivery health of an Integration's webhook. Never contains a secret.
 *
 * `state` is `disabled` when there is no webhook URL or contract events are disabled,
 * `failing` when the most recent delivery attempt failed, and `active` otherwise.
 * `lastFailureReason` is a short fixed code such as `http_500`, `timeout`, `network_error` or
 * `redirect` (the endpoint answered with a redirect, which is not followed) or
 * `invalid_webhook` (the address was refused before any request); it never contains a URL or a
 * response body.
 */
export const IntegrationWebhookStatusValidator = z.object({
    webhookUrl: z.string().nullable(),
    state: IntegrationWebhookStateValidator,
    contractEventsEnabledAt: z.string().optional(),
    hasSecret: z.boolean(),
    secretVersion: z
        .number()
        .int()
        .describe('0 without a secret, 1 for the first secret, plus 1 for every rotation.'),
    previousSecretExpiresAt: z.string().optional(),
    lastSuccessAt: z.string().optional(),
    lastFailureAt: z.string().optional(),
    lastFailureReason: z.string().optional(),
    pendingDeliveries: z
        .number()
        .int()
        .describe('Feed records waiting for their first delivery attempt.'),
    retryingDeliveries: z
        .number()
        .int()
        .describe('Feed records that were attempted at least once and will be tried again.'),
});
export type IntegrationWebhookStatus = z.infer<typeof IntegrationWebhookStatusValidator>;

export const IntegrationWebhookSecretRotationValidator = z.object({
    secret: z.string(),
    previousSecretExpiresAt: z.string().optional(),
});
export type IntegrationWebhookSecretRotation = z.infer<
    typeof IntegrationWebhookSecretRotationValidator
>;

/**
 * Result of one synchronous test ping. `httpStatus` is present when the receiver answered,
 * `latencyMs` when a request was made (not for `invalid_webhook` or `no_webhook`), and `error` is a
 * short fixed code (`http_<status>`, `timeout`, `network_error`, `redirect`, `invalid_webhook`,
 * `no_webhook`) when it was not delivered. `redirect` means the endpoint answered with a
 * redirect, which is never followed: `httpStatus` is its 3xx code. `invalid_webhook` means the
 * address was refused before any request was sent.
 */
export const IntegrationTestEventResultValidator = z.object({
    delivered: z.boolean(),
    httpStatus: z.number().optional(),
    latencyMs: z.number().optional(),
    error: z.string().optional(),
});
export type IntegrationTestEventResult = z.infer<typeof IntegrationTestEventResultValidator>;

export const ContractConnectionStatusValidator = z.enum(['live', 'needs_reconsent', 'suspended']);
export type ContractConnectionStatus = z.infer<typeof ContractConnectionStatusValidator>;

/**
 * One current connection (consenter) of a contract, as returned by the connections snapshot.
 * Identifiers only, the same as an integration event: no shared credentials or personal fields.
 */
export const ContractConnectionValidator = z.object({
    profileId: z.string(),
    did: z.string(),
    didKey: z.string(),
    termsUri: z.string(),
    status: ContractConnectionStatusValidator,
    requestId: z.string().optional(),
    externalReferenceId: z.string().optional(),
    updatedAt: z.string(),
});
export type ContractConnection = z.infer<typeof ContractConnectionValidator>;

export const PaginatedContractConnectionsValidator = PaginationResponseValidator.extend({
    records: ContractConnectionValidator.array(),
});
export type PaginatedContractConnections = z.infer<typeof PaginatedContractConnectionsValidator>;

export const ClaimTokenValidator = z.object({
    token: z.string(),
    contactMethodId: z.string(),
    autoVerifyContactMethod: z.boolean().optional().default(false),
    createdAt: z.string(),
    expiresAt: z.string(),
    used: z.boolean(),
});

export type ClaimTokenType = z.infer<typeof ClaimTokenValidator>;

export const TagValidator = z.object({
    id: z.string(),
    name: z.string().min(1),
    slug: z.string().min(1),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export type TagType = z.infer<typeof TagValidator>;

export const SkillStatusEnum = z.enum(['active', 'archived']);
export type SkillStatus = z.infer<typeof SkillStatusEnum>;

export const SkillValidator = z.object({
    id: z.string(),
    statement: z.string(),
    description: z.string().optional(),
    code: z.string().optional(),
    icon: z.string().optional(),
    type: z.string().default('skill'),
    status: SkillStatusEnum.default('active'),
    frameworkId: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export type SkillType = z.infer<typeof SkillValidator>;

const BaseSkillQueryValidator = z
    .object({
        id: StringQuery,
        statement: StringQuery,
        description: StringQuery,
        code: StringQuery,
        type: StringQuery,
        status: SkillStatusEnum.or(z.object({ $in: SkillStatusEnum.array() })),
    })
    .partial();

export const SkillQueryValidator = z.union([
    z.object({
        $or: BaseSkillQueryValidator.array(),
    }),
    BaseSkillQueryValidator,
]);

export type SkillQuery = z.infer<typeof SkillQueryValidator>;

export const SkillSemanticSearchInputValidator = z.object({
    text: z.string().min(1),
    frameworkId: z.string().optional(),
    limit: z.number().int().min(1).max(200).default(50),
});

export type SkillSemanticSearchInput = z.infer<typeof SkillSemanticSearchInputValidator>;

export const SkillSemanticSearchResultItemValidator = SkillValidator.extend({
    score: z.number(),
});

export type SkillSemanticSearchResultItem = z.infer<typeof SkillSemanticSearchResultItemValidator>;

export const SkillSemanticSearchResultValidator = z.object({
    records: SkillSemanticSearchResultItemValidator.array(),
});

export type SkillSemanticSearchResult = z.infer<typeof SkillSemanticSearchResultValidator>;

export const SkillFrameworkStatusEnum = z.enum(['active', 'archived']);
export type SkillFrameworkStatus = z.infer<typeof SkillFrameworkStatusEnum>;

export const SkillFrameworkValidator = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
    image: z.string().optional(),
    sourceURI: z.string().url().optional(),
    isPublic: z.boolean().default(false),
    status: SkillFrameworkStatusEnum.default('active'),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
});

export type SkillFrameworkType = z.infer<typeof SkillFrameworkValidator>;

export const PaginatedSkillFrameworksValidator = PaginationResponseValidator.extend({
    records: SkillFrameworkValidator.array(),
});
export type PaginatedSkillFrameworksType = z.infer<typeof PaginatedSkillFrameworksValidator>;

export type SkillTreeNode = SkillType & {
    children: SkillTreeNode[];
    hasChildren: boolean;
    childrenCursor?: string | null;
};

export const SkillTreeNodeValidator: z.ZodType<SkillTreeNode> = SkillValidator.extend({
    children: z.array(z.lazy(() => SkillTreeNodeValidator)),
    hasChildren: z.boolean(),
    childrenCursor: z.string().nullable().optional(),
});

export const PaginatedSkillTreeValidator = z.object({
    hasMore: z.boolean(),
    cursor: z.string().nullable(),
    records: z.array(SkillTreeNodeValidator),
});

export type PaginatedSkillTree = z.infer<typeof PaginatedSkillTreeValidator>;

export interface SkillTreeInput {
    id?: string;
    statement: string;
    description?: string;
    code?: string;
    icon?: string;
    type?: string;
    status?: 'active' | 'archived';
    children?: SkillTreeInput[];
}

export const SkillTreeNodeInputValidator: z.ZodType<SkillTreeInput> = z.lazy(() =>
    z.object({
        id: z.string().optional(),
        statement: z.string(),
        description: z.string().optional(),
        code: z.string().optional(),
        icon: z.string().optional(),
        type: z.string().optional(),
        status: SkillStatusEnum.optional(),
        children: z.array(SkillTreeNodeInputValidator).optional(),
    })
);

export const LinkProviderFrameworkInputValidator = z.object({
    frameworkId: z.string(),
});

export type LinkProviderFrameworkInputType = z.infer<typeof LinkProviderFrameworkInputValidator>;

export const CreateManagedFrameworkInputValidator = z.object({
    id: z.string().optional(),
    name: z.string().min(1),
    description: z.string().optional(),
    image: z.string().optional(),
    sourceURI: z.string().url().optional(),
    isPublic: z.boolean().optional(),
    status: SkillFrameworkStatusEnum.optional(),
    skills: z.array(SkillTreeNodeInputValidator).optional(),
    boostUris: z.array(z.string()).optional(),
});

export type CreateManagedFrameworkInputType = z.infer<typeof CreateManagedFrameworkInputValidator>;

// Back-compat alias for plugin naming
export type CreateManagedSkillFrameworkInput = CreateManagedFrameworkInputType;

export const UpdateFrameworkInputValidator = z
    .object({
        id: z.string(),
        name: z.string().min(1).optional(),
        description: z.string().optional(),
        image: z.string().optional(),
        sourceURI: z.string().url().optional(),
        isPublic: z.boolean().optional(),
        status: SkillFrameworkStatusEnum.optional(),
    })
    .refine(
        data =>
            data.name !== undefined ||
            data.description !== undefined ||
            data.image !== undefined ||
            data.sourceURI !== undefined ||
            data.isPublic !== undefined ||
            data.status !== undefined,
        {
            message: 'At least one field must be provided to update',
            path: ['name'],
        }
    );

export type UpdateFrameworkInputType = z.infer<typeof UpdateFrameworkInputValidator>;

// Back-compat alias for plugin naming
export type UpdateSkillFrameworkInput = UpdateFrameworkInputType;

export const DeleteFrameworkInputValidator = z.object({ id: z.string() });

export type DeleteFrameworkInputType = z.infer<typeof DeleteFrameworkInputValidator>;

// Back-compat alias for plugin naming
export type DeleteSkillFrameworkInput = DeleteFrameworkInputType;

export const CreateManagedFrameworkBatchInputValidator = z.object({
    frameworks: z
        .array(
            CreateManagedFrameworkInputValidator.extend({
                skills: z.array(SkillTreeNodeInputValidator).optional(),
            })
        )
        .min(1),
});

export type CreateManagedFrameworkBatchInputType = z.infer<
    typeof CreateManagedFrameworkBatchInputValidator
>;

// Back-compat alias for plugin naming
export type CreateManagedSkillFrameworkBatchInput = CreateManagedFrameworkBatchInputType;

export const SkillFrameworkAdminInputValidator = z.object({
    frameworkId: z.string(),
    profileId: z.string(),
});

export type SkillFrameworkAdminInputType = z.infer<typeof SkillFrameworkAdminInputValidator>;

export const SkillFrameworkIdInputValidator = z.object({ frameworkId: z.string() });

export type SkillFrameworkIdInputType = z.infer<typeof SkillFrameworkIdInputValidator>;

export const SkillFrameworkAdminsValidator = LCNProfileValidator.array();

export type SkillFrameworkAdminsType = z.infer<typeof SkillFrameworkAdminsValidator>;

export const SyncFrameworkInputValidator = z.object({ id: z.string() });

export type SyncFrameworkInput = z.infer<typeof SyncFrameworkInputValidator>;

export const AddTagInputValidator = z.object({
    slug: z.string().min(1),
    name: z.string().min(1),
});

export type AddTagInput = z.infer<typeof AddTagInputValidator>;

export const CreateSkillInputValidator = z.object({
    frameworkId: z.string(),
    skill: SkillTreeNodeInputValidator,
    parentId: z.string().nullable().optional(),
});

export type CreateSkillInput = z.infer<typeof CreateSkillInputValidator>;

export const UpdateSkillInputValidator = z
    .object({
        frameworkId: z.string(),
        id: z.string(),
        statement: z.string().optional(),
        description: z.string().optional(),
        code: z.string().optional(),
        icon: z.string().optional(),
        type: z.string().optional(),
        status: SkillStatusEnum.optional(),
    })
    .refine(
        data =>
            data.statement !== undefined ||
            data.description !== undefined ||
            data.code !== undefined ||
            data.icon !== undefined ||
            data.type !== undefined ||
            data.status !== undefined,
        {
            message: 'At least one field must be provided to update a skill',
            path: ['statement'],
        }
    );

export type UpdateSkillInput = z.infer<typeof UpdateSkillInputValidator>;

export const SkillDeletionStrategyValidator = z.enum(['recursive', 'reparent']);
export type SkillDeletionStrategy = z.infer<typeof SkillDeletionStrategyValidator>;

export const DeleteSkillInputValidator = z.object({
    frameworkId: z.string(),
    id: z.string(),
    strategy: SkillDeletionStrategyValidator.optional().default('reparent'),
});

export type DeleteSkillInput = z.infer<typeof DeleteSkillInputValidator>;

export const CreateSkillsBatchInputValidator = z.object({
    frameworkId: z.string(),
    skills: z.array(SkillTreeNodeInputValidator).min(1),
    parentId: z.string().nullable().optional(),
});

export type CreateSkillsBatchInput = z.infer<typeof CreateSkillsBatchInputValidator>;

export const ReplaceSkillFrameworkSkillsInputValidator = z.object({
    frameworkId: z.string(),
    skills: z.array(SkillTreeNodeInputValidator).min(0),
});

export type ReplaceSkillFrameworkSkillsInput = z.infer<
    typeof ReplaceSkillFrameworkSkillsInputValidator
>;

export const ReplaceSkillFrameworkSkillsResultValidator = z.object({
    created: z.number().int().min(0),
    updated: z.number().int().min(0),
    deleted: z.number().int().min(0),
    unchanged: z.number().int().min(0),
    total: z.number().int().min(0),
});

export type ReplaceSkillFrameworkSkillsResult = z.infer<
    typeof ReplaceSkillFrameworkSkillsResultValidator
>;

export const CountSkillsInputValidator = z.object({
    frameworkId: z.string(),
    skillId: z.string().optional(),
    recursive: z.boolean().optional().default(false),
    onlyCountCompetencies: z.boolean().optional().default(false),
});

export type CountSkillsInput = z.infer<typeof CountSkillsInputValidator>;

export const CountSkillsResultValidator = z.object({
    count: z.number().int().min(0),
});

export type CountSkillsResult = z.infer<typeof CountSkillsResultValidator>;

export const GetFullSkillTreeInputValidator = z.object({
    frameworkId: z.string(),
});

export type GetFullSkillTreeInput = z.infer<typeof GetFullSkillTreeInputValidator>;

export const GetFullSkillTreeResultValidator = z.object({
    skills: z.array(SkillTreeNodeValidator),
});

export type GetFullSkillTreeResult = z.infer<typeof GetFullSkillTreeResultValidator>;

export const GetSkillPathInputValidator = z.object({
    frameworkId: z.string(),
    skillId: z.string(),
});

export type GetSkillPathInput = z.infer<typeof GetSkillPathInputValidator>;

export const GetSkillPathResultValidator = z.object({
    path: z.array(SkillValidator),
});

export type GetSkillPathResult = z.infer<typeof GetSkillPathResultValidator>;

// Composite return shapes
export const FrameworkWithSkillsValidator = z.object({
    framework: SkillFrameworkValidator,
    skills: PaginatedSkillTreeValidator,
});

export type FrameworkWithSkills = z.infer<typeof FrameworkWithSkillsValidator>;

// Aliases used by the plugin type definitions
export type CreateSkillTreeInput = SkillTreeInput;

// App Store Listing
export const AppListingStatusValidator = z.enum(['DRAFT', 'PENDING_REVIEW', 'LISTED', 'ARCHIVED']);
export type AppListingStatus = z.infer<typeof AppListingStatusValidator>;

export const LaunchTypeValidator = z.enum([
    'EMBEDDED_IFRAME',
    'SECOND_SCREEN',
    'DIRECT_LINK',
    'CONSENT_REDIRECT',
    'SERVER_HEADLESS',
    'AI_TUTOR',
]);
export type LaunchType = z.infer<typeof LaunchTypeValidator>;

export const PromotionLevelValidator = z.enum([
    'FEATURED_CAROUSEL',
    'CURATED_LIST',
    'STANDARD',
    'DEMOTED',
]);
export type PromotionLevel = z.infer<typeof PromotionLevelValidator>;

export const AgeRatingValidator = z.enum(['4+', '9+', '12+', '17+']);
export type AgeRating = z.infer<typeof AgeRatingValidator>;

export const AppStoreListingSubmitterValidator = z.object({
    profileId: z.string(),
    displayName: z.string(),
    email: z.string().optional(),
});

export type AppStoreListingSubmitter = z.infer<typeof AppStoreListingSubmitterValidator>;

const AppStoreListingFieldsValidator = z.object({
    listing_id: z.string(),
    slug: z.string().optional(),
    display_name: z.string(),
    tagline: z.string(),
    full_description: z.string(),
    icon_url: z.string(),
    app_listing_status: AppListingStatusValidator,
    launch_type: LaunchTypeValidator,
    launch_config_json: z.string(),
    category: z.string().optional(),
    promo_video_url: z.string().optional(),
    promotion_level: PromotionLevelValidator.optional(),
    ios_app_store_id: z.string().optional(),
    android_app_store_id: z.string().optional(),
    privacy_policy_url: z.string().optional(),
    terms_url: z.string().optional(),
    highlights: z.array(z.string()).optional(),
    screenshots: z.array(z.string()).optional(),
    hero_background_color: z.string().optional(),
    min_age: z.number().int().min(0).max(18).optional(),
    age_rating: AgeRatingValidator.optional(),
    submitted_at: z.string().optional(),
    submitter: AppStoreListingSubmitterValidator.optional(),
    contact_email: z.string().email().optional(),
});

export const PendingListingUpdateStatusValidator = z.enum(['DRAFT', 'PENDING_REVIEW']);
export type PendingListingUpdateStatus = z.infer<typeof PendingListingUpdateStatusValidator>;

/** Changes to a live app that only take effect once an admin approves them. */
export const PendingListingUpdateValidator = z.object({
    status: PendingListingUpdateStatusValidator,
    submitted_at: z.string().optional(),
    changes: AppStoreListingFieldsValidator.omit({
        listing_id: true,
        app_listing_status: true,
        promotion_level: true,
        submitted_at: true,
        submitter: true,
    }).partial(),
    manifest_version: z.number().int().min(1).optional(),
});
export type PendingListingUpdate = z.infer<typeof PendingListingUpdateValidator>;

export const AppStoreListingValidator = AppStoreListingFieldsValidator.extend({
    pending_update: PendingListingUpdateValidator.optional(),
});

export type AppStoreListing = z.infer<typeof AppStoreListingValidator>;

export const AppStoreListingCreateValidator = AppStoreListingValidator.omit({
    listing_id: true,
    app_listing_status: true,
    promotion_level: true,
    pending_update: true,
});

export type AppStoreListingCreateType = z.infer<typeof AppStoreListingCreateValidator>;

export const AppStoreListingUpdateValidator = AppStoreListingValidator.partial().omit({
    listing_id: true,
    app_listing_status: true,
    promotion_level: true,
    pending_update: true,
});

export type AppStoreListingUpdateType = z.infer<typeof AppStoreListingUpdateValidator>;

export const InstalledAppValidator = AppStoreListingValidator.extend({
    installed_at: z.string(),
});

export type InstalledApp = z.infer<typeof InstalledAppValidator>;

export const PaginatedAppStoreListingsValidator = PaginationResponseValidator.extend({
    records: AppStoreListingValidator.array(),
});

export type PaginatedAppStoreListings = z.infer<typeof PaginatedAppStoreListingsValidator>;

export const PaginatedInstalledAppsValidator = PaginationResponseValidator.extend({
    records: InstalledAppValidator.array(),
});

export type PaginatedInstalledApps = z.infer<typeof PaginatedInstalledAppsValidator>;

// App Store Boost Association
export const AppBoostValidator = z.object({
    templateAlias: z
        .string()
        .min(1)
        .max(50)
        .regex(/^[a-z0-9-]+$/),
    boostUri: z.string(),
});

export type AppBoost = z.infer<typeof AppBoostValidator>;

// App Event Types (discriminated union for type safety)
export const InlineWalletCategoryValidator = z.enum([
    'Achievement',
    'Skill',
    'ID',
    'Learning History',
    'Work History',
    'Social Badges',
    'Membership',
    'Accomplishment',
    'Experiences',
    'Accommodation',
    'Family',
]);

export const InlineAlignmentValidator = z
    .object({
        name: z.string(),
        url: z.string(),
        framework: z.string().optional(),
        code: z.string().optional(),
    })
    .passthrough();

export const InlineEvidenceValidator = z
    .object({
        id: z.string().optional(),
        name: z.string().optional(),
        narrative: z.string().optional(),
    })
    .passthrough();

export const InlineWalletSkillTagValidator = z
    .object({
        frameworkId: z.string(),
        id: z.string(),
        proficiencyLevel: z.string().optional(),
    })
    .passthrough();

export const SimpleInlineCredentialTemplateValidator = z
    .object({
        rawCredential: z.undefined().optional(),
        name: z.string(),
        description: z.string().optional(),
        image: z.string().optional(),
        issuerName: z.string().optional(),
        achievementType: z.string().optional(),
        category: InlineWalletCategoryValidator.optional(),
        criteria: z
            .object({
                narrative: z.string().optional(),
                url: z.string().optional(),
            })
            .passthrough()
            .optional(),
        alignments: z.array(InlineAlignmentValidator).optional(),
        tags: z.array(z.string()).optional(),
        activity: z
            .object({
                startDate: z.string().optional(),
                endDate: z.string().optional(),
            })
            .passthrough()
            .optional(),
        credits: z
            .object({
                earned: z.union([z.number(), z.string()]).optional(),
                available: z.union([z.number(), z.string()]).optional(),
            })
            .passthrough()
            .optional(),
        validUntil: z.string().optional(),
        evidence: z.array(InlineEvidenceValidator).optional(),
        walletSkills: z.array(InlineWalletSkillTagValidator).optional(),
    })
    .passthrough();

export const RawInlineCredentialTemplateValidator = z
    .object({
        rawCredential: z.record(z.string(), z.unknown()),
        category: InlineWalletCategoryValidator.optional(),
        walletSkills: z.array(InlineWalletSkillTagValidator).optional(),
    })
    .passthrough();

export const InlineCredentialTemplateValidator = z.union([
    RawInlineCredentialTemplateValidator,
    SimpleInlineCredentialTemplateValidator,
]);

export const LegacySendCredentialEventValidator = z.object({
    type: z.literal('send-credential'),
    templateAlias: z.string(),
    templateData: z.record(z.string(), z.unknown()).optional(),
    preventDuplicateClaim: z.boolean().optional(),
});

export const InlineSendCredentialEventValidator = z.object({
    type: z.literal('send-credential'),
    alias: z.string(),
    template: InlineCredentialTemplateValidator,
    templateData: z.record(z.string(), z.unknown()).optional(),
    preventDuplicateClaim: z.boolean().optional(),
});

export const SendCredentialEventValidator = z.union([
    LegacySendCredentialEventValidator,
    InlineSendCredentialEventValidator,
]);

export type SendCredentialEvent = z.infer<typeof SendCredentialEventValidator>;

export const CheckCredentialEventValidator = z
    .object({
        type: z.literal('check-credential'),
        templateAlias: z.string().optional(),
        boostUri: z.string().optional(),
    })
    .refine(input => Boolean(input.templateAlias) !== Boolean(input.boostUri), {
        message: 'Exactly one of templateAlias or boostUri is required',
    });

export type CheckCredentialEvent = z.infer<typeof CheckCredentialEventValidator>;

export const CheckIssuanceStatusEventValidator = z
    .object({
        type: z.literal('check-issuance-status'),
        templateAlias: z.string().optional(),
        boostUri: z.string().optional(),
        recipient: z.string(),
    })
    .refine(input => Boolean(input.templateAlias) !== Boolean(input.boostUri), {
        message: 'Exactly one of templateAlias or boostUri is required',
    });

export type CheckIssuanceStatusEvent = z.infer<typeof CheckIssuanceStatusEventValidator>;

export const GetTemplateRecipientsEventValidator = z
    .object({
        type: z.literal('get-template-recipients'),
        templateAlias: z.string().optional(),
        boostUri: z.string().optional(),
        limit: z.number().optional(),
        cursor: z.string().optional(),
    })
    .refine(input => Boolean(input.templateAlias) !== Boolean(input.boostUri), {
        message: 'Exactly one of templateAlias or boostUri is required',
    });

export type GetTemplateRecipientsEvent = z.infer<typeof GetTemplateRecipientsEventValidator>;

// Request learner context event for AI tutoring systems
export const RequestLearnerContextEventValidator = z.object({
    type: z.literal('request-learner-context'),
    includeCredentials: z.boolean().optional().default(true),
    includePersonalData: z.boolean().optional().default(false),
    format: z.enum(['prompt', 'structured']).optional().default('prompt'),
    instructions: z.string().optional(),
    detailLevel: z.enum(['compact', 'expanded']).optional().default('compact'),
    waitForSync: z.boolean().optional().default(false),
});

export type RequestLearnerContextEvent = z.infer<typeof RequestLearnerContextEventValidator>;

export const SummaryCredentialKeywordValidator = z.object({
    occupations: z.array(z.string()).nullable(),
    careers: z.array(z.string()).nullable(),
    jobs: z.array(z.string()).nullable(),
    skills: z.array(z.string()).nullable(),
    fieldOfStudy: z.string().nullable(),
});

export type SummaryCredentialKeyword = z.infer<typeof SummaryCredentialKeywordValidator>;

export const SummaryCredentialDataValidator = z.object({
    title: z.string().describe('Short, concise title for the learning session or credential'),
    summary: z.string().describe('Comprehensive summary of what happened during the session'),
    learned: z.array(z.string()).describe('Bullet points of key knowledge gained'),
    skills: z
        .array(
            z.object({
                title: z.string().describe('Name of the skill category'),
                description: z
                    .string()
                    .describe('Detailed description of what this skill category involves'),
            })
        )
        .describe('Categorized skills learned during the session'),
    nextSteps: z
        .array(
            z.object({
                title: z.string().describe('Title of the suggested next step'),
                description: z
                    .string()
                    .describe('Description explaining why this next step is recommended'),
                keywords: SummaryCredentialKeywordValidator.optional().describe(
                    'Optional taxonomy keywords for occupations/careers/jobs/skills/fieldOfStudy. Omit if not relevant.'
                ),
            })
        )
        .describe('Recommended follow-up activities or learning modules'),
    reflections: z
        .array(
            z.object({
                title: z.string().describe('Title of the reflection'),
                description: z
                    .string()
                    .describe('Detailed description of what this reflection involves'),
            })
        )
        .describe('Reflections on the learning experience'),
});

export type SummaryCredentialData = z.infer<typeof SummaryCredentialDataValidator>;

// AI Session credential event for creating AI tutoring sessions
export const SendAiSessionCredentialEventValidator = z.object({
    type: z.literal('send-ai-session-credential'),
    sessionTitle: z.string(),
    summaryData: SummaryCredentialDataValidator,
    metadata: z.record(z.string(), z.unknown()).optional(),
});

export type SendAiSessionCredentialEvent = z.infer<typeof SendAiSessionCredentialEventValidator>;

export const SendNotificationEventValidator = z.object({
    type: z.literal('send-notification'),
    title: z.string().optional(),
    body: z.string().optional(),
    actionPath: z.string().optional(),
    category: z.string().optional(),
    priority: z.enum(['normal', 'high']).optional(),
});

export type SendNotificationEvent = z.infer<typeof SendNotificationEventValidator>;

const counterKeyValidator = z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Key must be alphanumeric with _ or -');

export const IncrementCounterEventValidator = z.object({
    type: z.literal('increment-counter'),
    key: counterKeyValidator,
    amount: z.number().int().finite(),
});

export type IncrementCounterEvent = z.infer<typeof IncrementCounterEventValidator>;

export const GetCounterEventValidator = z.object({
    type: z.literal('get-counter'),
    key: counterKeyValidator,
});

export type GetCounterEvent = z.infer<typeof GetCounterEventValidator>;

export const GetCountersEventValidator = z.object({
    type: z.literal('get-counters'),
    keys: z.array(counterKeyValidator).min(1).max(50).optional(),
});

export type GetCountersEvent = z.infer<typeof GetCountersEventValidator>;

export const ConsentRequestWalletCategoryValidator = z.enum([
    'Achievement',
    'Skill',
    'ID',
    'Learning History',
    'Work History',
    'Social Badges',
    'Membership',
    'Accomplishment',
    'Experiences',
    'Accommodation',
    'Family',
]);

export const ConsentRequestPersonalFieldValidator = z.enum([
    'name',
    'email',
    'phone',
    'birthDate',
    'country',
    'avatar',
]);

export const ConsentRequestValidator = z.object({
    read: z
        .object({
            credentialCategories: z.array(ConsentRequestWalletCategoryValidator).optional(),
            personalFields: z.array(ConsentRequestPersonalFieldValidator).optional(),
        })
        .optional(),
    write: z
        .object({
            credentialCategories: z.array(ConsentRequestWalletCategoryValidator).optional(),
        })
        .optional(),
    reason: z.string().optional(),
});

export type ConsentRequest = z.infer<typeof ConsentRequestValidator>;

export const NormalizedConsentScopesValidator = z.object({
    read: z.object({
        credentialCategories: z.array(ConsentRequestWalletCategoryValidator).default([]),
        personalFields: z.array(ConsentRequestPersonalFieldValidator).default([]),
    }),
    write: z.object({
        credentialCategories: z.array(ConsentRequestWalletCategoryValidator).default([]),
    }),
});

export type NormalizedConsentScopes = z.infer<typeof NormalizedConsentScopesValidator>;

export const CapturedTemplateRecordValidator = z
    .object({
        alias: z.string(),
        template: InlineCredentialTemplateValidator,
        version: z.number().int().min(1),
        lastUsedAt: z.string(),
    })
    .passthrough();

export type CapturedTemplateRecord = z.infer<typeof CapturedTemplateRecordValidator>;

export const CapturedConsentRecordValidator = z
    .object({
        scopes: NormalizedConsentScopesValidator,
        reason: z.string().optional(),
        lastUsedAt: z.string(),
    })
    .passthrough();

export type CapturedConsentRecord = z.infer<typeof CapturedConsentRecordValidator>;

export const AppManifestValidator = z
    .object({
        manifestVersion: z.literal(1),
        appUrl: z.string(),
        appKey: z.string().max(200).optional(),
        suggestedName: z.string().optional(),
        suggestedIconUrl: z.string().optional(),
        permissions: z.array(z.string()).default([]),
        templates: z.array(CapturedTemplateRecordValidator).default([]),
        consentRequests: z.array(CapturedConsentRecordValidator).default([]),
        usedConsentContract: z.boolean().optional(),
        featuresLaunched: z.array(z.string()).default([]),
        counterKeys: z.array(z.string()).default([]),
        usedLearnerContext: z.boolean(),
        usedNotifications: z.boolean(),
        firstCapturedAt: z.string(),
        lastUpdatedAt: z.string(),
    })
    .passthrough();

export type AppManifest = z.infer<typeof AppManifestValidator>;

export const AppManifestVersionStatusValidator = z.enum(['draft', 'active', 'superseded']);
export type AppManifestVersionStatus = z.infer<typeof AppManifestVersionStatusValidator>;

export const AppManifestVersionValidator = z.object({
    id: z.string(),
    version: z.number().int().min(1),
    manifestHash: z.string(),
    manifest: AppManifestValidator,
    status: AppManifestVersionStatusValidator,
    createdAt: z.string(),
    activatedAt: z.string().optional(),
});

export type AppManifestVersion = z.infer<typeof AppManifestVersionValidator>;

const AppManifestStringDiffValidator = z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    changed: z.array(z.string()),
});

export const AppManifestTemplateRefValidator = z.object({
    alias: z.string(),
    version: z.number().int().min(1),
});

export type AppManifestTemplateRef = z.infer<typeof AppManifestTemplateRefValidator>;

export const AppManifestTemplateChangeValidator = z.object({
    alias: z.string(),
    fromVersion: z.number().int().min(1),
    toVersion: z.number().int().min(1),
});

export type AppManifestTemplateChange = z.infer<typeof AppManifestTemplateChangeValidator>;

export const AppManifestDiffValidator = z.object({
    permissions: AppManifestStringDiffValidator,
    templates: z.object({
        added: z.array(AppManifestTemplateRefValidator),
        removed: z.array(AppManifestTemplateRefValidator),
        changed: z.array(AppManifestTemplateChangeValidator),
    }),
    consentScopes: AppManifestStringDiffValidator,
    featurePaths: AppManifestStringDiffValidator,
    counterKeys: AppManifestStringDiffValidator,
    requiresReview: z.boolean(),
});

export type AppManifestDiff = z.infer<typeof AppManifestDiffValidator>;

export const UpsertConsentContractEventValidator = z.object({
    type: z.literal('upsert-consent-contract'),
    scopes: ConsentRequestValidator,
});

export type UpsertConsentContractEvent = z.infer<typeof UpsertConsentContractEventValidator>;

export const UpsertConsentContractResponseValidator = z.object({
    contractUri: z.string(),
    created: z.boolean(),
});

export type UpsertConsentContractResponse = z.infer<typeof UpsertConsentContractResponseValidator>;

// Add new event types here as the union grows
export const AppEventValidator = z.union([
    SendCredentialEventValidator,
    CheckCredentialEventValidator,
    CheckIssuanceStatusEventValidator,
    GetTemplateRecipientsEventValidator,
    RequestLearnerContextEventValidator,
    SendAiSessionCredentialEventValidator,
    SendNotificationEventValidator,
    IncrementCounterEventValidator,
    GetCounterEventValidator,
    GetCountersEventValidator,
    UpsertConsentContractEventValidator,
]);

export type AppEvent = z.infer<typeof AppEventValidator>;

// Full input including listingId (used by brain service)
export const AppEventInputValidator = z.object({
    listingId: z.string(),
    event: AppEventValidator,
});

export type AppEventInput = z.infer<typeof AppEventInputValidator>;

// Response is generic since different events may return different data
export const AppEventResponseValidator = z.record(z.string(), z.unknown());

export type AppEventResponse = z.infer<typeof AppEventResponseValidator>;
// Credential Activity
export const CredentialActivityEventTypeValidator = z.enum([
    'CREATED',
    'DELIVERED',
    'CLAIMED',
    'EXPIRED',
    'FAILED',
]);
export type CredentialActivityEventType = z.infer<typeof CredentialActivityEventTypeValidator>;

export const CredentialActivityRecipientTypeValidator = z.enum(['profile', 'email', 'phone']);
export type CredentialActivityRecipientType = z.infer<
    typeof CredentialActivityRecipientTypeValidator
>;

export const CredentialActivitySourceTypeValidator = z.enum([
    'send',
    'sendBoost',
    'sendCredential',
    'contract',
    'claim',
    'inbox',
    'claimLink',
    'acceptCredential',
    'appEvent',
]);
export type CredentialActivitySourceType = z.infer<typeof CredentialActivitySourceTypeValidator>;

export const CredentialActivityValidator = z.object({
    id: z.string(),
    activityId: z.string(),
    eventType: CredentialActivityEventTypeValidator,
    timestamp: z.string(),
    actorProfileId: z.string().optional(),
    onBehalfOf: z.string().optional(),
    recipientType: CredentialActivityRecipientTypeValidator,
    recipientIdentifier: z.string(),
    boostUri: z.string().optional(),
    credentialUri: z.string().optional(),
    inboxCredentialId: z.string().optional(),
    integrationId: z.string().optional(),
    source: CredentialActivitySourceTypeValidator,
    metadata: z.record(z.string(), z.unknown()).optional(),
    status: z.enum(['active', 'revoked', 'suspended']).optional(),
});
export type CredentialActivityRecord = z.infer<typeof CredentialActivityValidator>;

export const CredentialActivityWithDetailsValidator = CredentialActivityValidator.extend({
    boost: z
        .object({
            id: z.string(),
            name: z.string().optional(),
            category: z.string().optional(),
        })
        .optional(),
    recipientProfile: z
        .object({
            profileId: z.string(),
            displayName: z.string().optional(),
        })
        .optional(),
});
export type CredentialActivityWithDetails = z.infer<typeof CredentialActivityWithDetailsValidator>;

export const PaginatedCredentialActivitiesValidator = PaginationResponseValidator.extend({
    records: CredentialActivityWithDetailsValidator.array(),
});
export type PaginatedCredentialActivities = z.infer<typeof PaginatedCredentialActivitiesValidator>;

export const CredentialActivityStatsValidator = z.object({
    total: z.number(),
    created: z.number(),
    delivered: z.number(),
    claimed: z.number(),
    expired: z.number(),
    failed: z.number(),
    claimRate: z.number(),
});
export type CredentialActivityStats = z.infer<typeof CredentialActivityStatsValidator>;
