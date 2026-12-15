/**
 * SSS Key Derivation Strategy
 *
 * Implements KeyDerivationStrategy using Shamir's Secret Sharing.
 * This is the default key derivation strategy for LearnCard.
 *
 * The strategy owns:
 * - Local key storage (IndexedDB device share)
 * - Key splitting and reconstruction (SSS 2-of-4)
 * - Server communication for auth shares
 * - Optional email backup share delivery
 * - Recovery method execution and setup
 * - Storage cleanup knowledge
 */

import type {
    SSSKeyDerivationStrategy,
    ServerKeyStatus,
    AuthProviderType,
    AuthUser,
    RecoveryInput,
    RecoveryResult,
    RecoverySetupInput,
    RecoverySetupResult,
    RecoveryConfirmationInput,
    RecoveryMethodInfo,
    IdentityRecoverySession,
    BackupFile,
    DidAuthVpSigner,
    EscrowAttestationPolicy,
    EscrowHoldStatus,
    EscrowPinAttemptContext,
    EscrowRecoveryStart,
    EscrowEnrollmentState,
    RevokeOtherDevicesResult,
} from './types';
import {
    EscrowPinLockedError,
    EscrowPinMismatchError,
    EscrowPinThrottledError,
    EscrowHoldRestartThrottledError,
    EscrowPinUnavailableError,
    PinSignInStaleError,
} from './types';
import {
    ESCROW_CONFIRM_THROTTLED_MESSAGE,
    ESCROW_CONFIRM_WRONG_PIN_MESSAGE,
    ESCROW_PIN_CHANGE_REQUIRED_MESSAGE,
    ESCROW_PIN_LOCKED_MESSAGE,
    ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE,
    EscrowSharedContactError,
    ESCROW_PIN_MISMATCH_PATTERN,
    ESCROW_PIN_UNAVAILABLE_MESSAGE,
    type ArchivedKeyLookup,
    PinChangeRequiredError,
    type EscrowRecoveryExpectations,
} from '@learncard/types';
import {
    validatePin,
    generatePinSalt,
    derivePinProof,
    ESCROW_PIN_MAX_ATTEMPTS,
} from './escrow-pin';
import {
    canonicalEscrowEmailBrand,
    encryptEscrowBlob,
    generateEscrowKeyPair,
    openEscrowRelease,
} from './escrow-crypto';
import { verifyEnclaveAttestation } from './escrow-attestation';
import {
    createEscrowEnrollmentIntent,
    resolveEscrowEnrollmentAction,
    verifyEscrowAuthorityState,
    verifyEscrowEnrollmentCommit,
    verifyEscrowHoldRecord,
    verifyEscrowCodeDelivery,
    verifyEscrowHoldConfirmation,
    escrowAuthorityMeasurements,
    type EscrowEnrollmentActionInput,
    type EscrowHoldRecordLike,
} from './escrow-authority';
import { getEscrowBlobIdentity } from './escrow-enrollment-intent';
import type { VerifiedEnclaveIdentity, EscrowAuthorityState } from './escrow-authority.types';
import { ESCROW_AUTHORITY_TENANT_PATTERN, EscrowEvidenceError } from './escrow-authority.types';
import type { EscrowEnvelope } from './escrow-crypto';
import type { EmailRelayBranding } from './email-relay-crypto';

import {
    AtomicUpdateError,
    ShareWriteRejectedError,
    atomicRecovery,
    atomicShareUpdate,
    splitAndVerify,
    verifyStoredShares,
} from './atomic-operations';
import type { SSSShares } from './sss';
import { reconstructFromShares } from './sss';
import {
    storeDeviceShare as defaultStoreDeviceShare,
    getDeviceShare as defaultGetDeviceShare,
    hasDeviceShare as defaultHasDeviceShare,
    clearAllShares as defaultClearAllShares,
    deleteDeviceShare as defaultDeleteDeviceShare,
    storeShareVersion as defaultStoreShareVersion,
    getShareVersion as defaultGetShareVersion,
} from './storage';
import { bytesToHex, encryptWithPassword, decryptWithPassword } from './crypto';
import { encryptEmailRelayPayload, generateEmailRelayConfirmationCode } from './email-relay-crypto';
import {
    createPasskeyCredential,
    encryptShareWithPasskey,
    decryptShareWithPasskey,
    isWebAuthnSupported,
    type PasskeyCredential,
} from './passkey';
import {
    shareToRecoveryPhrase,
    recoveryPhraseToShare,
    validateRecoveryPhrase,
    buildRecoveryPhraseChallengeOptions,
} from './recovery-phrase';

const SSS_DB_NAME = 'lcb-sss-keys';
const DEFAULT_DEVICE_SHARE_ID = 'sss-device-share';
const MAX_RECONCILIATION_HISTORY = 5;

/**
 * OFF by default. Every input to the uncarryable-PIN inference (recovery methods,
 * share version, PIN state) comes from lca-api, so a compromised API could forge it
 * for a healthy PIN account and have the client sign away the PIN path (Custard7's
 * PR #1815 review). With it off the strategy returns `pin-reset-required` and the
 * app asks the user to set a new PIN. Enabling it needs an independently trustworthy
 * recovery signal and security sign-off: POST_RECOVERY_ESCROW_REPAIR_DESIGN.md, Q1.
 */
export const DEFAULT_AUTO_CLEAR_UNCARRYABLE_PIN = false;

export interface SSSStorageFunctions {
    storeDeviceShare: (share: string, id?: string) => Promise<void>;
    getDeviceShare: (id?: string) => Promise<string | null>;
    hasDeviceShare: (id?: string) => Promise<boolean>;
    clearAllShares: (id?: string) => Promise<void>;
    deleteDeviceShare: (id?: string) => Promise<void>;
    storeShareVersion: (version: number, id?: string) => Promise<void>;
    getShareVersion: (id?: string) => Promise<number | null>;
}

export interface SSSStrategyConfig {
    /** Enable automatic enrollment under an explicit enclave trust policy. */
    escrow?: {
        enabled: boolean;
        attestation: EscrowAttestationPolicy;
        /**
         * The escrow authority's tenant label: the enclave's measured
         * `ESCROW_AUTHORITY_TENANT`, which it signs into every authority record and
         * requires in every signed enrollment intent. Used for everything the
         * enclave verifies (intent tenant, authority state, hold, code-delivery and
         * persisted recovery expectations). Everything else (X-Tenant-Id, email
         * branding, same-tenant guards) keeps using {@link SSSStrategyConfig.tenantId}.
         *
         * Defaults to `tenantId` (then `'learncard'`). Set it explicitly when this app
         * shares another tenant's single-tenant enclave, e.g. VetPass on LearnCard's
         * (`'learncard'`). Must match `/^[A-Za-z0-9_-]{1,128}$/`.
         */
        authorityTenant?: string;
        /**
         * Display name sealed into the escrow blob for enclave-sent emails
         * (D21, `recoveryBrand`), e.g. `'VetPass'`. Sealed only when the
         * recovery email and language are (nitro enroll/replace), never on a
         * carry. Unset: the enclave brands emails from its measured tenant label.
         *
         * Set only after every live enclave host runs the brand-aware image: an
         * older image drops the field whenever it re-encrypts the blob.
         * Must pass {@link canonicalEscrowEmailBrand} (ASCII letters, digits,
         * space, `-`, `'`, `&`; 1-32 characters); `createSSSStrategy` throws
         * otherwise.
         */
        emailBrand?: string;
    };

    /** Report enrollment failures without logging recovery material. */
    onEscrowError?: (err: unknown) => void;

    /**
     * Nitro repair only: when the signed authority still has a PIN but lca-api holds
     * no PIN to carry (an identity-recovery rebind deleted it), sign a PIN `clear`
     * instead of a `carry` that lca-api would reject with PRECONDITION_FAILED.
     * Defaults to {@link DEFAULT_AUTO_CLEAR_UNCARRYABLE_PIN} (off). Do not enable
     * without security sign-off: POST_RECOVERY_ESCROW_REPAIR_DESIGN.md, open question Q1.
     */
    autoClearUncarryablePin?: boolean;

    /**
     * Called once after every committed automatic PIN clear
     * ({@link SSSStrategyConfig.autoClearUncarryablePin}). Must not throw; defaults
     * to a console warning. Never receives the DID, email or PIN material.
     */
    onEscrowPinAutoCleared?: (event: EscrowPinAutoClearedEvent) => void;

    /** Server URL for key share operations */
    serverUrl: string;

    /** Custom storage functions (defaults to IndexedDB) */
    storage?: SSSStorageFunctions;

    /**
     * Whether email recovery enrollment is enabled. Delivery is synchronous
     * and must be confirmed with the code included in the recovery email.
     *
     * Defaults to false. Controlled by VITE_ENABLE_EMAIL_BACKUP_SHARE env var.
     */
    enableEmailBackupShare?: boolean;

    /** Base64 DER/SPKI P-256 public key pinned for the isolated email relay. */
    escrowRelayPublicKey?: string;

    /** Identifier selecting the matching relay private key during rotation. */
    escrowRelayKeyId?: string;

    /** Tenant branding encrypted into the relay payload with the recovery key. */
    emailBranding?: EmailRelayBranding;

    /**
     * Tenant identifier forwarded as `X-Tenant-Id` on every server request.
     * The lca-api uses this to brand recovery / OTP emails for the active
     * tenant. Defaults to the server's fallback tenant (learncard) when unset.
     */
    tenantId?: string;
}

const defaultStorage: SSSStorageFunctions = {
    storeDeviceShare: defaultStoreDeviceShare,
    getDeviceShare: defaultGetDeviceShare,
    hasDeviceShare: defaultHasDeviceShare,
    clearAllShares: defaultClearAllShares,
    deleteDeviceShare: defaultDeleteDeviceShare,
    storeShareVersion: defaultStoreShareVersion,
    getShareVersion: defaultGetShareVersion,
};

// ---------------------------------------------------------------------------
// Server helpers (internal)
// ---------------------------------------------------------------------------

const buildHeaders = (
    token: string,
    didAuthVp?: string,
    tenantId?: string
): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(didAuthVp ? { Authorization: `Bearer ${didAuthVp}` } : {}),
    ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
});

export const SERVER_REQUEST_TIMEOUT_MS = 30_000;

/** Abort signal for server writes so a stalled socket cannot block logout or key rotation forever. */
const requestTimeoutSignal = (ms = SERVER_REQUEST_TIMEOUT_MS): AbortSignal | undefined =>
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(ms)
        : undefined;

/** HTTP/2 responses have an empty statusText, so always lead with the numeric status. */
const describeHttpStatus = (response: Response): string =>
    response.statusText ? `${response.status} ${response.statusText}` : `${response.status}`;

type EscrowEnrollmentResult =
    | {
          enrolled: false;
          reason: 'disabled' | 'opted-out' | 'not-enrolled' | 'pin-reset-required' | 'no-contact';
      }
    | { enrolled: true; changed: false }
    | { enrolled: true; changed: true; shareVersion: number; pinCleared?: 'automatic' };

/** Telemetry for an automatic post-rebind PIN clear. Carries no DID, email or PIN data. */
export interface EscrowPinAutoClearedEvent {
    type: 'escrow.pin.auto_cleared';
    /** Share version the PIN-free enrollment was committed at. */
    shareVersion: number;
    /** Share version the signed authority was still active at (pre-rebind). */
    authorityShareVersion: number | null;
}

/** HTTP failure metadata without potentially sensitive server response text. */
export class EscrowRequestError extends Error {
    constructor(
        public readonly status: number,
        public readonly reason?: 'codeMismatch' | 'codeExpired' | 'codeLocked'
    ) {
        super('Escrow request failed');
        this.name = 'EscrowRequestError';
    }
}

/** lca-api refused a write because escrow state changed after the caller's reads (409). */
const isConflictRefusal = (error: unknown): boolean =>
    error instanceof EscrowRequestError && error.status === 409;

/** Independently generated splits can reuse a share's final-byte x-coordinate. */
export class DuplicateShareCoordinateError extends Error {
    constructor() {
        super('Stored shares have the same coordinate and cannot be combined');
        this.name = 'DuplicateShareCoordinateError';
    }
}

const fetchAuthShareRaw = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    shareVersion?: number,
    tenantId?: string
) => {
    const response = await fetch(`${serverUrl}/keys/auth-share`, {
        method: 'POST',
        headers: buildHeaders(token, undefined, tenantId),
        signal: requestTimeoutSignal(),
        body: JSON.stringify({
            authToken: token,
            providerType,
            ...(shareVersion != null ? { shareVersion } : {}),
        }),
    });

    if (!response.ok) {
        if (response.status === 404) return null;

        throw new Error(`Failed to fetch key status: ${describeHttpStatus(response)}`);
    }

    return response.json();
};

const putAuthShare = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    authShare: string,
    primaryDid: string,
    didAuthVp?: string,
    tenantId?: string,
    expectedShareVersion?: number
): Promise<{ shareVersion: number; expectedShareVersionChecked: boolean }> => {
    const response = await fetch(`${serverUrl}/keys/auth-share`, {
        method: 'PUT',
        headers: buildHeaders(token, didAuthVp, tenantId),
        signal: requestTimeoutSignal(),
        body: JSON.stringify({
            authToken: token,
            providerType,
            authShare: { encryptedData: authShare, encryptedDek: '', iv: '' },
            primaryDid,
            securityLevel: 'basic',
            sssActivationState: 'provisional',
            expectedShareVersion,
        }),
    });

    if (!response.ok) {
        const message = `Failed to store auth share: ${describeHttpStatus(response)}`;
        // A gateway/server failure or request timeout can arrive AFTER commit.
        // Only an explicit client rejection proves this write was not accepted.
        if (response.status >= 400 && response.status < 500 && response.status !== 408) {
            throw new ShareWriteRejectedError(message);
        }
        throw new Error(message);
    }

    const data = await response.json();

    return {
        shareVersion: data.shareVersion ?? 1,
        expectedShareVersionChecked: data.expectedShareVersionChecked === true,
    };
};

const authShareToString = (authShare: unknown): string | null => {
    if (typeof authShare === 'string') return authShare;

    if (
        typeof authShare === 'object' &&
        authShare !== null &&
        'encryptedData' in authShare &&
        typeof authShare.encryptedData === 'string'
    ) {
        return authShare.encryptedData;
    }

    return null;
};

/**
 * Obtain a server-issued nonce and sign a DID-Auth VP specifically for one
 * write. The server consumes the nonce while creating request context, so a
 * VP returned here cannot authorize a second request.
 */
const requestFreshDidAuthVp = async (
    serverUrl: string,
    privateKey: string,
    did: string,
    signDidAuthVp: DidAuthVpSigner,
    tenantId?: string
): Promise<string> => {
    const bootstrapVp = await signDidAuthVp(privateKey);
    const response = await fetch(`${serverUrl}/keys/challenge`, {
        method: 'POST',
        headers: buildHeaders('', bootstrapVp, tenantId),
        signal: requestTimeoutSignal(),
        body: JSON.stringify({ did }),
    });

    if (!response.ok) {
        throw new Error(`Failed to request DID challenge: ${describeHttpStatus(response)}`);
    }

    const data = (await response.json()) as { challenge?: string };

    if (!data.challenge) throw new Error('DID challenge response was empty');

    return signDidAuthVp(privateKey, data.challenge);
};

interface RecoveryShareResponse {
    encryptedShare?: { encryptedData: string; iv: string; salt?: string };
    shareVersion?: number;
}

const fetchRecoveryShare = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    type: string,
    credentialId?: string,
    tenantId?: string
): Promise<RecoveryShareResponse> => {
    // P0-4: this GET has no body, so — unlike the authToken-in-body pattern
    // used elsewhere in this file — the token travels as an X-Auth-Token
    // header (not Authorization, which is reserved for a DID-Auth VP on
    // this same route for other callers). Never as a query param: those
    // land in proxy/ALB access logs.
    const params = new URLSearchParams({ type, providerType });

    if (credentialId) {
        params.set('credentialId', credentialId);
    }

    const response = await fetch(`${serverUrl}/keys/recovery?${params}`, {
        method: 'GET',
        headers: {
            'Content-Type': 'application/json',
            'X-Auth-Token': token,
            ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
        },
    });

    if (!response.ok) {
        throw new Error(`No ${type} recovery share found`);
    }

    return response.json();
};

interface IdentityRecoverySessionResponse {
    recoverySessionToken: string;
    recoveryMethods: Array<{
        type: string;
        createdAt: string;
        credentialId?: string;
        shareVersion?: number;
    }>;
    primaryDid: string | null;
}

interface IdentityRecoveryMaterialResponse {
    authShare: { encryptedData: string; encryptedDek: string; iv: string };
    encryptedShare?: { encryptedData: string; iv: string; salt?: string };
    primaryDid: string;
    shareVersion: number;
    rebindSessionToken: string;
}

/**
 * Signals that an identity-recovery attempt failed after the one-shot server
 * session was submitted and must be restarted with a new verification code.
 */
export class IdentityRecoverySessionConsumedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'IdentityRecoverySessionConsumedError';
    }
}

const postJson = async <T>(
    url: string,
    body: Record<string, unknown>,
    headers: Record<string, string>
): Promise<T> => {
    const response = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
            message?: string;
            error?: { message?: string };
        } | null;
        const message = data?.error?.message || data?.message || response.statusText;
        if (response.status >= 400 && response.status < 500 && response.status !== 408) {
            throw new ShareWriteRejectedError(message);
        }
        throw new Error(message);
    }

    return response.json();
};

const postRecoveryMethod = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    body: Record<string, unknown>,
    didAuthVp?: string,
    tenantId?: string
) => {
    const response = await fetch(`${serverUrl}/keys/recovery`, {
        method: 'POST',
        headers: buildHeaders(token, didAuthVp, tenantId),
        body: JSON.stringify({ authToken: token, providerType, ...body }),
    });

    if (!response.ok) {
        throw new Error(`Failed to add recovery method: ${describeHttpStatus(response)}`);
    }
};

const postRecoveryConfirmation = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    body: Record<string, unknown>,
    didAuthVp?: string,
    tenantId?: string
): Promise<void> => {
    const response = await fetch(`${serverUrl}/keys/recovery/confirm`, {
        method: 'POST',
        headers: buildHeaders(token, didAuthVp, tenantId),
        body: JSON.stringify({ authToken: token, providerType, ...body }),
    });

    if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
            message?: string;
            error?: { message?: string };
        } | null;
        const message =
            data?.error?.message || data?.message || `Failed to confirm recovery method`;

        throw new Error(message);
    }
};

const calculateShareChecksum = async (share: string): Promise<string> => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(share));

    return bytesToHex(new Uint8Array(digest));
};

/** Two tap-to-confirm questions with six choices each: a 1-in-36 guess. */
export const RECOVERY_PHRASE_CHALLENGE_COUNT = 2;

export const selectRecoveryPhraseChallengeIndices = (
    wordCount: number,
    challengeCount = RECOVERY_PHRASE_CHALLENGE_COUNT
): number[] => {
    if (wordCount < challengeCount) {
        throw new Error('Recovery phrase does not contain enough words for confirmation');
    }

    const indices = new Set<number>();
    // Rejection sampling: discard values in the partial top bucket so every
    // index is equally likely (avoids modulo bias flagged by CodeQL).
    const limit = 0x1_0000_0000 - (0x1_0000_0000 % wordCount);

    while (indices.size < challengeCount) {
        const randomValue = crypto.getRandomValues(new Uint32Array(1))[0];

        if (randomValue === undefined) throw new Error('Failed to choose recovery phrase words');
        if (randomValue >= limit) continue;

        indices.add(randomValue % wordCount);
    }

    return [...indices].sort((a, b) => a - b);
};

/**
 * Format an email share with a 4-character hex version prefix.
 *
 * Example: version 12 + share "47dee4…" → "000c47dee4…"
 *
 * The 4-hex-digit prefix keeps the entire string as one contiguous
 * hex blob, so double-clicking in an email selects the whole thing
 * (no word-boundary characters like ":" to trip up selection).
 */
export const VERSION_PREFIX_LEN = 4;

