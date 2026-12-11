/**
 * ES384 signing for the HCP OAuth AS (LC-2464).
 *
 * One seam, two implementations:
 *  - `createKmsSigner`: production. An AWS KMS asymmetric key (ECC_NIST_P384, SIGN_VERIFY)
 *    signs every JWT; the private key never leaves KMS. The JWKS is built from the key's
 *    public half (GetPublicKey) and the `kid` is its RFC 7638 thumbprint.
 *  - `createLocalSigner`: local dev and tests only. A P-384 key in this process (a PEM,
 *    a freshly generated key, or one derived from a dev secret). `assertSignerAllowed`
 *    refuses it in production, so a production config can never fall back to it.
 *
 * Both produce the same compact JWS: header `{alg: ES384, typ, kid}`, signature R||S
 * (96 bytes, RFC 7518 §3.4). Verification always goes through the JWKS.
 */
import {
    createECDH,
    createHash,
    createPrivateKey,
    createPublicKey,
    generateKeyPairSync,
    hkdfSync,
    sign as nodeSign,
    type KeyObject,
} from 'node:crypto';
import {
    calculateJwkThumbprint,
    createLocalJWKSet,
    jwtVerify,
    type JWK,
    type JWTPayload,
    type JWTVerifyOptions,
} from 'jose';

import {
    HCP_CURVE_ORDER,
    HCP_DIGEST,
    HCP_FIELD_BYTES,
    HCP_JWK_CRV,
    HCP_JWS_ALG,
    HCP_KMS_KEY_SPEC,
    HCP_KMS_SIGNING_ALGORITHM,
    HCP_OPENSSL_CURVE,
} from './jws-profile';

export type HcpJwks = { keys: JWK[] };

export type HcpTokenSigner = {
    readonly kind: 'kms' | 'local';
    /** Compact ES384 JWS over `payload`, header `{alg: 'ES384', typ, kid}`. */
    signJwt(payload: Record<string, unknown>, typ: string): Promise<string>;
    /** Public keys a verifier needs (RFC 7517 §5). */
    jwks(): Promise<HcpJwks>;
};

const b64url = (value: Uint8Array | string) => Buffer.from(value).toString('base64url');

const publicJwk = async (key: KeyObject): Promise<JWK & { kid: string }> => {
    // Node's JWK export, not jose.exportJWK: `bun --conditions=development` (the MCP
    // dev server and the HCP e2e stack) resolves jose to its browser build, which
    // rejects a Node KeyObject.
    const jwk = key.export({ format: 'jwk' });
    if (jwk.kty !== 'EC' || jwk.crv !== HCP_JWK_CRV || !jwk.x || !jwk.y)
        throw new Error(`HCP OAuth signing key must be ${HCP_JWK_CRV}`);
    const kid = await calculateJwkThumbprint({ kty: 'EC', crv: HCP_JWK_CRV, x: jwk.x, y: jwk.y });
    return { kty: 'EC', crv: HCP_JWK_CRV, x: jwk.x, y: jwk.y, use: 'sig', alg: HCP_JWS_ALG, kid };
};

const compactJws = async (
    kid: string,
    typ: string,
    payload: Record<string, unknown>,
    signRaw: (signingInput: Buffer) => Promise<Uint8Array>
): Promise<string> => {
    const header = b64url(JSON.stringify({ alg: HCP_JWS_ALG, typ, kid }));
    const body = b64url(JSON.stringify(payload));
    const signingInput = Buffer.from(`${header}.${body}`, 'ascii');
    const signature = await signRaw(signingInput);
    if (signature.length !== 2 * HCP_FIELD_BYTES)
        throw new Error(`${HCP_JWS_ALG} signature must be ${2 * HCP_FIELD_BYTES} bytes (R||S)`);
    return `${header}.${body}.${b64url(signature)}`;
};

/**
 * DER `ECDSA-Sig-Value ::= SEQUENCE { r INTEGER, s INTEGER }` (what KMS returns) to the
 * fixed 96-byte R||S JOSE form (RFC 7518 §3.4): each integer loses its DER sign byte and
 * is left-padded to 48 bytes.
 */
