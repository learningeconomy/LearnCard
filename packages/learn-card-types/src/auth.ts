/**
 * Provider-agnostic interfaces for authentication and key derivation.
 *
 * Both @learncard/sss-key-manager and learn-card-base import from here,
 * ensuring a single canonical source for abstract interfaces without
 * coupling consumers to any specific implementation.
 */

import { z } from 'zod';

// ---------------------------------------------------------------------------
// Auth Session Error
// ---------------------------------------------------------------------------

/**
 * Typed error for auth session issues.
 * Auth providers should throw this (instead of generic Error) when the
 * session is expired, revoked, or missing so the coordinator can
 * distinguish "not logged in" from "unexpected failure".
 */
export class AuthSessionError extends Error {
    constructor(
        message: string,
        public readonly reason: 'expired' | 'no_session' | 'revoked' | 'network'
    ) {
        super(message);
        this.name = 'AuthSessionError';
    }
}

/**
 * LC-2409: only a new PIN can finish this escrow operation (the current PIN cannot be
 * confirmed any more: lca-api's confirm limits, a locked or stale PIN, a pending
 * "choose a new PIN", or a PIN that fails today's PIN rules). Offer "choose a new PIN"
 * (`setEscrowPin`); never retry the confirm.
 */
export class PinChangeRequiredError extends Error {
    constructor() {
        super('Choose a new PIN to continue.');
        this.name = 'PinChangeRequiredError';
    }
}

/**
 * True for a PinChangeRequiredError. Checked by name, not `instanceof`, so it also holds
 * when the error crossed a bundle or package-copy boundary.
 */
export const isPinChangeRequiredError = (cause: unknown): cause is PinChangeRequiredError =>
    cause instanceof Error && cause.name === 'PinChangeRequiredError';

// ---------------------------------------------------------------------------
// Auth Provider
// ---------------------------------------------------------------------------

/** An action that the selected sign-in provider does not support. */
export class UnsupportedSignInOperationError extends Error {
    constructor(
        public readonly operation: string,
        public readonly providerType: string
    ) {
        super(`${operation} is not supported by ${providerType}`);
        this.name = 'UnsupportedSignInOperationError';
    }
}

/**
 * Auth provider identifier. Known values: 'firebase', 'supertokens', 'keycloak', 'oidc'.
 * Use any string to support custom auth providers without modifying this type.
 */
export type AuthProviderType = string;

export interface AuthUser {
    id: string;
    email?: string;
    phone?: string;
    displayName?: string;
    photoUrl?: string;
    providerType: AuthProviderType;

    /**
     * A server-asserted address to seal escrow recovery to when the account has no sign-in
     * `email` (e.g. a ClassLink account whose school email is not a trusted sign-in email).
     * Only an escrow contact: never a sign-in email, never used to find or join accounts.
     */
    recoveryContactEmail?: string;

    /**
     * The school address the escrow backup is sealed to now belongs to another ClassLink
     * account too (a reused address). The app asks for another recovery method.
     */
    recoveryContactShared?: boolean;

    /**
     * The recovery claims (`recoveryContactEmail`, `recoveryContactShared`) could not be read
     * in time this call; the coordinator asks again later instead of treating them as absent.
     */
    recoveryClaimsUnread?: boolean;

    /** Account creation timestamp (when available from the auth provider) */
    createdAt?: Date;
}

/**
 * Abstract auth provider interface.
 * Implementations wrap a specific auth SDK (Firebase, Supertokens, etc.)
 * and expose a uniform API to the coordinator.
 */
export interface AuthProvider {
    getIdToken(forceRefresh?: boolean): Promise<string>;
    getCurrentUser(): Promise<AuthUser | null>;
    getProviderType(): AuthProviderType;
    signOut(): Promise<void>;

    /**
     * Attempt to silently refresh the auth session (e.g., force-refresh
     * the JWT using the underlying refresh token).
     *
     * Returns `true` if the session was successfully refreshed.
     * Returns `false` if a full re-authentication is required.
     *
     * Optional — providers that don't implement this will require full
     * re-auth whenever the session expires.
     */
    refreshSession?(): Promise<boolean>;

    /**
     * Re-authenticate with a server-issued token (e.g., a Firebase custom
     * token returned after a server-side account change that invalidates
     * the current session).
     *
     * Returns the refreshed AuthUser read directly from the auth SDK
     * (not from the app store, which may be stale).
     *
     * Optional — only needed by providers whose server-side account
     * mutations invalidate the client session.
     */
    reauthenticateWithToken?(token: string): Promise<AuthUser | null>;
}

// ---------------------------------------------------------------------------
// Sign-In Adapter (Phase 2)
// ---------------------------------------------------------------------------

