import { z } from 'zod';
import {
    JWE,
    DidDocument,
    JWKWithPrivateKey,
    VP,
    LCNNotificationTypeEnumValidator,
    LCNNotificationValidator,
    LCNProfile,
    LCNVisibleProfile,
} from '@learncard/types';
import { Plugin } from '@learncard/core';
import { ProofOptions } from '@learncard/didkit-plugin';

/** Stable reasons a ClassLink account may not add a personal email. */
export type ClassLinkAccountContinuityReason =
    | 'disabled'
    | 'district_off'
    | 'students_excluded'
    | 'status_unknown'
    | 'below_minimum_age'
    | 'age_unknown'
    | 'approval_required';

/**
 * Stable reason codes on ClassLink sign-in email refusals (`PRECONDITION_FAILED`), sent to
 * clients as `error.data.reason` (lca-api copies the server's `cause.reason` there; the
 * continuity refusals' `ClassLinkAccountContinuityReason` arrives the same way):
 * - `account_moved`: the school sign-in no longer opens this account (reconnect it).
 * - `busy`: another email change is in progress; retry.
 * - `placeholder_escrow`: the email cannot be removed from a placeholder account with escrow;
 *   offer "use a different email" only.
 * - `pin_change_required`: the PIN cannot be confirmed any more; offer "choose a new PIN".
 *   Raised by `escrow.enroll` for a confirm-current-PIN re-seal (`replace` + `keep`, no
 *   `pinSalt`) after 10 failed confirms per PIN or 2 share versions spent without a commit.
 *   Older servers without `data.reason` send the message `Choose a new PIN to continue.`.
 *   A wrong PIN on that path is `FORBIDDEN` with the message `Incorrect PIN.`; more than 5
 *   confirms an hour is `TOO_MANY_REQUESTS`.
 * - `recent_sign_in_required` (`FORBIDDEN`): starting, verifying or removing the personal
 *   (sign-in) email needs a sign-in in the last 24 hours, with ClassLink or with an email code
 *   to the current sign-in email; send the user to sign in again.
 */
export type ClassLinkSignInEmailRefusalReason =
    | 'account_moved'
    | 'busy'
    | 'placeholder_escrow'
    | 'pin_change_required'
    | 'recent_sign_in_required';

/** `classlink.getAccountContinuity`; never includes the district, policy or date of birth. */
export type ClassLinkAccountContinuity = {
    personalEmail: { allowed: boolean; reason?: ClassLinkAccountContinuityReason };
    emailVerified: boolean;
    maskedEmail?: string;
    /** The verified personal email is the account's sign-in email (T's Firebase email). */
    emailPrimary: boolean;
    /**
     * T, the ClassLink identity's uid (the one that signs in with the sign-in email); compare
     * with the session uid. Always returned by current servers.
     */
    primaryUid?: string;
    /**
     * `personal`: promoted; `account`: T already signs in with its own real email, or the
     * verified address is the email of another login of the same account.
     */
    signInEmailSource?: 'personal' | 'account';
    /**
     * T's real (non-synthetic) Firebase email, masked: the address this account signs in with
     * now. Absent for a placeholder account (or from older servers).
     */
    maskedSignInEmail?: string;
    /** The school email still signs in (trusted domain, linked, not idle). */
    hasSchoolEmail: boolean;
    /** Remote escrow seals a different contact than the sign-in email (UX hint only). */
    contactStale: boolean;
    /** False on a placeholder account with escrow (change only). */
    canRemove: boolean;
    /** Any confirmed recovery method, escrow included (what the server's recovery gate counts). */
    hasServerConfirmedMethod: boolean;
    /** A confirmed method the user holds: passkey, phrase, backup file or email backup. */
    hasUserRecoveryMethod: boolean;
    /** The escrow PIN's state (`getEscrowPinStatus().state`), even without usable escrow. */
    pinState: 'none' | 'enabled' | 'locked' | 'stale';
    /** Usable escrow plus an enabled PIN: a new device signs in with the PIN. */
    pinRecoverable: boolean;
    /**
     * - `confirmPin`: enter the current PIN to re-seal the backup to the sign-in email (only
     *   actionable on a session whose uid is `primaryUid`).
     * - `email`: add (or re-verify) the personal sign-in email.
     * - `pin`: create a PIN (escrow is usable, or the email is primary and escrow can enroll).
     * - `method`: no escrow possible (opted out or disabled): a passkey or recovery phrase.
     * - `done`: a new device can sign in to the account.
     */
    nextStep: 'confirmPin' | 'email' | 'pin' | 'method' | 'done';
    /**
     * With `confirmPin` only: a confirm would be refused (`pin_change_required`). Check it
     * before rotating for a confirm (each fresh rotation spends a share version) and go straight
     * to "choose a new PIN". After a `pin_change_required` refusal, never rotate again for a
     * confirm; reuse the pending rotation for the new PIN.
     */
    pinChangeRequired?: boolean;
    /**
     * An interrupted or deferred sign-in email change waits to be undone, or the sign-in email
     * drifted from what the server recorded: call `classlinkReconcilePersonalEmail` (it may
     * change the sign-in email and sign this session out). Older servers reconciled inside this
     * query and omit it.
     */
    reconcilePending?: boolean;
};