export const derToJoseSignature = (der: Uint8Array): Uint8Array => {
    const bytes = Buffer.from(der);
    let offset = 0;
    const fail = () => {
        throw new Error('Malformed DER ECDSA signature');
    };
    if (bytes[offset++] !== 0x30) fail();
    let seqLength = bytes[offset++]!;
    if (seqLength & 0x80) {
        const lengthBytes = seqLength & 0x7f;
        if (lengthBytes !== 1) fail();
        seqLength = bytes[offset++]!;
    }
    if (seqLength !== bytes.length - offset) fail();
    const readInteger = (): Buffer => {
        if (bytes[offset++] !== 0x02) fail();
        const length = bytes[offset++]!;
        if (length === 0 || length > HCP_FIELD_BYTES + 1 || offset + length > bytes.length) fail();
        let value = bytes.subarray(offset, offset + length);
        offset += length;
        while (value.length > HCP_FIELD_BYTES && value[0] === 0) value = value.subarray(1);
        if (value.length > HCP_FIELD_BYTES) fail();
        const padded = Buffer.alloc(HCP_FIELD_BYTES);
        value.copy(padded, HCP_FIELD_BYTES - value.length);
        return padded;
    };
    const r = readInteger();
    const s = readInteger();
    if (offset !== bytes.length) fail();
    return Buffer.concat([r, s]);
};

// ---------------------------------------------------------------------------------------
// Local signer (dev and tests only)
// ---------------------------------------------------------------------------------------

export const createLocalSigner = (privateKey: KeyObject): HcpTokenSigner => {
    if (
        privateKey.type !== 'private' ||
        privateKey.asymmetricKeyDetails?.namedCurve !== HCP_OPENSSL_CURVE
    )
        throw new Error(`Local HCP OAuth signer needs a ${HCP_JWK_CRV} private key`);
    const jwkPromise = publicJwk(createPublicKey(privateKey));
    return {
        kind: 'local',
        async signJwt(payload, typ) {
            const jwk = await jwkPromise;
            return compactJws(jwk.kid, typ, payload, async input =>
                nodeSign(HCP_DIGEST, input, { key: privateKey, dsaEncoding: 'ieee-p1363' })
            );
        },
        async jwks() {
            return { keys: [await jwkPromise] };
        },
    };
};

export const localSignerFromPem = (pem: string): HcpTokenSigner =>
    createLocalSigner(createPrivateKey(pem));

export const generateLocalSigner = (): HcpTokenSigner =>
    createLocalSigner(generateKeyPairSync('ec', { namedCurve: HCP_JWK_CRV }).privateKey);

/**
 * A deterministic P-384 key derived from a dev secret (HKDF-SHA256), so two local
 * processes (brain + MCP dev server) that share HCP_OAUTH_TOKEN_SECRET share a key.
 * Dev and tests only.
 */
export const localSignerFromSecret = (secret: string): HcpTokenSigner => {
    if (!secret) throw new Error('A dev signing secret is required');
    for (let counter = 0; counter < 16; counter += 1) {
        const d = Buffer.from(
            hkdfSync(
                'sha256',
                secret,
                'learncard-hcp-oauth-dev-signing-key',
                `p384-${counter}`,
                HCP_FIELD_BYTES
            )
        );
        const scalar = BigInt(`0x${d.toString('hex')}`);
        if (scalar === 0n || scalar >= HCP_CURVE_ORDER) continue;
        const ecdh = createECDH(HCP_OPENSSL_CURVE);
        ecdh.setPrivateKey(d);
        const point = ecdh.getPublicKey(); // 0x04 || X || Y
        return createLocalSigner(
            createPrivateKey({
                format: 'jwk',
                key: {
                    kty: 'EC',
                    crv: HCP_JWK_CRV,
                    d: d.toString('base64url'),
                    x: point.subarray(1, 1 + HCP_FIELD_BYTES).toString('base64url'),
                    y: point.subarray(1 + HCP_FIELD_BYTES).toString('base64url'),
                },
            })
        );
    }
    throw new Error(`Could not derive a ${HCP_JWK_CRV} key from the dev secret`);
};

// ---------------------------------------------------------------------------------------
// KMS signer (production)
// ---------------------------------------------------------------------------------------