/**
 * Opaque handle returned by `sendPhoneOtp()`.
 * On web this wraps a ConfirmationResult; on native it carries a verificationId.
 * Consumers pass this back to `confirmPhoneOtp()` — never inspect internals.
 */
export interface PhoneVerificationHandle {
    verificationId: string;

    /** Platform-specific confirmation object (e.g. Firebase ConfirmationResult) */
    _internal?: unknown;
}

/** Sign-in features available to the UI, independent of the provider name. */
export interface SignInCapabilities {
    readonly emailLink: boolean;
    /** Email OTP is verified by the app's server, then exchanged via customToken. */
    readonly emailOtp: boolean;
    readonly phoneOtp: boolean;
    readonly google: boolean;
    readonly apple: boolean;
    readonly social: boolean;
    readonly customToken: boolean;
    readonly deleteAccount: boolean;
}

export interface SocialSignInOptions {
    /** Restore a session using the existing re-authentication interaction. */
    intent?: 'signIn' | 'reauthenticate';
}

/**
 * Abstract sign-in adapter interface.
 *
 * Encapsulates **all** provider-specific sign-in logic (Firebase, Supertokens,
 * Keycloak, …).  Apps register a concrete adapter at startup via
 * `registerSignInAdapterFactory()` and resolve it through the provider registry.
 *
 * The `subscribe()` method is the **single source of truth** for auth state:
 * `SignInAdapterProvider` calls it once and writes every state change to
 * `authUserStore`, replacing the Phase 1 bridge.
 *
 * Individual sign-in methods return `Promise<AuthUser>` on success and throw
 * on failure — the app-level hook (`useFirebase` / `useAuth`) handles UI
 * feedback (toasts, modals, analytics).
 */
export interface SignInAdapter {
    readonly providerType: AuthProviderType;
    readonly capabilities: SignInCapabilities;

    // --- Auth state ---

    /**
     * Subscribe to auth-state changes.  The callback fires immediately with
     * the current state and again on every sign-in / sign-out.
     *
     * Returns an unsubscribe function.
     */
    subscribe(onUser: (user: AuthUser | null) => void): () => void;

    /** Synchronous snapshot of the last user emitted by `subscribe()`. */
    getCurrentUser(): AuthUser | null;

    // --- Email link (passwordless) ---

    sendEmailLink(email: string, redirectUrl?: string): Promise<void>;

    verifyEmailLink(email: string, link: string): Promise<AuthUser>;

    isEmailLink(link: string): boolean;

    /** Authoritative provider check; isEmailLink remains a synchronous hint. */
    validateEmailLink(link: string): Promise<boolean>;

    // --- Phone OTP ---

    /**
     * Send an SMS OTP to the given number.
     * On web this sets up a RecaptchaVerifier transparently.
     */
    sendPhoneOtp(phoneNumber: string): Promise<PhoneVerificationHandle>;

    /**
     * Confirm a phone OTP using the handle returned by `sendPhoneOtp()`.
     */
    confirmPhoneOtp(handle: PhoneVerificationHandle, code: string | number): Promise<AuthUser>;

    /** Preferred API: confirm the most recent request without exposing SDK state. */
    confirmPhoneOtp(code: string | number): Promise<AuthUser>;

    /** Fires when a code is ready for entry, on either platform. */
    onPhoneCodeSent(callback: () => void): () => void;

    /** Auto-retrieved code; call confirmPhoneOtp before starting key derivation. */
    onPhoneVerificationCompleted(callback: (code: string | undefined) => void): () => void;

    onPhoneVerificationFailed(callback: (error: unknown) => void): () => void;

    /**
     * Confirm a phone OTP using a native verificationId (Capacitor auto-verify
     * path).  Falls back to `confirmPhoneOtp` when not implemented.
     */
    confirmNativePhoneOtp?(verificationId: string, code: string | number): Promise<AuthUser>;

    // --- OAuth ---

    signInWithGoogle(options?: SocialSignInOptions): Promise<AuthUser>;

    signInWithApple(options?: SocialSignInOptions): Promise<AuthUser>;

    /** Check for a pending OAuth redirect result (e.g. Apple on web). */
    checkRedirectResult?(): Promise<AuthUser | null>;

    // --- Custom / SSO ---

    signInWithCustomToken(token: string): Promise<AuthUser>;

    /** Sign in with an OIDC credential (e.g. Keycloak World Scouts SSO). */
    signInWithOidcCredential?(providerId: string, idToken: string): Promise<AuthUser>;

    // --- Account management ---

    deleteAccount(): Promise<void>;

    /** Update the signed-in user's display profile, when supported. */
    updateProfile?(profile: {
        displayName?: string | null;
        photoUrl?: string | null;
    }): Promise<void>;