export type SchoolConnection = {
    available: boolean;
    canConnect: boolean;
    connected: boolean;
    isStudent: boolean;
    schoolName?: string;
    lastConnectedAt?: string;
};

export type BoostSkills = {
    category: string;
    skill: string;
    subskills: string[];
};

export const ScoutsSSOResponseSchema = z.object({
    access_token: z.string(),
    expires_in: z.number(),
    'not-before-policy': z.number(),
    refresh_expires_in: z.number(),
    refresh_token: z.string(),
    scope: z.string(),
    session_state: z.string(),
    token_type: z.string(),
    error: z.string().optional(),
    error_description: z.string().optional(),
});
export type ScoutSSOResponseType = z.infer<typeof ScoutsSSOResponseSchema>;

const UserRecordSchema = z.object({
    uid: z.string(),
    email: z.string().nullable(),
    emailVerified: z.boolean(),
    displayName: z.string().nullable(),
    phoneNumber: z.string().nullable(),
    photoURL: z.string().nullable(),
    disabled: z.boolean(),
    providerData: z.array(
        z.object({
            uid: z.string(),
            displayName: z.string().nullable(),
            email: z.string().nullable(),
            phoneNumber: z.string().nullable(),
            photoURL: z.string().nullable(),
            providerId: z.string(),
        })
    ),
    metadata: z.object({
        creationTime: z.string(),
        lastSignInTime: z.string().nullable(),
    }),
    customClaims: z.record(z.string(), z.any()).optional(),
});

export type UserRecordType = z.infer<typeof UserRecordSchema>;

// Zod Schema for Firebase Custom Token Response
const FirebaseCustomAuthResponseSchema = z.object({
    firebaseToken: z.string(),
});

export type FirebaseCustomAuthResponse = z.infer<typeof FirebaseCustomAuthResponseSchema>;

// Zod Schema for Preferences
export enum ThemeEnum {
    Colorful = 'colorful',
    Formal = 'formal',
}

export const PreferencesValidator = z.object({
    theme: z.enum([ThemeEnum.Colorful, ThemeEnum.Formal]).optional(),
    aiEnabled: z.boolean().optional(),
    aiAutoDisabled: z.boolean().optional(),
    analyticsEnabled: z.boolean().optional(),
    analyticsAutoDisabled: z.boolean().optional(),
    bugReportsEnabled: z.boolean().optional(),
    isMinor: z.boolean().optional(),
});

export type PreferencesType = z.infer<typeof PreferencesValidator>;
export type CreatePreferencesType = {
    theme: ThemeEnum;
};

/** @group LCA API Plugin */
export const SigningAuthorityValidator = z.object({
    _id: z.string().optional(),
    ownerDid: z.string(),
    name: z.string(),
    did: z.string(),
    endpoint: z.string(),
});

/** @group LCA API Plugin */
export type SigningAuthorityType = z.infer<typeof SigningAuthorityValidator>;

/** @group LCA API Plugin */
export type SigningAuthorityAuthorization = {
    type: string;
    boostUri: string;
};

/** These Types are Kept in Sync with LCA-API Service.
 * TODO: Move into shared package
 */

/** @group LCA API Plugin */
export const NotificationActionStatusEnumValidator = z.enum(['PENDING', 'COMPLETED', 'REJECTED']);