/** The two KMS calls the signer makes; `KMSClient` satisfies it. */
export type KmsSignClient = {
    send(command: unknown): Promise<unknown>;
};

export type KmsSignerOptions = {
    /** Key id, key ARN, alias name (`alias/...`) or alias ARN. */
    keyId: string;
    client: KmsSignClient;
    /** Command classes, injected so this module does not import the AWS SDK eagerly. */
    commands: {
        GetPublicKeyCommand: new (input: { KeyId: string }) => unknown;
        SignCommand: new (input: {
            KeyId: string;
            Message: Uint8Array;
            MessageType: 'DIGEST';
            SigningAlgorithm: typeof HCP_KMS_SIGNING_ALGORITHM;
        }) => unknown;
    };
};

type KmsPublicKeyOutput = {
    PublicKey?: Uint8Array;
    KeySpec?: string;
    KeyUsage?: string;
    SigningAlgorithms?: string[];
};

export const createKmsSigner = (options: KmsSignerOptions): HcpTokenSigner => {
    let keyPromise: Promise<JWK & { kid: string }> | null = null;
    const loadKey = () => {
        keyPromise ??= (async () => {
            const output = (await options.client.send(
                new options.commands.GetPublicKeyCommand({ KeyId: options.keyId })
            )) as KmsPublicKeyOutput;
            if (output.KeySpec !== HCP_KMS_KEY_SPEC)
                throw new Error(`HCP OAuth KMS key must have KeySpec ${HCP_KMS_KEY_SPEC}`);
            if (output.KeyUsage !== 'SIGN_VERIFY')
                throw new Error('HCP OAuth KMS key must have KeyUsage SIGN_VERIFY');
            if (!output.SigningAlgorithms?.includes(HCP_KMS_SIGNING_ALGORITHM))
                throw new Error(`HCP OAuth KMS key must support ${HCP_KMS_SIGNING_ALGORITHM}`);
            if (!output.PublicKey) throw new Error('KMS returned no public key');
            return publicJwk(
                createPublicKey({
                    key: Buffer.from(output.PublicKey),
                    format: 'der',
                    type: 'spki',
                })
            );
        })().catch(error => {
            keyPromise = null; // retry on the next call
            throw error;
        });
        return keyPromise;
    };

    return {
        kind: 'kms',
        async signJwt(payload, typ) {
            const jwk = await loadKey();
            return compactJws(jwk.kid, typ, payload, async input => {
                const output = (await options.client.send(
                    new options.commands.SignCommand({
                        KeyId: options.keyId,
                        Message: createHash(HCP_DIGEST).update(input).digest(),
                        MessageType: 'DIGEST',
                        SigningAlgorithm: HCP_KMS_SIGNING_ALGORITHM,
                    })
                )) as { Signature?: Uint8Array };
                if (!output.Signature) throw new Error('KMS returned no signature');
                return derToJoseSignature(output.Signature);
            });
        },
        async jwks() {
            return { keys: [await loadKey()] };
        },
    };
};

// ---------------------------------------------------------------------------------------
// Verification and policy
// ---------------------------------------------------------------------------------------

/** Verify an ES384 JWT against the signer's JWKS (never the private key). */
export const verifyWithSigner = async (
    signer: HcpTokenSigner,
    token: string,
    options: Omit<JWTVerifyOptions, 'algorithms'>
): Promise<JWTPayload> => {
    const keySet = createLocalJWKSet(await signer.jwks());
    const { payload } = await jwtVerify(token, keySet, { ...options, algorithms: [HCP_JWS_ALG] });
    return payload;
};

/**
 * Production must sign with KMS. A local key in production is a misconfiguration, not a
 * fallback: fail closed.
 */
export const assertSignerAllowed = (
    signer: HcpTokenSigner,
    context: { nodeEnv?: string; productionTenants: boolean }
): void => {
    if (signer.kind === 'kms') return;
    if (context.nodeEnv === 'production')
        throw new Error(
            'HCP OAuth: a local signing key is not allowed when NODE_ENV is production'
        );
    if (context.productionTenants)
        throw new Error(
            'HCP OAuth: HCP_OAUTH_TENANTS names a public https tenant, which requires HCP_OAUTH_KMS_KEY_ID (KMS signing)'
        );
};