    /** Limit the auth session to this browser tab on a public computer. */
    setSessionPersistence?(sessionOnly: boolean): Promise<void>;

    signOut(): Promise<void>;

    // --- Cleanup ---

    /** Tear down any DOM elements created by the adapter (e.g. RecaptchaVerifier). */
    cleanup?(): void;
}

// ---------------------------------------------------------------------------
// Recovery (generic)
// ---------------------------------------------------------------------------

/**
 * Recovery method metadata returned by the server.
 * The `type` is a string so strategies can define their own method types
 * without modifying this interface.
 */
export interface RecoveryMethodInfo {
    type: string;
    createdAt: Date;
    credentialId?: string;
    shareVersion?: number;
    confirmedAt?: Date;
}

/**
 * Generic result of a successful recovery execution.
 * All strategies must produce a private key + DID.
 */
export interface RecoveryResult {
    privateKey: string;
    did: string;
    /** True when identity recovery already re-enrolled escrow; no post-recovery repair is needed. */
    escrowEnrolled?: boolean;
    /** True when the key came from an existing escrow enrollment (hold or PIN). */
    escrowRecovery?: boolean;
    /**
     * Set only for a PIN sign-in, which keeps the account's shares, history, recovery
     * methods and escrow instead of resetting them. `kept`: the login was already
     * bound; `relinked`: a new login was linked without changing shares;
     * `deferred-rotation`: another device rotated during sign-in, so this device was
     * stored at the released (historical) version and the next start-up advances it
     * with the usual non-wiping reconciliation. `pinRefreshed` is false when the
     * fresh-attempt-budget re-set did not run or failed; the PIN itself stays valid.
     * `newPinRequired` is true when wrong PIN entries are recorded against the current
     * PIN at release time (or the server could not say), other than the caller's own
     * wrong entries in the same sign-in flow (own-typos rule): the same PIN is then
     * never re-set, so the user must choose a different PIN to restore the full budget.
     */
    pinSignIn?: {
        mode: 'kept' | 'relinked' | 'deferred-rotation';
        pinRefreshed: boolean;
        newPinRequired: boolean;
        /**
         * The same-PIN re-set was attempted and could not be confirmed (refused, or
         * failed before the authority's receipt reached this client). The PIN keeps
         * working, with at most its reduced budget; a server that committed it anyway
         * converges on its own.
         */
        pinRefreshFailed?: boolean;
    };
}

/** Result of signing out every other device ("Secure my account"). */
export interface RevokeOtherDevicesResult {
    shareVersion: number;
    /** False when re-enrollment did not run or failed; the next status refresh repairs it. */
    escrowEnrolled: boolean;
    /** True only when escrow was re-enrolled with the PIN the user just entered. */
    pinKept: boolean;
}

export interface IdentityRecoverySession {
    recoverySessionToken: string;
    recoveryMethods: RecoveryMethodInfo[];
    /** The verified account's DID (same source as `ServerKeyStatus.primaryDid`). */
    primaryDid: string | null;
    /** PIN availability at verification time, before any PIN attempt in this session. */
    escrowPin?: EscrowPinStatus;
}

// ---------------------------------------------------------------------------
// Server Key Status
// ---------------------------------------------------------------------------

export type SssActivationState = 'provisional' | 'active';

/** Optional PIN enrollment requires rotating the existing escrow share. */
export type EscrowEnrollmentOptions = {
    pin?: string;
    /** P9.1 (attack C): required by the enclave for nitro/authority-mode
     *  enroll/replace; bound into the sealed blob + signed intent, never read
     *  or changed by lca-api. The authenticated account's email + the app's
     *  current locale (one of the compiled template languages). */
    recoveryEmail?: string;
    recoveryLanguage?: string;
};

/** Stable error-message contract shared by PIN recovery clients and servers. */
export const ESCROW_PIN_LOCKED_MESSAGE =
    'Too many incorrect PIN attempts. You can still recover by waiting.';
export const ESCROW_PIN_UNAVAILABLE_MESSAGE = 'PIN recovery is not available for this account.';
export const ESCROW_PIN_MISMATCH_PATTERN = /^Incorrect PIN\. (\d+) attempts left\.$/;
/** LC-2409: lca-api's refusal of a PIN confirm (`reason: 'pin_change_required'`). */
export const ESCROW_PIN_CHANGE_REQUIRED_MESSAGE = 'Choose a new PIN to continue.';

/**
 * LC-2485: lca-api refuses a waiting-period reset (412) when the backup is sealed to a
 * ClassLink school address another account now also has. Clients match this message.
 */
export const ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE =
    "We can't send a reset code to your school email. Sign in with your PIN, passkey or recovery phrase instead.";