export type NotificationActionStatusEnumType = z.infer<
    typeof NotificationActionStatusEnumValidator
>;

/** @group LCA API Plugin */
export const NotificationMetaValidator = z.object({
    archived: z.boolean().optional(),
    read: z.boolean().optional(),
    actionStatus: NotificationActionStatusEnumValidator.optional(),
});

/** @group LCA API Plugin */
export type NotificationMetaType = z.infer<typeof NotificationMetaValidator>;

/** @group LCA API Plugin */
export const NotificationQueryFiltersValidator = NotificationMetaValidator.extend({
    type: LCNNotificationTypeEnumValidator.optional(),
});

/** @group LCA API Plugin */
export type NotificationQueryFiltersType = z.infer<typeof NotificationQueryFiltersValidator>;

// Paginated Notifications
/** @group LCA API Plugin */
export const NotificationsSortEnumValidator = z.enum(['CHRONOLOGICAL', 'REVERSE_CHRONOLOGICAL']);

/** @group LCA API Plugin */
export type NotificationsSortEnum = z.infer<typeof NotificationsSortEnumValidator>;

/** @group LCA API Plugin */
export const PaginatedNotificationsOptionsValidator = z.object({
    limit: z.number(),
    cursor: z.string().optional(),
    sort: NotificationsSortEnumValidator.default(
        NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL
    ),
});

/** @group LCA API Plugin */
export type PaginatedNotificationsOptionsType = z.infer<
    typeof PaginatedNotificationsOptionsValidator
>;

/** @group LCA API Plugin */
export const NotificationValidator = LCNNotificationValidator.extend({
    _id: z.string().optional(),
    read: z.boolean(),
    archived: z.boolean(),
    actionStatus: NotificationActionStatusEnumValidator.optional(),
});
/** @group LCA API Plugin */
export type NotificationType = z.infer<typeof NotificationValidator>;

export const PaginatedNotificationsValidator = z.object({
    cursor: z.string().optional(),
    hasMore: z.boolean(),
    notifications: NotificationValidator.array(),
});

export type PaginatedNotificationsType = z.infer<typeof PaginatedNotificationsValidator>;

/** @group LCA API Plugin */
export const NotificationQueryInputValidator = z
    .object({
        type: LCNNotificationTypeEnumValidator.optional(),
        'from.did': z.string().optional(),
        'from.profileId': z.string().optional(),
        'data.vcUris': z.union([z.string(), z.array(z.string())]).optional(),
        'data.vpUris': z.union([z.string(), z.array(z.string())]).optional(),
        'data.metadata.listingId': z.string().optional(),
        read: z.boolean().optional(),
        archived: z.boolean().optional(),
        actionStatus: NotificationActionStatusEnumValidator.optional(),
    })
    .strict();

/** @group LCA API Plugin */
export type NotificationQueryInputType = z.infer<typeof NotificationQueryInputValidator>;
/** END Synced Types**/

/** @group LCA API Plugin - SSS Key Management */
export const AuthProviderTypeValidator = z.enum(['firebase', 'supertokens', 'keycloak', 'oidc']);
export type AuthProviderType = z.infer<typeof AuthProviderTypeValidator>;

export const ServerEncryptedShareValidator = z.object({
    encryptedData: z.string(),
    encryptedDek: z.string(),
    iv: z.string(),
});
export type ServerEncryptedShare = z.infer<typeof ServerEncryptedShareValidator>;

export const EncryptedShareValidator = z.object({
    encryptedData: z.string(),
    iv: z.string(),
    salt: z.string().optional(),
});
export type EncryptedShare = z.infer<typeof EncryptedShareValidator>;

export const RecoveryMethodTypeValidator = z.enum([
    'passkey',
    'backup',
    'phrase',
    'email',
    'escrow',
]);
export type RecoveryMethodType = z.infer<typeof RecoveryMethodTypeValidator>;

export const SecurityLevelValidator = z.enum(['basic', 'enhanced', 'advanced']);
export type SecurityLevel = z.infer<typeof SecurityLevelValidator>;

export const KeyProviderValidator = z.enum(['web3auth', 'sss']);
export type KeyProvider = z.infer<typeof KeyProviderValidator>;