export const formatVersionedEmailShare = (emailShare: string, shareVersion: number): string =>
    shareVersion.toString(16).padStart(VERSION_PREFIX_LEN, '0') + emailShare;

/**
 * Parse a versioned email share string back into its components.
 * Expects a 4-char hex version prefix followed by the hex share.
 * Returns the raw hex share and the version number (if present).
 */
export const parseVersionedEmailShare = (
    input: string
): { share: string; version: number | undefined } => {
    if (input.length > VERSION_PREFIX_LEN) {
        const prefix = input.slice(0, VERSION_PREFIX_LEN);
        const maybeVersion = parseInt(prefix, 16);

        if (!isNaN(maybeVersion) && maybeVersion > 0) {
            return { share: input.slice(VERSION_PREFIX_LEN), version: maybeVersion };
        }
    }

    // No valid prefix — treat the whole string as a raw share (no version)
    return { share: input, version: undefined };
};

const sendEmailBackupShare = async (
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    emailShare: string,
    email: string,
    escrowRelayPublicKey: string,
    escrowRelayKeyId: string,
    emailBranding?: EmailRelayBranding,
    shareVersion?: number,
    didAuthVp?: string,
    tenantId?: string
): Promise<void> => {
    const recoveryKey =
        shareVersion != null ? formatVersionedEmailShare(emailShare, shareVersion) : emailShare;
    const confirmationCode = generateEmailRelayConfirmationCode();
    const relayPayload = await encryptEmailRelayPayload(
        {
            targetEmail: email,
            recoveryKey,
            confirmationCode,
            branding: emailBranding,
        },
        escrowRelayPublicKey,
        escrowRelayKeyId
    );
    const response = await fetch(`${serverUrl}/keys/email-backup`, {
        method: 'POST',
        headers: buildHeaders(token, didAuthVp, tenantId),
        body: JSON.stringify({
            authToken: token,
            providerType,
            relayPayload,
            confirmationCode,
            email,
            shareVersion,
        }),
    });

    if (!response.ok) {
        throw new Error(`Failed to send recovery share: ${describeHttpStatus(response)}`);
    }
};

interface PersistedShareUpdate {
    shares: SSSShares;
    shareVersion: number;
}

let rotationChain: Promise<unknown> = Promise.resolve();

/**
 * Serialize every share rotation (device + server write pair). Two rotations
 * interleaving would leave the device share and the server auth share on
 * different polynomials, which locks the account out on the next reconstruct.
 */
export const withRotationLock = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = rotationChain.then(operation, operation);
    rotationChain = run.catch(() => undefined);
    return run;
};

// Reuse the storage abstraction's encrypted, per-ID entries. No new methods are
// required of custom stores, and adaptive storage retains its session-only mode.
const pendingShareId = (storageId?: string): string =>
    `sss-pending-share:${storageId ?? DEFAULT_DEVICE_SHARE_ID}`;

/** DID_CHALLENGE_TTL_SECS (5 minutes) plus a processing margin for auth-share PUTs. */
export const PENDING_WRITE_EXPIRY_MS = 10 * 60 * 1000;
const MAX_PENDING_SHARE_CANDIDATES = 8;

export interface PendingShareCandidate {
    share: string;
    createdAt: number;
}

/**
 * Read device-only candidates from independent splits; never persist an auth,
 * recovery, or email share here (two shares from one split reveal the key).
 * Legacy raw shares have unknown age, but must still be checked before expiry.
 * Mutating helpers must run under the account's share-update lock.
 */
export const readPendingShareCandidates = async (
    storage: SSSStorageFunctions,
    storageId?: string
): Promise<PendingShareCandidate[]> => {
    const raw = await storage.getDeviceShare(pendingShareId(storageId));
    if (!raw) return [];
    if (!raw.trimStart().startsWith('{')) return [{ share: raw, createdAt: 0 }];
    const data: unknown = JSON.parse(raw);
    if (
        !data ||
        typeof data !== 'object' ||
        !('v' in data) ||
        data.v !== 1 ||
        !('candidates' in data) ||
        !Array.isArray(data.candidates) ||
        !data.candidates.every(
            (candidate: unknown) =>
                candidate !== null &&
                typeof candidate === 'object' &&
                'share' in candidate &&
                typeof candidate.share === 'string' &&
                'createdAt' in candidate &&
                typeof candidate.createdAt === 'number' &&
                Number.isFinite(candidate.createdAt) &&
                candidate.createdAt >= 0
        )
    )
        throw new Error('Invalid pending share candidates');
    return data.candidates as PendingShareCandidate[];
};

/** Clear only an empty/resolved queue or when explicitly forgetting this device. */
export const clearPendingShareCandidates = async (
    storage: SSSStorageFunctions,
    storageId?: string
): Promise<void> => storage.clearAllShares(pendingShareId(storageId));

/** Persist the versioned device-only queue without storing another share of any split. */
export const writePendingShareCandidates = async (
    storage: SSSStorageFunctions,
    candidates: PendingShareCandidate[],
    storageId?: string
): Promise<void> => {
    if (!candidates.length) return clearPendingShareCandidates(storage, storageId);
    await storage.storeDeviceShare(JSON.stringify({ v: 1, candidates }), pendingShareId(storageId));
};

/** Append a candidate; never evict a live write to make room for another one. */
export const addPendingShareCandidate = async (
    storage: SSSStorageFunctions,
    candidate: PendingShareCandidate,
    storageId?: string
): Promise<void> => {
    const candidates = await readPendingShareCandidates(storage, storageId);
    if (candidates.length >= MAX_PENDING_SHARE_CANDIDATES) {
        throw new AtomicUpdateError(
            'Reconcile the pending share update before writing new shares',
            'store_device',
            false
        );
    }
    await writePendingShareCandidates(storage, [...candidates, candidate], storageId);
};

/** Roll back only the definitively rejected operation, preserving earlier in-flight writes. */
export const removePendingShareCandidate = async (
    storage: SSSStorageFunctions,
    share: string,
    storageId?: string
): Promise<void> => {
    const candidates = await readPendingShareCandidates(storage, storageId);
    await writePendingShareCandidates(
        storage,
        candidates.filter(candidate => candidate.share !== share),
        storageId
    );
};

interface CurrentShareSnapshot {
    currentVersion: number | null;
    authShare: string | null;
}

/**
 * Check current and retained history before expiry: an expired nonce does not
 * prove a write never committed. Keep unrelated live writes even after promotion,
 * since older servers may still commit them after this read.
 */
export const resolvePendingShareCandidates = async (
    storage: SSSStorageFunctions,
    storageId: string | undefined,
    fetchCurrent: () => Promise<CurrentShareSnapshot>,
    expectedDid: string,
    didFromPrivateKey: (key: string) => Promise<string>,
    assertActiveUser: () => void = () => {},
    onPromoted?: (snapshot: CurrentShareSnapshot) => void,
    fetchHistorical?: (version: number) => Promise<string | null>
): Promise<{ snapshot: CurrentShareSnapshot; privateKey: string | null }> => {
    const candidates = await readPendingShareCandidates(storage, storageId);
    const snapshot = await fetchCurrent();
    assertActiveUser();
    const { authShare, currentVersion } = snapshot;
    if (
        authShare &&
        (currentVersion === null || !Number.isInteger(currentVersion) || currentVersion < 1)
    ) {
        throw new Error('Current auth share is missing a valid share version');
    }
    if (authShare && currentVersion !== null) {
        for (const candidate of candidates) {
            const health = await verifyStoredShares(
                { getDevice: async () => candidate.share, getAuth: async () => authShare },
                expectedDid,
                didFromPrivateKey
            );
            assertActiveUser();
            if (!health.healthy) continue;
            const privateKey = await reconstructFromShares([candidate.share, authShare]);
            assertActiveUser();
            await storage.storeDeviceShare(candidate.share, storageId);
            await storage.storeShareVersion(currentVersion, storageId);
            await removePendingShareCandidate(storage, candidate.share, storageId);
            assertActiveUser();
            onPromoted?.(snapshot);
            return { snapshot, privateKey };
        }
    }
    const matched = new Set<string>();
    const history = new Map<number, string>();
    let historyComplete = true;
    if (candidates.length && currentVersion !== null) {
        for (
            let version = currentVersion - 1;
            version >= 1 && version >= currentVersion - MAX_RECONCILIATION_HISTORY;
            version--
        ) {
            if (!fetchHistorical) {
                historyComplete = false;
                break;
            }
            try {
                const share = await fetchHistorical(version);
                if (share) history.set(version, share);
            } catch {
                // An unavailable version cannot prove a candidate is dead.
                historyComplete = false;
            }
            assertActiveUser();
        }
    }
    const mainShare = await storage.getDeviceShare(storageId);
    let mainHealthy = false;
    const retainedShares = [...history.values(), ...(authShare ? [authShare] : [])];
    if (mainShare) {
        for (const share of retainedShares) {
            const health = await verifyStoredShares(
                { getDevice: async () => mainShare, getAuth: async () => share },
                expectedDid,
                didFromPrivateKey
            );
            assertActiveUser();
            if (health.healthy) {
                mainHealthy = true;
                break;
            }
        }
    }
    let promoted: string | undefined;
    for (const candidate of candidates) {
        for (const [version, share] of history) {
            const health = await verifyStoredShares(
                { getDevice: async () => candidate.share, getAuth: async () => share },
                expectedDid,
                didFromPrivateKey
            );
            assertActiveUser();
            if (!health.healthy) continue;
            matched.add(candidate.share);
            if (!mainHealthy && !promoted) {
                await storage.storeDeviceShare(candidate.share, storageId);
                await storage.storeShareVersion(version, storageId);
                assertActiveUser();
                onPromoted?.({ currentVersion: version, authShare: share });
                promoted = candidate.share;
            }
            break;
        }
    }
    const live = candidates.filter(
        candidate =>
            candidate.share !== promoted &&
            (matched.has(candidate.share) ||
                !historyComplete ||
                (candidate.createdAt !== 0 &&
                    Date.now() - candidate.createdAt <= PENDING_WRITE_EXPIRY_MS))
    );
    if (live.length !== candidates.length) {
        assertActiveUser();
        await writePendingShareCandidates(storage, live, storageId);
    }
    return { snapshot, privateKey: null };
};

const activeShareUpdates = new WeakMap<SSSStorageFunctions, Set<string>>();
const shareUpdateStorageOwners = new WeakMap<SSSStorageFunctions, SSSStorageFunctions>();

/** Protect the pending slot from overlapping writers and reconciliation. */
const withShareUpdateLock = async <T>(
    storage: SSSStorageFunctions,
    storageId: string | undefined,
    operation: () => Promise<T>
): Promise<T> => {
    const id = pendingShareId(storageId);
    const owner = shareUpdateStorageOwners.get(storage) ?? storage;
    const active = activeShareUpdates.get(owner) ?? new Set<string>();
    activeShareUpdates.set(owner, active);
    const busy = (): AtomicUpdateError =>
        new AtomicUpdateError('A share update is already in progress', 'store_device', false);

    if (active.has(id)) throw busy();
    active.add(id);
    try {
        // Web Locks also serialize default IndexedDB storage across tabs. The
        // in-process guard supports runtimes/custom stores without that API.
        if (typeof navigator !== 'undefined' && navigator.locks) {
            return await navigator.locks.request(id, { ifAvailable: true }, async lock => {
                if (!lock) throw busy();
                return operation();
            });
        }
        return await operation();
    } finally {
        active.delete(id);
    }
};

const persistSharesWithoutLock = async (
    privateKey: string,
    serverUrl: string,
    token: string,
    providerType: AuthProviderType,
    primaryDid: string,
    storage: SSSStorageFunctions,
    storageId?: string,
    didFromPrivateKey?: (pk: string) => Promise<string>,
    signDidAuthVp?: DidAuthVpSigner,
    tenantId?: string,
    onPromoted?: (snapshot: CurrentShareSnapshot) => void,
    assertActiveUser: () => void = () => {}
): Promise<PersistedShareUpdate> => {
    // Defensive DID check — refuse to rotate if the key is wrong
    if (primaryDid && didFromPrivateKey) {
        const derivedDid = await didFromPrivateKey(privateKey);

        if (derivedDid && derivedDid !== primaryDid) {
            throw new Error(
                'rotateShares: key does not match expected DID — refusing to overwrite server shares'
            );
        }
    }

    const { snapshot } = await resolvePendingShareCandidates(
        storage,
        storageId,
        async () => {
            const data = await fetchAuthShareRaw(
                serverUrl,
                token,
                providerType,
                undefined,
                tenantId
            );
            return {
                currentVersion: data?.shareVersion ?? null,
                authShare: authShareToString(data?.authShare),
            };
        },
        primaryDid,
        didFromPrivateKey ??
            (async key => (key === privateKey ? primaryDid : `${primaryDid}:mismatch`)),
        assertActiveUser,
        onPromoted,
        async version =>
            authShareToString(
                (await fetchAuthShareRaw(serverUrl, token, providerType, version, tenantId))
                    ?.authShare
            )
    );

    // Acquire authorization before staging: failures here cannot have committed
    // an auth-share write and must not leave an unresolved pending operation.
    const didAuthVp = signDidAuthVp
        ? await requestFreshDidAuthVp(serverUrl, privateKey, primaryDid, signDidAuthVp, tenantId)
        : undefined;
    assertActiveUser();
    let shareVersion: number | undefined;
    let stagedShare = '';

    const shares = await atomicShareUpdate(privateKey, {
        storeDevice: async share => {
            assertActiveUser();
            stagedShare = share;
            await addPendingShareCandidate(storage, { share, createdAt: Date.now() }, storageId);
        },
        clearDevice: () => removePendingShareCandidate(storage, stagedShare, storageId),
        storeAuth: async share => {
            assertActiveUser();
            const result = await putAuthShare(
                serverUrl,
                token,
                providerType,
                share,
                primaryDid,
                didAuthVp,
                tenantId,
                snapshot.currentVersion ?? 0
            );

            shareVersion = result.shareVersion;
        },
    });

    if (shareVersion === undefined) {
        throw new Error('Server did not return a share version');
    }

    await storage.storeDeviceShare(shares.deviceShare, storageId);
    await storage.storeShareVersion(shareVersion, storageId);
    await removePendingShareCandidate(storage, shares.deviceShare, storageId);
    assertActiveUser();

    return { shares, shareVersion };
};

const persistSharesAtomically = (
    ...args: Parameters<typeof persistSharesWithoutLock>
): Promise<PersistedShareUpdate> =>
    withShareUpdateLock(args[5], args[6], () =>
        withRotationLock(() => persistSharesWithoutLock(...args))
    );

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create an SSS key derivation strategy.
 *
 * @example
 * ```ts
 * const sssStrategy = createSSSStrategy({
 *     serverUrl: 'https://api.learncard.com',
 * });
 *
 * // Use with AuthCoordinator
 * const coordinator = createAuthCoordinator({
 *     authProvider,
 *     keyDerivation: sssStrategy,
 * });
 * ```
 */