/** Thrown by the escrow client for `ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE`. */
export class EscrowSharedContactError extends Error {
    constructor() {
        super(ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE);
        this.name = 'EscrowSharedContactError';
    }
}
/** LC-2409: lca-api's answer to a PIN confirm whose PIN did not match (no count). */
export const ESCROW_CONFIRM_WRONG_PIN_MESSAGE = 'Incorrect PIN.';
/** LC-2409: lca-api's hourly limit on PIN confirms (`TOO_MANY_REQUESTS`); try again later. */
export const ESCROW_CONFIRM_THROTTLED_MESSAGE = 'Please wait before trying again.';
export const escrowPinMismatchMessage = (attemptsRemaining: number): string =>
    `Incorrect PIN. ${attemptsRemaining} attempts left.`;

/** Public PIN availability and remaining lifetime attempts; never includes the verifier. */
export const EscrowPinStatusValidator = z.object({
    state: z.enum(['none', 'enabled', 'locked', 'stale']),
    enabled: z.boolean(),
    attemptsRemaining: z.number().int().nonnegative(),
    salt: z.string().optional(),
    /**
     * Verified wrong PIN entries against the current PIN (successful releases and
     * unresolved reservations are not counted). Omitted when the server cannot tell,
     * e.g. legacy records that predate the verified counter.
     */
    wrongAttempts: z.number().int().nonnegative().optional(),
});
export type EscrowPinStatus = z.infer<typeof EscrowPinStatusValidator>;

/**
 * Reason a stored escrow blob no longer matches the server's active enclave:
 * `mode-mismatch` — blob was sealed for `software`/`nitro` but the server now
 * runs the other backend (e.g. the P6 software→Nitro migration, or a rollback);
 * `key-rotated` — blob's `enclaveKeyId` no longer matches the active
 * attestation's key (e.g. a PCR/measurement rotation).
 */
export type EscrowBlobStaleReason = 'mode-mismatch' | 'key-rotated';

/** Enrollment details for PIN-aware strategies. Legacy strategies may still return a string. */
export interface EscrowEnrollmentState {
    state: 'enrolled' | 'not-enrolled' | 'opted-out' | 'disabled' | 'stale';
    escrowPin?: EscrowPinStatus;
    /** Present only when `state === 'stale'`. */
    staleReason?: EscrowBlobStaleReason;
    /**
     * `not-enrolled` only: the server still has an escrow recovery method in some
     * confirmation state (e.g. `pending` after an identity-recovery rebind). A hint,
     * not proof: callers repair with `requirePriorEnrollment` so the strategy checks
     * signed authority state before re-enrolling.
     */
    priorEscrowMethod?: boolean;
}

/**
 * Server key status returned by the strategy's fetchServerKeyStatus.
 * The strategy owns the server shape — different strategies may
 * have fundamentally different server payloads.
 */
export interface ServerKeyStatus {
    exists: boolean;
    needsMigration: boolean;
    primaryDid: string | null;
    recoveryMethods: RecoveryMethodInfo[];
    authShare: string | null;
    shareVersion: number | null;
    maskedRecoveryEmail?: string | null;
    escrowOptedOut?: boolean;
    escrowPin?: EscrowPinStatus;
    escrowStale?: EscrowBlobStaleReason;
    /**
     * Identity (blob hash) of the escrow copy the server holds; authority-mode clients
     * compare it with the signed authority's envelope. Absent from older servers.
     */
    escrowBlobIdentity?: string;
    /**
     * A PIN operation is in progress server-side: `escrowBlobIdentity` may trail the
     * authority until it settles (seconds, at most the server's lease TTL).
     */
    escrowUpdating?: boolean;
    sssActivationState?: SssActivationState | null;
    /**
     * The server has an escrow recovery method in some confirmation state but none
     * confirmed at the current share version. Absent from older servers.
     */
    priorEscrowEnrollment?: boolean;
}

/** Signs a DID-Auth VP. A supplied challenge must be embedded as the VP nonce. */
export type DidAuthVpSigner = (privateKey: string, challenge?: string) => Promise<string>;

// ---------------------------------------------------------------------------
// Key Derivation Capabilities
// ---------------------------------------------------------------------------

/**
 * Declarative capability flags for a key derivation strategy.
 *
 * UI components read these to decide which features to show.
 * Each strategy declares its own capabilities — no strategy-specific
 * checks needed in the UI layer.
 *
 * All flags default to `false` when absent.
 *
 * @example
 * ```ts
 * // SSS declares full capabilities:
 * capabilities: { recovery: true, deviceLinking: true, localKeyPersistence: true }
 *
 * // Web3Auth derives keys on-demand, nothing local to manage:
 * capabilities: { recovery: false, deviceLinking: false, localKeyPersistence: false }
 * ```
 */
