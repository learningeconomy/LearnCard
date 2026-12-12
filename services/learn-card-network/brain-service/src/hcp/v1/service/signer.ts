/**
 * ES384 signing for the HCP OAuth AS (LC-2464).
 *
 * One seam, two implementations:
 *  - `createKmsSigner`: production. An AWS KMS asymmetric key (ECC_NIST_P384, SIGN_VERIFY)
 *    signs every JWT; the private key never leaves KMS. The JWKS is built from the key's
 *    public half (GetPublicKey) and the `kid` is its RFC 7638 thumbprint. The configured
 *    alias is resolved to a key ARN and Sign uses that ARN, so a repointed alias cannot
 *    sign under a stale `kid`. A new alias target is published first and signs only after
 *    every JWKS responder can serve it; retired keys stay published for a bounded window.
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
    /**
     * Longest token lifetime the signer's rotation bounds cover (KMS); Infinity for a
     * local key, which never rotates. An issuer must not mint longer-lived tokens.
     */
    readonly maxTokenLifetimeSeconds: number;
    /** Compact ES384 JWS over `payload`, header `{alg: 'ES384', typ, kid}`. */
    signJwt(payload: Record<string, unknown>, typ: string): Promise<string>;
    /**
     * Public keys a verifier needs (RFC 7517 §5): the signing key first, then an incoming
     * key that is not signing yet, then any key retired inside its window. `refresh` asks
     * a KMS signer to re-resolve its alias now (rate-limited); a local signer ignores it.
     */
    jwks(options?: { refresh?: boolean }): Promise<HcpJwks>;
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
        maxTokenLifetimeSeconds: Number.POSITIVE_INFINITY,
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
    /** Clock in ms; tests inject one. */
    now?: () => number;
    /**
     * Longest lifetime of any token this signer will sign, in seconds. The signing window
     * and retired-key retention derive from it; use hcpMaxTokenLifetimeSeconds().
     */
    maxTokenLifetimeSeconds: number;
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
    KeyId?: string;
    PublicKey?: Uint8Array;
    KeySpec?: string;
    KeyUsage?: string;
    SigningAlgorithms?: string[];
};

/** A KMS key the alias resolved to: the key ARN Sign must use, and its public JWK. */
type ResolvedKmsKey = { keyArn: string; jwk: JWK & { kid: string } };

/** A key plus the last lookup that returned it as the alias target. */
type SeenKmsKey = { key: ResolvedKmsKey; lastSeenAt: number };

/**
 * What one instance knows about the alias. `current` signs. `next` is the key the alias
 * now points at: published in the JWKS but not signing until every responder publishes it
 * and old cached JWKS responses expire. `retired` keys stay published until `retireAt`.
 */
type KmsKeyRing = {
    current: SeenKmsKey;
    next: (SeenKmsKey & { advertisedAt: number }) | null;
    retired: { key: ResolvedKmsKey; retireAt: number }[];
};

/** `Cache-Control: max-age` on the JWKS route (oauth/app.ts). */
export const JWKS_CACHE_MAX_AGE_SECONDS = 300;

/** How often a warm instance re-resolves the alias (GetPublicKey). */
export const KMS_KEY_REFRESH_INTERVAL_MS = 5 * 60_000;
/** Floor between refreshes forced by an unknown `kid`, so junk tokens cannot spam KMS. */
export const KMS_KEY_FORCED_REFRESH_MIN_MS = 30_000;
/** Retry delay after a failed lookup; forced lookups wait it out too. */
export const KMS_KEY_RETRY_MS = 30_000;
/**
 * How long a `next` key is published before this instance signs with it. Every instance
 * that answers a JWKS request has looked up the alias within one refresh interval, so by
 * then every responder publishes the key; a JWKS response cached before that expires one
 * max-age later. So no verifier sees a new `kid` it cannot resolve.
 */
export const KMS_NEXT_KEY_SWITCH_DELAY_MS =
    KMS_KEY_REFRESH_INTERVAL_MS + JWKS_CACHE_MAX_AGE_SECONDS * 1000;

/**
 * The signing window W for a token lifetime T: refresh interval + switch delay + T.
 *  - Signing: a key signs only tokens that expire within W of the last lookup that
 *    returned it as the alias target.
 *  - Retention: a key an instance stops using stays published for W.
 * Safe: the alias left key K after every instance's last sighting of K, and any instance
 * retires K only after that, so it keeps K published past every token signed with it.
 * Live: an active instance looks up every refresh interval and signs the old key for at
 * most one switch delay after the move, so W leaves room for a full-lifetime token; a
 * failing instance can sign for refresh interval + switch delay after its last lookup.
 */
export const kmsSigningWindowMs = (maxTokenLifetimeSeconds: number): number =>
    KMS_KEY_REFRESH_INTERVAL_MS + KMS_NEXT_KEY_SWITCH_DELAY_MS + maxTokenLifetimeSeconds * 1000;

