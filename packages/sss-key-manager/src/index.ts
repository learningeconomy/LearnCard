/**
 * @learncard/sss-key-manager
 *
 * Shamir Secret Sharing key manager for LearnCard - replaces Web3Auth SFA
 */

export { SSSKeyManager, createSSSKeyManager } from './key-manager';
export { SSSApiClient } from './api-client';

export {
    splitPrivateKey,
    reconstructPrivateKey,
    reconstructFromShares,
    SSS_TOTAL_SHARES,
    SSS_THRESHOLD,
} from './sss';

export {
    storeDeviceShare,
    getDeviceShare,
    hasDeviceShare,
    deleteDeviceShare,
    clearAllShares,
    listAllDeviceShares,
    storeShareVersion,
    getShareVersion,
    isPublicComputerMode,
    setPublicComputerMode,
    createAdaptiveStorage,
} from './storage';

export type { DeviceShareEntry } from './storage';

export {
    encryptWithPassword,
    decryptWithPassword,
    deriveKeyFromPassword,
    generateEd25519PrivateKey,
    hexToBytes,
    bytesToHex,
    bufferToBase64,
    base64ToBuffer,
    DEFAULT_KDF_PARAMS,
} from './crypto';

export {
    XWING_PUBLIC_KEY_BYTES,
    XWING_SECRET_KEY_BYTES,
    XWING_CIPHERTEXT_BYTES,
    XWING_SHARED_SECRET_BYTES,
    XWING_ENCAP_RANDOMNESS_BYTES,
    generateXWingKeyPair,
    xwingKeyPairFromSeed,
    deriveXWingKeyPairFromMasterSeed,
    encapsulateXWing,
    decapsulateXWing,
    encodeBase64Url,
    sha256Base64Url,
    constantTimeEqual,
    constantTimeEqualStrings,
    toArrayBuffer,
} from './xwing';

export type { XWingKeyPair, XWingEncapsulation } from './xwing';

export {
    EMAIL_RELAY_ALGORITHM,
    EMAIL_RELAY_V2_ALGORITHM,
    EMAIL_RELAY_ENVELOPE_VERSION,
    EMAIL_RELAY_V2_ENVELOPE_VERSION,
    encryptEmailRelayPayload,
    decryptEmailRelayPayload,
    generateEmailRelayConfirmationCode,
    parseEmailRelayEnvelope,
    parseEmailRelayPlaintext,
} from './email-relay-crypto';

export type {
    EmailRelayBranding,
    EmailRelayEnvelope,
    EmailRelayEnvelopeV1,
    EmailRelayEnvelopeV2,
    EmailRelayPlaintext,
} from './email-relay-crypto';

export {
    ESCROW_ENVELOPE_VERSION,
    ESCROW_ALGORITHM,
    ESCROW_BLOB_INFO,
    ESCROW_RELEASE_INFO,
    ESCROW_CLIENT_KEY_ID,
    parseEscrowEnvelope,
    parseEscrowBlobPlaintext,
    parseEscrowReleasePlaintext,
    canonicalEscrowEmailBrand,
    MAX_ESCROW_EMAIL_BRAND_LENGTH,
    MAX_ESCROW_EMAIL_BRAND_DIGITS,
    generateEscrowKeyPair,
    encryptEscrowBlob,
    decryptEscrowBlob,
    sealEscrowRelease,
    openEscrowRelease,
} from './escrow-crypto';

export type { EscrowEnvelope, EscrowBlobPlaintext, EscrowReleasePlaintext } from './escrow-crypto';
export {
    encodeEscrowEnrollmentIntent,
    signEscrowEnrollmentIntent,
    getEscrowBlobIdentity,
    ESCROW_ENROLLMENT_INTENT_DOMAIN,
} from './escrow-enrollment-intent';
export type {
    EscrowEnrollmentIntent,
    SignedEscrowEnrollmentIntent,
} from './escrow-enrollment-intent.types';
export { verifyEnclaveAttestation } from './escrow-attestation';
export {
    EscrowEvidenceError,
    EscrowAuthorityTenantMismatchError,
    ESCROW_AUTHORITY_TENANT_PATTERN,
} from './escrow-authority.types';
export type { HistoricalEscrowEvidence } from './escrow-authority.types';
export type { EscrowRecoveryExpectations } from '@learncard/types';
export {
    verifyEscrowAuthorityState,
    verifyEscrowHoldState,
    verifyEscrowCodeDelivery,
    verifyEscrowEnrollmentCommit,
    createEscrowEnrollmentIntent,
    resolveEscrowEnrollmentAction,
    violatesCarryContactRule,
} from './escrow-authority';
export type { EscrowEnrollmentActionInput } from './escrow-authority';
export type {
    VerifiedEnclaveIdentity,
    EscrowAuthorityRecord,
    EscrowAuthorityState,
    VerifiedEscrowMutation,
} from './escrow-authority.types';
export { verifyNitroAttestationDocument } from './escrow-nitro-attestation.lazy';
export { NitroAttestationError } from './nitro-attestation-error';
export type { NitroAttestationReason } from './nitro-attestation-error';
export type {
    EscrowAttestationPolicy,
    EscrowHoldStatus,
    EscrowPinAttemptContext,
    EscrowRecoveryStart,
} from './types';
export type {
    EscrowEnrollmentOptions,
    EscrowEnrollmentState,
    EscrowBlobStaleReason,
    EscrowPinStatus,
} from './types';
export {
    EscrowPinMismatchError,
    EscrowPinLockedError,
    EscrowPinThrottledError,
    EscrowHoldRestartThrottledError,
    EscrowPinUnavailableError,
    PinSignInStaleError,
} from './types';
export {
    PIN_MIN_LENGTH,
    PIN_MAX_LENGTH,
    ESCROW_PIN_MAX_ATTEMPTS,
    normalizePin,
    validatePin,
    generatePinSalt,
    derivePinProof,
    constantTimeEqualHex,
} from './escrow-pin';

