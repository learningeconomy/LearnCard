import type {
    RegisterClrEndorsementShareInput,
    GetVisibleClrEndorsementsInput,
    GetVisibleClrEndorsementCountsInput,
    VisibleClrEndorsementCounts,
    SetClrEndorsementVisibilityInput,
} from '@learncard/types';
import type {
    ReferralAudienceContractUpdate,
    ReferralAudienceInput,
    ReferralAudienceResult,
} from '@learncard/types';
import type {
    CampaignAudienceResult,
    RecognitionDraftInput,
    RecognitionDraftReceipt,
    RecognitionScheduleApprovalPolicyResult,
    RecognitionScheduleApprovalSettings,
    RecognitionScheduleApprovalSettingsInput,
    RecognitionSetScheduleApprovalPolicyInput,
    RecognitionTemplateList,
    RecognitionTemplateListInput,
} from '@learncard/types';
import type {
    CreateReadableDeliveryRecipient,
    ReadableDeliveryRecipient,
    ReadableDeliveryReadInput,
    ReadableDeliveryPage,
} from '@learncard/types';
import type {
    SendContractRequest,
    IntegrationWebhookExpectedConfig,
    IntegrationWebhookRegistration,
    IntegrationWebhookSecretRotation,
    IntegrationWebhookStatus,
    IntegrationTestEventResult,
    IntegrationEventDelivery,
    IntegrationEventsResponse,
    PaginatedContractConnections,
    SendContractRequestResult,
    ContractRequest,
    ContractSentRequest,
    PaginatedContractSentRequests,
    ConsentFlowContractRequestForProfile,
    GuardianApprovalRequestStatus,
} from '@learncard/types';
import type { LCNClient } from '@learncard/network-brain-client';
import type {
    Campaign,
    CampaignAudienceInput,
    AnnouncementPreferences,
    CampaignEvent,
    CampaignStats,
    CampaignDispatchPreview,
    CampaignDispatchOptions,
    CampaignStatus,
    CreateCampaignInput,
    UpdateCampaignInput,
    ListCampaignsInput,
    MyCampaign,
    PageCampaignAudienceInput,
    PaginatedCampaigns,
    PaginatedCampaignAudience,
    PublishCredentialSharePreview,
    ClaimLinkRequestStatus,
    ConsentFlowContractChanges,
    ConsentFlowContractUpdateResult,
    ConsentFlowContractVersion,
    ConsentFlowConsentStatus,
    ConsentFlowExternalGrantExpectation,
    IssueReferralPromotion,
    VerifyReferralPromotion,
} from '@learncard/types';
import {
    LCNProfile,
    LCNVisibleProfile,
    LCNProfileConnectionStatusEnum,
    LCNConnectionPrompt,
    LCNConnectionPromptActionResult,
    LCNProfileManager,
    UnsignedVC,
    VC,
    VP,
    SentCredentialInfo,
    JWE,
    CreateShareLinkInput,
    UpdateShareLinkInput,
    ListShareLinksInput,
    PaginatedShareLinks,
    ShareLinkOperationKeyInput,
    ShareLinkOwnerCommitOutput,
    ShareLinkOwnerContentOutput,
    ShareLinkOwnerStatusOutput,
    ShareLinkOwnerRecoveryOutput,
    ShareLinkPublicState,
    ShareLinkPublicContentView,
    PutShareLinkAttachmentChunkInput,
    DeleteShareLinkAttachmentChunksInput,
    GetShareLinkAttachmentChunkInput,
    ShareLinkAttachmentChunkOutput,
    AcknowledgeViewOutput,
    Boost,
    BoostExclusion,
    BoostQuery,
    LCNSigningAuthorityForUserType,
    LCNBoostClaimLinkSigningAuthorityType,
    LCNBoostClaimLinkOptionsType,
    PaginationOptionsType,
    PaginatedBoostsType,
    PaginatedBoostRecipientsType,
    PaginatedBoostRecipientsWithChildrenType,
    PaginatedLCNProfiles,
    PaginatedVisibleLCNProfiles,
    ConsentFlowContract,
    ConsentFlowContractQuery,
    ConsentFlowTerms,
    ConsentFlowTermsQuery,
    PaginatedConsentFlowContracts,
    PaginatedConsentFlowTerms,
    ConsentFlowContractDetails,
    PaginatedConsentFlowTransactions,
    ConsentFlowTransactionsQuery,
    HolderExportMetadata,
    PaginatedConsentFlowData,
    ConsentFlowDataQuery,
    BoostRecipientInfo,
    BoostPermissions,
    LCNProfileQuery,
    LCNProfileManagerQuery,
    PaginatedLCNProfileManagers,
    PaginatedLCNProfilesAndManagers,
    DidDocument,
    ClaimHook,
    ClaimHookQuery,
    PaginatedClaimHooksType,
    ConsentFlowDataForDidQuery,
    PaginatedConsentFlowDataForDid,
    PaginatedContractCredentials,
    AutoBoostConfig,
    SendResponse,
    AuthGrantType,
    AuthGrantQuery,
    IssueInboxCredentialType,
    IssueInboxCredentialBatch,
    InboxBatchReceipt,
    InboxBatchStatus,
    InboxCredentialType,
    PaginatedInboxCredentialsType,
    PaginatedSkillFrameworksType,
    ContactMethodQueryType,
    ContactMethodType,
    InboxCredentialQuery,
    IssueInboxCredentialResponseType,
    // Shared Skills/Frameworks/Tags (non-flat)
    TagType,
    SkillFrameworkType,
    SkillFrameworkQuery,
    SkillType,
    SkillQuery,
    PaginatedSkillTree,
    FrameworkWithSkills,
    SyncFrameworkInput,
    AddTagInput,
    LinkProviderFrameworkInputType,
    CreateManagedSkillFrameworkInput,
    CreateManagedSkillFrameworkBatchInput,
    UpdateSkillFrameworkInput,
    CreateSkillInput,
    CreateSkillsBatchInput,
    UpdateSkillInput,
    DeleteSkillInput,
    ReplaceSkillFrameworkSkillsInput,
    ReplaceSkillFrameworkSkillsResult,
    CountSkillsInput,
    CountSkillsResult,
    GetFullSkillTreeInput,
    GetFullSkillTreeResult,
    GetSkillPathInput,
    GetSkillPathResult,
    SkillSemanticSearchInput,
    SkillSemanticSearchResult,
    // Integrations
    LCNIntegration,
    LCNIntegrationCreateType,
    LCNIntegrationUpdateType,
    LCNIntegrationQueryType,
    PaginatedLCNIntegrationsType,
    // App Store
    AppStoreListing,
    AppStoreListingCreateType,
    AppStoreListingUpdateType,
    AppManifest,
    AppManifestVersion,
    AppManifestDiff,
    AppListingStatus,
    PromotionLevel,
    PaginatedAppStoreListings,
    PaginatedInstalledApps,
    AppEvent,
    AppEventResponse,
    // Activity
    CredentialActivityEventType,
    CredentialActivityRecord,
    PaginatedCredentialActivities,
    CredentialActivityStats,
    BitstringCredentialStatusPurpose,
    BitstringCredentialStatusEntry,
    AllocateCredentialRefreshInput,
    AllocateCredentialRefreshResult,
    ManagedCredentialRefreshReceipt,
    PublishCredentialRefreshInput,
    PublishCredentialRefreshResult,
    GetCredentialRefreshHistoryInput,
    type GetCredentialRefreshReceiptInput,
    type CredentialRefreshReceipt,
    GetCredentialRefreshHistoryResult,
    type SendBoostInput,
    type CredentialRefreshUpdateReason,
} from '@learncard/types';
import { LearnCard, Plugin } from '@learncard/core';
import { ProofOptions } from '@learncard/didkit-plugin';
import { VerifyExtension } from '@learncard/vc-plugin';

export type {
    BitstringCredentialStatusPurpose,
    BitstringCredentialStatusEntry,
    ClaimLinkRequestStatus,
};

/** Object-form options for the network plugin's `sendBoost` */
export type SendBoostNetworkOptions = {
    encrypt?: boolean;
    overideFn?: (boost: UnsignedVC) => UnsignedVC;
    skipNotification?: boolean;
    templateData?: Record<string, unknown>;
    statusPurposes?: BitstringCredentialStatusPurpose[];
    /**
     * Opt into a managed refresh service. When true, a stable UUID credential ID is
     * generated if the boost template has none, a refresh service is allocated BEFORE
     * signing and injected into the signed credential, and the credential is sent via
     * the dedicated managed-send procedure (holder-encrypted storage only) instead of
     * legacy credential storage. The `encrypt` option is ignored in this mode —
     * managed storage is always holder-only.
     */
    enableRefresh?: boolean;
};

