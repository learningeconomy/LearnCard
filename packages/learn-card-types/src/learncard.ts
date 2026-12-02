import { z } from 'zod/v4';
import { CredentialSubjectValidator, ProfileValidator } from './vc';
import { CredentialFormatValidator, type CredentialFormat } from './credential-format';

/**
 * Per-entry result for the credentialStatus check.
 *
 * Surfaced from `ssi-ldp::StatusCheckEntry` (see ssi PR
 * `lc-status-array-and-structured-result`) through didkit's
 * `verifyCredential` JSON output. One entry per `credentialStatus`
 * entry on the verified credential — VC 2.0 allows multiple
 * (e.g. one revocation entry + one suspension entry).
 *
 * Combine `statusPurpose` + `isSet` to render structured UI without
 * string-matching the human-readable error in `errors`:
 *
 * - `statusPurpose: "revocation"`, `isSet: true`  → revoked
 * - `statusPurpose: "suspension"`, `isSet: true`  → suspended
 * - `isSet: false`                                → active for that purpose
 */
export const StatusCheckEntryValidator = z.object({
    /**
     * The `credentialStatus.type` as it appeared on the credential.
     * One of `BitstringStatusListEntry`, `StatusList2021Entry`,
     * `RevocationList2020Status`, or any future custom status type.
     */
    entryType: z.string(),
    /**
     * The claimed purpose of the entry. Standard values are
     * `"revocation"` and `"suspension"`; the spec allows arbitrary
     * strings.
     */
    statusPurpose: z.string(),
    /**
     * Whether the bit at the credential's index in the status list
     * bitstring was set.
     */
    isSet: z.boolean(),
    /** URL of the status list credential, when known. */
    statusListCredential: z.string().optional(),
    /** Original (string) index within the status list. */
    statusListIndex: z.string().optional(),
});
export type StatusCheckEntry = z.infer<typeof StatusCheckEntryValidator>;

export const VerificationCheckValidator = z.object({
    /**
     * Checks that completed successfully. This does not imply that warnings can be ignored.
     */
    checks: z.string().array(),
    /**
     * Security-relevant conditions that did not prevent the requested cryptographic checks from
     * completing. In particular, a non-DID issuer warning means the signature is valid but the
     * named URL issuer's authorization of that signing key was not established.
     */
    warnings: z.string().array(),
    /** Verification failures that prevented one or more requested checks from succeeding. */
    errors: z.string().array(),
    /**
     * Per-entry results for the `credentialStatus` check, populated
     * by `@learncard/didkit-plugin` when the verified credential
     * carries one or more `credentialStatus` entries. Empty / absent
     * for credentials without a status entry.
     *
     * Marked `.optional()` because the underlying `ssi-ldp`
     * serializer omits the field when empty (`skip_serializing_if`),
     * so older WASM builds that pre-date the structured-status
     * change still validate against this schema.
     */
    status: StatusCheckEntryValidator.array().optional(),
});
export type VerificationCheck = z.infer<typeof VerificationCheckValidator>;

export const MISSING_BOOST_ID_WARNING =
    'Boost Authenticity could not be verified: Boost ID metadata is missing.';

export const VerificationStatusValidator = z.enum(['Success', 'Failed', 'Error']);
export type VerificationStatus = z.infer<typeof VerificationStatusValidator>;
export const VerificationStatusEnum = VerificationStatusValidator.enum;

export const VerificationItemValidator = z.object({
    check: z.string(),
    status: VerificationStatusValidator,
    message: z.string().optional(),
    details: z.string().optional(),
});
export type VerificationItem = z.infer<typeof VerificationItemValidator>;

export const CredentialInfoValidator = z.object({
    title: z.string().optional(),
    createdAt: z.string().optional(),
    issuer: ProfileValidator.optional(),
    issuee: ProfileValidator.optional(),
    credentialSubject: CredentialSubjectValidator.optional(),
});
export type CredentialInfo = z.infer<typeof CredentialInfoValidator>;

export type CredentialRecord<Metadata extends Record<string, any> = Record<never, never>> = {
    id: string;
    uri: string;
    /**
     * Wire-format discriminator for the credential. Optional — when
     * absent, legacy readers infer it from `vc` shape (see
     * `toStoredCredential` in `@learncard/helpers`). Populated on new
     * writes once the consumer is format-aware.
     *
     * Added in ADR-0001 Phase 1 as additive metadata; existing
     * records without this field continue to work unchanged.
     */
    format?: CredentialFormat;
    /**
     * Optional semantic type hint for fast filtering without parsing
     * the full credential — `vct` for SD-JWT-VC, last-non-VC type for
     * W3C VCs, doctype for mDoc. Added in ADR-0001 Phase 1.
     */
    semanticType?: string;
    /**
     * On-the-wire representation for formats whose `vc` field cannot
     * hold the canonical form (SD-JWT compact, JWT-VC compact, base64
     * mDoc CBOR). Undefined for W3C VCs (`vc` IS the wire form). Added
     * in ADR-0001 Phase 1.
     */
    rawWireForm?: string;
    [key: string]: any;
} & Metadata;

export const CredentialRecordValidator = z
    .object({
        id: z.string(),
        uri: z.string(),
        format: CredentialFormatValidator.optional(),
        semanticType: z.string().optional(),
        rawWireForm: z.string().optional(),
    })
    .catchall(z.any()) satisfies z.ZodType<CredentialRecord>;