export {
    createPasskeyCredential,
    deriveKeyFromPasskey,
    encryptShareWithPasskey,
    decryptShareWithPasskey,
    isWebAuthnSupported,
    isPRFSupported,
} from './passkey';

export type { PasskeyCredential, PasskeyEncryptedShare } from './passkey';

export {
    shareToRecoveryPhrase,
    recoveryPhraseToShare,
    generateRecoveryPhrase,
    validateRecoveryPhrase,
    countWords,
    buildRecoveryPhraseChallengeOptions,
} from './recovery-phrase';

export type { RecoveryPhraseData } from './recovery-phrase';

export {
    splitAndVerify,
    atomicShareUpdate,
    verifyStoredShares,
    atomicRecovery,
    ShareVerificationError,
    AtomicUpdateError,
    ShareWriteRejectedError,
} from './atomic-operations';

export type {
    AtomicSplitResult,
    AtomicUpdateOptions,
    StorageOperations,
} from './atomic-operations';

export {
    createSSSStrategy,
    DuplicateShareCoordinateError,
    IdentityRecoverySessionConsumedError,
    EscrowRequestError,
} from './sss-strategy';

export type {
    EscrowPinAutoClearedEvent,
    SSSStorageFunctions,
    SSSStrategyConfig,
} from './sss-strategy';

export {
    QR_LOGIN_V2_VERSION,
    QR_LOGIN_V2_ALGORITHM,
    isXWingEncryptedSharePayload,
    verifyQrXWingPublicKeyCommitment,
    generateEphemeralKeypair,
    encryptShareForTransfer,
    decryptShareFromTransfer,
} from './qr-crypto';

export type {
    GenerateEphemeralKeypairOptions,
    EphemeralKeypair,
    LegacyEncryptedSharePayload,
    XWingEncryptedSharePayload,
    EncryptedSharePayload,
    EncryptShareOptions,
} from './qr-crypto';

export {
    createQrLoginSession,
    pollQrLoginSession,
    pollUntilApproved,
    getQrLoginSessionInfo,
    approveQrLoginSession,
    notifyDevicesForQrSession,
} from './qr-login';

export type {
    QrLoginSession,
    QrLoginSessionInfo,
    QrLoginClientConfig,
    QrPayload,
    PollResult,
    NotifyDevicesResult,
} from './qr-login';

// Provider-agnostic interfaces are re-exported from @learncard/types.
// Import from '@learncard/types' or 'learn-card-base' for generic types.
// Import from this package for SSS-specific types.

export { AuthSessionError } from './types';

export type {
    SSSKeyManagerConfig,
    SSSKeyDerivationProvider,
    KeyDerivationProvider,
    KeyDerivationStrategy,
    SSSKeyDerivationStrategy,
    ServerKeyStatus,
    AuthProvider,
    AuthUser,
    AuthProviderType,
    DidAuthVpSigner,
    ContactMethod,
    ContactMethodType,
    RecoveryMethod,
    RecoveryMethodType,
    RecoveryMethodInfo,
    RecoveryInput,
    RecoveryResult,
    RevokeOtherDevicesResult,
    RecoverySetupInput,
    RecoverySetupResult,
    RecoveryConfirmationInput,
    PasskeyRecoveryMethod,
    BackupFileRecoveryMethod,
    RecoveryPhraseRecoveryMethod,
    SecurityLevel,
    BackupFile,
    EncryptedShare,
    ServerEncryptedShare,
    UserKeyRecord,
    AuthProviderMapping,
} from './types';