/** Result of a refresh-enabled `sendBoost` call (opt-in via `enableRefresh: true`) */
export type SendBoostRefreshResult = {
    /** URI of the issued (managed, holder-encrypted) credential */
    credentialUri: string;
    /** Issuance metadata the issuer keeps in order to publish future updates */
    refresh: ManagedCredentialRefreshReceipt;
};

/** The `enableRefresh` type carried by `sendBoost` options (`undefined` when absent). */
type EnableRefreshOf<Options> = Options extends object
    ? 'enableRefresh' extends keyof Options
        ? Options extends { enableRefresh?: infer Enabled }
            ? Enabled
            : undefined
        : undefined
    : undefined;

/**
 * Resolves the `sendBoost` return type from the (const-inferred) options type.
 *
 * - legacy `boolean` options, omitted options, and object options without
 *   `enableRefresh` keep the historical `string` result.
 * - literal `enableRefresh: true` returns the refreshable-issuance result.
 * - anything that may be `true` at runtime (a `boolean`, an optional property, or a
 *   union of option shapes) degrades to the union of both shapes.
 */
export type SendBoostResultFor<Options> = [EnableRefreshOf<Options>] extends [true]
    ? SendBoostRefreshResult
    : true extends EnableRefreshOf<Options>
      ? string | SendBoostRefreshResult
      : string;

/**
 * `send` input extended with the LC-2345 holder-mode `encryption` field. A local
 * intersection rather than a `@learncard/types` edit, because today the field is
 * validated and enforced entirely client-side (rejected for inbox recipients,
 * `signedCredential`, and servers that don't return `recipientKeyIds`).
 */
export type SendBoostInputWithEncryption = SendBoostInput & {
    /**
     * `'holder'` requests student-only encryption: the SDK signs and encrypts
     * locally so the server never receives plaintext. Requires `refresh: true` and a
     * profile or DID recipient. Defaults to `'network'`.
     */
    encryption?: 'network' | 'holder';
};

/** Options for {@link LearnCardNetworkPluginMethods.publishHolderEncryptedRefreshable}. */
export type PublishHolderEncryptedRefreshableOptions = {
    /** Applied locally with the same templating `send` uses; never sent to the server. */
    templateData?: Record<string, unknown>;
    /** Replaces server-inferred materiality: the server cannot compare encrypted content across versions. */
    notify: boolean;
    updateSummary?: string;
    updateReason?: CredentialRefreshUpdateReason;
    idempotencyKey?: string;
};

/** @group LearnCardNetwork Plugin */
export type LearnCardNetworkPluginDependentMethods = {
    getDidAuthVp: (options?: ProofOptions) => Promise<VP | string>;
    issueCredential: (
        credential: UnsignedVC,
        signingOptions?: Partial<ProofOptions>
    ) => Promise<VC>;
    clearDidWebCache?: () => Promise<void>;
    createDagJwe: (cleartext: any, recipients: string[]) => Promise<JWE>;
    /** Encrypts only to explicit recipients, without adding the caller. */
    createDagJweExact?: <T>(cleartext: T, recipients: string[]) => Promise<JWE>;
    decryptDagJwe: (jwe: JWE, jwks: any[]) => Promise<any>;
    resolveDid: (did: string) => Promise<DidDocument>;
};