export const createKmsSigner = (options: KmsSignerOptions): HcpTokenSigner => {
    const now = options.now ?? (() => Date.now());
    const lifetimeMs = options.maxTokenLifetimeSeconds * 1000;
    const windowMs = kmsSigningWindowMs(options.maxTokenLifetimeSeconds);
    let ring: KmsKeyRing | null = null;
    /** Last successful lookup: schedules the next one. */
    let lastSuccessAt = 0;
    /** No lookup of any kind before this (set after a failure). */
    let retryAt = 0;
    /** Last lookup forced by an unknown kid: rate-limits those alone. */
    let lastForcedAt = Number.NEGATIVE_INFINITY;
    let inFlight: Promise<void> | null = null;

    const fetchKey = async (): Promise<ResolvedKmsKey> => {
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
        if (!output.KeyId) throw new Error('KMS returned no key ARN');
        const jwk = await publicJwk(
            createPublicKey({ key: Buffer.from(output.PublicKey), format: 'der', type: 'spki' })
        );
        return { keyArn: output.KeyId, jwk };
    };

    const refresh = () =>
        (inFlight ??= (async () => {
            try {
                const key = await fetchKey();
                const at = now();
                ring = observe(ring, key, at);
                lastSuccessAt = at;
                retryAt = 0;
            } catch (error) {
                // No key yet: the caller fails and the next call retries. A warm instance
                // keeps its keys (signJwt bounds them) and retries on its own timer.
                retryAt = now() + KMS_KEY_RETRY_MS;
                if (!ring) throw error;
                console.error('hcp-oauth kms key refresh', error);
            }
        })().finally(() => {
            inFlight = null;
        }));

    const retire = (key: ResolvedKmsKey, at: number) => ({ key, retireAt: at + windowMs });
    /** Can `seen` sign a token that expires at `expMs`? */
    const canSign = (seen: SeenKmsKey, expMs: number) => expMs <= seen.lastSeenAt + windowMs;

    /** Fold one lookup into the ring. A first lookup (cold start) signs at once. */
    const observe = (prev: KmsKeyRing | null, key: ResolvedKmsKey, at: number): KmsKeyRing => {
        if (!prev) return { current: { key, lastSeenAt: at }, next: null, retired: [] };
        const kid = key.jwk.kid;
        // A `next` the alias left again may already sign on a peer: keep it published.
        const dropped =
            prev.next && prev.next.key.jwk.kid !== kid ? [retire(prev.next.key, at)] : [];
        const retired = [...dropped, ...prev.retired.filter(entry => entry.key.jwk.kid !== kid)];
        if (kid === prev.current.key.jwk.kid)
            return { current: { key, lastSeenAt: at }, next: null, retired };
        if (prev.next?.key.jwk.kid === kid)
            return { ...prev, next: { ...prev.next, lastSeenAt: at }, retired };
        return { current: prev.current, next: { key, lastSeenAt: at, advertisedAt: at }, retired };
    };

    /**
     * Promote `next` after its switch delay, or at once when `current` can no longer sign
     * a full-lifetime token (an instance that idled through the move), and drop retired
     * keys past `retireAt`.
     */
    const advance = (prev: KmsKeyRing, at: number): KmsKeyRing => {
        const promote =
            prev.next &&
            (at >= prev.next.advertisedAt + KMS_NEXT_KEY_SWITCH_DELAY_MS ||
                !canSign(prev.current, at + lifetimeMs));
        const state: KmsKeyRing = promote
            ? {
                  current: { key: prev.next!.key, lastSeenAt: prev.next!.lastSeenAt },
                  next: null,
                  retired: [retire(prev.current.key, at), ...prev.retired],
              }
            : prev;
        return { ...state, retired: state.retired.filter(entry => at <= entry.retireAt) };
    };

    const resolved = async (force = false): Promise<KmsKeyRing> => {
        const at = now();
        if (!ring) await refresh();
        else if (at < retryAt) {
            // Backing off after a failure: no scheduled or forced lookup.
        } else if (force && at - lastForcedAt >= KMS_KEY_FORCED_REFRESH_MIN_MS) {
            lastForcedAt = at;
            await refresh();
        } else if (at - lastSuccessAt >= KMS_KEY_REFRESH_INTERVAL_MS) await refresh();
        ring = advance(ring!, now());
        return ring;
    };

    return {
        kind: 'kms',
        maxTokenLifetimeSeconds: options.maxTokenLifetimeSeconds,
        async signJwt(payload, typ) {
            // kid, public key and Sign KeyId all come from this one snapshot.
            const { current } = await resolved();
            const expMs = typeof payload.exp === 'number' ? payload.exp * 1000 : now() + lifetimeMs;
            if (expMs > now() + lifetimeMs)
                throw new Error(
                    'HCP OAuth: token lifetime exceeds the signer maxTokenLifetimeSeconds'
                );
            // Peers may drop this key one window after the alias last pointed at it here.
            if (!canSign(current, expMs))
                throw new Error(
                    'HCP OAuth KMS key lookup is stale; refusing to sign until GetPublicKey succeeds'
                );
            const key = current.key;
            return compactJws(key.jwk.kid, typ, payload, async input => {
                const output = (await options.client.send(
                    new options.commands.SignCommand({
                        KeyId: key.keyArn,
                        Message: createHash(HCP_DIGEST).update(input).digest(),
                        MessageType: 'DIGEST',
                        SigningAlgorithm: HCP_KMS_SIGNING_ALGORITHM,
                    })
                )) as { Signature?: Uint8Array };
                if (!output.Signature) throw new Error('KMS returned no signature');
                return derToJoseSignature(output.Signature);
            });
        },
        async jwks(jwksOptions) {
            const { current, next, retired } = await resolved(jwksOptions?.refresh);
            return {
                keys: [
                    current.key.jwk,
                    ...(next ? [next.key.jwk] : []),
                    ...retired.map(entry => entry.key.jwk),
                ],
            };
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
    const verify = async (jwks: HcpJwks) =>
        (await jwtVerify(token, createLocalJWKSet(jwks), { ...options, algorithms: [HCP_JWS_ALG] }))
            .payload;
    try {
        return await verify(await signer.jwks());
    } catch (error) {
        // A peer may already sign with a key this instance has not resolved yet. Match the
        // code, not the class: dev servers can load jose's browser build.
        if ((error as { code?: string } | null)?.code !== 'ERR_JWKS_NO_MATCHING_KEY') throw error;
        return verify(await signer.jwks({ refresh: true }));
    }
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