export const RecoveryMethodInfoValidator = z.object({
    type: RecoveryMethodTypeValidator,
    createdAt: z.string(),
    credentialId: z.string().optional(),
    shareVersion: z.number().optional(),
    confirmedAt: z.string().optional(),
});
export type RecoveryMethodInfo = z.infer<typeof RecoveryMethodInfoValidator>;

export const GetAuthShareResponseValidator = z
    .object({
        authShare: ServerEncryptedShareValidator.nullable(),
        primaryDid: z.string().nullable(),
        securityLevel: SecurityLevelValidator,
        recoveryMethods: z.array(RecoveryMethodInfoValidator),
        keyProvider: KeyProviderValidator,
        shareVersion: z.number(),
        maskedRecoveryEmail: z.string().nullable(),
    })
    .nullable();
export type GetAuthShareResponse = z.infer<typeof GetAuthShareResponseValidator>;

/** @group LCA API Plugin */
export type LCAEncryptionKeyCacheEntry = {
    /** The profile DID LCA API gave this key to. */
    didWeb: string;
    /** The 32-byte key, as hex. */
    key: string;
};

/**
 * Device storage for the account's LCA API encryption key, keyed by LCA API URL and the
 * account's did:key. It holds key material: implementations must keep it encrypted at rest.
 *
 * @group LCA API Plugin
 */
export type LCAEncryptionKeyCache = {
    get: (url: string, didKey: string) => Promise<LCAEncryptionKeyCacheEntry | null>;
    set: (url: string, didKey: string, entry: LCAEncryptionKeyCacheEntry) => Promise<void>;
    clear: (url: string, didKey: string) => Promise<void>;
};

/** @group LCA API Plugin */
export type LCAPluginOptions = {
    encryptionKeyCache?: LCAEncryptionKeyCache;
    /** LCA API returned a different key than the cached one, so reads hashed with it are stale. */
    onEncryptionKeyReplaced?: () => void;
};

/** @group LCA API Plugin */
export type LCAPluginDependentMethods = {
    getDidAuthVp: (options?: ProofOptions) => Promise<VP | string>;
    getProfile: () => Promise<LCNVisibleProfile | undefined>;
    generateEd25519KeyFromBytes: (bytes: Uint8Array) => JWKWithPrivateKey;
    keyToDid: (type: 'key', keypair: JWKWithPrivateKey) => string;
    resolveDid: (did: string) => Promise<DidDocument>;
    addDidMetadata: (metadata: Partial<DidDocument>) => Promise<boolean>;
    decryptDagJwe: <T>(jwe: JWE, jwks?: JWKWithPrivateKey[]) => Promise<T>;
    crypto: () => Crypto;
};

export enum DASHBOARD_TYPE {
    NSO,
    GLOBAL,
    TROOP,
}

export type AnalyticsPayload = {
    resource: {
        dashboardType: DASHBOARD_TYPE;
    };
    params: {
        nso_id?: string[];
        troop_id?: string[];
    };
    exp: number;
};

/** @group LCA API Plugin */
export type PersonalEmailSessionProof = { provider: 'firebase' | 'keycloak'; idToken: string };