/** @group LearnCardNetwork Plugin */
export type LearnCardNetworkPluginMethods = {
    /**
     * Publish opted-in, publisher-supplied metadata bound to an encrypted presentation URI.
     * Provide an owned preview ID and the same URI to refresh it; its URI cannot be rebound.
     * A missing or mismatched refresh returns NOT_FOUND. This does not verify the credential or issuer.
     * Returns an opaque UUID; public lookup also requires the matching share URI.
     */
    publishCredentialSharePreview: (preview: PublishCredentialSharePreview) => Promise<string>;
    /** Remove an owned preview; returns false if absent/unowned. Social copies may persist. */
    deleteCredentialSharePreview: (id: string) => Promise<boolean>;
    createProfile: (
        profile: Omit<LCNProfile, 'did' | 'isServiceProfile'> & { authToken?: string }
    ) => Promise<string>;
    createServiceProfile: (
        profile: Omit<LCNProfile, 'did' | 'isServiceProfile'>
    ) => Promise<string>;
    createManagedProfile: (profile: Omit<LCNProfile, 'did'>) => Promise<string>;
    createProfileManager: (profile: Omit<LCNProfileManager, 'id' | 'created'>) => Promise<string>;
    createChildProfileManager: (
        parentUri: string,
        profile: Omit<LCNProfileManager, 'id' | 'created'>
    ) => Promise<string>;
    createManagedServiceProfile: (
        profile: Omit<LCNProfile, 'did' | 'isServiceProfile'>
    ) => Promise<string>;
    getAvailableProfiles: (
        options?: Partial<PaginationOptionsType> & { query?: LCNProfileQuery }
    ) => Promise<PaginatedLCNProfilesAndManagers>;
    getManagedProfiles: (
        options?: Partial<PaginationOptionsType> & { query?: LCNProfileQuery }
    ) => Promise<PaginatedLCNProfiles>;
    /**
     * Returns a new LearnCard instance whose network plugin sends every request with the
     * `X-LearnCard-Act-As` header set to `profileId`, asking the server to swap the acting
     * profile for the duration of each request. Token scope is unchanged; the server responds
     * `403` if the caller doesn't manage `profileId`, or if an API token's grant doesn't cover
     * it. The original instance (and its headers) is left untouched.
     */
    actAs: (profileId: string) => Promise<ActingLearnCard>;
    claimPendingGuardianLinks: () => Promise<
        Array<{ childProfileId: string; childDisplayName: string; managerId: string | null }>
    >;
    getMyManagedChildren: () => Promise<LCNProfile[]>;
    getMyGuardians: () => Promise<LCNProfile[]>;
    removeManagesRelationship: (profileId: string) => Promise<boolean>;
    getManagedServiceProfiles: (
        options: Partial<PaginationOptionsType> & { id?: string }
    ) => Promise<PaginatedLCNProfiles>;
    updateProfile: (
        profile: Partial<Omit<LCNProfile, 'did' | 'isServiceProfile'>>
    ) => Promise<boolean>;
    updateProfileManagerProfile: (
        manager: Partial<Omit<LCNProfileManager, 'id' | 'created'>>
    ) => Promise<boolean>;
    deleteProfile: () => Promise<boolean>;
    getProfile: (profileId?: string) => Promise<LCNVisibleProfile | undefined>;
    getProfileManagerProfile: (id?: string) => Promise<LCNProfileManager | undefined>;
    searchProfiles: (
        profileId?: string,
        options?: {
            limit?: number;
            includeSelf?: boolean;
            includeConnectionStatus?: boolean;
            includeServiceProfiles?: boolean;
        }
    ) => Promise<(LCNVisibleProfile & { connectionStatus?: LCNProfileConnectionStatusEnum })[]>;
    connectWith: (profileId: string) => Promise<boolean>;
    connectWithExpiredInvite: (profileId: string) => Promise<boolean>;
    connectWithInvite: (profileId: string, challenge: string) => Promise<boolean>;
    cancelConnectionRequest: (profileId: string) => Promise<boolean>;
    disconnectWith: (profileId: string) => Promise<boolean>;
    acceptConnectionRequest: (id: string) => Promise<boolean>;
    getPendingConnectionPrompts: () => Promise<LCNConnectionPrompt[]>;
    getConnectionPromptStatus: (promptId: string) => Promise<LCNConnectionPromptActionResult>;
    skipConnectionPrompt: (promptId: string) => Promise<LCNConnectionPromptActionResult>;
    connectWithConnectionPrompt: (promptId: string) => Promise<LCNConnectionPromptActionResult>;
    /** @deprecated Use getPaginatedConnections */
    getConnections: () => Promise<LCNVisibleProfile[]>;
    getPaginatedConnections: (
        options?: PaginationOptionsType
    ) => Promise<PaginatedVisibleLCNProfiles>;
    /** @deprecated Use getPaginatedPendingConnections */
    getPendingConnections: () => Promise<LCNVisibleProfile[]>;
    getPaginatedPendingConnections: (
        options?: PaginationOptionsType
    ) => Promise<PaginatedVisibleLCNProfiles>;
    /** @deprecated Use getPaginatedConnectionRequests */
    getConnectionRequests: () => Promise<LCNVisibleProfile[]>;
    getPaginatedConnectionRequests: (
        options?: PaginationOptionsType
    ) => Promise<PaginatedVisibleLCNProfiles>;
    generateInvite: (
        challenge?: string,
        expiration?: number,
        maxUses?: number
    ) => Promise<{ profileId: string; challenge: string; expiresIn: number | null }>;

    listInvites: () => Promise<
        {
            challenge: string;
            expiresIn: number | null;
            usesRemaining: number | null;
            maxUses: number | null;
        }[]
    >;

    invalidateInvite: (challenge: string) => Promise<boolean>;

    /**
     * LC-2187 authenticated owner share-link methods. All owner identity and
     * namespace binding is derived server-side from the authenticated session;
     * no caller-supplied owner/namespace/object authority is accepted.
     */
    createShareLink: (input: CreateShareLinkInput) => Promise<ShareLinkOwnerCommitOutput>;
    putShareLinkAttachmentChunk: (input: PutShareLinkAttachmentChunkInput) => Promise<{ ok: true }>;
    deleteShareLinkAttachmentChunks: (
        input: DeleteShareLinkAttachmentChunksInput
    ) => Promise<{ ok: boolean }>;
    getShareLinkAttachmentChunk: (
        input: GetShareLinkAttachmentChunkInput
    ) => Promise<ShareLinkAttachmentChunkOutput>;
    updateShareLink: (input: UpdateShareLinkInput) => Promise<ShareLinkOwnerCommitOutput>;
    revokeShareLink: (input: {
        id: string;
        expectedVersion?: number;
        clientRequestId?: string;
    }) => Promise<ShareLinkOwnerCommitOutput>;
    getShareLink: (id: string) => Promise<ShareLinkOwnerStatusOutput>;
    getShareLinkOperationStatus: (
        input: ShareLinkOperationKeyInput
    ) => Promise<ShareLinkOwnerStatusOutput>;
    retryShareLinkOperation: (
        input: ShareLinkOperationKeyInput
    ) => Promise<ShareLinkOwnerStatusOutput>;
    getShareLinkRecovery: (id: string) => Promise<ShareLinkOwnerRecoveryOutput>;
    getShareLinkOwnerContent: (id: string) => Promise<ShareLinkOwnerContentOutput>;

    /**
     * Bounded, newest-first owner share list. Scope (namespace/owner) is derived
     * server-side from the authenticated session; the input carries only a
     * bounded `limit` and an opaque ordering cursor. Ineligible/unknown owners
     * never receive `viewCount`/`lastViewedAt`.
     */
    listShareLinks: (input: ListShareLinksInput) => Promise<PaginatedShareLinks>;

    /**
     * LC-2187 PUBLIC (anonymous) share-link methods. These require no
     * authentication and no profile: namespace/owner are derived server-side
     * from trusted configuration and the committed share. `resolveShareLink`
     * returns metadata only and never counts; `getShareLinkContent` returns the
     * guarded ciphertext envelope plus a uniformly shaped opaque receipt;
     * `acknowledgeShareLinkView` always resolves to `{ ok: true }`.
     */
    resolveShareLink: (id: string, passcode?: string) => Promise<ShareLinkPublicState>;
    getShareLinkContent: (id: string, passcode?: string) => Promise<ShareLinkPublicContentView>;
    acknowledgeShareLinkView: (receipt: string) => Promise<AcknowledgeViewOutput>;
    registerClrEndorsementShare: (input: RegisterClrEndorsementShareInput) => Promise<{ ok: true }>;
    getVisibleClrEndorsements: (input: GetVisibleClrEndorsementsInput) => Promise<string[]>;
    getVisibleClrEndorsementCounts: (
        input: GetVisibleClrEndorsementCountsInput
    ) => Promise<VisibleClrEndorsementCounts>;
    setClrEndorsementVisibility: (input: SetClrEndorsementVisibilityInput) => Promise<{ ok: true }>;
    getOwnedClrEndorsementVisibility: (targetId: string) => Promise<string[]>;

    blockProfile: (profileId: string) => Promise<boolean>;
    unblockProfile: (profileId: string) => Promise<boolean>;
    getBlockedProfiles: () => Promise<LCNVisibleProfile[]>;

    sendCredential: (
        profileId: string,
        vc: UnsignedVC | VC,
        metadataOrEncrypt?: Record<string, unknown> | boolean,
        encrypt?: boolean
    ) => Promise<string>;
    acceptCredential: (
        uri: string,
        options?: {
            skipNotification?: boolean;
            metadata?: Record<string, unknown>;
        }
    ) => Promise<boolean>;
    getReceivedCredentials: (from?: string) => Promise<SentCredentialInfo[]>;
    getRevokedCredentials: () => Promise<string[]>;
    /** With a recipient and getEndorsementRequestDigest result, return only that request's delivery. */
    getSentCredentials: (
        to?: string,
        endorsementRequestId?: string
    ) => Promise<SentCredentialInfo[]>;
    getIncomingCredentials: (from?: string) => Promise<SentCredentialInfo[]>;
    deleteCredential: (uri: string) => Promise<boolean>;

    sendPresentation: (
        profileId: string,
        vp: VP,
        metadataOrEncrypt?: Record<string, unknown> | boolean,
        encrypt?: boolean
    ) => Promise<string>;
    acceptPresentation: (uri: string) => Promise<boolean>;
    getReceivedPresentations: (from?: string) => Promise<SentCredentialInfo[]>;
    getSentPresentations: (to?: string) => Promise<SentCredentialInfo[]>;
    getIncomingPresentations: (from?: string) => Promise<SentCredentialInfo[]>;
    deletePresentation: (uri: string) => Promise<boolean>;

    createBoost: (
        credential: VC | UnsignedVC,
        metadata?: Partial<Omit<Boost, 'uri'>> & {
            skills?: { frameworkId: string; id: string; proficiencyLevel?: number }[];
        }
    ) => Promise<string>;
    createChildBoost: (
        parentUri: string,
        credential: VC | UnsignedVC,
        metadata?: Partial<Omit<Boost, 'uri'>> & {
            skills?: { frameworkId: string; id: string; proficiencyLevel?: number }[];
        }
    ) => Promise<string>;
    getBoost: (uri: string) => Promise<Boost & { boost: UnsignedVC }>;
    getBoostSkills: (uri: string) => Promise<(SkillType & { proficiencyLevel?: number })[]>;
    getBoostFrameworks: (
        uri: string,
        options?: { limit?: number; cursor?: string | null; query?: SkillFrameworkQuery }
    ) => Promise<PaginatedSkillFrameworksType>;
    getSkillsAvailableForBoost: (uri: string) => Promise<
        {
            framework: SkillFrameworkType;
            skills: Omit<SkillType, 'createdAt' | 'updatedAt'>[];
        }[]
    >;
    searchSkillsAvailableForBoost: (
        uri: string,
        query: SkillQuery,
        options?: { limit?: number; cursor?: string | null }
    ) => Promise<{ records: SkillType[]; hasMore: boolean; cursor: string | null }>;
    /** @deprecated Use getPaginatedBoosts */
    getBoosts: (query?: BoostQuery) => Promise<{ name?: string; uri: string }[]>;
    getPaginatedBoosts: (
        options?: PaginationOptionsType & { query?: BoostQuery; exclude?: BoostExclusion }
    ) => Promise<PaginatedBoostsType>;
    countBoosts: (query?: BoostQuery) => Promise<number>;
    getBoostChildren: (
        uri: string,
        options?: PaginationOptionsType & { query?: BoostQuery; numberOfGenerations?: number }
    ) => Promise<PaginatedBoostsType>;
    countBoostChildren: (
        uri: string,
        options?: { query?: BoostQuery; numberOfGenerations?: number }
    ) => Promise<number>;
    getBoostSiblings: (
        uri: string,
        options?: PaginationOptionsType & { query?: BoostQuery }
    ) => Promise<PaginatedBoostsType>;
    countBoostSiblings: (uri: string, options?: { query?: BoostQuery }) => Promise<number>;
    getFamilialBoosts: (
        uri: string,
        options?: PaginationOptionsType & {
            query?: BoostQuery;
            parentGenerations?: number;
            childGenerations?: number;
            includeExtendedFamily?: boolean;
        }
    ) => Promise<PaginatedBoostsType>;
    countFamilialBoosts: (
        uri: string,
        options?: {
            query?: BoostQuery;
            parentGenerations?: number;
            childGenerations?: number;
            includeExtendedFamily?: boolean;
        }
    ) => Promise<number>;
    getBoostParents: (
        uri: string,
        options?: PaginationOptionsType & {
            query?: BoostQuery;
            numberOfGenerations?: number;
        }
    ) => Promise<PaginatedBoostsType>;
    countBoostParents: (
        uri: string,
        options?: { query?: BoostQuery; numberOfGenerations?: number }
    ) => Promise<number>;
    makeBoostParent: (uris: { parentUri: string; childUri: string }) => Promise<boolean>;
    removeBoostParent: (uris: { parentUri: string; childUri: string }) => Promise<boolean>;
    /** @deprecated Use getPaginatedBoostRecipients */
    getBoostRecipients: (
        uri: string,
        limit?: number,
        skip?: number,
        includeUnacceptedBoosts?: boolean
    ) => Promise<BoostRecipientInfo[]>;
    getPaginatedBoostRecipients: (
        uri: string,
        limit?: number,
        cursor?: string,
        includeUnacceptedBoosts?: boolean,
        query?: LCNProfileQuery
    ) => Promise<PaginatedBoostRecipientsType>;
    getPaginatedBoostRecipientsWithChildren: (
        uri: string,
        limit?: number,
        cursor?: string,
        includeUnacceptedBoosts?: boolean,
        boostQuery?: BoostQuery,
        profileQuery?: LCNProfileQuery,
        numberOfGenerations?: number
    ) => Promise<PaginatedBoostRecipientsWithChildrenType>;
    countBoostRecipientsWithChildren: (
        uri: string,
        includeUnacceptedBoosts?: boolean,
        boostQuery?: BoostQuery,
        profileQuery?: LCNProfileQuery,
        numberOfGenerations?: number
    ) => Promise<number>;
    countBoostRecipients: (uri: string, includeUnacceptedBoosts?: boolean) => Promise<number>;
    getConnectedBoostRecipients: (
        uri: string,
        options?: {
            limit?: number;
            cursor?: string;
            includeUnacceptedBoosts?: boolean;
            query?: LCNProfileQuery;
        }
    ) => Promise<PaginatedBoostRecipientsType>;
    countConnectedBoostRecipients: (
        uri: string,
        includeUnacceptedBoosts?: boolean
    ) => Promise<number>;
    getBoostChildrenProfileManagers: (
        uri: string,
        options?: Partial<PaginationOptionsType> & { query?: LCNProfileManagerQuery }
    ) => Promise<PaginatedLCNProfileManagers>;
    updateBoost: (
        uri: string,
        updates: Partial<Omit<Boost, 'uri'>> & {
            skills?: { frameworkId: string; id: string; proficiencyLevel?: number }[];
        },
        credential?: UnsignedVC | VC
    ) => Promise<boolean>;
    attachFrameworkToBoost: (boostUri: string, frameworkId: string) => Promise<boolean>;
    detachFrameworkFromBoost: (boostUri: string, frameworkId: string) => Promise<boolean>;
    alignBoostSkills: (
        boostUri: string,
        skills: { frameworkId: string; id: string; proficiencyLevel?: number }[]
    ) => Promise<boolean>;
    deleteBoost: (uri: string) => Promise<boolean>;
    getBoostAdmins: (
        uri: string,
        options?: Partial<PaginationOptionsType> & { includeSelf?: boolean }
    ) => Promise<PaginatedVisibleLCNProfiles>;
    getBoostPermissions: (uri: string, profileId?: string) => Promise<BoostPermissions>;
    updateBoostPermissions: (
        uri: string,
        updates: Partial<Omit<BoostPermissions, 'role'>>,
        profileId?: string
    ) => Promise<boolean>;
    addBoostAdmin: (uri: string, profileId: string) => Promise<boolean>;
    removeBoostAdmin: (uri: string, profileId: string) => Promise<boolean>;
    allocateCredentialStatus: (options?: {
        statusPurposes?: BitstringCredentialStatusPurpose[];
        listSize?: number;
    }) => Promise<BitstringCredentialStatusEntry[]>;

    // Managed Credential Refresh (LC-2117 / LC-2135 / LC-2136)

    /**
     * Allocates an unguessable managed refresh service for a credential BEFORE it is
     * signed. The returned `refreshService` descriptor must be injected into the
     * unsigned credential so it becomes part of the signed payload; `credentialId`
     * binds the allocation to the credential's stable ID.
     */
    allocateCredentialRefresh: (
        input: AllocateCredentialRefreshInput
    ) => Promise<AllocateCredentialRefreshResult>;
    /**
     * Binds a signed credential to its allocated refresh aggregate. The plaintext VC is
     * verified server-side and persisted only as a holder-encrypted JWE — the issuer
     * and the service never retain a readable copy. When the credential was issued from
     * a boost, pass `boostUri` so the stored instance stays linked INSTANCE_OF the
     * boost for canonical recipient management (including revocation).
     */
    sendRefreshableCredential: (
        refreshId: string,
        credential: VC,
        boostUri?: string,
        skipNotification?: boolean
    ) => Promise<string>;
    /**
     * Publishes a new immutable version of a refreshable credential and atomically
     * advances the refresh head. Issuer-signed mode takes a fully signed VC;
     * signing-authority mode takes updated unsigned claims plus an authorized signing
     * authority.
     */
    publishCredentialRefresh: (
        input: PublishCredentialRefreshInput
    ) => Promise<PublishCredentialRefreshResult>;
    /**
     * Holder-mode (LC-2345) counterpart of `publishCredentialRefresh`: builds and
     * signs a new version locally from `receipt`'s bindings, encrypts it exactly to
     * the current holder + manager recipients, and sends only the ciphertext
     * handoff. Rejects when local signing is unavailable.
     */
    publishHolderEncryptedRefreshable: (
        receipt: ManagedCredentialRefreshReceipt,
        credential: UnsignedVC,
        options: PublishHolderEncryptedRefreshableOptions
    ) => Promise<PublishCredentialRefreshResult>;
    /**
     * Cursor-paginated, metadata-only issuer audit history for a managed refresh.
     * Never includes credential bodies or encrypted payloads.
     */
    getCredentialRefreshHistory: (
        input: GetCredentialRefreshHistoryInput
    ) => Promise<GetCredentialRefreshHistoryResult>;
    /** Read the authenticated public binding for a pending managed delivery. */
    getCredentialRefreshReceipt: (
        input: GetCredentialRefreshReceiptInput
    ) => Promise<CredentialRefreshReceipt | null>;
    revokeBoostRecipient: (
        boostUri: string,
        recipientProfileId: string,
        credentialUri?: string
    ) => Promise<boolean>;
    suspendBoostRecipient: (
        boostUri: string,
        recipientProfileId: string,
        credentialUri?: string
    ) => Promise<boolean>;
    unsuspendBoostRecipient: (
        boostUri: string,
        recipientProfileId: string,
        credentialUri?: string
    ) => Promise<boolean>;
    /**
     * Sends a boost credential to a recipient profile.
     *
     * **Return shape (opt-in):** legacy callers (boolean options, omitted options, or
     * object options without `enableRefresh`) receive the issued credential URI as a
     * `string`, exactly as before. Passing literal `{ enableRefresh: true }` opts into
     * managed refresh and returns `{ credentialUri, refresh }` instead, where `refresh`
     * is the issuance receipt needed to publish future versions (see
     * `publishCredentialRefresh`). Options whose `enableRefresh` may be `true` at runtime
     * (a `boolean`, or a variable typed `SendBoostNetworkOptions`) degrade the result to
     * `string | { credentialUri, refresh }`.
     */
    sendBoost: <const Options extends boolean | SendBoostNetworkOptions | undefined = undefined>(
        profileId: string,
        boostUri: string,
        options?: Options
    ) => Promise<SendBoostResultFor<Options>>;

    registerSigningAuthority: (endpoint: string, name: string, did: string) => Promise<boolean>;
    getRegisteredSigningAuthorities: () => Promise<LCNSigningAuthorityForUserType[]>;
    getRegisteredSigningAuthority: (
        endpoint: string,
        name: string
    ) => Promise<LCNSigningAuthorityForUserType | undefined>;
    setPrimaryRegisteredSigningAuthority: (endpoint: string, name: string) => Promise<boolean>;
    getPrimaryRegisteredSigningAuthority: () => Promise<LCNSigningAuthorityForUserType | undefined>;

    generateClaimLink: (
        boostUri: string,
        claimLinkSA: LCNBoostClaimLinkSigningAuthorityType,
        options?: LCNBoostClaimLinkOptionsType,
        challenge?: string
    ) => Promise<{ boostUri: string; challenge: string }>;
    claimBoostWithLink: (
        boostUri: string,
        challenge: string,
        requestId?: string
    ) => Promise<string>;
    /** Reconcile a prior claim over POST; may finish acceptance/accounting but never signs again. */
    getClaimBoostWithLinkStatus: (
        boostUri: string,
        challenge: string,
        requestId: string
    ) => Promise<ClaimLinkRequestStatus>;

    send: (input: SendBoostInputWithEncryption) => Promise<SendResponse>;

    createContract: (contract: {
        referralProgram?: string;
        contract: ConsentFlowContract;
        reasonForAccessing?: string;
        needsGuardianConsent?: boolean;
        redirectUrl?: string;
        frontDoorBoostUri?: string;
        name: string;
        subtitle?: string;
        description?: string;
        image?: string;
        expiresAt?: string;
        writers?: string[];
        recipients?: string[];
        autoboosts?: AutoBoostConfig[];
    }) => Promise<string>;
    /**
     * Updates a live request at the same URI, or previews it without saving.
     * Scope maps merge with the current request. Set an entry to null to remove it;
     * expiresAt: null clears expiry. AutoBoost and writer arrays replace their lists.
     * Pass expectedVersion from the original draft to reject intervening publications.
     * @example
     * await learnCard.invoke.updateContract(uri, {
     *     read: { credentials: { categories: {
     *         Transcript: { required: true, reason: 'to calculate your GPA' },
     *     } } },
     * }, { reason: 'We added transcripts so we can show your GPA on your résumé.' });
     */
    updateContract: (
        uri: string,
        changes: ConsentFlowContractChanges & NonNullable<ConsentFlowContractChanges['contract']>,
        options?: {
            reason?: string;
            reconsentDeadline?: string;
            dryRun?: boolean;
            expectedVersion?: number;
            referralAudience?: ReferralAudienceContractUpdate;
        }
    ) => Promise<ConsentFlowContractUpdateResult>;
    reconcileReferralAudience: (input: ReferralAudienceInput) => Promise<ReferralAudienceResult>;
    addContractRecipient: (contractUri: string, recipient: string) => Promise<boolean>;
    removeContractRecipient: (contractUri: string, recipient: string) => Promise<boolean>;
    /** Gets the current request, including its version.
     * @example const contract = await learnCard.invoke.getContract(uri);
     */
    getContract: (uri: string) => Promise<ConsentFlowContractDetails>;
    /** Lists a request's saved versions, newest first.
     * @example const versions = await learnCard.invoke.getContractVersions(uri);
     */
    getContractVersions: (uri: string) => Promise<ConsentFlowContractVersion[]>;
    /** Checks a user's access state and provides a review link when approval is needed.
     * @example const { needsReconsent, reviewUrl } = await learnCard.invoke.getConsentStatus(uri, profileId);
     */
    getConsentStatus: (uri: string, profileId: string) => Promise<ConsentFlowConsentStatus>;
    getContracts: (
        options?: Partial<PaginationOptionsType> & { query?: ConsentFlowContractQuery }
    ) => Promise<PaginatedConsentFlowContracts>;
    deleteContract: (uri: string) => Promise<boolean>;
    getConsentFlowData: (
        uri: string,
        options?: Partial<PaginationOptionsType> & { query?: ConsentFlowDataQuery }
    ) => Promise<PaginatedConsentFlowData>;
    /** Provision a new recipient, or opt in an existing managed organization before first consent. */
    createReadableDeliveryRecipient: (
        input: CreateReadableDeliveryRecipient
    ) => Promise<ReadableDeliveryRecipient>;
    /** Disable future readable API calls and remove the agent from new encryption. */
    disableReadableDelivery: (profileId: string) => Promise<boolean>;
    /** Requires both contracts-data:read and contracts-data:decrypt. */
    getReadableDeliveryData: (input: ReadableDeliveryReadInput) => Promise<ReadableDeliveryPage>;
    getConsentFlowDataForDid: (
        did: string,
        options?: Partial<PaginationOptionsType> & { query?: ConsentFlowDataForDidQuery }
    ) => Promise<PaginatedConsentFlowDataForDid>;
    getAllConsentFlowData: (
        query?: ConsentFlowDataQuery,
        options?: Partial<PaginationOptionsType>
    ) => Promise<PaginatedConsentFlowData>;
    writeCredentialToContract: (
        did: string,
        contractUri: string,
        credential: VC | JWE,
        boostUri: string,
        options?: {
            /** LC-2423: 'suggest' lands it for the holder to accept even where the app may write. */
            mode?: 'suggest';
            /** Require this external consent revision/hash at the locked delivery gate. */
            expectedExternalGrant?: ConsentFlowExternalGrantExpectation;
        }
    ) => Promise<string>;

    consentToContract: (
        uri: string,
        terms: {
            terms: ConsentFlowTerms;
            expiresAt?: string;
            oneTime?: boolean;
            audienceVersion?: number;
            /** Bind acceptance to the pending referral the learner reviewed. */
            expectedRequestId?: string;
        },
        recipientToken?: string
    ) => Promise<{ termsUri: string; redirectUrl?: string }>;
    getConsentedContracts: (
        options?: Partial<PaginationOptionsType> & { query?: ConsentFlowTermsQuery }
    ) => Promise<PaginatedConsentFlowTerms>;
    updateContractTerms: (
        uri: string,
        terms: {
            terms: ConsentFlowTerms;
            expiresAt?: string;
            oneTime?: boolean;
            audienceVersion?: number;
        }
    ) => Promise<boolean>;
    /** Accepts the reviewed update using the user's selected data.
     * @example await learnCard.invoke.acceptContractUpdate(termsUri, { version: 2, terms, audienceVersion: currentContract.audienceVersion });
     */
    acceptContractUpdate: (
        termsUri: string,
        update: { version: number; terms: ConsentFlowTerms; audienceVersion?: number }
    ) => Promise<boolean>;
    withdrawConsent: (uri: string) => Promise<boolean>;
    getConsentFlowTransactions: (
        uri: string,
        options?: Partial<PaginationOptionsType> & { query?: ConsentFlowTransactionsQuery }
    ) => Promise<PaginatedConsentFlowTransactions>;
    getHolderExportMetadata: () => Promise<HolderExportMetadata>;
    getCredentialsForContract: (
        termsUri: string,
        options?: Partial<PaginationOptionsType> & { includeReceived?: boolean }
    ) => Promise<PaginatedContractCredentials>;
    getConsentFlowCredentials: (
        options?: Partial<PaginationOptionsType> & {
            includeReceived?: boolean;
            /** LC-2423: defaults to direct writes; 'suggest' lists pending suggestions. */
            actions?: Array<'write' | 'suggest'>;
        }
    ) => Promise<PaginatedContractCredentials>;

    /** LC-2423: dismiss a credential a contract app suggested. */
    dismissContractSuggestion: (credentialUri: string) => Promise<boolean>;

    verifyConsent: (uri: string, profileId: string) => Promise<boolean>;

    /** Reserve a clock-independent revision for a new profile answer before preparing it for consent. */
    reserveProfileFieldRevision: () => Promise<number>;

    syncCredentialsToContract: (
        termsUri: string,
        categories: Record<string, string[]>,
        audienceVersion?: number,
        /** Require current category-wide consent for automatic delivery. Omit for explicit selections. */
        automatic?: boolean,
        /** Source generations for automatically synchronized profile fields. */
        fieldGenerations?: Record<string, string>
    ) => Promise<boolean>;
    /**
     * Attach one encrypted outcome to this referral's audience only.
     * Pass the audienceVersion the learner reviewed. Omitting it snapshots the server's
     * current version, not the audience previously reviewed by the caller.
     * Returns false when this URI is already attached; at most 100 outcomes may be selected.
     */
    attachReferralOutcome: (
        termsUri: string,
        uri: string,
        audienceVersion?: number
    ) => Promise<boolean>;
    /**
     * Remove a previously attached outcome from this referral.
     * Pass the reviewed audienceVersion to reject intervening audience changes.
     * Returns false when the URI is already absent.
     */
    detachReferralOutcome: (
        termsUri: string,
        uri: string,
        audienceVersion?: number
    ) => Promise<boolean>;

    deleteCredentialFromAllContracts: (deletedUris: string[]) => Promise<{
        contractsUpdated: number;
        removedSharedUris: number;
    }>;

    /**
     * Sends one attributed request to a profile (`targetProfileId`) or to an email address
     * (`targetEmail`); pass exactly one. An identical pending retry returns the same request ID.
     * A send to an email always answers `pending`, whether or not the email has an account.
     */
    sendContractRequest: (request: SendContractRequest) => Promise<SendContractRequestResult>;
    /** Reads one request by the ID that sendContractRequest returned. */
    getContractRequest: (contractUri: string, requestId: string) => Promise<ContractRequest>;
    /** Target-only denial preserves the request and its referral reference. */
    denyContractRequest: (contractUri: string, requestId?: string) => Promise<boolean>;

    sendAiInsightsContractRequest: (
        contractUri: string,
        targetProfileId: string,
        shareLink: string
    ) => Promise<boolean>;

    sendAiInsightShareRequest: (
        targetProfileId: string,
        shareLink: string,
        childProfileId?: string
    ) => Promise<boolean>;

    /** Compatibility array: follows pages, falling back to the legacy array only if paging is unavailable. */
    getContractSentRequests: (contractUri: string) => Promise<ContractSentRequest[]>;

    /** Send order; default 25, maximum 200. Email requests omit `profile` until accepted. */
    getPaginatedContractSentRequests: (
        contractUri: string,
        options?: { limit?: number; cursor?: string }
    ) => Promise<PaginatedContractSentRequests>;

    getRequestStatusForProfile: (
        targetProfileId: string,
        contractId?: string,
        contractUri?: string,
        requestId?: string
    ) => Promise<ConsentFlowContractRequestForProfile | null>;

    getAllContractRequestsForProfile: (targetProfileId: string) => Promise<
        (ConsentFlowContractRequestForProfile & {
            contract: ConsentFlowContract & {
                uri: string;
                name?: string;
                image?: string;
                description?: string;
            };
        })[]
    >;

    getSharedInsightsRequestsForProfile: (targetProfileId: string) => Promise<
        {
            profile: LCNProfile;
            status: 'pending' | 'accepted' | 'denied' | null;
            readStatus?: 'unseen' | 'seen' | null;
        }[]
    >;

    forwardContractRequestToProfile: (
        parentProfileId: string,
        targetProfileId: string,
        contractUri?: string
    ) => Promise<boolean>;

    markContractRequestAsSeen: (
        contractUri: string,
        targetProfileId: string,
        requestId?: string
    ) => Promise<boolean>;
    /** Cancel by target profile ID (a string) or by request ID (`{ requestId }`). */
    cancelContractRequest: (
        contractUri: string,
        target: string | { requestId: string }
    ) => Promise<boolean>;
    /**
     * Snapshot of a contract's current connections (consenters whose terms are live,
     * needs_reconsent or suspended, and not expired). Owner or data recipient only.
     * Pair it with getIntegrationEvents: read latestCursor, take the snapshot, then follow the feed.
     */
    getContractConnections: (
        contractUri: string,
        options?: { limit?: number; cursor?: string }
    ) => Promise<PaginatedContractConnections>;

    addDidMetadata: (metadata: Partial<DidDocument>) => Promise<boolean>;
    getDidMetadata: (id: string) => Promise<Partial<DidDocument> | undefined>;
    getMyDidMetadata: () => Promise<Array<Partial<DidDocument> & { id: string }>>;
    updateDidMetadata: (id: string, updates: Partial<DidDocument>) => Promise<boolean>;
    deleteDidMetadata: (id: string) => Promise<boolean>;

    createClaimHook: (hook: ClaimHook) => Promise<string>;
    getClaimHooksForBoost: (
        options: Partial<PaginationOptionsType> & { uri: string; query?: ClaimHookQuery }
    ) => Promise<PaginatedClaimHooksType>;
    deleteClaimHook: (id: string) => Promise<boolean>;

    addAuthGrant: (authGrant: Partial<AuthGrantType>) => Promise<string>;
    getAuthGrant: (id: string) => Promise<Partial<AuthGrantType> | undefined>;
    getAuthGrants: (
        options?: Partial<PaginationOptionsType> & { query?: AuthGrantQuery }
    ) => Promise<Partial<AuthGrantType>[] | undefined>;
    deleteAuthGrant: (id: string) => Promise<boolean>;
    updateAuthGrant: (id: string, updates: Partial<AuthGrantType>) => Promise<boolean>;
    revokeAuthGrant: (id: string) => Promise<boolean>;
    getAPITokenForAuthGrant: (id: string) => Promise<string>;

    /** Use a Recognition draft API token scoped to the requested template. */
    draftRecognition: (input: RecognitionDraftInput) => Promise<RecognitionDraftReceipt>;
    /** Lists eligible templates scoped to the Recognition draft API token. */
    listRecognitionTemplates: (
        input?: RecognitionTemplateListInput
    ) => Promise<RecognitionTemplateList>;
    /** Read Friday approval settings and available nominations as the organization owner. */
    getRecognitionScheduleApprovalSettings: (
        input?: RecognitionScheduleApprovalSettingsInput,
        signal?: AbortSignal
    ) => Promise<RecognitionScheduleApprovalSettings>;
    /** Save a Friday approval policy against the revision the organization owner reviewed. */
    setRecognitionScheduleApprovalPolicy: (
        input: RecognitionSetScheduleApprovalPolicyInput
    ) => Promise<RecognitionScheduleApprovalPolicyResult>;

    /** Queue 1–100 credentials; workers may start up to a minute later. Use sendCredentialViaInbox for immediate single issuance. */
    sendCredentialsViaInbox: (batch: IssueInboxCredentialBatch) => Promise<InboxBatchReceipt>;
    /** Explicit batch alias for sendCredentialsViaInbox. Returns a durable receipt. */
    sendCredentialBatchViaInbox: (batch: IssueInboxCredentialBatch) => Promise<InboxBatchReceipt>;
    /** Ordered results and disjoint success/failure/unconfirmed counts. `done` includes unconfirmed outcomes.
     * @see https://docs.learncard.com/sdks/learncard-network/universal-inbox-api
     */
    getInboxCredentialBatch: (batchId: string) => Promise<InboxBatchStatus>;
    /** Poll until done with bounded backoff. Abort/timeout stops waiting, not processing. */
    waitForInboxCredentialBatch: (
        batchId: string,
        options?: WaitForInboxCredentialBatchOptions
    ) => Promise<InboxBatchStatus>;
    /** Submit once and wait; persist the receipt with onSubmitted for recovery after timeout. */
    sendCredentialsViaInboxAndWait: (
        batch: IssueInboxCredentialBatch,
        options?: WaitForInboxCredentialBatchOptions & {
            onSubmitted?: (receipt: InboxBatchReceipt) => void | Promise<void>;
        }
    ) => Promise<InboxBatchStatus>;
    /** Issue one credential synchronously, without waiting for the batch dispatcher. */
    sendCredentialViaInbox: (
        issueInboxCredential: IssueInboxCredentialType
    ) => Promise<IssueInboxCredentialResponseType>;
    getMySentInboxCredentials: (
        options?: Partial<PaginationOptionsType> & { query?: InboxCredentialQuery }
    ) => Promise<PaginatedInboxCredentialsType>;

    getInboxCredential: (id: string) => Promise<InboxCredentialType | null>;
    /** Recover and locally decrypt claims for seven days; deduplicate by the stable inbox id. */
    recoverInboxCredentials: (options?: { limit?: number; cursor?: string }) => Promise<{
        records: { id: string; credential: VC; expiresAt: string }[];
        /** Deliveries that could not be decrypted or validated on this page. */
        failed: number;
        hasMore: boolean;
        cursor?: string;
    }>;
    finalizeInboxCredentials: () => Promise<{
        processed: number;
        claimed: number;
        errors: number;
        guardianPending: number;
        verifiableCredentials: VC[];
        deliveries: { id: string; credential: VC }[];
    }>;

    // Guardian Approval
    sendGuardianApprovalEmail: (options: {
        guardianEmail: string;
        ttlHours?: number;
        template?: { id?: string; model?: Record<string, unknown> };
    }) => Promise<{ message: string; approvalUrl: string; status: 'accepted' }>;
    getGuardianApprovalStatus: () => Promise<GuardianApprovalRequestStatus>;
    approveGuardianRequest: (token: string) => Promise<{ message: string }>;
    approveGuardianRequestByPath: (token: string) => Promise<{ message: string }>;
    getGuardianPendingCredential: (token: string) => Promise<{
        inboxCredentialId: string;
        guardianStatus: string;
        issuer: { displayName: string; profileId: string };
        credentialName?: string;
        createdAt: string;
        expiresAt: string;
        canApproveInApp: boolean;
    }>;
    sendGuardianChallenge: (token: string) => Promise<{ message: string }>;
    approveGuardianCredential: (
        token: string,
        otpCode: string
    ) => Promise<{ message: string; alreadyLinked: boolean }>;
    rejectGuardianCredential: (token: string, otpCode: string) => Promise<{ message: string }>;
    approveGuardianCredentialInApp: (inboxCredentialId: string) => Promise<{ success: boolean }>;
    rejectGuardianCredentialInApp: (inboxCredentialId: string) => Promise<{ success: boolean }>;
    addContactMethod: (
        contactMethod: ContactMethodQueryType
    ) => Promise<{ message: string; contactMethodId: string; verificationRequired: boolean }>;
    getMyContactMethods: () => Promise<ContactMethodType[]>;

    setPrimaryContactMethod: (contactMethodId: string) => Promise<{ message: string }>;
    verifyContactMethod: (
        token: string
    ) => Promise<{ message: string; contactMethod: ContactMethodType }>;
    verifyContactMethodWithCredential: (
        proofOfLoginJwt: string
    ) => Promise<{ message: string; contactMethod: ContactMethodType }>;
    removeContactMethod: (contactMethodId: string) => Promise<{ message: string }>;

    // Skills & Skill Frameworks
    syncFrameworkSkills: (input: SyncFrameworkInput) => Promise<FrameworkWithSkills>;
    listSkillTags: (frameworkId: string, skillId: string) => Promise<TagType[]>;
    addSkillTag: (frameworkId: string, skillId: string, tag: AddTagInput) => Promise<TagType[]>;
    removeSkillTag: (
        frameworkId: string,
        skillId: string,
        slug: string
    ) => Promise<{ success: boolean }>;

    createManagedSkillFramework: (
        input: CreateManagedSkillFrameworkInput
    ) => Promise<SkillFrameworkType>;
    createManagedSkillFrameworks: (
        input: CreateManagedSkillFrameworkBatchInput
    ) => Promise<SkillFrameworkType[]>;
    createSkillFramework: (input: LinkProviderFrameworkInputType) => Promise<SkillFrameworkType>;
    listMySkillFrameworks: () => Promise<SkillFrameworkType[]>;
    getAllAvailableFrameworks: (options?: {
        limit?: number;
        cursor?: string | null;
        query?: SkillFrameworkQuery;
    }) => Promise<PaginatedSkillFrameworksType>;
    getSkillFrameworkById: (
        id: string,
        options?: { limit?: number; childrenLimit?: number; cursor?: string | null }
    ) => Promise<FrameworkWithSkills>;
    getBoostsThatUseFramework: (
        frameworkId: string,
        options?: { limit?: number; cursor?: string | null; query?: BoostQuery }
    ) => Promise<PaginatedBoostsType>;
    countBoostsThatUseFramework: (
        frameworkId: string,
        options?: { query?: BoostQuery }
    ) => Promise<{ count: number }>;
    getFrameworkSkillTree: (
        frameworkId: string,
        options?: { rootsLimit?: number; childrenLimit?: number; cursor?: string | null }
    ) => Promise<PaginatedSkillTree>;
    getSkillChildren: (
        frameworkId: string,
        skillId: string,
        options?: { limit?: number; cursor?: string | null }
    ) => Promise<PaginatedSkillTree>;
    searchFrameworkSkills: (
        frameworkId: string,
        query: SkillQuery,
        options?: { limit?: number; cursor?: string | null }
    ) => Promise<{ records: SkillType[]; hasMore: boolean; cursor: string | null }>;
    semanticSearchSkills: (input: SkillSemanticSearchInput) => Promise<SkillSemanticSearchResult>;
    updateSkillFramework: (input: UpdateSkillFrameworkInput) => Promise<SkillFrameworkType>;
    deleteSkillFramework: (id: string) => Promise<{ success: boolean }>;
    replaceSkillFrameworkSkills: (
        input: ReplaceSkillFrameworkSkillsInput
    ) => Promise<ReplaceSkillFrameworkSkillsResult>;
    countSkills: (input: CountSkillsInput) => Promise<CountSkillsResult>;
    getFullSkillTree: (input: GetFullSkillTreeInput) => Promise<GetFullSkillTreeResult>;
    getSkillPath: (input: GetSkillPathInput) => Promise<GetSkillPathResult>;
    getSkillFrameworkAdmins: (frameworkId: string) => Promise<LCNProfile[]>;
    addSkillFrameworkAdmin: (
        frameworkId: string,
        profileId: string
    ) => Promise<{ success: boolean }>;
    removeSkillFrameworkAdmin: (
        frameworkId: string,
        profileId: string
    ) => Promise<{ success: boolean }>;

    getSkill: (frameworkId: string, skillId: string) => Promise<SkillType>;
    createSkill: (input: CreateSkillInput) => Promise<SkillType>;
    createSkills: (input: CreateSkillsBatchInput) => Promise<SkillType[]>;
    updateSkill: (input: UpdateSkillInput) => Promise<SkillType>;
    deleteSkill: (input: DeleteSkillInput) => Promise<{ success: boolean }>;

    // Integrations
    addIntegration: (integration: LCNIntegrationCreateType) => Promise<string>;
    getIntegration: (id: string) => Promise<LCNIntegration | undefined>;
    getIntegrations: (
        options?: Partial<PaginationOptionsType> & { query?: LCNIntegrationQueryType }
    ) => Promise<PaginatedLCNIntegrationsType>;
    countIntegrations: (options?: { query?: LCNIntegrationQueryType }) => Promise<number>;
    updateIntegration: (id: string, updates: LCNIntegrationUpdateType) => Promise<boolean>;
    deleteIntegration: (id: string) => Promise<boolean>;
    /**
     * Sets, replaces or removes (`null`) the webhook URL of an integration. The first time a URL
     * is set, the signing secret is created and returned once in `secret`; store it then, it
     * cannot be read again. Setting a URL also enables contract events. Passing the reviewed
     * URL and secret version in `expected` rejects a stale change with CONFLICT.
     */
    setIntegrationWebhook: (
        id: string,
        webhookUrl: string | null,
        expected?: IntegrationWebhookExpectedConfig
    ) => Promise<IntegrationWebhookRegistration>;
    /**
     * Reads the webhook configuration and delivery health of an integration: URL, state
     * (`active`, `failing`, `disabled`), last success and failure with a fixed failure code,
     * pending and retrying delivery counts, and the secret version. Never a secret.
     */
    getIntegrationWebhook: (id: string) => Promise<IntegrationWebhookStatus>;
    /**
     * Replaces the webhook signing secret and returns the new one once. The secret it replaces
     * stays valid for 24 hours. The first secret comes from setIntegrationWebhook. Passing the
     * reviewed `expected` configuration rejects a stale rotation with CONFLICT.
     */
    rotateIntegrationWebhookSecret: (
        id: string,
        expected?: IntegrationWebhookExpectedConfig
    ) => Promise<IntegrationWebhookSecretRotation>;
    /**
     * Sends one signed `integration.test` event to the integration's webhook URL right away
     * and returns `{ delivered, httpStatus, latencyMs, error }`. Limited to 10 per integration
     * per minute.
     */
    sendIntegrationTestEvent: (id: string) => Promise<IntegrationTestEventResult>;
    /**
     * Reads webhook delivery state for one retained event from an integration associated with the
     * caller. Requires `integrations:read` for API tokens. Returns `null` if the event is missing or
     * expired.
     */
    getIntegrationEventDelivery: (
        id: string,
        eventId: string
    ) => Promise<IntegrationEventDelivery | null>;
    /** Obtain a short-lived proof after the staging service verifies a complete referral test. */
    issueReferralPromotionReceipt: (input: IssueReferralPromotion) => Promise<string>;
    /** Check a production proposal against a receipt from the official staging service. */
    verifyReferralPromotionReceipt: (input: VerifyReferralPromotion) => Promise<boolean>;
    /**
     * Reads the ordered change feed of contract events for an integration. Pass the returned
     * cursor as `since` to continue. A cursor older than the 30-day retention window is
     * rejected with a CONFLICT error whose message starts with `CURSOR_EXPIRED: `.
     */
    getIntegrationEvents: (
        id: string,
        options?: { since?: string; limit?: number }
    ) => Promise<IntegrationEventsResponse>;
    associateListingWithSigningAuthority: (
        listingId: string,
        endpoint: string,
        name: string,
        did: string,
        isPrimary?: boolean
    ) => Promise<boolean>;
    getListingSigningAuthority: (listingId: string) => Promise<
        | {
              endpoint: string;
              name: string;
              did: string;
              isPrimary: boolean;
          }
        | undefined
    >;
    getIntegrationForListing: (listingId: string) => Promise<LCNIntegration | undefined>;

    // App Store
    createAppStoreListing: (
        integrationId: string,
        listing: AppStoreListingCreateType
    ) => Promise<string>;
    getAppStoreListing: (listingId: string) => Promise<AppStoreListing | undefined>;
    updateAppStoreListing: (
        listingId: string,
        updates: AppStoreListingUpdateType
    ) => Promise<boolean>;
    deleteAppStoreListing: (listingId: string) => Promise<boolean>;
    submitAppStoreListingForReview: (listingId: string) => Promise<boolean>;
    unsubmitAppStoreListing: (listingId: string) => Promise<boolean>;
    /** Sends held changes to a live app for review; the live listing is unchanged until approval. */
    submitAppStoreListingUpdate: (listingId: string) => Promise<boolean>;
    withdrawAppStoreListingUpdate: (listingId: string) => Promise<boolean>;
    discardAppStoreListingUpdate: (listingId: string) => Promise<boolean>;
    getListingsForIntegration: (
        integrationId: string,
        options?: Partial<PaginationOptionsType>
    ) => Promise<PaginatedAppStoreListings>;
    countListingsForIntegration: (integrationId: string) => Promise<number>;

    submitAppManifest: (
        integrationId: string,
        manifest: AppManifest
    ) => Promise<{
        version: number;
        manifestHash: string;
        diff: AppManifestDiff | null;
        noop: boolean;
    }>;
    getManifestVersions: (
        integrationId: string,
        options?: { limit?: number; cursor?: string }
    ) => Promise<{
        hasMore: boolean;
        cursor?: string;
        records: Pick<
            AppManifestVersion,
            'id' | 'version' | 'manifestHash' | 'status' | 'createdAt' | 'activatedAt'
        >[];
    }>;
    getManifestVersion: (
        integrationId: string,
        version: number
    ) => Promise<AppManifestVersion | undefined>;
    getManifestDiff: (
        integrationId: string,
        toVersion: number,
        fromVersion?: number
    ) => Promise<AppManifestDiff>;
    applyManifestVersion: (
        integrationId: string,
        version: number,
        listingId?: string
    ) => Promise<{
        applied: boolean;
        /** True when the listing is live and the new version is waiting for review. */
        pendingReview?: boolean;
        version: number;
        reconciled: {
            templatesUpserted: number;
            templatesSkipped: number;
            contractsUpserted: number;
            contractsSkipped: number;
            signingAuthorityEnsured: boolean;
        };
    }>;

    browseAppStore: (options?: {
        limit?: number;
        cursor?: string;
        category?: string;
        promotionLevel?: PromotionLevel;
    }) => Promise<PaginatedAppStoreListings>;
    getPublicAppStoreListing: (listingId: string) => Promise<AppStoreListing | undefined>;
    getPublicAppStoreListingBySlug: (slug: string) => Promise<AppStoreListing | undefined>;
    getAppStoreListingInstallCount: (listingId: string) => Promise<number>;

    installApp: (listingId: string) => Promise<boolean>;
    uninstallApp: (listingId: string) => Promise<boolean>;
    getInstalledApps: (options?: Partial<PaginationOptionsType>) => Promise<PaginatedInstalledApps>;
    countInstalledApps: () => Promise<number>;
    isAppInstalled: (listingId: string) => Promise<boolean>;
    getMyCredentialsFromApp: (
        listingId: string,
        options?: { limit?: number; cursor?: string }
    ) => Promise<{
        hasMore: boolean;
        cursor?: string;
        records: Array<{
            credentialId: string;
            credentialUri: string;
            date: string;
            status: 'pending' | 'claimed' | 'revoked' | 'suspended';
            boostName?: string;
            boostCategory?: string;
            activityId?: string;
        }>;
        totalCount: number;
    }>;

    isAppStoreAdmin: () => Promise<boolean>;
    getAnnouncementPreferences: () => Promise<AnnouncementPreferences>;
    updateAnnouncementPreferences: (
        updates: Partial<AnnouncementPreferences>
    ) => Promise<AnnouncementPreferences>;
    unsubscribeFromAnnouncements: (token: string) => Promise<boolean>;
    campaignsIsAdmin: () => Promise<boolean>;
    campaignsCreate: (input: CreateCampaignInput) => Promise<Campaign>;
    campaignsUpdate: (input: UpdateCampaignInput) => Promise<Campaign>;
    campaignsGet: (campaignId: string) => Promise<Campaign>;
    campaignsList: (input?: ListCampaignsInput) => Promise<PaginatedCampaigns>;
    campaignsDelete: (campaignId: string) => Promise<boolean>;
    campaignsSetStatus: (campaignId: string, status: CampaignStatus) => Promise<Campaign>;
    campaignsPreviewAudience: (input: CampaignAudienceInput) => Promise<CampaignAudienceResult>;
    campaignsAddAudience: (input: CampaignAudienceInput) => Promise<CampaignAudienceResult>;
    campaignsPageAudience: (input: PageCampaignAudienceInput) => Promise<PaginatedCampaignAudience>;
    campaignsGetStats: (campaignId: string) => Promise<CampaignStats>;
    /** Test selected channels only for the signed-in administrator, regardless of campaign status. */
    campaignsSendTestToMe: (campaignId: string) => Promise<boolean>;
    /** Start paced notification delivery for an eligible live campaign. */
    /** Preview eligible inbox recipients before confirming an audience notification send. */
    campaignsPreviewDispatch: (campaignId: string) => Promise<CampaignDispatchPreview>;
    /** Supply the preview token to reject stale or repeated confirmations. */
    campaignsDispatch: (
        campaignId: string,
        options?: CampaignDispatchOptions
    ) => Promise<{ dispatchId: string }>;
    getMyCampaigns: () => Promise<MyCampaign[]>;
    recordCampaignEvent: (
        campaignId: string,
        event: CampaignEvent,
        testId?: string
    ) => Promise<boolean>;
    enrollInCampaign: (campaignId: string) => Promise<boolean>;
    adminUpdateListingStatus: (listingId: string, status: AppListingStatus) => Promise<boolean>;
    adminUpdatePromotionLevel: (
        listingId: string,
        promotionLevel: PromotionLevel
    ) => Promise<boolean>;
    adminGetAllListings: (options?: {
        limit?: number;
        cursor?: string;
        status?: AppListingStatus;
        pendingUpdatesOnly?: boolean;
    }) => Promise<PaginatedAppStoreListings>;
    adminReviewListingUpdate: (listingId: string, approve: boolean) => Promise<boolean>;

    // App Store Boost Management
    addBoostToApp: (listingId: string, boostUri: string, templateAlias: string) => Promise<boolean>;
    associateBoostWithListing: (
        listingId: string,
        boostUri: string,
        templateAlias: string
    ) => Promise<boolean>;
    removeBoostFromApp: (listingId: string, templateAlias: string) => Promise<boolean>;
    getAppBoosts: (
        listingId: string
    ) => Promise<Array<{ templateAlias: string; boostUri: string }>>;

    // App Events (discriminated union)
    sendAppEvent: (listingId: string, event: AppEvent) => Promise<AppEventResponse>;

    resolveFromLCN: (
        uri: string
    ) => Promise<VC | UnsignedVC | VP | JWE | ConsentFlowContract | ConsentFlowTerms>;

    /** Authenticated HCP management/context client, typed from the brain AppRouter. */
    getHcpClient: () => Promise<LCNClient['hcp']['v1']>;
    getLCNClient: () => LCNClient;

    // Activity
    getMyActivities: (options?: {
        limit?: number;
        cursor?: string;
        boostUri?: string;
        eventType?: CredentialActivityEventType;
        integrationId?: string;
    }) => Promise<PaginatedCredentialActivities>;

    /**
     * Authoritative lifecycle status ('active' | 'revoked' | 'suspended') for the holder's
     * credentials, keyed by URI. Backed by the CREDENTIAL_SENT/RECEIVED relationship status
     * (the same source the issuer view and activity feed use). URIs the holder did not
     * receive are omitted from the result.
     */
    getMyCredentialLifecycleStatuses: (options: {
        uris: string[];
    }) => Promise<Record<string, 'active' | 'revoked' | 'suspended'>>;

    getActivityStats: (options?: {
        boostUris?: string[];
        integrationId?: string;
    }) => Promise<CredentialActivityStats>;

    getActivity: (options: { activityId: string }) => Promise<CredentialActivityRecord | null>;

    getActivityChain: (options: { activityId: string }) => Promise<CredentialActivityRecord[]>;

    // Federation

    isServiceTrusted: (serviceDid: string) => Promise<boolean>;

    getTrustedServices: () => Promise<
        Array<{
            did: string;
            name: string;
            endpoint: string;
        }>
    >;
};