export function createSSSStrategy(config: SSSStrategyConfig): SSSKeyDerivationStrategy {
    const {
        serverUrl,
        enableEmailBackupShare = false,
        escrowRelayPublicKey = '',
        escrowRelayKeyId = '',
        emailBranding,
        tenantId,
    } = config;
    // Enclave-verified tenant (see SSSStrategyConfig.escrow.authorityTenant); never
    // sent as X-Tenant-Id. Defaults keep LearnCard/Scouts behaviour unchanged.
    const authorityTenant = config.escrow?.authorityTenant ?? tenantId ?? 'learncard';
    if (config.escrow && !ESCROW_AUTHORITY_TENANT_PATTERN.test(authorityTenant))
        throw new Error(
            'Invalid escrow authority tenant: expected 1-128 letters, digits, "_" or "-".'
        );
    // D21: strict on write (the enclave and parsers are lenient on read), and
    // canonicalized once here so every enrollment path seals the same value.
    const emailBrand =
        config.escrow?.emailBrand === undefined
            ? undefined
            : canonicalEscrowEmailBrand(config.escrow.emailBrand);
    if (config.escrow?.emailBrand !== undefined && emailBrand === undefined)
        throw new Error(
            'Invalid escrow email brand: expected 1-32 ASCII letters, digits, spaces, "-", "\'" or "&", starting with a letter.'
        );
    const storage = config.storage || defaultStorage;
    let storageGeneration = 0;
    const localWrites = new Set<Promise<void>>();

    // Capture before any await (including the rotation lock). A forgotten device
    // must not be restored by a late write or by atomic-update rollback.
    const guardedStorage = (): SSSStorageFunctions & { assertCurrent: () => void } => {
        const generation = storageGeneration;
        const assertCurrent = (): void => {
            if (generation !== storageGeneration)
                throw new Error('This recovery request was cancelled.');
        };
        const write = (operation: () => Promise<void>): Promise<void> => {
            if (generation !== storageGeneration) {
                return Promise.reject(new Error('This recovery request was cancelled.'));
            }
            const pending = operation();
            localWrites.add(pending);
            return pending.finally(() => localWrites.delete(pending));
        };
        const guarded: SSSStorageFunctions & { assertCurrent: () => void } = {
            ...storage,
            assertCurrent,
            storeDeviceShare: (share, id) => write(() => storage.storeDeviceShare(share, id)),
            storeShareVersion: (version, id) => write(() => storage.storeShareVersion(version, id)),
            clearAllShares: id => write(() => storage.clearAllShares(id)),
            deleteDeviceShare: id => write(() => storage.deleteDeviceShare(id)),
        };
        // Every request wrapper must share the underlying store's pending-slot lock.
        shareUpdateStorageOwners.set(guarded, storage);
        return guarded;
    };

    /**
     * Per-user storage ID. When set, device shares are keyed as
     * `sss-device-share:<userId>` so multiple accounts can coexist
     * on the same device without overwriting each other.
     *
     * Set by `setActiveUser()` — called by the coordinator after auth.
     * When undefined, falls back to the global default key (backward compat).
     */
    let activeStorageId: string | undefined;

    /**
     * Cached email share from the most recent `splitKey()` call.
     * Used by `sendEmailBackupShare()` so the emailed share comes from
     * the same split as the device + auth shares — required for SSS
     * reconstruction to work.
     */
    let lastEmailShare: string | undefined;

    /**
     * Cached share version from the most recent `storeAuthShare()` or
     * `setupRecoveryMethod()` call. Used by `sendEmailBackupShare()` to
     * prepend the version to the emailed share so recovery can fetch the
     * matching auth share.
     */
    let lastShareVersion: number | undefined;

    let pendingPhraseConfirmation:
        | {
              phrase: string;
              challengeWordIndices: number[];
          }
        | undefined;
    let pendingBackupConfirmation:
        | {
              backupFile: BackupFile;
              recoveryShare: string;
          }
        | undefined;

    let pendingIdentityRecovery:
        | {
              privateKey: string;
              primaryDid: string;
              recoveryShare: string;
              authShare: string;
              rebindSessionToken: string;
              /** Recovered from an existing escrow enrollment (hold or PIN), not another method. */
              fromEscrow: boolean;
              /**
               * PIN sign-in awaiting a new login: completion only links that login
               * (no re-split, no history or recovery-method change) at this version.
               */
              pinKeep?: { shareVersion: number; pinAttempts?: EscrowPinAttemptContext };
              rebind?: { shares: SSSShares; storageId: string | undefined; attempted: boolean };
          }
        | undefined;

    /** Last server response, including which version its auth share resolved. */
    let lastServerSnapshot: {
        currentVersion: number | null;
        resolvedVersion: number | null;
        authShare: string | null;
        primaryDid: string | null;
    } | null = null;

    let escrowEnrollmentInFlight: Promise<EscrowEnrollmentResult> | undefined;
    // A stale-blob repair is attempted at most once per strategy instance
    // (i.e. once per app session); a failed attempt is logged and left for
    // the next session rather than retried on every subsequent call.
    let staleEscrowReenrollAttempted = false;
    let verifiedEscrowEnvelope: EscrowEnvelope | undefined;

    // Material from a rotation whose escrow POST failed. Retained in memory so a
    // retry within this session re-posts instead of burning another share version.
    // TODO(escrow): this cannot survive a reload; a cross-login guard needs the
    // server to expose a pending (unconfirmed) escrow record for the current version.
    let unenrolledRotation:
        | {
              shares: SSSShares;
              shareVersion: number;
              primaryDid: string;
              clearPin?: boolean;
              // A salt is public metadata, never retain the PIN or derived verifier.
              confirmSource?: {
                  salt: string;
                  storageGeneration: number;
                  shareVersion: number;
                  authorityGeneration: string;
                  pinGeneration: number;
                  enrollmentEpoch: number;
                  blobIdentity: string;
              };
          }
        | undefined;

    const escrowRequest = async <T>(
        path: string,
        init: RequestInit,
        pinAttempt = false
    ): Promise<T> => {
        const response = await fetch(`${serverUrl}/keys/escrow${path}`, {
            signal: requestTimeoutSignal(),
            ...init,
        });
        // Never propagate response bodies or status text that could contain secrets.
        if (!response.ok) {
            if (path === '/confirm' && response.status === 403) {
                const body: unknown = await response.json().catch(() => undefined);
                const reason =
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    typeof body.message === 'string'
                        ? body.message
                        : undefined;
                throw new EscrowRequestError(
                    response.status,
                    reason === 'codeMismatch' || reason === 'codeExpired' || reason === 'codeLocked'
                        ? reason
                        : undefined
                );
            }
            if (!pinAttempt && path === '/recover' && response.status === 412) {
                const body: unknown = await response.json().catch(() => undefined);
                if (
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    body.message === ESCROW_SHARED_SCHOOL_CONTACT_MESSAGE
                )
                    throw new EscrowSharedContactError();
            }
            if (!pinAttempt && path === '/recover' && response.status === 429) {
                const body: unknown = await response.json().catch(() => undefined);
                const message =
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    typeof body.message === 'string'
                        ? body.message
                        : '';
                const retryAfter =
                    /Try again after (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\./.exec(
                        message
                    )?.[1];
                throw new EscrowHoldRestartThrottledError(
                    retryAfter && Number.isFinite(Date.parse(retryAfter)) ? retryAfter : undefined
                );
            }
            if (pinAttempt && response.status === 429) {
                const body: unknown = await response.json().catch(() => undefined);
                if (
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    body.message === ESCROW_PIN_LOCKED_MESSAGE
                ) {
                    throw new EscrowPinLockedError();
                }
                throw new EscrowPinThrottledError();
            }
            if (pinAttempt && response.status === 403) {
                const body: unknown = await response.json().catch(() => undefined);
                if (
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    body.message === ESCROW_PIN_UNAVAILABLE_MESSAGE
                ) {
                    throw new EscrowPinUnavailableError();
                }
                if (
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    typeof body.message === 'string' &&
                    body.message.startsWith('Incorrect PIN.')
                ) {
                    const match = ESCROW_PIN_MISMATCH_PATTERN.exec(body.message);
                    const remaining = match ? Number(match[1]) : 0;
                    // Older/malformed responses must not invent remaining guesses; use 0.
                    throw new EscrowPinMismatchError(
                        Number.isSafeInteger(remaining) &&
                            remaining >= 0 &&
                            remaining < ESCROW_PIN_MAX_ATTEMPTS
                            ? remaining
                            : 0
                    );
                }
            }
            // LC-2409 PIN confirm (`replace` + `keep`) on the enroll path: lca-api maps the
            // enclave's PIN-match refusal to "Incorrect PIN." (no count: the confirm budget is
            // lca-api's, not the enclave's), its confirm limits to "choose a new PIN" and its
            // hourly confirm limit to "try again later".
            if (
                path === '' &&
                (response.status === 403 || response.status === 412 || response.status === 429)
            ) {
                const body: unknown = await response.json().catch(() => undefined);
                const message =
                    body &&
                    typeof body === 'object' &&
                    'message' in body &&
                    typeof body.message === 'string'
                        ? body.message
                        : undefined;
                if (response.status === 403 && message === ESCROW_CONFIRM_WRONG_PIN_MESSAGE)
                    throw new EscrowPinMismatchError(0);
                if (response.status === 412 && message === ESCROW_PIN_CHANGE_REQUIRED_MESSAGE)
                    throw new PinChangeRequiredError();
                if (response.status === 429 && message === ESCROW_CONFIRM_THROTTLED_MESSAGE)
                    throw new EscrowPinThrottledError();
            }
            throw new EscrowRequestError(response.status);
        }
        try {
            return await response.json();
        } catch {
            throw new EscrowRequestError(response.status);
        }
    };

    const fetchVerifiedEnclaveKey = async (): Promise<VerifiedEnclaveIdentity> => {
        if (!config.escrow?.enabled) throw new Error('Escrow enrollment is disabled');
        const nonce = crypto.getRandomValues(new Uint8Array(32));
        const nonceHex = Array.from(nonce, byte => byte.toString(16).padStart(2, '0')).join('');
        const { attestation } = await escrowRequest<{ attestation: unknown }>(
            `/attestation?nonce=${nonceHex}`,
            {
                method: 'GET',
                headers: buildHeaders('', undefined, tenantId),
            }
        );
        return verifyEnclaveAttestation(attestation, config.escrow.attestation, nonce);
    };

    /** Shared by the public `getEscrowRecoveryStatus` and [D]'s internal
     * confirm-time verification, so both read the enclave-signed
     * `holdRecord` field via this package's own `EscrowHoldStatus` type
     * rather than the narrower cross-package `KeyDerivationStrategy`
     * interface (which never exposes it to generic callers). */
    const fetchEscrowHoldStatus = async (
        params:
            | { holdId: string; resumeToken: string }
            | { token: string; providerType: AuthProviderType }
    ): Promise<EscrowHoldStatus | null> => {
        const query = new URLSearchParams(
            'holdId' in params ? { holdId: params.holdId } : { providerType: params.providerType }
        );
        const secret = 'holdId' in params ? params.resumeToken : params.token;
        const result = await escrowRequest<{ hold: EscrowHoldStatus | null }>(`/status?${query}`, {
            method: 'GET',
            headers: {
                ...buildHeaders('', undefined, tenantId),
                'X-Auth-Token': secret,
            },
        });
        return result.hold;
    };

    const recoveryExpectations = (
        holdId: string,
        expected?: EscrowRecoveryExpectations
    ): EscrowRecoveryExpectations => {
        if (
            !expected ||
            expected.holdId !== holdId ||
            expected.tenant !== authorityTenant ||
            !expected.did ||
            !expected.clientEphemeralPublicKey ||
            !expected.blobHash ||
            !expected.authorityGeneration ||
            !expected.holdDigest ||
            !expected.ledgerPublicKey ||
            !expected.keyId
        )
            throw new EscrowEvidenceError();
        // Do not let callers mutate the bindings while attestation/network IO is pending.
        return { ...expected };
    };

    const verifyPendingHold = async (
        status: EscrowHoldStatus,
        expected: EscrowRecoveryExpectations,
        identity: VerifiedEnclaveIdentity
    ): Promise<EscrowHoldRecordLike> => {
        if (
            !config.escrow ||
            identity.mode !== 'nitro' ||
            !identity.authority ||
            identity.authority.ledgerPublicKey !== expected.ledgerPublicKey ||
            ![identity.keyId, ...identity.previousKeyIds].includes(expected.keyId) ||
            status.holdId !== expected.holdId ||
            !status.holdRecord
        )
            throw new EscrowEvidenceError();
        const record = status.holdRecord;
        const verified = await verifyEscrowHoldRecord(record, expected, identity, {
            historical: true,
            allowedMeasurements: await escrowAuthorityMeasurements(config.escrow.attestation),
            authorityGeneration: expected.authorityGeneration,
        });
        if (
            verified.holdDigest !== expected.holdDigest ||
            verified.receipt.keyId !== expected.keyId
        )
            throw new EscrowEvidenceError();
        return record;
    };

    const fetchAuthorityState = async (
        token: string,
        providerType: AuthProviderType,
        privateKey: string,
        did: string,
        signer: DidAuthVpSigner,
        identity: VerifiedEnclaveIdentity,
        assertCurrent: () => void
    ): Promise<EscrowAuthorityState> => {
        assertCurrent();
        if (identity.mode !== 'nitro' || !identity.authority)
            throw new Error('The enclave does not support verified enrollment.');
        const nonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte =>
            byte.toString(16).padStart(2, '0')
        ).join('');
        const vp = await requestFreshDidAuthVp(serverUrl, privateKey, did, signer, tenantId);
        assertCurrent();
        const response = await escrowRequest<unknown>('/authority-state', {
            method: 'POST',
            headers: buildHeaders(token, vp, tenantId),
            body: JSON.stringify({ authToken: token, providerType, nonce }),
        });
        const result = await verifyEscrowAuthorityState(
            response,
            nonce,
            authorityTenant,
            did,
            identity
        );
        assertCurrent();
        return result;
    };

    const enrollEscrow = async (
        token: string,
        providerType: AuthProviderType,
        privateKey: string,
        primaryDid: string,
        // Only the recovery share is sealed; a PIN sign-in re-set has no other share.
        shares: Pick<SSSShares, 'recoveryShare'>,
        shareVersion: number,
        signDidAuthVp?: DidAuthVpSigner,
        verifiedKey?: VerifiedEnclaveIdentity,
        pinMaterial?: { pinSalt: string; pinVerifier: string },
        clearPin = false,
        assertCurrent = guardedStorage().assertCurrent,
        // P9.1 (attack C): the device's own authenticated-account email + app
        // locale, bound into both the blob plaintext and the signed intent for
        // nitro/authority mode. Kept last (after the long-established
        // `assertCurrent` position) so existing positional callers that pass
        // `assertCurrent` explicitly are never silently shifted. Only
        // included in the blob plaintext when this call will resolve to
        // enroll/replace (see `willCarryPin` below) — Rust rejects a Carry
        // target blob whose plaintext already carries either field, since
        // the enclave always fills them in from the source blob instead.
        recoveryEmail = '',
        recoveryLanguage = '',
        // Same-PIN refresh after a PIN sign-in (E): the server writes only while the
        // current PIN still shows exactly these charges.
        expectedPinCharges?: { attemptsRemaining: number; wrongAttempts: number },
        // LC-2409 confirm-current-PIN re-seal: the verifier of the typed PIN under the
        // current salt. Sealed into the target blob with the intent's `confirm` input
        // (`replace` + `keep`), and no `pinSalt` is sent; the enclave refuses the write
        // unless it matches the current verifier. Nitro/authority mode only.
        keepPinVerifier?: string,
        // LC-2409 no-PIN contact re-seal: the caller checked "no PIN" on an earlier read,
        // and this call clears the PIN (the forced rotation). Refused here, on the
        // authority state the signed intent is built from (its expected enrollment version
        // then fences the commit), if a PIN was set since, so the re-seal never clears one.
        refuseExistingPin = false
    ): Promise<void> => {
        if (!config.escrow?.enabled) throw new Error('Escrow enrollment is disabled');
        if (!signDidAuthVp) throw new Error('DID proof signing is required for escrow enrollment');
        if (keepPinVerifier !== undefined && (pinMaterial || clearPin))
            throw new Error('A PIN confirm cannot also set or clear the PIN.');
        const identity = verifiedKey ?? (await fetchVerifiedEnclaveKey());
        assertCurrent();
        const { publicKey, keyId } = identity;
        const authority =
            config.escrow.attestation.mode === 'nitro'
                ? await fetchAuthorityState(
                      token,
                      providerType,
                      privateKey,
                      primaryDid,
                      signDidAuthVp,
                      identity,
                      assertCurrent
                  )
                : undefined;
        if (refuseExistingPin && authority?.hasPin)
            throw new Error('Enter your PIN to update the recovery contact.');
        // lca-api cannot keep a PIN without a salt outside authority mode.
        if (keepPinVerifier !== undefined && !authority)
            throw new Error('Confirming a PIN needs verified automatic recovery.');
        const actionInput: EscrowEnrollmentActionInput = pinMaterial
            ? 'set'
            : keepPinVerifier !== undefined
              ? 'confirm'
              : clearPin
                ? 'clear'
                : 'automatic';
        // P9.1 (attack C): calls the SAME `resolveEscrowEnrollmentAction` used
        // by `createEscrowEnrollmentIntent` below, so the blob PLAINTEXT built
        // here and the signed intent built later always agree on whether this
        // is a carry — the enclave rejects a Carry target blob whose
        // plaintext carries a non-null recoveryEmail/recoveryLanguage.
        const bindsRecoveryContact =
            !authority ||
            resolveEscrowEnrollmentAction(authority, actionInput).bindsRecoveryContact;
        const pinVerifier = pinMaterial?.pinVerifier ?? keepPinVerifier;
        const envelope = await encryptEscrowBlob(
            {
                recoveryShare: shares.recoveryShare,
                did: primaryDid,
                shareVersion,
                ...(pinVerifier !== undefined ? { pinVerifier } : {}),
                // D21: the brand is sealed exactly when the contact is, so a
                // carry (whose target the enclave refuses if it claims one)
                // never sends it; the enclave inherits the source's brand.
                ...(authority && recoveryEmail && bindsRecoveryContact
                    ? {
                          recoveryEmail,
                          recoveryLanguage,
                          ...(emailBrand ? { recoveryBrand: emailBrand } : {}),
                      }
                    : {}),
            },
            publicKey,
            keyId
        );
        const vp = await requestFreshDidAuthVp(
            serverUrl,
            privateKey,
            primaryDid,
            signDidAuthVp,
            tenantId
        );
        const signedIntent = authority
            ? await createEscrowEnrollmentIntent({
                  state: authority,
                  target: envelope,
                  shareVersion,
                  privateKey,
                  pinAction: actionInput,
                  recoveryEmail,
                  recoveryLanguage,
              })
            : undefined;
        assertCurrent();
        verifiedEscrowEnvelope = undefined;
        const response = await escrowRequest<unknown>('', {
            method: 'POST',
            headers: buildHeaders(token, vp, tenantId),
            body: JSON.stringify({
                authToken: token,
                providerType,
                envelope,
                shareVersion,
                enclaveKeyId: keyId,
                ...(pinMaterial ? { pinSalt: pinMaterial.pinSalt } : {}),
                ...((signedIntent ? signedIntent.intent.pinAction === 'clear' : clearPin)
                    ? { clearPin: true }
                    : {}),
                ...(signedIntent
                    ? { signedIntent, sourceEnvelope: authority?.envelope ?? null }
                    : {}),
                ...(expectedPinCharges ? { expectedPinCharges } : {}),
            }),
        });
        if (signedIntent) {
            const committed = await verifyEscrowEnrollmentCommit(
                response,
                signedIntent.intent,
                identity
            );
            assertCurrent();
            verifiedEscrowEnvelope = committed.envelope ?? undefined;
        }
    };

    /** `tryEnrollEscrow` that also returns a failed attempt's error, for callers that retry. */
    const attemptEnrollEscrow = async (
        ...args: Parameters<typeof enrollEscrow>
    ): Promise<{ enrolled: true } | { enrolled: false; error?: unknown }> => {
        if (!config.escrow?.enabled) return { enrolled: false };
        try {
            await enrollEscrow(...args);
            return { enrolled: true };
        } catch (err) {
            // A reporting callback must not turn a successful rotation into a failure.
            try {
                if (config.onEscrowError) config.onEscrowError(err);
                else console.warn('SSS: escrow enrollment failed');
            } catch {
                console.warn('SSS: escrow error reporting failed');
            }
            return { enrolled: false, error: err };
        }
    };

    const tryEnrollEscrow = async (...args: Parameters<typeof enrollEscrow>): Promise<boolean> =>
        (await attemptEnrollEscrow(...args)).enrolled;

    /** Report a committed automatic PIN clear so the caller can prompt for a new PIN. */
    const withAutoClear = (
        shareVersion: number,
        autoClearedFrom: { authorityShareVersion: number | null } | undefined
    ): EscrowEnrollmentResult => {
        if (!autoClearedFrom) return { enrolled: true, changed: true, shareVersion };
        try {
            const event: EscrowPinAutoClearedEvent = {
                type: 'escrow.pin.auto_cleared',
                shareVersion,
                authorityShareVersion: autoClearedFrom.authorityShareVersion,
            };
            if (config.onEscrowPinAutoCleared) config.onEscrowPinAutoCleared(event);
            else console.warn('SSS: escrow PIN cleared automatically', event);
        } catch {
            console.warn('SSS: escrow event reporting failed');
        }
        return { enrolled: true, changed: true, shareVersion, pinCleared: 'automatic' };
    };

    const ensureEscrowEnrollmentUnguarded = async (
        self: SSSKeyDerivationStrategy,
        params: Parameters<NonNullable<SSSKeyDerivationStrategy['ensureEscrowEnrollment']>>[0],
        storage: SSSStorageFunctions & { assertCurrent: () => void },
        forceRotate = false,
        allowDisabledEnrollment = false,
        // LC-2409 contact re-seal (`resealEscrowContact`): rotate even when enrolled, and
        // only for an account that is already enrolled. With `pin`, a confirm-current-PIN
        // (`replace` + `keep`, the enclave checks the PIN); without one (with
        // `forceRotate`), the forced rotation of an account with no PIN, refused when the
        // account has a PIN so it can never clear one.
        reseal?: { pin?: string }
    ): Promise<EscrowEnrollmentResult> => {
        let clearPinForEnrollment = forceRotate || params.options?.clearPin === true;
        let autoClearedFrom: { authorityShareVersion: number | null } | undefined;
        if (!config.escrow?.enabled) return { enrolled: false, reason: 'disabled' };
        const pin = params.options?.pin;
        const recoveryEmail = params.options?.recoveryEmail ?? '';
        const recoveryLanguage = params.options?.recoveryLanguage ?? '';
        if (pin !== undefined) {
            const validation = validatePin(pin);
            if (!validation.ok)
                throw new Error(
                    validation.reason === 'length'
                        ? 'PIN must contain 6–12 digits.'
                        : 'Choose a PIN without trivial or sequential patterns.'
                );
        }
        const confirmPin = reseal?.pin;
        const resealWithoutPin = !!reseal && confirmPin === undefined;
        if (reseal && (pin !== undefined || params.options?.clearPin))
            throw new Error('A contact re-seal never sets or clears the PIN.');
        if (confirmPin !== undefined) {
            const validation = validatePin(confirmPin);
            // No PIN of that length can exist, so it is simply wrong; refused here so it
            // spends no confirm attempt and no share version.
            if (!validation.ok && validation.reason === 'length')
                throw new EscrowPinMismatchError(0);
            // A PIN that fails today's rules cannot be confirmed: only a new PIN helps.
            if (!validation.ok) throw new PinChangeRequiredError();
            if (config.escrow.attestation.mode !== 'nitro')
                throw new Error('Confirming a PIN needs verified automatic recovery.');
        }
        const status = await self.fetchServerKeyStatus(params.token, params.providerType);
        storage.assertCurrent();
        if (status.escrowOptedOut) return { enrolled: false, reason: 'opted-out' };
        // The confirm proves the current PIN under its current salt.
        let confirmSalt = confirmPin !== undefined ? status.escrowPin?.salt : undefined;
        const pendingConfirm =
            confirmPin !== undefined &&
            status.escrowPin?.state === 'stale' &&
            unenrolledRotation?.primaryDid === status.primaryDid &&
            unenrolledRotation?.shareVersion === status.shareVersion &&
            unenrolledRotation?.confirmSource?.storageGeneration === storageGeneration
                ? unenrolledRotation.confirmSource
                : undefined;
        let confirmSource = pendingConfirm;
        if (confirmPin !== undefined) {
            const pinState = status.escrowPin?.state;
            if (pinState === 'locked' || (pinState === 'stale' && !pendingConfirm))
                throw new PinChangeRequiredError();
            if (!pendingConfirm && (pinState !== 'enabled' || !confirmSalt))
                throw new Error('This account has no PIN to confirm.');
        }
        let currentlyEnrolled =
            status.shareVersion !== null &&
            status.recoveryMethods.some(
                method =>
                    method.type === 'escrow' &&
                    method.shareVersion === status.shareVersion &&
                    (Boolean(method.confirmedAt) ||
                        ('confirmationStatus' in method &&
                            method.confirmationStatus === 'confirmed'))
            );
        if (
            params.options?.requirePriorEnrollment &&
            config.escrow.attestation.mode !== 'nitro' &&
            !status.recoveryMethods.some(method => method.type === 'escrow')
        )
            return { enrolled: false, reason: 'not-enrolled' };
        let verifiedKey: VerifiedEnclaveIdentity | undefined;
        // Locked, stale or unknown PIN state never satisfies a clear request.
        let hasPin = status.escrowPin?.state !== 'none';
        // Nitro only: what the signed authority holds, to tell whether a write must bind
        // the recovery contact (see the no-contact check below).
        let authorityForContact: Pick<EscrowAuthorityState, 'status' | 'hasPin'> | undefined;
        if (config.escrow.attestation.mode === 'nitro') {
            if (!status.primaryDid || !params.signDidAuthVp)
                throw new Error('Owner proof signing is required for escrow enrollment.');
            verifiedKey = await fetchVerifiedEnclaveKey();
            const current = await fetchAuthorityState(
                params.token,
                params.providerType,
                params.privateKey,
                status.primaryDid,
                params.signDidAuthVp,
                verifiedKey,
                storage.assertCurrent
            );
            // The signed authority survives the identity rebind that drops Mongo's blob.
            if (params.options?.requirePriorEnrollment && current.status === 'empty')
                return { enrolled: false, reason: 'not-enrolled' };
            authorityForContact = { status: current.status, hasPin: current.hasPin };
            if (current.status === 'disabled') {
                verifiedEscrowEnvelope = undefined;
                if (!allowDisabledEnrollment) return { enrolled: false, reason: 'opted-out' };
                // Explicit enable without a new PIN clears the retired verifier.
                clearPinForEnrollment ||= current.hasPin && pin === undefined;
            }
            // A re-seal only moves the contact of an existing enrollment.
            if (reseal && current.status !== 'active')
                return { enrolled: false, reason: 'not-enrolled' };
            if (confirmPin !== undefined && !current.hasPin)
                throw new Error('This account has no PIN to confirm.');
            if (confirmPin !== undefined) {
                // A failed contact confirm makes the server PIN stale solely because
                // the shares advanced. Retry only against the exact unchanged signed
                // authority copy from that rotation on this strategy/storage session.
                const blobIdentity = current.envelope
                    ? await getEscrowBlobIdentity(current.envelope)
                    : undefined;
                if (pendingConfirm) {
                    if (
                        current.shareVersion !== pendingConfirm.shareVersion ||
                        current.authorityGeneration !== pendingConfirm.authorityGeneration ||
                        current.pinGeneration !== pendingConfirm.pinGeneration ||
                        current.enrollmentEpoch !== pendingConfirm.enrollmentEpoch ||
                        blobIdentity !== pendingConfirm.blobIdentity
                    )
                        throw new PinChangeRequiredError();
                    confirmSalt = pendingConfirm.salt;
                } else if (
                    confirmSalt &&
                    blobIdentity &&
                    current.shareVersion !== null &&
                    current.shareVersion === status.shareVersion
                ) {
                    confirmSource = {
                        salt: confirmSalt,
                        storageGeneration,
                        shareVersion: current.shareVersion,
                        authorityGeneration: current.authorityGeneration,
                        pinGeneration: current.pinGeneration,
                        enrollmentEpoch: current.enrollmentEpoch,
                        blobIdentity,
                    };
                }
            }
            currentlyEnrolled =
                currentlyEnrolled &&
                current.status === 'active' &&
                current.shareVersion === status.shareVersion &&
                current.envelope?.keyId === verifiedKey.keyId;
            // lca-api must serve the authority's copy: a PIN operation whose result never
            // reached Mongo leaves the old copy there, and every hold or PIN attempt
            // against it is refused. Older servers do not report the identity.
            let identityMismatch = false;
            if (currentlyEnrolled && current.envelope && status.escrowBlobIdentity !== undefined) {
                const authorityIdentity = await getEscrowBlobIdentity(current.envelope);
                if (authorityIdentity !== status.escrowBlobIdentity) {
                    // The authority-state read settles a crashed operation server-side;
                    // read lca-api's copy again before treating it as a mismatch.
                    const reread = await self.fetchServerKeyStatus(
                        params.token,
                        params.providerType
                    );
                    storage.assertCurrent();
                    // While a PIN operation holds the server's lease its copy may trail
                    // the authority for a moment; lca-api converges on its own, so this
                    // is not (yet) a stale copy and must not prompt a PIN reset.
                    identityMismatch =
                        reread.escrowBlobIdentity !== authorityIdentity &&
                        reread.escrowUpdating !== true;
                }
            }
            if (identityMismatch) currentlyEnrolled = false;
            if (currentlyEnrolled) verifiedEscrowEnvelope = current.envelope ?? undefined;
            // lca-api's PIN record (salt) belongs to the old copy, so neither a carry nor a
            // keep can repair a PIN-protected mismatch: only a user-chosen PIN (`set`) or an
            // explicit clear re-binds both. Never rotate or sign here.
            if (identityMismatch && current.hasPin && pin === undefined && !clearPinForEnrollment)
                return { enrolled: false, reason: 'pin-reset-required' };
            hasPin = current.hasPin;
            // After an identity-recovery rebind lca-api has no PIN left to carry, so an
            // automatic carry/keep can only fail.
            const uncarryablePin =
                !clearPinForEnrollment &&
                current.status === 'active' &&
                current.hasPin &&
                pin === undefined &&
                !currentlyEnrolled &&
                status.escrowPin?.state === 'none';
            // Opt-in only (design doc Q1): sign a clear instead. Rebind evidence: the
            // signed authority is still active at an older share version, and lca-api
            // lists no confirmed escrow method at any version. All but the authority
            // are lca-api claims, so this is forgeable by a compromised API.
            if (
                uncarryablePin &&
                (config.autoClearUncarryablePin ?? DEFAULT_AUTO_CLEAR_UNCARRYABLE_PIN) &&
                current.shareVersion !== null &&
                status.shareVersion !== null &&
                current.shareVersion < status.shareVersion &&
                !status.recoveryMethods.some(
                    method =>
                        method.type === 'escrow' &&
                        (Boolean(method.confirmedAt) ||
                            ('confirmationStatus' in method &&
                                method.confirmationStatus === 'confirmed'))
                )
            ) {
                clearPinForEnrollment = true;
                autoClearedFrom = { authorityShareVersion: current.shareVersion };
            } else if (uncarryablePin) {
                // Never rotate or sign here: only a user-chosen PIN (`set`) resolves it.
                return { enrolled: false, reason: 'pin-reset-required' };
            }
        }
        if (reseal) {
            // The forced rotation clears a PIN: never run it on an account that has one.
            if (confirmPin === undefined && hasPin)
                throw new Error('Enter your PIN to update the recovery contact.');
            if (
                config.escrow.attestation.mode !== 'nitro' &&
                !status.recoveryMethods.some(method => method.type === 'escrow')
            )
                return { enrolled: false, reason: 'not-enrolled' };
        }
        // A current, PIN-free enrollment already satisfies a clear request
        // (e.g. post-recovery repair after direct enrollment succeeded).
        if (
            currentlyEnrolled &&
            !forceRotate &&
            pin === undefined &&
            !hasPin &&
            !status.escrowStale
        )
            clearPinForEnrollment = false;
        // A confirmed enrollment whose sealed blob no longer matches the active
        // enclave (P6 mode migration/rollback, or a rotated enclave key) still
        // needs the same rotation a missing enrollment would get — but only one
        // automatic attempt per session, so a still-unreachable enclave doesn't
        // retry on every ensureEscrowEnrollment call within the same session.
        const repairingStaleBlob =
            !reseal &&
            pin === undefined &&
            !clearPinForEnrollment &&
            currentlyEnrolled &&
            !!status.escrowStale &&
            !staleEscrowReenrollAttempted;
        if (
            !reseal &&
            !clearPinForEnrollment &&
            pin === undefined &&
            currentlyEnrolled &&
            !repairingStaleBlob
        )
            // Automatic repair preserves current enrollment regardless of PIN status.
            // The enclave can carry an existing verifier when shares rotate.
            return { enrolled: true, changed: false };
        // An enroll/replace intent must carry the account's recovery contact, and the
        // enclave refuses one without it. An account with no contact email (e.g. a
        // ClassLink placeholder email) can never satisfy that, so say so before rotating
        // shares or signing anything, instead of burning a share version on every refresh.
        if (
            authorityForContact &&
            !recoveryEmail &&
            resolveEscrowEnrollmentAction(
                authorityForContact,
                pin !== undefined
                    ? 'set'
                    : confirmPin !== undefined
                      ? 'confirm'
                      : clearPinForEnrollment
                        ? 'clear'
                        : 'automatic'
            ).bindsRecoveryContact
        )
            return { enrolled: false, reason: 'no-contact' };
        if (repairingStaleBlob) staleEscrowReenrollAttempted = true;
        if (!status.primaryDid) throw new Error('Cannot enroll escrow without a primary DID');
        if (!params.signDidAuthVp) {
            throw new Error('DID proof signing is required for escrow enrollment');
        }
        const keepPinVerifier =
            confirmPin !== undefined && confirmSalt
                ? await derivePinProof(confirmPin, confirmSalt)
                : undefined;
        storage.assertCurrent();
        try {
            // A confirm retried in this session (e.g. after a wrong PIN) re-posts the same
            // rotation instead of spending another share version (lca-api caps those). So
            // does a no-PIN re-seal retried after a failure past its rotation: it only
            // needs a new blob with the new contact, not new shares.
            if (
                (!forceRotate || resealWithoutPin) &&
                pin === undefined &&
                unenrolledRotation &&
                unenrolledRotation.shareVersion === status.shareVersion &&
                unenrolledRotation.primaryDid === status.primaryDid &&
                (keepPinVerifier === undefined || !unenrolledRotation.clearPin)
            ) {
                const retry = unenrolledRotation;
                await enrollEscrow(
                    params.token,
                    params.providerType,
                    params.privateKey,
                    retry.primaryDid,
                    retry.shares,
                    retry.shareVersion,
                    params.signDidAuthVp,
                    undefined,
                    undefined,
                    clearPinForEnrollment || retry.clearPin,
                    storage.assertCurrent,
                    recoveryEmail,
                    recoveryLanguage,
                    undefined,
                    keepPinVerifier,
                    resealWithoutPin
                );
                unenrolledRotation = undefined;
                return withAutoClear(retry.shareVersion, autoClearedFrom);
            }
            // Verify the enclave before rotating: a bad attestation must not burn
            // a share version (and, repeated, the retained auth-share history).
            verifiedKey ??= await fetchVerifiedEnclaveKey();
            storage.assertCurrent();
            const pinSalt = pin !== undefined ? generatePinSalt() : undefined;
            const pinMaterial =
                pin !== undefined && pinSalt !== undefined
                    ? { pinSalt, pinVerifier: await derivePinProof(pin, pinSalt) }
                    : undefined;
            const storageId = activeStorageId;
            const primaryDid = status.primaryDid;
            const { shares, shareVersion } = await withShareUpdateLock(storage, storageId, () =>
                persistSharesWithoutLock(
                    params.privateKey,
                    serverUrl,
                    params.token,
                    params.providerType,
                    primaryDid,
                    storage,
                    storageId,
                    undefined,
                    params.signDidAuthVp,
                    tenantId
                )
            );
            lastEmailShare = shares.emailShare;
            lastShareVersion = shareVersion;
            lastServerSnapshot = {
                currentVersion: shareVersion,
                resolvedVersion: shareVersion,
                authShare: shares.authShare,
                primaryDid: status.primaryDid,
            };
            unenrolledRotation = pinMaterial
                ? undefined
                : {
                      shares,
                      shareVersion,
                      primaryDid: status.primaryDid,
                      clearPin: clearPinForEnrollment,
                      ...(confirmSource ? { confirmSource } : {}),
                  };
            await enrollEscrow(
                params.token,
                params.providerType,
                params.privateKey,
                status.primaryDid,
                shares,
                shareVersion,
                params.signDidAuthVp,
                verifiedKey,
                pinMaterial,
                clearPinForEnrollment,
                storage.assertCurrent,
                recoveryEmail,
                recoveryLanguage,
                undefined,
                keepPinVerifier,
                resealWithoutPin
            );
            unenrolledRotation = undefined;
            return withAutoClear(shareVersion, autoClearedFrom);
        } catch (err) {
            // A background repair the caller never asked for must not surface as
            // a hard failure (mirrors tryEnrollEscrow's existing swallow-and-report
            // shape); an explicit not-yet-enrolled/PIN/forced rotation still throws.
            if (!repairingStaleBlob || config.escrow.attestation.mode === 'nitro') throw err;
            try {
                if (config.onEscrowError) config.onEscrowError(err);
                else console.warn('SSS: escrow enrollment failed');
            } catch {
                console.warn('SSS: escrow error reporting failed');
            }
            return { enrolled: true, changed: false };
        }
    };

    const recordPromotion =
        (primaryDid: string) =>
        (snapshot: CurrentShareSnapshot): void => {
            // A device-only candidate cannot supply the email share of its split.
            lastEmailShare = undefined;
            lastShareVersion = snapshot.currentVersion ?? undefined;
            lastServerSnapshot = {
                ...snapshot,
                resolvedVersion: snapshot.currentVersion,
                primaryDid,
            };
        };

    const captureActiveUserGuard = (): (() => void) => {
        const storageId = activeStorageId;
        return () => {
            if (activeStorageId !== storageId) {
                throw new AtomicUpdateError(
                    'Active account changed during share update',
                    'verify_stored',
                    false
                );
            }
        };
    };

    /**
     * Verified wrong entries recorded against the current PIN, or undefined when the
     * server cannot prove the count (legacy record, older server, failed lookup). A
     * status with no PIN counts as zero.
     */
    const recordedWrongPinAttempts = (escrowPin: unknown): number | undefined => {
        const status = escrowPin as { state?: unknown; wrongAttempts?: unknown } | undefined;
        if (status?.state === 'none') return 0;
        const count = status?.wrongAttempts;
        return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
            ? count
            : undefined;
    };

    /** A valid, non-negative attempt count from the caller, or undefined. */
    const attemptCount = (value: unknown): number | undefined =>
        typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

    /**
     * Whether a PIN sign-in may treat every wrong entry recorded against the PIN as the
     * user's own typing (own-typos rule, E; approved 2026-11-03). Requires:
     * - zero wrong entries when the flow started (`priorWrongAttempts`; unknown counts
     *   as "some"), and
     * - every status read during this release showing exactly the wrong entries this
     *   client submitted in the flow (`ownWrongAttempts`), so a guess from anywhere
     *   else (more entries) or an unexplained count (fewer, unknown) is never excused.
     * Without `attempts` (older callers), or when a status shows a different PIN
     * generation than the flow's (`pinSalt`), no own entries are excused and the prior
     * count is the one read just before this release: the original #1905 rule.
     */
    const pinSignInClean = (
        observed: unknown[],
        flowAttempts: EscrowPinAttemptContext | undefined
    ): { clean: boolean; ownWrongAttempts: number } => {
        const flowSalt = flowAttempts?.pinSalt;
        const sameGeneration =
            typeof flowSalt !== 'string' ||
            observed.every(status => {
                const salt = (status as { salt?: unknown } | undefined)?.salt;
                return typeof salt !== 'string' || salt === flowSalt;
            });
        const attempts = sameGeneration ? flowAttempts : undefined;
        const own = attempts ? attemptCount(attempts.ownWrongAttempts) : 0;
        if (own === undefined) return { clean: false, ownWrongAttempts: 0 };
        const prior = attempts
            ? attemptCount(attempts.priorWrongAttempts)
            : recordedWrongPinAttempts(observed[0]);
        const clean =
            prior === 0 &&
            observed.length > 0 &&
            observed.every(status => recordedWrongPinAttempts(status) === own);
        return { clean, ownWrongAttempts: own };
    };

    /**
     * The charges a same-PIN refresh may replace, or undefined when it must not run:
     * the sign-in is clean (see pinSignInClean) and exactly one charge landed between
     * the two reads (this release). Any other charge may be someone else's guess still
     * in flight, so the PIN keeps its reduced budget. The server re-checks these
     * charges in the write itself (`expectedPinCharges`), so a guess landing after
     * these reads still blocks the refresh.
     */
    const refreshablePinCharges = (
        before: unknown,
        after: unknown,
        ownWrongAttempts: number
    ): { attemptsRemaining: number; wrongAttempts: number } | undefined => {
        const pre = before as { state?: unknown; attemptsRemaining?: unknown } | undefined;
        const post = after as { state?: unknown; attemptsRemaining?: unknown } | undefined;
        if (pre?.state !== 'enabled' || post?.state !== 'enabled') return undefined;
        if (typeof pre.attemptsRemaining !== 'number' || typeof post.attemptsRemaining !== 'number')
            return undefined;
        if (post.attemptsRemaining !== pre.attemptsRemaining - 1) return undefined;
        return { attemptsRemaining: post.attemptsRemaining, wrongAttempts: ownWrongAttempts };
    };

    /** New salt and verifier for a PIN just proven; undefined when it fails the PIN rules. */
    const freshPinMaterial = async (
        pin: string
    ): Promise<{ pinSalt: string; pinVerifier: string } | undefined> => {
        if (!validatePin(pin).ok) return undefined;
        try {
            const pinSalt = generatePinSalt();
            return { pinSalt, pinVerifier: await derivePinProof(pin, pinSalt) };
        } catch {
            return undefined;
        }
    };

    /**
     * Store a PIN-released recovery share as this device's share at its own version.
     * Only the main slot is written: the recovery share is never staged as a pending
     * candidate, and unrelated candidates are left for the usual reconciliation, because
     * a PIN sign-in changes nothing on the server.
     */
    const adoptReleasedShare = async (
        storage: SSSStorageFunctions & { assertCurrent: () => void },
        storageId: string | undefined,
        released: { primaryDid: string; recoveryShare: string; authShare: string },
        shareVersion: number,
        currentVersion: number
    ): Promise<void> => {
        await storage.storeDeviceShare(released.recoveryShare, storageId);
        await storage.storeShareVersion(shareVersion, storageId);
        // The released split's email share is not known on this device.
        lastEmailShare = undefined;
        lastShareVersion = shareVersion;
        lastServerSnapshot = {
            currentVersion,
            resolvedVersion: shareVersion,
            authShare: released.authShare,
            primaryDid: released.primaryDid,
        };
    };

    /**
     * PIN sign-in with the login already bound to the account (the default "keep"
     * path). Nothing is re-split and no server state changes apart from re-setting the
     * same PIN for a fresh attempt budget. That re-set runs only when the server shows
     * zero wrong entries against the current PIN at release time; otherwise the PIN
     * keeps its reduced budget and `newPinRequired` asks the user for a different PIN,
     * so a guesser gets at most one budget per PIN in total. `pin` is used in this
     * call only: never stored in pending/retry state, logged or reported.
     *
     * Version race: if another device rotated after the release, the device is stored
     * at the released version as long as the server still holds it in history
     * (`deferred-rotation`; the next start-up's reconcileShares advances it without
     * wiping). If that version is gone (a revoke or rebind), it fails closed with
     * PinSignInStaleError and stores nothing; it never falls back to a rotation.
     */
    const completePinSignInKeep = async (
        params: {
            token: string;
            providerType: AuthProviderType;
            signDidAuthVp?: DidAuthVpSigner;
            options?: { recoveryEmail?: string; recoveryLanguage?: string };
        },
        released: {
            privateKey: string;
            primaryDid: string;
            recoveryShare: string;
            authShare: string;
            shareVersion: number;
        },
        pin: string,
        /** PIN status read before this release; undefined when that read failed. */
        pinBefore: unknown,
        /** Own-typos context from the caller's PIN sign-in flow (E). */
        pinAttempts?: EscrowPinAttemptContext
    ): Promise<RecoveryResult> => {
        const storage = guardedStorage();
        const generation = storageGeneration;
        const storageId = activeStorageId;
        const assertActive = (): void => {
            if (activeStorageId !== storageId || storageGeneration !== generation) {
                throw new Error('This recovery request was cancelled.');
            }
        };

        const {
            mode,
            newPinRequired: newPinRequiredAtRelease,
            refreshCharges,
        } = await withShareUpdateLock(storage, storageId, () =>
            withRotationLock(async () => {
                assertActive();
                const current = await fetchAuthShareRaw(
                    serverUrl,
                    params.token,
                    params.providerType,
                    undefined,
                    tenantId
                );
                assertActive();
                if (
                    !current ||
                    current.primaryDid !== released.primaryDid ||
                    typeof current.shareVersion !== 'number'
                ) {
                    throw new PinSignInStaleError();
                }
                let mode: 'kept' | 'deferred-rotation';
                if (current.shareVersion === released.shareVersion) {
                    if (authShareToString(current.authShare) !== released.authShare) {
                        throw new PinSignInStaleError();
                    }
                    mode = 'kept';
                } else {
                    const historical =
                        current.shareVersion > released.shareVersion
                            ? await fetchAuthShareRaw(
                                  serverUrl,
                                  params.token,
                                  params.providerType,
                                  released.shareVersion,
                                  tenantId
                              )
                            : null;
                    if (authShareToString(historical?.authShare) !== released.authShare) {
                        throw new PinSignInStaleError();
                    }
                    mode = 'deferred-rotation';
                }
                assertActive();
                await adoptReleasedShare(
                    storage,
                    storageId,
                    released,
                    released.shareVersion,
                    current.shareVersion
                );
                pendingIdentityRecovery = undefined;
                // Both reads count: the one after this release (a success never resets the
                // count) and the one before it (a legacy record without a verified count
                // reports 0 once any release has been reserved, so only the earlier read
                // shows that its history is unknown). Each must show exactly this flow's
                // own wrong entries (zero for callers without a flow context).
                const { clean, ownWrongAttempts } = pinSignInClean(
                    [pinBefore, current.escrowPin],
                    pinAttempts
                );
                return {
                    mode,
                    newPinRequired: !clean,
                    refreshCharges: clean
                        ? refreshablePinCharges(pinBefore, current.escrowPin, ownWrongAttempts)
                        : undefined,
                };
            })
        );

        // Same PIN, new salt and verifier, enrolled at the same version: a fresh
        // attempt budget without a rotation. Skipped after a race (the other device's
        // rotation already re-enrolled escrow) and whenever wrong entries are recorded
        // against this PIN (the user must pick a different PIN instead). A failure
        // leaves the PIN at this version valid, so nothing is cleared and no repair is
        // scheduled.
        let pinRefreshed = false;
        let pinRefreshFailed = false;
        let newPinRequired = newPinRequiredAtRelease;
        if (mode === 'kept' && !newPinRequired && refreshCharges && params.signDidAuthVp) {
            const pinMaterial = await freshPinMaterial(pin);
            const refresh =
                pinMaterial === undefined
                    ? undefined
                    : await attemptEnrollEscrow(
                          params.token,
                          params.providerType,
                          released.privateKey,
                          released.primaryDid,
                          { recoveryShare: released.recoveryShare },
                          released.shareVersion,
                          params.signDidAuthVp,
                          undefined,
                          pinMaterial,
                          false,
                          storage.assertCurrent,
                          params.options?.recoveryEmail,
                          params.options?.recoveryLanguage,
                          refreshCharges
                      );
            pinRefreshed = refresh?.enrolled === true;
            // Reported, not swallowed: the PIN keeps (at most) its reduced budget. A commit
            // whose receipt was lost is not confirmed here, so it reports failed too (an
            // under-claim: the budget is in fact full). lca-api either
            // refused before the authority (both copies unchanged) or converges to the
            // authority's commit; a copy left behind is caught by ensureEscrowEnrollment's
            // identity check, which never clears the PIN on its own.
            pinRefreshFailed = pinMaterial !== undefined && !pinRefreshed;
            // A refused refresh usually means the charges moved after our reads, most
            // likely someone else's entry: re-check before showing the calm sheet. If the
            // status can't be read, a 409 (charges changed) still counts as a warning.
            if (pinRefreshFailed) {
                const latest = await fetchAuthShareRaw(
                    serverUrl,
                    params.token,
                    params.providerType,
                    undefined,
                    tenantId
                ).catch(() => undefined);
                newPinRequired = latest
                    ? !pinSignInClean([pinBefore, latest.escrowPin], pinAttempts).clean
                    : isConflictRefusal(refresh && !refresh.enrolled ? refresh.error : undefined);
            }
        }
        assertActive();
        return {
            privateKey: released.privateKey,
            did: released.primaryDid,
            escrowEnrolled: true,
            escrowRecovery: true,
            pinSignIn: {
                mode,
                pinRefreshed,
                newPinRequired,
                ...(pinRefreshFailed ? { pinRefreshFailed: true } : {}),
            },
        };
    };

    /**
     * PIN sign-in completed with a login that is not yet bound (lost-login flow). The
     * PIN-release rebind token links the login on the server without touching shares,
     * history, recovery methods or escrow. No PIN is held across the new-login step, so
     * the attempt budget is not refreshed here.
     */
    const completePinSignInRelink = async (
        params: Parameters<NonNullable<SSSKeyDerivationStrategy['completeIdentityRecovery']>>[0],
        pending: NonNullable<typeof pendingIdentityRecovery>,
        signDidAuthVp: DidAuthVpSigner
    ): Promise<RecoveryResult> => {
        const storage = guardedStorage();
        const generation = storageGeneration;
        const storageId = activeStorageId;
        const shareVersion = pending.pinKeep!.shareVersion;
        const assertActive = (): void => {
            if (
                activeStorageId !== storageId ||
                pendingIdentityRecovery !== pending ||
                storageGeneration !== generation
            ) {
                throw new Error('This recovery request was cancelled.');
            }
        };

        await withShareUpdateLock(storage, storageId, () =>
            withRotationLock(async () => {
                assertActive();
                const didAuthVp = await requestFreshDidAuthVp(
                    serverUrl,
                    pending.privateKey,
                    pending.primaryDid,
                    signDidAuthVp,
                    tenantId
                );
                assertActive();
                try {
                    const response = await postJson<{
                        success: true;
                        shareVersion: number;
                        linked: boolean;
                    }>(
                        `${serverUrl}/keys/recovery-session/pin-sign-in`,
                        {
                            recoverySessionToken: pending.rebindSessionToken,
                            providerType: params.providerType,
                            primaryDid: pending.primaryDid,
                        },
                        {
                            ...buildHeaders('', didAuthVp, tenantId),
                            'X-Auth-Token': params.token,
                        }
                    );
                    if (response.shareVersion !== shareVersion) throw new PinSignInStaleError();
                } catch (error) {
                    // The single-use token may have been consumed before the response was
                    // lost (or by an earlier attempt). The link is proven only when this
                    // login now resolves to the same account, version and auth share.
                    const current = await fetchAuthShareRaw(
                        serverUrl,
                        params.token,
                        params.providerType,
                        undefined,
                        tenantId
                    ).catch(() => null);
                    if (
                        !current ||
                        current.primaryDid !== pending.primaryDid ||
                        current.shareVersion !== shareVersion ||
                        authShareToString(current.authShare) !== pending.authShare
                    ) {
                        throw error;
                    }
                }
                assertActive();
                await adoptReleasedShare(storage, storageId, pending, shareVersion, shareVersion);
                pendingIdentityRecovery = undefined;
            })
        );

        if (activeStorageId !== storageId || storageGeneration !== generation) {
            throw new Error('This recovery request was cancelled.');
        }
        // The budget is never refreshed here; this only tells the app whether the PIN
        // has recorded wrong entries (unknown counts as yes) so it asks for a new one.
        const status = await fetchAuthShareRaw(
            serverUrl,
            params.token,
            params.providerType,
            undefined,
            tenantId
        ).catch(() => null);
        return {
            privateKey: pending.privateKey,
            did: pending.primaryDid,
            escrowEnrolled: true,
            escrowRecovery: true,
            pinSignIn: {
                mode: 'relinked',
                pinRefreshed: false,
                newPinRequired: !pinSignInClean([status?.escrowPin], pending.pinKeep?.pinAttempts)
                    .clean,
            },
        };
    };

    /**
     * Rebinds a pending identity recovery to the new sign-in and re-enrolls escrow.
     * A pending PIN sign-in (`pinKeep`) only links the login; see completePinSignInRelink.
     */
    const completeIdentityRecoveryWith = async (
        params: Parameters<NonNullable<SSSKeyDerivationStrategy['completeIdentityRecovery']>>[0]
    ): Promise<RecoveryResult> => {
        const storage = guardedStorage();
        const generation = storageGeneration;
        const pending = pendingIdentityRecovery;
        const signDidAuthVp = params.signDidAuthVp;

        if (!pending) throw new Error('No identity recovery is waiting for a new sign-in');
        if (!signDidAuthVp) {
            throw new Error('DID proof signing is required to bind a new sign-in');
        }
        if (pending.pinKeep) return completePinSignInRelink(params, pending, signDidAuthVp);

        const storageId = activeStorageId;
        const { shares, shareVersion } = await withShareUpdateLock(storage, storageId, () =>
            withRotationLock(async () => {
                const assertActive = (): void => {
                    if (
                        activeStorageId !== storageId ||
                        pendingIdentityRecovery !== pending ||
                        storageGeneration !== generation
                    ) {
                        throw new Error('This recovery request was cancelled.');
                    }
                };
                assertActive();
                const candidates = await readPendingShareCandidates(storage, storageId);
                if (pending.rebind && pending.rebind.storageId !== storageId) {
                    throw new Error('Active account changed during identity recovery');
                }
                if (
                    candidates.some(
                        candidate => candidate.share !== pending.rebind?.shares.deviceShare
                    )
                ) {
                    throw new Error('Reconcile the pending share update before binding a sign-in');
                }

                let shareVersion: number | undefined;
                const retry = pending.rebind?.attempted ?? false;
                if (retry && pending.rebind) {
                    const current = await fetchAuthShareRaw(
                        serverUrl,
                        params.token,
                        params.providerType,
                        undefined,
                        tenantId
                    );
                    const authShare = authShareToString(current?.authShare);
                    // prepareIdentityRecovery already verified this key's DID.
                    // Comparing the reconstructed key avoids trusting server DID metadata.
                    if (authShare && current?.shareVersion != null) {
                        const health = await verifyStoredShares(
                            {
                                getDevice: async () => pending.rebind!.shares.deviceShare,
                                getAuth: async () => authShare,
                            },
                            pending.primaryDid,
                            async key => (key === pending.privateKey ? pending.primaryDid : '')
                        );
                        if (health.healthy) shareVersion = current.shareVersion;
                    }
                }

                assertActive();
                if (shareVersion === undefined) {
                    const didAuthVp = await requestFreshDidAuthVp(
                        serverUrl,
                        pending.privateKey,
                        pending.primaryDid,
                        signDidAuthVp,
                        tenantId
                    );
                    assertActive();
                    pending.rebind ??= {
                        shares: (await splitAndVerify(pending.privateKey)).shares,
                        storageId,
                        attempted: false,
                    };
                    const rebind = pending.rebind;
                    if (
                        !candidates.some(candidate => candidate.share === rebind.shares.deviceShare)
                    ) {
                        await addPendingShareCandidate(
                            storage,
                            { share: rebind.shares.deviceShare, createdAt: Date.now() },
                            storageId
                        );
                    }
                    assertActive();
                    rebind.attempted = true;
                    try {
                        const response = await postJson<{
                            shareVersion: number;
                            recoveryMethodsRequireConfirmation: string[];
                        }>(
                            `${serverUrl}/keys/recovery-session/rebind`,
                            {
                                recoverySessionToken: pending.rebindSessionToken,
                                providerType: params.providerType,
                                primaryDid: pending.primaryDid,
                                authShare: {
                                    encryptedData: rebind.shares.authShare,
                                    encryptedDek: '',
                                    iv: '',
                                },
                            },
                            {
                                ...buildHeaders('', didAuthVp, tenantId),
                                'X-Auth-Token': params.token,
                            }
                        );

                        shareVersion = response.shareVersion;
                    } catch (error) {
                        // A retry's rejection does not disprove an earlier commit
                        // (the first request may still have been in flight at the read).
                        if (error instanceof ShareWriteRejectedError && !retry) {
                            await removePendingShareCandidate(
                                storage,
                                rebind.shares.deviceShare,
                                storageId
                            );
                            pending.rebind = undefined;
                        }
                        throw error;
                    }
                }
                if (shareVersion === undefined || !pending.rebind) {
                    throw new Error('Server did not confirm the new share');
                }
                assertActive();
                const shares = pending.rebind.shares;
                await storage.storeDeviceShare(shares.deviceShare, storageId);
                await storage.storeShareVersion(shareVersion, storageId);
                await clearPendingShareCandidates(storage, storageId);
                assertActive();
                lastEmailShare = shares.emailShare;
                lastShareVersion = shareVersion;
                lastServerSnapshot = {
                    currentVersion: shareVersion,
                    resolvedVersion: shareVersion,
                    authShare: shares.authShare,
                    primaryDid: pending.primaryDid,
                };
                pendingIdentityRecovery = undefined;
                return { shares, shareVersion };
            })
        );

        // The rebind wiped lca-api's PIN record, so the old PIN cannot be carried and
        // is cleared. Only a hold (7-day) release reaches this rebind: a PIN release
        // keeps the account instead (completePinSignInKeep / completePinSignInRelink).
        // Other recovery methods leave enrollment to the caller's rollout gate.
        const enrolled =
            pending.fromEscrow &&
            (await tryEnrollEscrow(
                params.token,
                params.providerType,
                pending.privateKey,
                pending.primaryDid,
                shares,
                shareVersion,
                signDidAuthVp,
                undefined,
                undefined,
                true,
                storage.assertCurrent,
                params.options?.recoveryEmail,
                params.options?.recoveryLanguage
            ));
        if (activeStorageId !== storageId || storageGeneration !== generation) {
            throw new Error('This recovery request was cancelled.');
        }
        if (!enrolled) {
            // The repair clears: PIN material (an offline-guessable verifier) is never kept.
            unenrolledRotation = {
                shares,
                shareVersion,
                primaryDid: pending.primaryDid,
                clearPin: true,
            };
        }
        return {
            privateKey: pending.privateKey,
            did: pending.primaryDid,
            escrowEnrolled: enrolled,
            escrowRecovery: pending.fromEscrow,
        };
    };

    return {
        name: 'sss',

        capabilities: {
            recovery: true,
            deviceLinking: true,
            localKeyPersistence: true,
            contactMethodUpgrade: true,
        },

        // --- User scoping ---

        setActiveUser(userId: string): void {
            verifiedEscrowEnvelope = undefined;
            if (activeStorageId !== `sss-device-share:${userId}`) storageGeneration++;
            activeStorageId = `sss-device-share:${userId}`;
            lastServerSnapshot = null;
            pendingPhraseConfirmation = undefined;
            pendingBackupConfirmation = undefined;
        },

        // --- Key lifecycle ---

        async hasLocalKey(): Promise<boolean> {
            if (await storage.hasDeviceShare(activeStorageId)) return true;
            if ((await readPendingShareCandidates(storage, activeStorageId)).length) return true;

            // Fallback: check legacy unscoped key for shares stored before per-user scoping
            if (activeStorageId) {
                return storage.hasDeviceShare();
            }

            return false;
        },

        async getLocalKey(): Promise<string | null> {
            const storage = guardedStorage();
            const scoped = await storage.getDeviceShare(activeStorageId);

            if (scoped) return scoped;

            const pending = await readPendingShareCandidates(storage, activeStorageId);
            if (pending.length) return pending[pending.length - 1]!.share;

            // Fallback: try legacy unscoped key and auto-migrate if found
            if (activeStorageId) {
                const legacy = await storage.getDeviceShare();

                if (legacy) {
                    // Migrate: copy to scoped key (legacy entry left in place — harmless)
                    await storage.storeDeviceShare(legacy, activeStorageId);

                    return legacy;
                }
            }

            return null;
        },

        async storeLocalKey(key: string): Promise<void> {
            return storage.storeDeviceShare(key, activeStorageId);
        },

        async clearLocalKeys(options?: { preservePending?: boolean }): Promise<void> {
            const storageId = activeStorageId;
            if (options?.preservePending) {
                const storage = guardedStorage();
                // Retain unresolved candidates without racing another share update
                // or invalidating its generation. Never wipe unscoped storage here.
                return withShareUpdateLock(storage, storageId, () =>
                    storage.deleteDeviceShare(storageId)
                );
            }

            storageGeneration++;
            verifiedEscrowEnvelope = undefined;
            await Promise.allSettled(localWrites);
            await clearPendingShareCandidates(storage, storageId);
            return storage.clearAllShares(storageId);
        },

        async splitKey(privateKey: string): Promise<{ localKey: string; remoteKey: string }> {
            const { shares } = await splitAndVerify(privateKey);

            // Cache the email share for sendEmailBackupShare to reuse
            lastEmailShare = shares.emailShare;

            return {
                localKey: shares.deviceShare,
                remoteKey: shares.authShare,
            };
        },

        async reconstructKey(localKey: string, remoteKey: string): Promise<string> {
            const coordinate = localKey.slice(-2).toLowerCase();
            if (
                localKey.length === remoteKey.length &&
                /^(?:[0-9a-f]{2}){2,}$/i.test(localKey) &&
                /^(?:[0-9a-f]{2}){2,}$/i.test(remoteKey) &&
                coordinate !== '00' &&
                coordinate === remoteKey.slice(-2).toLowerCase()
            ) {
                throw new DuplicateShareCoordinateError();
            }
            return reconstructFromShares([localKey, remoteKey]);
        },

        async verifyKeys(
            localKey: string,
            remoteKey: string,
            expectedDid: string,
            didFromPrivateKey: (pk: string) => Promise<string>
        ): Promise<boolean> {
            const result = await verifyStoredShares(
                {
                    getDevice: async () => localKey,
                    getAuth: async () => remoteKey,
                },
                expectedDid,
                didFromPrivateKey
            );

            return result.healthy;
        },

        async getFreshDidAuthVp(
            privateKey: string,
            did: string,
            signDidAuthVp: DidAuthVpSigner
        ): Promise<string> {
            return requestFreshDidAuthVp(serverUrl, privateKey, did, signDidAuthVp, tenantId);
        },

        async atomicUpdateShares(params): Promise<void> {
            const storage = guardedStorage();
            const result = await persistSharesAtomically(
                params.privateKey,
                serverUrl,
                params.token,
                params.providerType,
                params.did,
                storage,
                activeStorageId,
                undefined,
                params.signDidAuthVp,
                tenantId,
                recordPromotion(params.did),
                captureActiveUserGuard()
            );

            lastEmailShare = result.shares.emailShare;
            lastShareVersion = result.shareVersion;
            lastServerSnapshot = {
                currentVersion: result.shareVersion,
                resolvedVersion: result.shareVersion,
                authShare: result.shares.authShare,
                primaryDid: params.did,
            };
        },

        async reconcileShares(params): Promise<RecoveryResult | null> {
            const storage = guardedStorage();
            const storageId = activeStorageId;
            const assertActiveUser = (): void => {
                if (activeStorageId !== storageId) {
                    throw new AtomicUpdateError(
                        'Active account changed during reconciliation',
                        'verify_stored',
                        false
                    );
                }
            };
            return withShareUpdateLock(storage, storageId, async () => {
                let deviceShare = await storage.getDeviceShare(storageId);
                const pending = await readPendingShareCandidates(storage, storageId);

                if (!deviceShare && !pending.length) return null;

                const resolution = await resolvePendingShareCandidates(
                    storage,
                    storageId,
                    async () => {
                        const data = await fetchAuthShareRaw(
                            serverUrl,
                            params.token,
                            params.providerType,
                            undefined,
                            tenantId
                        );
                        return {
                            currentVersion: data?.shareVersion ?? null,
                            authShare: authShareToString(data?.authShare),
                        };
                    },
                    params.expectedDid,
                    params.didFromPrivateKey,
                    assertActiveUser,
                    recordPromotion(params.expectedDid),
                    async version =>
                        authShareToString(
                            (
                                await fetchAuthShareRaw(
                                    serverUrl,
                                    params.token,
                                    params.providerType,
                                    version,
                                    tenantId
                                )
                            )?.authShare
                        )
                );
                assertActiveUser();
                if (resolution.privateKey) {
                    return { privateKey: resolution.privateKey, did: params.expectedDid };
                }
                const { currentVersion, authShare: currentAuthShare } = resolution.snapshot;
                if (currentVersion === null && !currentAuthShare) return null;

                // Resolution may have recovered a historical candidate without a main share.
                deviceShare = await storage.getDeviceShare(storageId);
                const localVersion = await storage.getShareVersion(storageId);
                if (!deviceShare) return null;
                const candidates = new Map<number, string>();

                const addCandidate = (version: number | null, authShare: string | null): void => {
                    if (version !== null && authShare && !candidates.has(version)) {
                        candidates.set(version, authShare);
                    }
                };

                addCandidate(
                    lastServerSnapshot?.resolvedVersion ?? null,
                    lastServerSnapshot?.authShare ?? null
                );
                addCandidate(currentVersion, currentAuthShare);

                const versionsToTry = new Set<number>();
                if (localVersion !== null) versionsToTry.add(localVersion);

                if (currentVersion !== null) {
                    for (
                        let version = currentVersion;
                        version >= 1 && version >= currentVersion - MAX_RECONCILIATION_HISTORY;
                        version--
                    ) {
                        versionsToTry.add(version);
                    }
                }

                for (const version of versionsToTry) {
                    if (candidates.has(version)) continue;

                    const data = await fetchAuthShareRaw(
                        serverUrl,
                        params.token,
                        params.providerType,
                        version,
                        tenantId
                    );

                    addCandidate(version, authShareToString(data?.authShare));
                }

                for (const [candidateVersion, authShare] of candidates) {
                    const health = await verifyStoredShares(
                        {
                            getDevice: async () => deviceShare,
                            getAuth: async () => authShare,
                        },
                        params.expectedDid,
                        params.didFromPrivateKey
                    );

                    if (!health.healthy) continue;

                    assertActiveUser();

                    const privateKey = await reconstructFromShares([deviceShare, authShare]);

                    if (candidateVersion === currentVersion) {
                        if (localVersion !== currentVersion) {
                            await storage.storeShareVersion(candidateVersion, storageId);
                        }

                        assertActiveUser();
                        lastServerSnapshot = {
                            currentVersion,
                            resolvedVersion: candidateVersion,
                            authShare,
                            primaryDid: params.expectedDid,
                        };

                        return localVersion === currentVersion
                            ? null
                            : { privateKey, did: params.expectedDid };
                    }

                    // The local device share only matches a historical server share.
                    // Re-split and atomically advance both stores to one fresh version.
                    const result = await persistSharesWithoutLock(
                        privateKey,
                        serverUrl,
                        params.token,
                        params.providerType,
                        params.expectedDid,
                        storage,
                        storageId,
                        params.didFromPrivateKey,
                        params.signDidAuthVp,
                        tenantId,
                        recordPromotion(params.expectedDid),
                        assertActiveUser
                    );

                    assertActiveUser();
                    lastEmailShare = result.shares.emailShare;
                    lastShareVersion = result.shareVersion;
                    lastServerSnapshot = {
                        currentVersion: result.shareVersion,
                        resolvedVersion: result.shareVersion,
                        authShare: result.shares.authShare,
                        primaryDid: params.expectedDid,
                    };

                    return { privateKey, did: params.expectedDid };
                }

                return null;
            });
        },

        // --- Server communication ---

        fetchArchivedKey: async (
            authToken: string,
            providerType: AuthProviderType
        ): Promise<ArchivedKeyLookup> => {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 8000);

            try {
                const response = await fetch(`${serverUrl}/keys/archived-key`, {
                    method: 'POST',
                    headers: buildHeaders(authToken, undefined, tenantId),
                    signal: controller.signal,
                    body: JSON.stringify({ authToken, providerType }),
                });
                if (!response.ok) return { status: 'failed' };

                const body: unknown = await response.json();
                if (!body || typeof body !== 'object' || !('available' in body)) {
                    return { status: 'failed' };
                }
                // Only the server's explicit storage miss proves there is no archived identity.
                if (body.available === false) {
                    return 'reason' in body && body.reason === 'not_archived'
                        ? { status: 'absent' }
                        : { status: 'failed' };
                }
                if (
                    body.available !== true ||
                    !('privateKey' in body) ||
                    typeof body.privateKey !== 'string' ||
                    !/^[0-9a-f]{64}$/i.test(body.privateKey) ||
                    !('did' in body) ||
                    typeof body.did !== 'string' ||
                    !body.did.startsWith('did:key:')
                )
                    return { status: 'failed' };

                return { status: 'found', privateKey: body.privateKey, did: body.did };
            } catch {
                // Never forward response bodies or raw errors containing credentials.
                return { status: 'failed' };
            } finally {
                clearTimeout(timer);
            }
        },

        async fetchServerKeyStatus(
            token: string,
            providerType: AuthProviderType
        ): Promise<ServerKeyStatus> {
            const storage = guardedStorage();
            // Pass the local device share's version so the server returns the matching auth share
            const localVersion = await storage.getShareVersion(activeStorageId);

            const data = await fetchAuthShareRaw(
                serverUrl,
                token,
                providerType,
                localVersion ?? undefined,
                tenantId
            );

            if (!data) {
                lastServerSnapshot = null;

                return {
                    exists: false,
                    needsMigration: false,
                    primaryDid: null,
                    recoveryMethods: [],
                    authShare: null,
                    shareVersion: null,
                    maskedRecoveryEmail: null,
                    sssActivationState: null,
                };
            }

            const rawAuthShare = data.authShare;
            const authShareString = authShareToString(rawAuthShare);

            const serverVersion = data.shareVersion ?? null;

            // Version repair: if the server knows the version but local storage
            // doesn't (e.g. account created before versioning was added), backfill
            // it so QR device-link transfers always include the version.
            if (
                // Version 0 means "no auth share yet" and must never be pinned locally.
                serverVersion != null &&
                serverVersion > 0 &&
                localVersion == null &&
                !(await readPendingShareCandidates(storage, activeStorageId)).length
            ) {
                storage
                    .storeShareVersion(serverVersion, activeStorageId)
                    .catch(e => console.warn('SSS: failed to backfill local shareVersion', e));
            }

            lastServerSnapshot = {
                currentVersion: serverVersion,
                resolvedVersion: authShareString ? (localVersion ?? serverVersion) : null,
                authShare: authShareString,
                primaryDid: data.primaryDid || null,
            };

            return {
                exists: !!rawAuthShare || !!data.keyProvider || !!data.primaryDid,
                needsMigration: data.keyProvider === 'web3auth',
                primaryDid: data.primaryDid || null,
                recoveryMethods: data.recoveryMethods || [],
                authShare: authShareString,
                shareVersion: serverVersion,
                maskedRecoveryEmail: data.maskedRecoveryEmail ?? null,
                escrowOptedOut: data.escrowOptedOut === true,
                escrowPin: data.escrowPin,
                escrowStale: data.escrowStale,
                ...(typeof data.escrowBlobIdentity === 'string'
                    ? { escrowBlobIdentity: data.escrowBlobIdentity }
                    : {}),
                ...(data.escrowUpdating === true ? { escrowUpdating: true } : {}),
                sssActivationState: data.sssActivationState ?? 'active',
                ...(typeof data.priorEscrowEnrollment === 'boolean'
                    ? { priorEscrowEnrollment: data.priorEscrowEnrollment }
                    : {}),
            };
        },

        async storeAuthShare(
            token: string,
            providerType: AuthProviderType,
            authShare: string,
            primaryDid: string,
            didAuthVp?: string
        ): Promise<void> {
            const storage = guardedStorage();
            const { shareVersion } = await withRotationLock(() =>
                putAuthShare(
                    serverUrl,
                    token,
                    providerType,
                    authShare,
                    primaryDid,
                    didAuthVp,
                    tenantId
                )
            );

            // Persist the version alongside the device share so we can request
            // the matching auth share on next login.
            await storage.storeShareVersion(shareVersion, activeStorageId);

            // Cache for the upcoming sendEmailBackupShare call
            lastShareVersion = shareVersion;
        },

        async markMigrated(
            token: string,
            providerType: AuthProviderType,
            didAuthVp?: string
        ): Promise<void> {
            const response = await fetch(`${serverUrl}/keys/migrate`, {
                method: 'POST',
                headers: buildHeaders(token, didAuthVp, tenantId),
                body: JSON.stringify({ authToken: token, providerType }),
            });

            if (!response.ok) {
                throw new Error(`Failed to mark migrated: ${describeHttpStatus(response)}`);
            }
        },

        async activate(
            token: string,
            providerType: AuthProviderType,
            didAuthVp?: string
        ): Promise<void> {
            const response = await fetch(`${serverUrl}/keys/activate`, {
                method: 'POST',
                headers: buildHeaders(token, didAuthVp, tenantId),
                body: JSON.stringify({ authToken: token, providerType }),
            });

            if (!response.ok) {
                throw new Error(`Failed to activate SSS key: ${describeHttpStatus(response)}`);
            }
        },

        // --- Recovery execution ---

        async getEscrowEnrollmentState(params): Promise<EscrowEnrollmentState> {
            if (!config.escrow?.enabled) return { state: 'disabled' };
            const status = await this.fetchServerKeyStatus(params.token, params.providerType);
            if (status.escrowOptedOut) return { state: 'opted-out', escrowPin: status.escrowPin };
            const confirmedEscrow = status.recoveryMethods.filter(
                method =>
                    method.type === 'escrow' &&
                    (Boolean(method.confirmedAt) ||
                        ('confirmationStatus' in method &&
                            method.confirmationStatus === 'confirmed'))
            );
            const enrolled =
                status.shareVersion !== null &&
                confirmedEscrow.some(method => method.shareVersion === status.shareVersion);
            // Previously enrolled accounts must bypass the new-enrollment rollout
            // even when a rotation succeeded but resealing the escrow blob failed.
            if (confirmedEscrow.length > 0 && (!enrolled || status.escrowStale))
                return {
                    state: 'stale',
                    escrowPin: status.escrowPin,
                    staleReason: status.escrowStale,
                };
            if (enrolled) return { state: 'enrolled', escrowPin: status.escrowPin };
            // A rebind leaves escrow methods `pending`, which /keys/auth-share omits but
            // reports as priorEscrowEnrollment; flag them so the caller can request a
            // prior-enrollment repair instead of a first-time enrollment. Older servers
            // lack the field, so fall back to the (confirmed-only) method list.
            const priorEscrowMethod =
                status.priorEscrowEnrollment ??
                status.recoveryMethods.some(method => method.type === 'escrow');
            return {
                state: 'not-enrolled',
                escrowPin: status.escrowPin,
                ...(priorEscrowMethod ? { priorEscrowMethod: true } : {}),
            };
        },

        async disableEscrowRecovery(params): Promise<void> {
            const assertCurrent = guardedStorage().assertCurrent;
            const status = await this.fetchServerKeyStatus(params.token, params.providerType);
            if (!status.primaryDid) throw new Error('Cannot disable escrow without a primary DID');
            if (config.escrow?.attestation.mode === 'nitro') {
                const identity = await fetchVerifiedEnclaveKey();
                const current = await fetchAuthorityState(
                    params.token,
                    params.providerType,
                    params.privateKey,
                    status.primaryDid,
                    params.signDidAuthVp,
                    identity,
                    assertCurrent
                );
                if (current.status === 'disabled') {
                    verifiedEscrowEnvelope = undefined;
                    return;
                }
                const signedIntent = await createEscrowEnrollmentIntent({
                    state: current,
                    target: null,
                    shareVersion: current.shareVersion ?? 0,
                    privateKey: params.privateKey,
                    pinAction: 'disable',
                    // Disable always nulls these server-side regardless of input.
                    recoveryEmail: '',
                    recoveryLanguage: '',
                });
                const vp = await requestFreshDidAuthVp(
                    serverUrl,
                    params.privateKey,
                    status.primaryDid,
                    params.signDidAuthVp,
                    tenantId
                );
                assertCurrent();
                const response = await escrowRequest<unknown>('/disable', {
                    method: 'POST',
                    headers: buildHeaders(params.token, vp, tenantId),
                    body: JSON.stringify({
                        authToken: params.token,
                        providerType: params.providerType,
                        optOut: true,
                        signedIntent,
                        sourceEnvelope: current.envelope,
                    }),
                });
                await verifyEscrowEnrollmentCommit(response, signedIntent.intent, identity);
                assertCurrent();
                verifiedEscrowEnvelope = undefined;
                return;
            }
            const vp = await requestFreshDidAuthVp(
                serverUrl,
                params.privateKey,
                status.primaryDid,
                params.signDidAuthVp,
                tenantId
            );
            await escrowRequest('', {
                method: 'DELETE',
                headers: buildHeaders(params.token, vp, tenantId),
                body: JSON.stringify({
                    authToken: params.token,
                    providerType: params.providerType,
                    optOut: true,
                }),
            });
        },

        async enableEscrowRecovery(params) {
            const storage = guardedStorage();
            return withRotationLock(async () => {
                if (!config.escrow?.enabled)
                    return { enrolled: false as const, reason: 'disabled' as const };
                const status = await this.fetchServerKeyStatus(params.token, params.providerType);
                if (!status.primaryDid)
                    throw new Error('Cannot enable escrow without a primary DID');
                const vp = await requestFreshDidAuthVp(
                    serverUrl,
                    params.privateKey,
                    status.primaryDid,
                    params.signDidAuthVp,
                    tenantId
                );
                await escrowRequest('/opt-in', {
                    method: 'POST',
                    headers: buildHeaders(params.token, vp, tenantId),
                    body: JSON.stringify({
                        authToken: params.token,
                        providerType: params.providerType,
                    }),
                });
                const result = await ensureEscrowEnrollmentUnguarded(
                    this,
                    params,
                    storage,
                    false,
                    true
                );
                // Explicit enable never requests prior-enrollment-only repair.
                if (result.enrolled) return result;
                if (result.reason === 'not-enrolled')
                    throw new Error('Escrow enrollment did not complete');
                if (result.reason === 'pin-reset-required')
                    throw new Error('Set a new recovery PIN to turn on automatic recovery.');
                if (result.reason === 'no-contact')
                    throw new Error('Automatic recovery is not available for this account.');
                return { enrolled: false as const, reason: result.reason };
            });
        },

        async setEscrowPin({ pin, ...params }): Promise<void> {
            const storage = guardedStorage();
            const result = await withRotationLock(() =>
                // P9.1: preserve the caller's recoveryEmail/recoveryLanguage — do
                // not replace `params.options` wholesale, or nitro enroll/replace
                // loses its required recovery contact.
                ensureEscrowEnrollmentUnguarded(
                    this,
                    {
                        ...params,
                        options: {
                            pin,
                            recoveryEmail: params.options?.recoveryEmail,
                            recoveryLanguage: params.options?.recoveryLanguage,
                        },
                    },
                    storage
                )
            );
            if (!result.enrolled || !result.changed) {
                throw new Error('Automatic recovery is not available for this account.');
            }
        },

        async clearEscrowPin(params): Promise<void> {
            const storage = guardedStorage();
            const result = await withRotationLock(() =>
                ensureEscrowEnrollmentUnguarded(this, params, storage, true)
            );
            if (!result.enrolled || !result.changed) {
                throw new Error('Automatic recovery is not available for this account.');
            }
        },

        /** LC-2409: re-seal the current contact by proving the current PIN. */
        async confirmEscrowPin({ pin, ...params }): Promise<void> {
            return this.resealEscrowContact!({ ...params, pin });
        },

        /**
         * LC-2409: re-seal the escrow backup to `options.recoveryEmail`. With `pin`, a
         * confirm (`replace` + `keep` + the typed PIN's verifier, no new salt); a wrong PIN
         * keeps this session's rotation for the retry. Without one, the existing forced
         * rotation, only on an account with no PIN.
         */
        async resealEscrowContact({ pin, ...params }): Promise<void> {
            const storage = guardedStorage();
            const result = await withRotationLock(() =>
                ensureEscrowEnrollmentUnguarded(
                    this,
                    {
                        ...params,
                        options: {
                            recoveryEmail: params.options?.recoveryEmail,
                            recoveryLanguage: params.options?.recoveryLanguage,
                        },
                    },
                    storage,
                    pin === undefined,
                    false,
                    { pin }
                )
            );
            if (result.enrolled && result.changed) return;
            // lca-api's PIN record no longer matches the authority: only a new PIN re-binds.
            if (!result.enrolled && result.reason === 'pin-reset-required')
                throw new PinChangeRequiredError();
            if (!result.enrolled && result.reason === 'no-contact')
                throw new Error('This account has no email to seal.');
            throw new Error('Automatic recovery is not available for this account.');
        },

        /** Enroll missing/stale escrow material using the standard atomic rotation. */
        async ensureEscrowEnrollment(params): Promise<EscrowEnrollmentResult> {
            const storage = guardedStorage();
            if (params.options?.pin !== undefined)
                return withRotationLock(() =>
                    ensureEscrowEnrollmentUnguarded(this, params, storage)
                );
            if (escrowEnrollmentInFlight) return escrowEnrollmentInFlight;
            escrowEnrollmentInFlight = withRotationLock(() =>
                ensureEscrowEnrollmentUnguarded(this, params, storage)
            );
            try {
                return await escrowEnrollmentInFlight;
            } finally {
                escrowEnrollmentInFlight = undefined;
            }
        },

        getVerifiedEscrowEnvelope(): EscrowEnvelope | null {
            return verifiedEscrowEnvelope ? { ...verifiedEscrowEnvelope } : null;
        },

        /** Start or explicitly restart a hold with fresh client-bound resume secrets. */
        async startEscrowRecovery(params): Promise<EscrowRecoveryStart> {
            const expectedDid = params.expectedDid;
            const nitro = config.escrow?.attestation.mode === 'nitro';
            if (nitro && (!expectedDid || (params.tenantId ?? tenantId) !== tenantId))
                throw new EscrowEvidenceError();
            const sessionProof = params.recoverySessionToken !== undefined;
            if (
                sessionProof
                    ? params.token !== undefined || params.providerType !== undefined
                    : !params.token || !params.providerType
            ) {
                throw new Error('Provide exactly one identity proof');
            }
            const pair = await generateEscrowKeyPair();
            const result = await escrowRequest<
                Omit<EscrowRecoveryStart, 'clientEphemeralPrivateKey'>
            >(
                '/recover',
                {
                    method: 'POST',
                    headers: buildHeaders('', undefined, params.tenantId ?? tenantId),
                    body: JSON.stringify({
                        clientEphemeralPublicKey: pair.publicKey,
                        ...(params.options?.restart ? { restart: true } : {}),
                        ...(params.options?.releasePolicy
                            ? { releasePolicy: params.options.releasePolicy }
                            : {}),
                        ...(sessionProof
                            ? { recoverySessionToken: params.recoverySessionToken }
                            : { authToken: params.token, providerType: params.providerType }),
                    }),
                },
                params.options?.releasePolicy === 'pin'
            );
            // [D] Verify the enclave itself committed to creating THIS exact
            // hold — recipient key, DID and blob identity — before trusting
            // the response. Skipped for a reported existing hold
            // (`resumeToken: null`): that response isn't bound to this call's
            // freshly generated key pair in the first place (see
            // EscrowRecoveryPanel's `existingHold` display), so there is
            // nothing of ours to verify it against.
            let expectations: EscrowRecoveryExpectations | undefined;
            if (nitro && result.resumeToken !== null) {
                const identity = await fetchVerifiedEnclaveKey();
                if (
                    identity.mode !== 'nitro' ||
                    !identity.authority ||
                    !result.holdRecord ||
                    !expectedDid
                )
                    throw new EscrowEvidenceError();
                const verified = await verifyEscrowHoldRecord(
                    result.holdRecord,
                    {
                        tenant: authorityTenant,
                        did: expectedDid,
                        holdId: result.holdId,
                        clientEphemeralPublicKey: pair.publicKey,
                        blobHash: result.holdRecord.hold.blobHash,
                    },
                    identity
                );
                expectations = {
                    tenant: authorityTenant,
                    did: expectedDid,
                    holdId: result.holdId,
                    clientEphemeralPublicKey: pair.publicKey,
                    blobHash: result.holdRecord.hold.blobHash,
                    authorityGeneration: verified.authorityGeneration,
                    holdDigest: verified.holdDigest,
                    ledgerPublicKey: identity.authority.ledgerPublicKey,
                    keyId: verified.receipt.keyId,
                };
                result.codeSent = result.delivery
                    ? await verifyEscrowCodeDelivery(result.delivery, expectations, identity)
                    : undefined;
            }
            // Never accept a server-supplied expectations object, even in software mode.
            return { ...result, clientEphemeralPrivateKey: pair.privateKey, expectations };
        },

        /** Read hold status; secrets (auth or resume token) never travel in a URL. */
        async getEscrowRecoveryStatus(params): Promise<EscrowHoldStatus | null> {
            const expected =
                config.escrow?.attestation.mode === 'nitro' && 'holdId' in params
                    ? recoveryExpectations(params.holdId, params.expectations)
                    : undefined;
            const status = await fetchEscrowHoldStatus(params);
            if (expected && status)
                await verifyPendingHold(status, expected, await fetchVerifiedEnclaveKey());
            return status;
        },

        /** Submit the confirmation code emailed by the enclave for an authority-mode hold. */
        async confirmEscrowRecovery(params): Promise<{ success: true }> {
            // [D] Fetch and verify the hold record this code is being
            // confirmed against (the same hold `startEscrowRecovery` already
            // verified at creation) BEFORE submitting the code, then verify
            // the confirmation result commits to that SAME hold — a wrong
            // recipient key, hold id/digest, DID, unsigned/forged record, or
            // a retry snapshot for a different hold all fail closed here.
            let pending:
                | {
                      identity: VerifiedEnclaveIdentity;
                      holdRecord: EscrowHoldRecordLike;
                      expected: EscrowRecoveryExpectations;
                  }
                | undefined;
            if (config.escrow?.attestation.mode === 'nitro') {
                const expected = recoveryExpectations(params.holdId, params.expectations);
                if ((params.tenantId ?? tenantId) !== tenantId) throw new EscrowEvidenceError();
                const identity = await fetchVerifiedEnclaveKey();
                const status = await fetchEscrowHoldStatus({
                    holdId: params.holdId,
                    resumeToken: params.resumeToken,
                });
                if (!status?.holdRecord) {
                    throw new EscrowEvidenceError();
                }
                const holdRecord = await verifyPendingHold(status, expected, identity);
                pending = { identity, holdRecord, expected };
            }
            const confirm = () =>
                escrowRequest<{ success: true; receipt?: unknown }>('/confirm', {
                    method: 'POST',
                    headers: buildHeaders('', undefined, params.tenantId ?? tenantId),
                    body: JSON.stringify({
                        holdId: params.holdId,
                        resumeToken: params.resumeToken,
                        code: params.code,
                    }),
                });
            const result = await confirm();
            if (pending) {
                if (!result.receipt) {
                    throw new EscrowEvidenceError();
                }
                const receipt = await verifyEscrowHoldConfirmation(
                    result.receipt,
                    pending.holdRecord,
                    pending.expected,
                    pending.identity
                );
                // A commit's secret-keyed requestDigest cannot be checked by the
                // client. Require the idempotent readback snapshot, which exposes
                // the exact hold digest without exposing an offline code oracle.
                if (receipt.kind === 'commit') {
                    const readback = await confirm();
                    const snapshot = await verifyEscrowHoldConfirmation(
                        readback.receipt,
                        pending.holdRecord,
                        pending.expected,
                        pending.identity
                    );
                    if (snapshot.kind !== 'snapshot') throw new EscrowEvidenceError();
                }
            }
            return { success: true };
        },

        /** Request a fresh confirmation code for a hold awaiting confirmation. */
        async resendEscrowRecoveryCode(params): Promise<{ success: true }> {
            return escrowRequest<{ success: true }>('/resend', {
                method: 'POST',
                headers: buildHeaders('', undefined, params.tenantId ?? tenantId),
                body: JSON.stringify({ holdId: params.holdId, resumeToken: params.resumeToken }),
            });
        },

        /** Cancel a pending hold with a fresh DID-owner proof. */
        async cancelEscrowRecovery(params): Promise<{ cancelled: boolean }> {
            const status = await this.fetchServerKeyStatus(params.token, params.providerType);
            if (!status.primaryDid) throw new Error('Cannot cancel escrow without a primary DID');
            const vp = await requestFreshDidAuthVp(
                serverUrl,
                params.privateKey,
                status.primaryDid,
                params.signDidAuthVp,
                tenantId
            );
            const result = await escrowRequest<{ cancelled: boolean }>('/cancel', {
                method: 'POST',
                headers: buildHeaders(params.token, vp, tenantId),
                body: JSON.stringify({
                    authToken: params.token,
                    providerType: params.providerType,
                }),
            });
            return { cancelled: result.cancelled };
        },

        async executeRecovery(params: {
            token: string;
            providerType: AuthProviderType;
            input: RecoveryInput;
            didFromPrivateKey?: (privateKey: string) => Promise<string>;
            signDidAuthVp?: DidAuthVpSigner;
            options?: { recoveryEmail?: string; recoveryLanguage?: string };
        }): Promise<RecoveryResult> {
            const storage = guardedStorage();
            const { token, providerType, input, didFromPrivateKey, signDidAuthVp } = params;

            if (input.method === 'escrow' || input.method === 'escrow-pin') {
                if (!didFromPrivateKey)
                    throw new Error('DID verification is required for escrow recovery');
                // Each PIN call owns a fresh, single-use hold and in-memory key pair.
                // Never persist this key or retry completion after a burned attempt.
                // Without a bound login, the PIN start is proven by the verified
                // recovery-email session instead (lost-login sign-in).
                if (input.method === 'escrow-pin' && !token && !input.recoverySessionToken)
                    throw new Error('PIN recovery requires signing in first.');
                // (E) The PIN status before this release, for the same-PIN refresh
                // decision in completePinSignInKeep. A failed read counts as unknown.
                const pinBefore =
                    input.method === 'escrow-pin' && token
                        ? await fetchAuthShareRaw(
                              serverUrl,
                              token,
                              providerType,
                              undefined,
                              tenantId
                          ).then(
                              (current: { escrowPin?: unknown } | null) => current?.escrowPin,
                              () => undefined
                          )
                        : undefined;
                const start =
                    input.method === 'escrow-pin'
                        ? await this.startEscrowRecovery!({
                              ...(token
                                  ? { token, providerType }
                                  : { recoverySessionToken: input.recoverySessionToken }),
                              expectedDid: input.expectedDid,
                              options: { releasePolicy: 'pin' },
                          })
                        : input;
                const expected =
                    config.escrow?.attestation.mode === 'nitro'
                        ? recoveryExpectations(start.holdId, start.expectations)
                        : undefined;
                if (expected) {
                    if (!start.resumeToken) throw new EscrowEvidenceError();
                    const status = await fetchEscrowHoldStatus({
                        holdId: start.holdId,
                        resumeToken: start.resumeToken,
                    });
                    if (!status) throw new EscrowEvidenceError();
                    await verifyPendingHold(status, expected, await fetchVerifiedEnclaveKey());
                }
                let pinProof: string | undefined;
                if (input.method === 'escrow-pin') {
                    if (!('pinSalt' in start) || !start.pinSalt || !start.resumeToken)
                        throw new Error('PIN recovery response is missing required material');
                    pinProof = await derivePinProof(input.pin, start.pinSalt);
                }
                const material = await escrowRequest<
                    IdentityRecoveryMaterialResponse & { sealedShare: unknown }
                >(
                    '/complete',
                    {
                        method: 'POST',
                        headers: buildHeaders('', undefined, tenantId),
                        body: JSON.stringify({
                            holdId: start.holdId,
                            resumeToken: start.resumeToken,
                            ...(pinProof ? { pinProof } : {}),
                        }),
                    },
                    input.method === 'escrow-pin'
                );
                const plaintext = await openEscrowRelease(
                    material.sealedShare,
                    start.clientEphemeralPrivateKey
                );
                if (
                    expected &&
                    (plaintext.did !== expected.did || plaintext.holdId !== expected.holdId)
                )
                    throw new EscrowEvidenceError();
                if (
                    plaintext.holdId !== start.holdId ||
                    plaintext.did !== material.primaryDid ||
                    plaintext.shareVersion !== material.shareVersion
                ) {
                    throw new Error('Escrow recovery material does not match the request');
                }
                const authShare = material.authShare.encryptedData;
                const privateKey = await reconstructFromShares([
                    plaintext.recoveryShare,
                    authShare,
                ]);
                if (
                    !material.primaryDid ||
                    (await didFromPrivateKey(privateKey)) !== material.primaryDid
                ) {
                    throw new Error(
                        'Recovery produced an incorrect key. Try another recovery method.'
                    );
                }
                // PIN sign-in keeps the account by default: no re-split, no rebind.
                // Reached only after this call's PIN release succeeded and the DID matched.
                if (input.method === 'escrow-pin' && token) {
                    return completePinSignInKeep(
                        { token, providerType, signDidAuthVp, options: params.options },
                        {
                            privateKey,
                            primaryDid: material.primaryDid,
                            recoveryShare: plaintext.recoveryShare,
                            authShare,
                            shareVersion: material.shareVersion,
                        },
                        input.pin,
                        pinBefore,
                        input.pinAttempts
                    );
                }
                pendingIdentityRecovery = {
                    privateKey,
                    primaryDid: material.primaryDid,
                    recoveryShare: plaintext.recoveryShare,
                    authShare,
                    rebindSessionToken: material.rebindSessionToken,
                    fromEscrow: true,
                    // The PIN itself is not kept across the new-login step.
                    ...(input.method === 'escrow-pin'
                        ? {
                              pinKeep: {
                                  shareVersion: material.shareVersion,
                                  ...(input.pinAttempts
                                      ? { pinAttempts: { ...input.pinAttempts } }
                                      : {}),
                              },
                          }
                        : {}),
                };
                // The OTP path uses exactly this pending state. Without a provider session
                // the caller completes it after signing in: a hold release with the
                // atomic rebind, a PIN release by linking the new login only.
                if (!token) return { privateKey, did: material.primaryDid };
                return completeIdentityRecoveryWith({
                    token,
                    providerType,
                    signDidAuthVp,
                    options: params.options,
                });
            }

            let recoveryShare: string;
            let recoveryShareVersion: number | undefined;

            // Step 1: Decrypt the recovery share based on method
            switch (input.method) {
                case 'passkey': {
                    const result = await fetchRecoveryShare(
                        serverUrl,
                        token,
                        providerType,
                        'passkey',
                        input.credentialId,
                        tenantId
                    );

                    if (!result?.encryptedShare) {
                        throw new Error('No passkey recovery share found');
                    }

                    recoveryShare = await decryptShareWithPasskey({
                        encryptedData: result.encryptedShare.encryptedData,
                        iv: result.encryptedShare.iv,
                        credentialId: input.credentialId,
                    });

                    recoveryShareVersion = result.shareVersion;
                    break;
                }

                case 'phrase': {
                    const isValid = await validateRecoveryPhrase(input.phrase);

                    if (!isValid) {
                        throw new Error('Invalid recovery phrase');
                    }

                    recoveryShare = await recoveryPhraseToShare(input.phrase);

                    // Fetch the phrase method's shareVersion so we pair with
                    // the correct historical auth share.
                    try {
                        const phraseRecord = await fetchRecoveryShare(
                            serverUrl,
                            token,
                            providerType,
                            'phrase',
                            undefined,
                            tenantId
                        );

                        recoveryShareVersion = phraseRecord?.shareVersion;
                    } catch {
                        // Server may not have a phrase record (legacy setup).
                        // Fall through with undefined version → uses latest auth share.
                    }

                    break;
                }

                case 'backup': {
                    const backup: BackupFile = JSON.parse(input.fileContents);

                    if (backup.version !== 1) {
                        throw new Error('Unsupported backup file version');
                    }

                    recoveryShare = await decryptWithPassword(
                        backup.encryptedShare.ciphertext,
                        backup.encryptedShare.iv,
                        backup.encryptedShare.salt,
                        input.password,
                        backup.encryptedShare.kdfParams
                    );

                    recoveryShareVersion = backup.shareVersion;
                    break;
                }

                case 'email': {
                    // The email share may be versioned: "<version>:<hexShare>"
                    const parsed = parseVersionedEmailShare(input.emailShare.trim());
                    recoveryShare = parsed.share;
                    recoveryShareVersion = parsed.version;
                    break;
                }
            }

            // Step 2: Fetch auth share and reconstruct private key.
            // If the recovery method has a shareVersion, fetch that specific
            // auth share version from the server (it may be in previousAuthShares).
            const serverData = await fetchAuthShareRaw(
                serverUrl,
                token,
                providerType,
                recoveryShareVersion,
                tenantId
            );

            if (!serverData?.authShare) {
                throw new Error('No auth share found on server');
            }

            const authShareStr =
                typeof serverData.authShare === 'object'
                    ? serverData.authShare.encryptedData
                    : serverData.authShare;

            let privateKey: string;
            try {
                privateKey = await reconstructFromShares([recoveryShare, authShareStr]);
            } catch {
                throw new Error(
                    'Recovery produced an incorrect key. ' +
                        'The recovery key may be outdated. Please try a different recovery method.'
                );
            }

            const primaryDid = serverData.primaryDid || '';

            // Step 2b: Validate the reconstructed key BEFORE rotating.
            // A stale or wrong recovery share will reconstruct garbage.
            // Rotating garbage would overwrite the server's auth share, permanently
            // corrupting the user's recovery state.
            if (primaryDid && didFromPrivateKey) {
                const derivedDid = await didFromPrivateKey(privateKey);

                if (derivedDid && derivedDid !== primaryDid) {
                    throw new Error(
                        'Recovery produced an incorrect key. ' +
                            'The recovery key may be outdated. Please try a different recovery method.'
                    );
                }
            }

            // Step 3: Re-split and persist both sides atomically. The old auth
            // share remains in server history, so existing versioned recovery
            // methods continue to work while this device advances to a fresh pair.
            const { shares, shareVersion } = await persistSharesAtomically(
                privateKey,
                serverUrl,
                token,
                providerType,
                primaryDid,
                storage,
                activeStorageId,
                didFromPrivateKey,
                signDidAuthVp,
                tenantId,
                recordPromotion(primaryDid),
                captureActiveUserGuard()
            );

            lastEmailShare = shares.emailShare;
            lastShareVersion = shareVersion;
            lastServerSnapshot = {
                currentVersion: shareVersion,
                resolvedVersion: shareVersion,
                authShare: shares.authShare,
                primaryDid,
            };

            // Non-escrow methods never exposed the PIN, so let the server carry it to the
            // new version. Escrow recovery completes via completeIdentityRecovery, which
            // retires it.
            await tryEnrollEscrow(
                token,
                providerType,
                privateKey,
                primaryDid,
                shares,
                shareVersion,
                signDidAuthVp
            );
            return { privateKey, did: primaryDid };
        },

        // --- Recovery setup ---

        async setupRecoveryMethod(params: {
            token: string;
            providerType: AuthProviderType;
            privateKey: string;
            input: RecoverySetupInput;
            authUser?: AuthUser;
            signDidAuthVp?: DidAuthVpSigner;
        }): Promise<RecoverySetupResult> {
            const storage = guardedStorage();
            const { token, providerType, privateKey, input, authUser, signDidAuthVp } = params;

            if (input.method === 'escrow' && input.pin !== undefined) {
                if (!signDidAuthVp)
                    throw new Error('DID proof signing is required for escrow enrollment');
                const result = await this.enableEscrowRecovery!({
                    token,
                    providerType,
                    privateKey,
                    signDidAuthVp,
                    options: { pin: input.pin },
                });
                if (!result.enrolled || !result.changed)
                    throw new Error('Escrow enrollment is disabled');
                return { method: 'escrow', shareVersion: result.shareVersion };
            }

            if (input.method === 'escrow' && !config.escrow?.enabled) {
                throw new Error('Escrow enrollment is disabled');
            }

            // Escrow pre-flight: attest the enclave BEFORE rotating so a bad
            // attestation has no side effects (no version bump).
            const escrowKey =
                input.method === 'escrow' ? await fetchVerifiedEnclaveKey() : undefined;

            // Passkey pre-flight: create the credential and verify PRF support
            // BEFORE any split/store/email work. If PRF isn't available, fail
            // cleanly without side effects (no version bump, no email re-send).
            let passkeyCredential: PasskeyCredential | undefined;

            if (input.method === 'passkey') {
                if (!isWebAuthnSupported()) {
                    throw new Error('WebAuthn is not supported in this browser');
                }

                const userId = authUser?.id || '';
                const userName = authUser?.email || authUser?.phone || authUser?.id || '';

                passkeyCredential = await createPasskeyCredential(userId, userName);
            }

            const serverData = await fetchAuthShareRaw(
                serverUrl,
                token,
                providerType,
                undefined,
                tenantId
            );
            const primaryDid = serverData?.primaryDid || '';

            if (!primaryDid) throw new Error('Cannot set up recovery without a primary DID');

            // Every recovery-method setup rotates device+auth shares through
            // the verified atomic path. A failed server write restores the
            // previous device share; an ack-loss skew is repaired on login.
            const { shares, shareVersion } = await persistSharesAtomically(
                privateKey,
                serverUrl,
                token,
                providerType,
                primaryDid,
                storage,
                activeStorageId,
                undefined,
                signDidAuthVp,
                tenantId,
                recordPromotion(primaryDid),
                captureActiveUserGuard()
            );

            lastEmailShare = shares.emailShare;
            lastShareVersion = shareVersion;
            lastServerSnapshot = {
                currentVersion: shareVersion,
                resolvedVersion: shareVersion,
                authShare: shares.authShare,
                primaryDid,
            };

            switch (input.method) {
                case 'escrow':
                    await enrollEscrow(
                        token,
                        providerType,
                        privateKey,
                        primaryDid,
                        shares,
                        shareVersion,
                        signDidAuthVp,
                        escrowKey
                    );
                    return { method: 'escrow', shareVersion };
                case 'passkey': {
                    // passkeyCredential was created in the pre-flight block above
                    // (before any split/store work) so PRF is already validated.
                    const credential = passkeyCredential!;

                    const encryptedShare = await encryptShareWithPasskey(
                        shares.recoveryShare,
                        credential.credentialId
                    );

                    await postRecoveryMethod(
                        serverUrl,
                        token,
                        providerType,
                        {
                            type: 'passkey',
                            encryptedShare: {
                                encryptedData: encryptedShare.encryptedData,
                                iv: encryptedShare.iv,
                            },
                            credentialId: credential.credentialId,
                            shareVersion,
                        },
                        signDidAuthVp
                            ? await requestFreshDidAuthVp(
                                  serverUrl,
                                  privateKey,
                                  primaryDid,
                                  signDidAuthVp,
                                  tenantId
                              )
                            : undefined,
                        tenantId
                    );

                    await postRecoveryConfirmation(
                        serverUrl,
                        token,
                        providerType,
                        { type: 'passkey', credentialId: credential.credentialId },
                        signDidAuthVp
                            ? await requestFreshDidAuthVp(
                                  serverUrl,
                                  privateKey,
                                  primaryDid,
                                  signDidAuthVp,
                                  tenantId
                              )
                            : undefined,
                        tenantId
                    );

                    await tryEnrollEscrow(
                        token,
                        providerType,
                        privateKey,
                        primaryDid,
                        shares,
                        shareVersion,
                        signDidAuthVp
                    );
                    return { method: 'passkey', credentialId: credential.credentialId };
                }

                case 'phrase': {
                    const phrase = await shareToRecoveryPhrase(shares.recoveryShare);

                    // Register phrase on the server so getAvailableRecoveryMethods
                    // includes it and we can look up the shareVersion during recovery.
                    // No encryptedShare — the user holds the phrase directly.
                    await postRecoveryMethod(
                        serverUrl,
                        token,
                        providerType,
                        {
                            type: 'phrase',
                            shareVersion,
                        },
                        signDidAuthVp
                            ? await requestFreshDidAuthVp(
                                  serverUrl,
                                  privateKey,
                                  primaryDid,
                                  signDidAuthVp,
                                  tenantId
                              )
                            : undefined,
                        tenantId
                    );

                    const challengeWordIndices = selectRecoveryPhraseChallengeIndices(
                        phrase.split(/\s+/).length
                    );
                    const challengeWordOptions = await buildRecoveryPhraseChallengeOptions(
                        phrase,
                        challengeWordIndices
                    );
                    pendingPhraseConfirmation = { phrase, challengeWordIndices };

                    await tryEnrollEscrow(
                        token,
                        providerType,
                        privateKey,
                        primaryDid,
                        shares,
                        shareVersion,
                        signDidAuthVp
                    );
                    return {
                        method: 'phrase',
                        phrase,
                        challengeWordIndices,
                        challengeWordOptions,
                    };
                }

                case 'backup': {
                    const encrypted = await encryptWithPassword(
                        shares.recoveryShare,
                        input.password
                    );

                    const backupFile: BackupFile = {
                        version: 1,
                        createdAt: new Date().toISOString(),
                        primaryDid: input.did,
                        shareVersion,
                        shareChecksum: await calculateShareChecksum(shares.recoveryShare),
                        encryptedShare: {
                            ciphertext: encrypted.ciphertext,
                            iv: encrypted.iv,
                            salt: encrypted.salt,
                            kdfParams: encrypted.kdfParams,
                        },
                    };

                    // Register backup on the server so getAvailableRecoveryMethods
                    // includes it. No encryptedShare — the file is self-contained.
                    await postRecoveryMethod(
                        serverUrl,
                        token,
                        providerType,
                        {
                            type: 'backup',
                            shareVersion,
                        },
                        signDidAuthVp
                            ? await requestFreshDidAuthVp(
                                  serverUrl,
                                  privateKey,
                                  primaryDid,
                                  signDidAuthVp,
                                  tenantId
                              )
                            : undefined,
                        tenantId
                    );

                    pendingBackupConfirmation = {
                        backupFile,
                        recoveryShare: shares.recoveryShare,
                    };

                    await tryEnrollEscrow(
                        token,
                        providerType,
                        privateKey,
                        primaryDid,
                        shares,
                        shareVersion,
                        signDidAuthVp
                    );
                    return { method: 'backup', backupFile };
                }

                case 'email': {
                    const didAuthVp = signDidAuthVp
                        ? await requestFreshDidAuthVp(
                              serverUrl,
                              privateKey,
                              primaryDid,
                              signDidAuthVp,
                              tenantId
                          )
                        : undefined;

                    await sendEmailBackupShare(
                        serverUrl,
                        token,
                        providerType,
                        shares.emailShare,
                        input.email,
                        escrowRelayPublicKey,
                        escrowRelayKeyId,
                        emailBranding,
                        shareVersion,
                        didAuthVp,
                        tenantId
                    );

                    await tryEnrollEscrow(
                        token,
                        providerType,
                        privateKey,
                        primaryDid,
                        shares,
                        shareVersion,
                        signDidAuthVp
                    );
                    return { method: 'email' };
                }
            }
        },

        async confirmRecoveryMethod(params: {
            token: string;
            providerType: AuthProviderType;
            privateKey: string;
            input: RecoveryConfirmationInput;
            signDidAuthVp?: DidAuthVpSigner;
        }): Promise<void> {
            const { token, providerType, privateKey, input, signDidAuthVp } = params;
            const primaryDid = lastServerSnapshot?.primaryDid;

            if (!primaryDid) throw new Error('Cannot confirm recovery without a primary DID');

            const confirmationBody: Record<string, unknown> = { type: input.method };

            if (input.method === 'phrase') {
                const pending = pendingPhraseConfirmation;

                if (!pending) throw new Error('Generate a new recovery phrase to continue');

                const phraseWords = pending.phrase.trim().toLowerCase().split(/\s+/);
                const matches =
                    input.challengeWords.length === pending.challengeWordIndices.length &&
                    pending.challengeWordIndices.every(
                        (wordIndex, answerIndex) =>
                            input.challengeWords[answerIndex]?.trim().toLowerCase() ===
                            phraseWords[wordIndex]
                    );

                if (!matches) {
                    throw new Error('Those words do not match. Check your phrase and try again.');
                }
            } else if (input.method === 'backup') {
                const pending = pendingBackupConfirmation;

                if (!pending) throw new Error('Generate a new backup file to continue');

                let suppliedBackup: BackupFile;
                let decryptedShare: string;

                try {
                    suppliedBackup = JSON.parse(input.fileContents) as BackupFile;
                    decryptedShare = await decryptWithPassword(
                        suppliedBackup.encryptedShare.ciphertext,
                        suppliedBackup.encryptedShare.iv,
                        suppliedBackup.encryptedShare.salt,
                        input.password,
                        suppliedBackup.encryptedShare.kdfParams
                    );
                } catch {
                    throw new Error('Incorrect password or corrupted data. Please try again.');
                }

                const checksum = await calculateShareChecksum(decryptedShare);

                if (
                    suppliedBackup.shareChecksum !== checksum ||
                    pending.backupFile.shareChecksum !== checksum ||
                    decryptedShare !== pending.recoveryShare
                ) {
                    throw new Error('This backup file could not be verified. Please try again.');
                }
            } else {
                confirmationBody.code = input.code;
            }

            const didAuthVp = signDidAuthVp
                ? await requestFreshDidAuthVp(
                      serverUrl,
                      privateKey,
                      primaryDid,
                      signDidAuthVp,
                      tenantId
                  )
                : undefined;

            await postRecoveryConfirmation(
                serverUrl,
                token,
                providerType,
                confirmationBody,
                didAuthVp,
                tenantId
            );

            if (input.method === 'phrase') pendingPhraseConfirmation = undefined;
            if (input.method === 'backup') pendingBackupConfirmation = undefined;
        },

        async getAvailableRecoveryMethods(
            token: string,
            providerType: AuthProviderType
        ): Promise<RecoveryMethodInfo[]> {
            try {
                const serverData = await fetchAuthShareRaw(
                    serverUrl,
                    token,
                    providerType,
                    undefined,
                    tenantId
                );
                const methods = (serverData?.recoveryMethods || []) as Array<
                    RecoveryMethodInfo & {
                        confirmedAt?: Date | string;
                        confirmationStatus?: 'pending' | 'confirmed';
                    }
                >;
                const activationState = serverData?.sssActivationState ?? 'active';

                return methods.filter(method => {
                    if (method.confirmedAt) return true;
                    if (method.confirmationStatus) return false;

                    return activationState === 'active';
                });
            } catch (e) {
                console.error('Error getting recovery methods:', e);
                return [];
            }
        },

        async startIdentityRecovery(email: string): Promise<void> {
            await postJson<{ success: true }>(
                `${serverUrl}/keys/recovery-session/start`,
                { email },
                buildHeaders('', undefined, tenantId)
            );
        },

        async verifyIdentityRecovery(
            email: string,
            code: string
        ): Promise<IdentityRecoverySession> {
            const result = await postJson<IdentityRecoverySessionResponse>(
                `${serverUrl}/keys/recovery-session/verify`,
                { email, code },
                buildHeaders('', undefined, tenantId)
            );

            return {
                ...result,
                recoveryMethods: result.recoveryMethods.map(method => ({
                    ...method,
                    createdAt: new Date(method.createdAt),
                })),
            };
        },

        async prepareIdentityRecovery(params): Promise<RecoveryResult> {
            const { input } = params;
            if (input.method === 'escrow') {
                throw new Error('Use executeRecovery to complete an escrow hold');
            }
            let recoveryShare: string | undefined;

            switch (input.method) {
                case 'passkey':
                    // Passkey decryption requires the encrypted server material.
                    break;
                case 'phrase':
                    if (!(await validateRecoveryPhrase(input.phrase))) {
                        throw new Error('Invalid recovery phrase');
                    }
                    recoveryShare = await recoveryPhraseToShare(input.phrase);
                    break;
                case 'backup': {
                    const backup = JSON.parse(input.fileContents) as BackupFile;
                    if (backup.version !== 1) throw new Error('Unsupported backup file version');
                    recoveryShare = await decryptWithPassword(
                        backup.encryptedShare.ciphertext,
                        backup.encryptedShare.iv,
                        backup.encryptedShare.salt,
                        input.password,
                        backup.encryptedShare.kdfParams
                    );
                    break;
                }
                case 'email':
                    recoveryShare = parseVersionedEmailShare(input.emailShare.trim()).share;
                    break;
            }

            try {
                const material = await postJson<IdentityRecoveryMaterialResponse>(
                    `${serverUrl}/keys/recovery-session/recover`,
                    {
                        recoverySessionToken: params.recoverySessionToken,
                        type: input.method,
                        ...(input.method === 'passkey' ? { credentialId: input.credentialId } : {}),
                    },
                    buildHeaders('', undefined, tenantId)
                );

                if (input.method === 'passkey') {
                    if (!material.encryptedShare) {
                        throw new Error('No passkey recovery data found');
                    }
                    recoveryShare = await decryptShareWithPasskey({
                        encryptedData: material.encryptedShare.encryptedData,
                        iv: material.encryptedShare.iv,
                        credentialId: input.credentialId,
                    });
                }

                if (!recoveryShare) throw new Error('Recovery data was empty');

                const authShare = material.authShare.encryptedData;
                let privateKey: string;

                try {
                    privateKey = await reconstructFromShares([recoveryShare, authShare]);
                } catch {
                    throw new Error(
                        'Recovery produced an incorrect key. Try another recovery method.'
                    );
                }

                const derivedDid = await params.didFromPrivateKey(privateKey);
                if (!derivedDid || derivedDid !== material.primaryDid) {
                    throw new Error(
                        'Recovery produced an incorrect key. Try another recovery method.'
                    );
                }

                pendingIdentityRecovery = {
                    privateKey,
                    primaryDid: material.primaryDid,
                    recoveryShare,
                    authShare,
                    rebindSessionToken: material.rebindSessionToken,
                    fromEscrow: false,
                };

                return { privateKey, did: material.primaryDid };
            } catch (error) {
                const message = error instanceof Error ? error.message : 'Identity recovery failed';

                throw new IdentityRecoverySessionConsumedError(message);
            }
        },

        hasPendingIdentityRecovery(): boolean {
            return Boolean(pendingIdentityRecovery);
        },

        cancelIdentityRecovery(): void {
            pendingIdentityRecovery = undefined;
        },

        async completeIdentityRecovery(params): Promise<RecoveryResult> {
            // Public entry (sign-in completion, retry). A pending PIN sign-in only links
            // the login; any other pending recovery rebinds with a full rotation.
            return completeIdentityRecoveryWith(params);
        },

        /**
         * "Secure my account": one atomic server update re-splits the key and drops all
         * older auth share versions, signing out other devices and turning off the old
         * phrase/backup/passkey/email key. Staged through the pending-candidate slot, so
         * a lost acknowledgement is promoted by the usual reconciliation. Escrow is then
         * re-enrolled with `pin` (fresh salt) or, for `null`, without a PIN. The PIN is
         * used in this call only and never kept in retry state.
         */
        async revokeOtherDevices(params): Promise<RevokeOtherDevicesResult> {
            const { token, providerType, privateKey, did, signDidAuthVp, pin } = params;
            if (!signDidAuthVp) throw new Error('DID proof signing is required');
            if (pin !== null) {
                const validation = validatePin(pin);
                if (!validation.ok)
                    throw new Error(
                        validation.reason === 'length'
                            ? 'PIN must contain 6–12 digits.'
                            : 'Choose a PIN without trivial or sequential patterns.'
                    );
            }
            const storage = guardedStorage();
            const storageId = activeStorageId;
            const assertUser = captureActiveUserGuard();
            const assertActive = (): void => {
                assertUser();
                storage.assertCurrent();
            };
            const before = await fetchAuthShareRaw(
                serverUrl,
                token,
                providerType,
                undefined,
                tenantId
            );
            if (!before || before.primaryDid !== did) {
                throw new Error('This account could not be found. Sign in again.');
            }
            // Re-enroll only an account that had escrow and has not opted out.
            const hadEscrow =
                !before.escrowOptedOut &&
                (before.priorEscrowEnrollment === true ||
                    (Array.isArray(before.recoveryMethods) &&
                        before.recoveryMethods.some(
                            (method: { type?: string }) => method?.type === 'escrow'
                        )));
            const didFromKey = async (key: string): Promise<string> =>
                key === privateKey ? did : `${did}:mismatch`;

            const { shares, shareVersion } = await withShareUpdateLock(storage, storageId, () =>
                withRotationLock(async () => {
                    const { snapshot } = await resolvePendingShareCandidates(
                        storage,
                        storageId,
                        async () => {
                            const data = await fetchAuthShareRaw(
                                serverUrl,
                                token,
                                providerType,
                                undefined,
                                tenantId
                            );
                            return {
                                currentVersion: data?.shareVersion ?? null,
                                authShare: authShareToString(data?.authShare),
                            };
                        },
                        did,
                        didFromKey,
                        assertActive,
                        recordPromotion(did),
                        async version =>
                            authShareToString(
                                (
                                    await fetchAuthShareRaw(
                                        serverUrl,
                                        token,
                                        providerType,
                                        version,
                                        tenantId
                                    )
                                )?.authShare
                            )
                    );
                    if (!snapshot.currentVersion) {
                        throw new Error('This account could not be found. Sign in again.');
                    }
                    const expectedShareVersion = snapshot.currentVersion;
                    const didAuthVp = await requestFreshDidAuthVp(
                        serverUrl,
                        privateKey,
                        did,
                        signDidAuthVp,
                        tenantId
                    );
                    assertActive();
                    let shareVersion: number | undefined;
                    let stagedShare = '';
                    const shares = await atomicShareUpdate(privateKey, {
                        storeDevice: async share => {
                            assertActive();
                            stagedShare = share;
                            await addPendingShareCandidate(
                                storage,
                                { share, createdAt: Date.now() },
                                storageId
                            );
                        },
                        clearDevice: () =>
                            removePendingShareCandidate(storage, stagedShare, storageId),
                        storeAuth: async share => {
                            assertActive();
                            const response = await postJson<{
                                success: true;
                                shareVersion: number;
                                recoveryMethodsRequireConfirmation: string[];
                            }>(
                                `${serverUrl}/keys/revoke-other-devices`,
                                {
                                    authToken: token,
                                    providerType,
                                    primaryDid: did,
                                    authShare: { encryptedData: share, encryptedDek: '', iv: '' },
                                    expectedShareVersion,
                                },
                                buildHeaders(token, didAuthVp, tenantId)
                            );
                            shareVersion = response.shareVersion;
                        },
                    });
                    if (shareVersion === undefined) {
                        throw new Error('Server did not return a share version');
                    }
                    await storage.storeDeviceShare(shares.deviceShare, storageId);
                    await storage.storeShareVersion(shareVersion, storageId);
                    await removePendingShareCandidate(storage, shares.deviceShare, storageId);
                    assertActive();
                    lastEmailShare = shares.emailShare;
                    lastShareVersion = shareVersion;
                    lastServerSnapshot = {
                        currentVersion: shareVersion,
                        resolvedVersion: shareVersion,
                        authShare: shares.authShare,
                        primaryDid: did,
                    };
                    return { shares, shareVersion };
                })
            );

            // lca-api unset the escrow blob and PIN with the old versions; re-enroll now.
            if (!hadEscrow || !config.escrow?.enabled) {
                return { shareVersion, escrowEnrolled: false, pinKept: false };
            }
            const pinMaterial = pin === null ? undefined : await freshPinMaterial(pin);
            const enrollArgs: Parameters<typeof enrollEscrow> = [
                token,
                providerType,
                privateKey,
                did,
                shares,
                shareVersion,
                signDidAuthVp,
                undefined,
                pinMaterial,
                !pinMaterial,
                storage.assertCurrent,
                params.options?.recoveryEmail,
                params.options?.recoveryLanguage,
            ];
            const attempt = await attemptEnrollEscrow(...enrollArgs);
            // A definite authority refusal (403): an old-copy PIN compare still in flight
            // at the revoke can commit while this intent is evaluated, and the authority
            // then refuses it on its operation revision. Nothing committed and lca-api
            // released the lease, so one retry (re-derived from the authority's current
            // state) keeps the PIN just chosen instead of the PIN-clearing repair.
            const enrolled =
                attempt.enrolled ||
                (attempt.error instanceof EscrowRequestError &&
                    attempt.error.status === 403 &&
                    (await tryEnrollEscrow(...enrollArgs)));
            if (!enrolled) {
                // The repair clears: PIN material (an offline-guessable verifier) is never kept.
                unenrolledRotation = { shares, shareVersion, primaryDid: did, clearPin: true };
            }
            return { shareVersion, escrowEnrolled: enrolled, pinKept: enrolled && !!pinMaterial };
        },

        // --- Contact method management ---

        async upgradeContactMethod(
            token: string,
            providerType: AuthProviderType,
            previousPhone: string,
            email: string,
            code: string
        ): Promise<{ customToken?: string }> {
            const res = await fetch(`${serverUrl}/keys/upgrade-contact-method`, {
                method: 'POST',
                headers: buildHeaders(token, undefined, tenantId),
                body: JSON.stringify({
                    authToken: token,
                    providerType,
                    previousPhone,
                    email,
                    code,
                }),
            });

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                const message =
                    data?.error?.message || data?.message || 'Failed to upgrade contact method.';

                throw new Error(message);
            }

            const data = await res.json().catch(() => ({}));

            return { customToken: data?.customToken };
        },

        // --- Email backup ---

        async sendEmailBackupShare(
            token: string,
            providerType: AuthProviderType,
            _privateKey: string,
            email: string,
            didAuthVp?: string
        ): Promise<void> {
            if (!enableEmailBackupShare) return;

            if (!lastEmailShare) {
                console.warn(
                    'Cannot send email backup share: no cached email share from splitKey()'
                );
                return;
            }

            if (email) {
                await sendEmailBackupShare(
                    serverUrl,
                    token,
                    providerType,
                    lastEmailShare,
                    email,
                    escrowRelayPublicKey,
                    escrowRelayKeyId,
                    emailBranding,
                    lastShareVersion,
                    didAuthVp,
                    tenantId
                );
            } else {
                throw new Error('Enter a recovery email before sending a recovery key');
            }

            // Clear after use — one-shot to avoid stale data
            lastEmailShare = undefined;
            lastShareVersion = undefined;
        },

        // --- Share versioning ---

        async getLocalShareVersion(): Promise<number | null> {
            return storage.getShareVersion(activeStorageId);
        },

        async storeLocalShareVersion(version: number): Promise<void> {
            await storage.storeShareVersion(version, activeStorageId);
        },

        // --- Cleanup ---

        getPreservedStorageKeys(): string[] {
            return [SSS_DB_NAME];
        },

        async cleanup(): Promise<void> {
            storageGeneration++;
            verifiedEscrowEnvelope = undefined;
            await Promise.allSettled(localWrites);
        },
    };
}

export type { SSSKeyDerivationStrategy };
