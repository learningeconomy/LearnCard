import type { VerificationCheck } from '@learncard/types';
import type { ClrJsonObject } from './types';

export type ClrProofState = 'checking' | 'verified' | 'invalid' | 'unavailable' | 'unsigned';
export type ClrLifecycleState = 'unchecked' | 'active' | 'revoked' | 'suspended' | 'unavailable';
export type ClrSubjectBinding = 'matched' | 'mismatch' | 'unknown' | 'not-applicable';

export interface VerificationBudget {
    remaining(): number;
    expired(): boolean;
    cancelled(): boolean;
    cancel(): void;
    whenCancelled(): Promise<never>;
}

/** Async display evidence only: the canonical credential and its claims remain untouched. */
export interface ClrCredentialVerification {
    occurrencePath: string;
    issuerDid?: string;
    issuerName?: string;
    issuerImage?: string;
    verificationMethods: string[];
    proof: ClrProofState;
    lifecycle: ClrLifecycleState;
    validity?: 'expired' | 'not-yet-valid';
    /**
     * When a not-yet-valid credential becomes valid (`validFrom`, else `issuanceDate`). A
     * future start date is shown as a neutral note, never as a failure.
     */
    validFrom?: string;
    binding: ClrSubjectBinding;
    checks: string[];
    warnings: string[];
    errors: string[];
    status: NonNullable<VerificationCheck['status']>;
    /** Descendant evidence never substitutes for this credential's own signature. */
    descendants: ClrCredentialVerification[];
}

export type ClrCertificationAuthenticity =
    'trusted' | 'unlisted' | 'missing-id' | 'mismatched-id' | 'unavailable';

export interface ClrVerificationSnapshot {
    outer: ClrCredentialVerification;
    /** SDK verdict for a certified envelope, never attributed to the CLR publisher. */
    certification?: 'checking' | 'verified' | 'failed' | 'unavailable';
    /** Boost association and issuer trust, checked separately after the envelope verifies. */
    certificationAuthenticity?: ClrCertificationAuthenticity;
    /** Keys are the normalizer's unique canonical IDs, never raw credential IDs/aliases. */
    records: Readonly<Record<string, ClrCredentialVerification>>;
    complete: boolean;
}

export type ClrCredentialVerifier = (credential: ClrJsonObject) => Promise<VerificationCheck>;

export interface ClrCertificationCheck {
    credential: ClrJsonObject;
    checkAuthenticity: (credential: ClrJsonObject) => Promise<ClrCertificationAuthenticity>;
}