export type LCAPluginMethods = {
    registerDeviceForPushNotifications: (token: string) => Promise<boolean>;
    unregisterDeviceForPushNotifications: (token: string) => Promise<boolean>;
    getNotifications: (
        options: PaginatedNotificationsOptionsType,
        filter?: NotificationQueryFiltersType
    ) => Promise<PaginatedNotificationsType | false>;
    queryNotifications: (
        query: NotificationQueryInputType,
        options?: Partial<PaginatedNotificationsOptionsType>
    ) => Promise<PaginatedNotificationsType | false>;
    updateNotificationMeta: (_id: string, meta: NotificationMetaType) => Promise<boolean>;
    markAllNotificationsRead: () => Promise<boolean>;
    createSigningAuthority: (
        name: string,
        ownerDid?: string
    ) => Promise<SigningAuthorityType | false>;
    getSigningAuthorities: () => Promise<SigningAuthorityType[] | false>;
    authorizeSigningAuthority: (
        name: string,
        authorization: SigningAuthorityAuthorization
    ) => Promise<boolean>;
    resetLCAClient: () => Promise<void>;
    generateBoostInfo: (
        description: string,
        locale?: string
    ) => Promise<{
        title: string;
        description: string;
        category: string;
        type: string;
        skills: BoostSkills[];
        narrative: string;
    }>;
    generateImage: (prompt: string) => Promise<string>;
    generateBoostSkills: (description: string) => Promise<BoostSkills[]>;
    generateSkillIcons: (names: string[]) => Promise<Record<string, string>>;
    createPin: (pin: string) => Promise<boolean>;
    hasPin: (did?: string) => Promise<boolean>;
    verifyPin: (pin: string, did?: string) => Promise<boolean>;
    updatePin: (currentPin: string, newPin: string) => Promise<boolean>;
    generatePinUpdateToken: () => Promise<{ token: string; tokenExpire: Date } | null>;
    validatePinUpdateToken: (token: string) => Promise<boolean>;
    updatePinWithToken: (token: string, newPin: string) => Promise<boolean>;
    generateAnalyticsAccessToken: (payload: AnalyticsPayload) => Promise<string | null>;
    decryptDagJwe: <T>(jwe: JWE, jwks?: JWKWithPrivateKey[]) => Promise<T>;
    hash: (message: string, algorithm?: string) => Promise<string | undefined>;
    /**
     * Resolves once LCA API has confirmed this session's encryption key (or the check failed).
     * Until then `hash` may use a cached key, so anything that writes hashes should wait on this.
     */
    awaitVerifiedEncryptionKey: () => Promise<void>;
    getFirebaseUserByEmail: (email: string) => Promise<UserRecordType | null>;
    authenticateWithKeycloak: (token: string) => Promise<FirebaseCustomAuthResponse>;
    authenticateWithScoutsSSO: (
        username: string,
        password: string
    ) => Promise<ScoutSSOResponseType | null>;
    sendLoginVerificationCode: (
        email: string,
        locale?: string
    ) => Promise<{ success: boolean; message?: string }>;
    verifyLoginCode: (
        email: string,
        code: string
    ) => Promise<{ success: boolean; message?: string; token?: string }>;
    verifyNetworkHandoffToken: (
        token: string
    ) => Promise<{ success: boolean; message?: string; token?: string }>;
    classlinkGetPersonalEmail: () => Promise<{ email?: string; verified: boolean }>;
    /** A current device-bound sign-in proof is required for every email change. */
    classlinkStartPersonalEmail: (args: {
        email: string;
        session: PersonalEmailSessionProof;
    }) => Promise<{ success: boolean }>;
    /**
     * Prove the code and make the address the sign-in email. `primary: false` means T already
     * signs in with its own email and the address was only linked. `customToken` (for
     * `primaryUid`) must be used to sign back in before any other call: the change signed T's
     * sessions out.
     */
    classlinkVerifyPersonalEmail: (args: {
        email: string;
        code: string;
        session: PersonalEmailSessionProof;
    }) => Promise<{
        success: true;
        verified: true;
        primary: boolean;
        primaryUid?: string;
        customToken?: string;
    }>;
    /** What a ClassLink account still needs to keep working after losing school access. */
    classlinkGetAccountContinuity: () => Promise<ClassLinkAccountContinuity>;
    /**
     * Remove the stored personal email; an independently held sign-in is preserved. Refused with
     * reason `placeholder_escrow` on a placeholder account with escrow. `customToken` as above.
     */
    classlinkRemovePersonalEmail: (args: { session: PersonalEmailSessionProof }) => Promise<{
        success: true;
        removed: true;
        customToken?: string;
    }>;
    /**
     * Undo an interrupted or deferred sign-in email change (`reconcilePending`). `changed` is
     * false when there was nothing to do. `customToken` as above: when present, sign back in
     * with it before any other call. Busy is `PRECONDITION_FAILED` with reason `busy`.
     */
    classlinkReconcilePersonalEmail: () => Promise<{ changed: boolean; customToken?: string }>;
    /**
     * Report this device's Firebase sign-in (email link, Google, Apple, phone never reach
     * lca-api) with its ID token, after a `recent_sign_in_required` refusal. `recorded`: a
     * fresh sign-in to the account's ClassLink login now counts, so the refused call can be
     * retried. Custom-token sessions (email code, ClassLink) never count here.
     */
    classlinkRecordRecentSignIn: (args: { idToken: string }) => Promise<{ recorded: boolean }>;
    classlinkGetAuthorizeUrl: (args: {
        redirectUri: string;
        codeChallenge: string;
        state: string;
        nonce: string;
    }) => Promise<{ url: string }>;
    classlinkExchangeCode: (args: {
        code: string;
        codeVerifier: string;
        redirectUri: string;
        nonce: string;
    }) => Promise<{ token: string; displayName?: string }>;
    classlinkGetConnection: () => Promise<SchoolConnection>;
    classlinkConnect: (args: {
        code: string;
        codeVerifier: string;
        redirectUri: string;
        nonce: string;
    }) => Promise<{ isStudent: boolean; schoolName?: string }>;
    transcriptsGetStatus: () => Promise<{
        eligible: boolean;
        /** DID the issuer signs transcripts with (`vc.issuer`). */
        issuerDid?: string;
        /** LearnCard Network profile ID the issuer sends transcripts from. */
        issuerProfileId?: string;
        /** What kind of record the issuer sends; unset means unknown (use neutral wording). */
        recordType?: 'official' | 'unofficial';
        reason?: 'no_state_id' | 'reauth_required' | 'not_enabled';
        stateDisplayName: string;
        latest?: {
            requestId: string;
            receivedAt?: string;
            status: 'requested' | 'none_yet' | 'failed';
            /** ISO 8601 string — tRPC serializes Dates to strings (no superjson transformer). */
            requestedAt: string;
            /** ISO 8601 time the issuer expects to deliver a `requested` transcript, if known. */
            expectedBy?: string;
        };
    }>;
    transcriptsMarkReceived: (args: { requestId: string }) => Promise<{ success: true }>;
    transcriptsRequest: (args: { consent: true }) => Promise<{
        requestId: string;
        status: 'requested' | 'none_yet' | 'failed';
        /** ISO 8601 string — tRPC serializes Dates to strings (no superjson transformer). */
        requestedAt: string;
        /** ISO 8601 time the issuer expects to deliver the transcript, if it gave one. */
        expectedBy?: string;
    }>;
    getProofOfLoginVp: (
        token: string
    ) => Promise<{ success: boolean; error?: string; vp?: string }>;
    updatePreferences: (preferences: PreferencesType) => Promise<boolean>;
    createPreferences: (preferences: CreatePreferencesType) => Promise<boolean>;
    getPreferencesForDid: () => Promise<PreferencesType & { readonly locked?: boolean }>;
    sendEndorsementShareLink: (
        email: string,
        shareLink: string,
        issuer: {
            name: string;
        },
        credential: {
            name: string;
        },
        message: string
    ) => Promise<boolean>;

    // SSS Key Management Methods
    getAuthShare: (
        authToken: string,
        providerType: AuthProviderType
    ) => Promise<GetAuthShareResponse>;

    storeAuthShare: (
        authToken: string,
        providerType: AuthProviderType,
        authShare: ServerEncryptedShare,
        primaryDid: string,
        securityLevel?: SecurityLevel
    ) => Promise<{ success: boolean }>;

    addRecoveryMethod: (
        authToken: string,
        providerType: AuthProviderType,
        type: RecoveryMethodType,
        encryptedShare?: EncryptedShare,
        credentialId?: string
    ) => Promise<{ success: boolean }>;

    getRecoveryShare: (
        authToken: string,
        providerType: AuthProviderType,
        type: RecoveryMethodType,
        credentialId?: string
    ) => Promise<{ encryptedShare?: EncryptedShare; shareVersion?: number } | null>;

    markMigrated: (
        authToken: string,
        providerType: AuthProviderType
    ) => Promise<{ success: boolean }>;

    /** Delete the account with a recent sign-in; replay returns the same recorded outcome. */
    deleteUserKey: (
        authToken: string,
        providerType: AuthProviderType,
        challenge: string
    ) => Promise<{
        success: boolean;
        firebaseUserDeleted?: boolean;
        classLinkCleanupPending?: boolean;
        legacyAccount?: boolean;
        requiresReauthorization?: boolean;
    }>;

    deleteMyClassLinkData: () => Promise<{ deleted: number }>;
};

/** @group LearnCardNetwork Plugin */
export type LCAPlugin = Plugin<
    'LearnCard App',
    never,
    LCAPluginMethods,
    'id',
    LCAPluginDependentMethods
> & {
    /** Whether the plugin fell back because its initial LCA API setup failed. */
    isOffline: boolean;
};