export interface KeyDerivationCapabilities {
    /** Strategy supports user-facing recovery methods (setup + execution) */
    recovery: boolean;

    /** Strategy supports cross-device key transfer (e.g., QR-based device linking) */
    deviceLinking: boolean;

    /**
     * Strategy persists key material locally (e.g., device share in IndexedDB).
     * When true, "public computer" / "forget device" features are relevant.
     */
    localKeyPersistence: boolean;

    /**
     * Strategy supports upgrading the user's contact method (e.g., phone → email).
     * When true, the `upgradeContactMethod` method is available and the
     * email-linking gate can be shown for phone-only users.
     */
    contactMethodUpgrade: boolean;
}

// ---------------------------------------------------------------------------
// Key Derivation Strategy (generic)
// ---------------------------------------------------------------------------

/** Initiating-client bindings. Persist with the recovery secrets and never replace
 * these with fields from a status response. Missing bindings require a new start. */
export interface EscrowRecoveryExpectations {
    tenant: string;
    did: string;
    holdId: string;
    clientEphemeralPublicKey: string;
    blobHash: string;
    authorityGeneration: string;
    holdDigest: string;
    ledgerPublicKey: string;
    keyId: string;
}

/**
 * Outcome of an archived legacy key lookup. `absent` means the archive service confirmed it
 * holds no key for this login; `failed` covers network, HTTP, malformed and unreleasable
 * responses, so a caller must never treat it as proof that no identity exists.
 */
export type ArchivedKeyLookup =
    | { status: 'found'; privateKey: string; did: string }
    | { status: 'absent' }
    | { status: 'failed' };

/**
 * Key Derivation Strategy
 *
 * Abstract interface for different key derivation implementations.
 * Used by AuthCoordinator to delegate key operations.
 *
 * The strategy owns:
 * - Local key storage
 * - Key splitting and reconstruction
 * - Server communication for remote key components
 * - Recovery method execution and setup
 * - Storage cleanup knowledge
 *
 * Type parameters allow each strategy to define its own recovery shapes:
 * - TRecoveryInput: what the user provides to recover (e.g., password, passkey)
 * - TRecoverySetupInput: what the user provides to set up a recovery method
 * - TRecoverySetupResult: what setup returns (e.g., generated phrase, credential ID)
 *
 * @example
 * // SSS strategy with specific recovery types:
 * type SSSStrategy = KeyDerivationStrategy<SSSRecoveryInput, SSSRecoverySetupInput, SSSRecoverySetupResult>;
 *
 * // Simple strategy with no recovery:
 * type SimpleStrategy = KeyDerivationStrategy<never, never, never>;
 */
export interface KeyDerivationStrategy<
    TRecoveryInput = unknown,
    TRecoverySetupInput = unknown,
    TRecoverySetupResult = unknown,
    TRecoveryConfirmationInput = unknown,
