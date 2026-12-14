/**
 * The JWS profile every HCP OAuth token uses: ES384, ECDSA on P-384 with SHA-384
 * (RFC 7518 §3.4). Signer, KMS fake and tests read the curve, hash and sizes from here,
 * so a profile change touches this file instead of the signing logic.
 */

export const HCP_JWS_ALG = 'ES384';

/** JWK `crv`; Node's keygen accepts it as a named curve too. */
export const HCP_JWK_CRV = 'P-384';

/** OpenSSL name, what `asymmetricKeyDetails.namedCurve` and `createECDH` use. */
export const HCP_OPENSSL_CURVE = 'secp384r1';

/** Node hash for the signing input. KMS signs this digest as given. */
export const HCP_DIGEST = 'sha384';

/** Bytes in one field element: each JWK coordinate and each half of R||S. */
export const HCP_FIELD_BYTES = 48;

/** Group order n. */
export const HCP_CURVE_ORDER = BigInt(
    '0xffffffffffffffffffffffffffffffffffffffffffffffffc7634d81f4372ddf581a0db248b0a77aecec196accc52973'
);

export const HCP_KMS_KEY_SPEC = 'ECC_NIST_P384';

export const HCP_KMS_SIGNING_ALGORITHM = 'ECDSA_SHA_384';