/** @group LearnCardNetwork Plugin */
/**
 * The wallet returned by `invoke.actAs`: the caller's existing plugins with a network
 * plugin bound to the target profile appended. The caller's plugin list cannot be named
 * from inside the plugin's own method map, hence the open tuple.
 */
export type ActingLearnCard = LearnCard<
    [...Plugin[], LearnCardNetworkPlugin],
    'id' | 'read' | 'store'
>;

export type LearnCardNetworkPlugin = Plugin<
    'LearnCard Network',
    'id' | 'read' | 'store',
    LearnCardNetworkPluginMethods,
    'id',
    LearnCardNetworkPluginDependentMethods
>;

/** Registry and signed Boost ID evidence, not a signature or status check. */
export type BoostAuthenticity =
    | { state: 'trusted'; registry: TrustedBoostRegistryEntry }
    | { state: 'unlisted' | 'missing-id' | 'mismatched-id' | 'unavailable' };

/** @group VerifyBoostPlugin Plugin */
export type VerifyBoostPlugin = Plugin<
    'VerifyBoost',
    never,
    VerifyExtension & {
        checkBoostAuthenticity(credential: VC): Promise<BoostAuthenticity | undefined>;
    }
>;

/** @group VerifyBoostPlugin Plugin */
export type TrustedBoostRegistryEntry = {
    id: string;
    url: string;
    did: string;
};

export interface WaitForInboxCredentialBatchOptions {
    /** Overall polling deadline; defaults to ten minutes. */
    timeoutMs?: number;
    /** Initial interval; increases by 1.5x up to ten seconds (or this interval if larger). */
    intervalMs?: number;
    signal?: AbortSignal;
    onProgress?: (status: InboxBatchStatus) => void;
}