> {
    readonly name: string;

    /** Declarative feature flags — UI reads these to gate features */
    readonly capabilities: KeyDerivationCapabilities;

    // --- Key lifecycle ---

    /** Check if there's a local key component (e.g., device share) */
    hasLocalKey(): Promise<boolean>;

    /** Get the local key component */
    getLocalKey(): Promise<string | null>;

    /** Store a local key component */
    storeLocalKey(key: string): Promise<void>;

    /** Clear local key data; automatic stale-key cleanup may retain unresolved writes. */
    clearLocalKeys(options?: { preservePending?: boolean }): Promise<void>;

    /** Split a private key into shares/components */
    splitKey(privateKey: string): Promise<{ localKey: string; remoteKey: string }>;

    /** Reconstruct private key from components */
    reconstructKey(localKey: string, remoteKey: string): Promise<string>;

    /** Verify that stored keys can reconstruct the expected DID */
    verifyKeys?(
        localKey: string,
        remoteKey: string,
        expectedDid: string,
        didFromPrivateKey: (pk: string) => Promise<string>
    ): Promise<boolean>;

    /**
     * Atomically split and persist a private key's local and remote components.
     * Strategies that implement this use it for initial setup and rotations so
     * callers never have to coordinate device/server writes themselves.
     */
    atomicUpdateShares?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        did: string;
        signDidAuthVp?: DidAuthVpSigner;
    }): Promise<void>;

    /**
     * Repair local/server share-version skew after an ambiguous write. Returns
     * the recovered key when reconciliation was needed, otherwise null.
     */
    reconcileShares?(params: {
        token: string;
        providerType: AuthProviderType;
        expectedDid: string;
        didFromPrivateKey: (privateKey: string) => Promise<string>;
        signDidAuthVp?: DidAuthVpSigner;
    }): Promise<RecoveryResult | null>;

    /** Obtain a short-lived, single-use challenged DID-Auth VP for a write. */
    getFreshDidAuthVp?(
        privateKey: string,
        did: string,
        signDidAuthVp: DidAuthVpSigner
    ): Promise<string>;

    // --- Server communication ---

    /** Fetch the server-side key status for the authenticated user */
    fetchServerKeyStatus(token: string, providerType: AuthProviderType): Promise<ServerKeyStatus>;

    /**
     * Look up a server-attested legacy key for account upgrade. Only `absent` proves the
     * server holds no archived key for this login; every other outcome is `failed`.
     */
    fetchArchivedKey?(
        authToken: string,
        providerType: AuthProviderType
    ): Promise<ArchivedKeyLookup>;

    /** Store the remote key component on the server */
    storeAuthShare(
        token: string,
        providerType: AuthProviderType,
        remoteKey: string,
        did: string,
        didAuthVp?: string
    ): Promise<void>;

    /** Mark migration complete on the server (optional — only needed for migration-capable strategies) */
    markMigrated?(token: string, providerType: AuthProviderType, didAuthVp?: string): Promise<void>;

    /** Commit a provisioned key after the server verifies recovery enrollment. */
    activate?(token: string, providerType: AuthProviderType, didAuthVp?: string): Promise<void>;

    // --- Recovery ---

    /** Read the current automatic recovery enrollment status. */
    getEscrowEnrollmentState?(params: {
        token: string;
        providerType: AuthProviderType;
    }): Promise<EscrowEnrollmentState['state'] | EscrowEnrollmentState>;

    /** Opt out with an owner proof; requires another confirmed recovery method. */
    disableEscrowRecovery?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
    }): Promise<void>;

    /** Opt back in and enroll automatic recovery material. */
    enableEscrowRecovery?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        options?: EscrowEnrollmentOptions;
    }): Promise<
        | { enrolled: false; reason: 'disabled' | 'opted-out' }
        | { enrolled: true; changed: false }
        | { enrolled: true; changed: true; shareVersion: number }
    >;

    /** Repair escrow enrollment, rotating shares only when no current confirmed enrollment exists. */
    ensureEscrowEnrollment?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        options?: EscrowEnrollmentOptions & {
            /** Clear the retired PIN when repairing enrollment after identity recovery. */
            clearPin?: boolean;
            /** Repair only an account with verified prior escrow enrollment; never enroll a new one. */
            requirePriorEnrollment?: boolean;
        };
    }): Promise<
        | { enrolled: false; reason: 'disabled' | 'opted-out' | 'not-enrolled' }
        /**
         * Nitro only: the signed authority still holds a PIN that lca-api cannot carry
         * (e.g. after an identity-recovery rebind) and no new PIN was supplied. Nothing
         * was rotated or signed; the caller must ask the user to set a new PIN.
         */
        | { enrolled: false; reason: 'pin-reset-required' }
        /**
         * Nitro only: this write must bind the account's recovery contact into the signed
         * intent, but the account has no contact email (e.g. a ClassLink placeholder
         * email). The enclave would refuse it, so nothing was rotated or signed. Retrying
         * cannot help until the account gains a contact email.
         */
        | { enrolled: false; reason: 'no-contact' }
        | { enrolled: true; changed: false }
        | {
              enrolled: true;
              changed: true;
              shareVersion: number;
              /**
               * Set only when the strategy cleared a retired PIN on its own (Nitro
               * post-rebind repair) rather than because the caller asked; the caller
               * must prompt the user to set a new PIN.
               */
              pinCleared?: 'automatic';
          }
    >;

    /** Set or change a PIN by rotating escrow material with an owner proof. */
    setEscrowPin?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        pin: string;
        /** P9.1: only `recoveryEmail`/`recoveryLanguage` apply here; `options.pin`
         *  is ignored in favor of the required top-level `pin`. */
        options?: EscrowEnrollmentOptions;
    }): Promise<void>;

    /** Remove a PIN by rotating escrow material with an owner proof. In
     * nitro/authority mode this is a `replace` enrollment action, which
     * requires `options.recoveryEmail`/`recoveryLanguage`, same as
     * `setEscrowPin`. */
    clearEscrowPin?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        options?: EscrowEnrollmentOptions;
    }): Promise<void>;

    /**
     * LC-2409: re-seal the escrow backup to the account's current contact by proving the
     * current PIN (`replace` + `pinAction: 'keep'`; the enclave checks the PIN matches).
     * The PIN is unchanged and no new salt is sent. Nitro/authority mode only.
     *
     * Throws `EscrowPinMismatchError` when the PIN does not match (the attempt budget is
     * lca-api's, not the enclave's, so its `attemptsRemaining` is 0: not reported), and
     * `PinChangeRequiredError` when only a new PIN can finish (lca-api's confirm limits,
     * a locked or stale PIN, or a PIN that fails today's PIN rules).
     */
    confirmEscrowPin?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        pin: string;
        /** `recoveryEmail` is the contact to seal; `options.pin` is ignored. */
        options?: EscrowEnrollmentOptions;
    }): Promise<void>;

    /**
     * LC-2409: re-seal the escrow backup to the account's current contact. With `pin`,
     * the same as `confirmEscrowPin`. Without it, only for an account with no PIN: the
     * existing forced rotation (`replace` + `keep`), which refuses (nothing rotated) when
     * the account has a PIN. Never enrolls an account that is not already enrolled.
     */
    resealEscrowContact?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
        pin?: string;
        options?: EscrowEnrollmentOptions;
    }): Promise<void>;

    /** Start an escrow hold. Securely persist the returned secrets; null means an existing hold. */
    startEscrowRecovery?(params: {
        /** Account selected by the initiating client, required for Nitro recovery. */
        expectedDid?: string;
        token?: string;
        providerType?: AuthProviderType;
        recoverySessionToken?: string;
        tenantId?: string;
        options?: { releasePolicy?: 'hold' | 'pin'; restart?: boolean };
    }): Promise<{
        holdId: string;
        status: 'pending' | 'cancelled' | 'completed' | 'expired';
        requestedAt: string;
        releaseAfter: string;
        cancelledAt?: string;
        completedAt?: string;
        resumeToken: string | null;
        clientEphemeralPrivateKey: string;
        /** Persist alongside the private key; pass unchanged on status, confirm and restore. */
        expectations?: EscrowRecoveryExpectations;
        pinSalt?: string;
        /** Absent on legacy hold-only strategies. */
        releasePolicy?: 'hold' | 'pin';
        /** Present only for an authority-mode hold-policy hold; see confirmEscrowRecovery. */
        requiresConfirmation?: boolean;
    }>;

    /** Read a hold using its resume proof or the active device's provider session. */
    getEscrowRecoveryStatus?(
        params:
            | { holdId: string; resumeToken: string; expectations?: EscrowRecoveryExpectations }
            | { token: string; providerType: AuthProviderType }
    ): Promise<{
        holdId: string;
        status: 'pending' | 'cancelled' | 'completed' | 'expired';
        requestedAt: string;
        releaseAfter: string;
        /** Absent on legacy hold-only strategies. */
        releasePolicy?: 'hold' | 'pin';
        cancelledAt?: string;
        completedAt?: string;
        /** Only present for an authority-mode hold-policy hold; `confirmed` only appears alongside it. */
        requiresConfirmation?: boolean;
        confirmed?: boolean;
    } | null>;

    /** Cancel a pending hold with a fresh, owner-signed DID challenge. */
    cancelEscrowRecovery?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        signDidAuthVp: DidAuthVpSigner;
    }): Promise<{ cancelled: boolean }>;

    /**
     * Submit the confirmation code the enclave emailed to the account's
     * recovery address. Only meaningful when startEscrowRecovery returned
     * `requiresConfirmation: true`; the resume proof (no DID session exists
     * yet at this point in the flow) is the only credential.
     */
    confirmEscrowRecovery?(params: {
        /** Retained initiating-client bindings, required in Nitro mode, including after reload. */
        expectations?: EscrowRecoveryExpectations;
        holdId: string;
        resumeToken: string;
        code: string;
        tenantId?: string;
    }): Promise<{ success: true }>;

    /** Request a fresh confirmation code for a hold awaiting confirmation. */
    resendEscrowRecoveryCode?(params: {
        holdId: string;
        resumeToken: string;
        tenantId?: string;
    }): Promise<{ success: true }>;

    /** Execute a recovery flow and return the recovered private key + DID */
    executeRecovery(params: {
        token: string;
        providerType: AuthProviderType;
        input: TRecoveryInput;
        /** Optional: validate the reconstructed key's DID before rotating shares */
        didFromPrivateKey?: (privateKey: string) => Promise<string>;
        /** Optional: sign the fresh challenge required to persist rotated shares */
        signDidAuthVp?: DidAuthVpSigner;
        options?: { recoveryEmail?: string; recoveryLanguage?: string };
    }): Promise<RecoveryResult>;

    /** Set up a new recovery method */
    setupRecoveryMethod?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        input: TRecoverySetupInput;
        authUser?: AuthUser;
        /** Optional: sign a DID-Auth VP JWT for server write operations */
        signDidAuthVp?: DidAuthVpSigner;
    }): Promise<TRecoverySetupResult>;

    /** Confirm a pending method after the strategy verifies proof of receipt locally. */
    confirmRecoveryMethod?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        input: TRecoveryConfirmationInput;
        signDidAuthVp?: DidAuthVpSigner;
    }): Promise<void>;

    /** Get configured recovery methods for the authenticated user */
    getAvailableRecoveryMethods?(
        token: string,
        providerType: AuthProviderType
    ): Promise<RecoveryMethodInfo[]>;

    // --- Lost login identity recovery ---

    /** Send an OTP to the verified recovery email without requiring provider auth. */
    startIdentityRecovery?(email: string): Promise<void>;

    /** Verify the OTP and receive a one-use, recovery-scoped session. */
    verifyIdentityRecovery?(email: string, code: string): Promise<IdentityRecoverySession>;

    /** Reconstruct and hard-validate the key before the replacement login is bound. */
    prepareIdentityRecovery?(params: {
        recoverySessionToken: string;
        input: TRecoveryInput;
        didFromPrivateKey: (privateKey: string) => Promise<string>;
    }): Promise<RecoveryResult>;

    /** Whether reconstructed identity recovery is waiting for a replacement login. */
    hasPendingIdentityRecovery?(): boolean;

    /** Discard any reconstructed identity recovery that has not been rebound. */
    cancelIdentityRecovery?(): void;

    /**
     * Bind the current provider identity. A pending PIN sign-in only links the login
     * (no share change); any other pending recovery commits a full share rotation.
     */
    completeIdentityRecovery?(params: {
        token: string;
        providerType: AuthProviderType;
        signDidAuthVp?: DidAuthVpSigner;
        options?: { recoveryEmail?: string; recoveryLanguage?: string };
    }): Promise<RecoveryResult>;

    /**
     * "Secure my account": re-split the key and drop every older auth share version,
     * which signs out other devices and turns off the old recovery methods. With a
     * `pin`, escrow is re-enrolled with that PIN; `null` re-enrolls without one.
     */
    revokeOtherDevices?(params: {
        token: string;
        providerType: AuthProviderType;
        privateKey: string;
        did: string;
        signDidAuthVp: DidAuthVpSigner;
        pin: string | null;
        options?: { recoveryEmail?: string; recoveryLanguage?: string };
    }): Promise<RevokeOtherDevicesResult>;

    // --- Contact method management ---

    /**
     * Verify email ownership and upgrade the user's contact method on the
     * server (e.g., phone → email). The server verifies the OTP code, links
     * the email to the auth account (passwordless), and atomically updates
     * the UserKey contact method.
     *
     * Strategies that don't manage server-side contact methods can omit this.
     *
     * @param token - Auth token for the current session
     * @param providerType - Auth provider type
     * @param previousPhone - The phone number being replaced
     * @param email - The new email address (already OTP-verified client-side)
     * @param code - The 6-digit verification code
     */
    upgradeContactMethod?(
        token: string,
        providerType: AuthProviderType,
        previousPhone: string,
        email: string,
        code: string
    ): Promise<{ customToken?: string } | void>;

    // --- Email backup ---

    /**
     * Send a backup share to the user's email for fail-safe recovery.
     * Called by the coordinator after key setup or migration.
     * Implementation should be fire-and-forget (non-fatal on failure).
     *
     * @param token - Auth token for server communication
     * @param providerType - Auth provider type
     * @param privateKey - The private key to derive the email share from
     * @param email - Destination email address
     */
    sendEmailBackupShare?(
        token: string,
        providerType: AuthProviderType,
        privateKey: string,
        email: string,
        didAuthVp?: string
    ): Promise<void>;

    // --- Share versioning ---

    /**
     * Get the share version associated with the local device share.
     * Used to request the matching auth share from the server and to
     * include in QR cross-device transfers.
     *
     * Returns null for legacy shares with no stored version.
     */
    getLocalShareVersion?(): Promise<number | null>;

    /**
     * Store the share version for the local device share.
     * Called after receiving a device share + version via QR transfer.
     */
    storeLocalShareVersion?(version: number): Promise<void>;

    // --- User scoping ---

    /**
     * Inform the strategy which user is active so it can scope local storage
     * (e.g., device shares) per-user. Called by the coordinator after
     * authentication, before any local-key operations.
     *
     * Strategies that don't need per-user scoping can omit this method.
     *
     * @param userId - Stable, unique identifier for the authenticated user
     *                 (e.g., Firebase UID). Must NOT change across sessions.
     */
    setActiveUser?(userId: string): void;

    // --- Cleanup ---

    /** Return storage keys (e.g., IndexedDB database names) that should be preserved during logout */
    getPreservedStorageKeys(): string[];

    /** Strategy-specific cleanup beyond clearLocalKeys (optional) */
    cleanup?(): Promise<void>;
}
