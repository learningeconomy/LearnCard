import { z } from 'zod/v4';

/**
 * Private JOSE key-management algorithm identifier for X-Wing + XChaCha20-Poly1305 key wrap.
 * Uses NIST SP 800-56A Concat KDF (SHA-256, 256-bit) over the X-Wing shared secret with
 * AlgorithmID = "LC-XWING-XC20PKW" and empty apu/apv (safe because X-Wing's SHA3-256 combiner
 * already binds ss_M || ss_X || ct_X || pk_X || "\.//^\").
 */
export const XWING_JWE_ALG = 'LC-XWING-XC20PKW' as const;

/** Legacy JOSE key-management algorithm identifier for X25519 ECDH-ES + XChaCha20-Poly1305. */
export const LEGACY_X25519_JWE_ALG = 'ECDH-ES+XC20PKW' as const;

/** Content encryption algorithm identifier (XChaCha20-Poly1305). */
export const JWE_CONTENT_ENC = 'XC20P' as const;

/**
 * Private JWK OKP curve identifier for LearnCard X-Wing keys.
 * Uses a LearnCard-private curve name to avoid colliding with future IETF JOSE AKP/HPKE names.
 */
export const XWING_JWK_CRV = 'LC-X-Wing' as const;

/** Private DID verification-method type for LearnCard X-Wing key-agreement entries. */
export const XWING_VM_TYPE = 'LearnCardXWingKeyAgreementKey2026' as const;

/** HKDF-SHA256 info label for deriving a 32-byte X-Wing seed from a 32-byte Ed25519/wallet seed. */
export const XWING_HKDF_INFO = 'learncard/v1/x-wing' as const;

export const JWKValidator = z.object({
    kty: z.string(),
    crv: z.string(),
    x: z.string(),
    y: z.string().optional(),
    n: z.string().optional(),
    d: z.string().optional(),
});
export type JWK = z.infer<typeof JWKValidator>;

export const JWKWithPrivateKeyValidator = JWKValidator.omit({ d: true }).extend({ d: z.string() });
export type JWKWithPrivateKey = z.infer<typeof JWKWithPrivateKeyValidator>;

export type JweRecipientKey = {
    jwk: JWK;
    kid?: string;
};

export const JWERecipientHeaderValidator = z
    .object({
        alg: z.string(),
        iv: z.string(),
        tag: z.string(),
        epk: JWKValidator.partial().optional(),
        ek: z.string().optional(),
        kid: z.string().optional(),
        apv: z.string().optional(),
        apu: z.string().optional(),
    })
    .passthrough();
export type JWERecipientHeader = z.infer<typeof JWERecipientHeaderValidator>;

export const JWERecipientValidator = z
    .object({
        header: JWERecipientHeaderValidator,
        encrypted_key: z.string(),
    })
    .passthrough();
export type JWERecipient = z.infer<typeof JWERecipientValidator>;

export const JWEValidator = z
    .object({
        protected: z.string(),
        iv: z.string(),
        ciphertext: z.string(),
        tag: z.string(),
        aad: z.string().optional(),
        recipients: JWERecipientValidator.array().optional(),
    })
    .passthrough();
export type JWE = z.infer<typeof JWEValidator>;

export const isXWingJwe = (jwe: JWE): boolean =>
    Boolean(
        jwe.recipients?.length &&
        jwe.recipients.every(recipient => recipient.header.alg === XWING_JWE_ALG)
    );

export const countLegacyX25519Recipients = (jwe: JWE): number =>
    (jwe.recipients ?? []).filter(recipient => recipient.header.alg === LEGACY_X25519_JWE_ALG)
        .length;

export const hasLegacyX25519Recipient = (jwe: JWE): boolean => countLegacyX25519Recipients(jwe) > 0;
