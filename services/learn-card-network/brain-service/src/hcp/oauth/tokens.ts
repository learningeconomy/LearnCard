/**
 * HCP access tokens (LC-2464): ES384 JWTs with `typ: at+jwt` (RFC 9068), signed through
 * the HcpTokenSigner seam (KMS in production) and verified against its JWKS.
 */
import { randomUUID } from 'node:crypto';
import { errors as JoseErrors } from 'jose';

import { verifyWithSigner, type HcpTokenSigner } from './signer';
import type { HcpAccessTokenClaims } from './types';

/** RFC 9068 §2.1: the JOSE `typ` of an OAuth 2.0 JWT access token. */
export const ACCESS_TOKEN_TYP = 'at+jwt';
/**
 * 15 minutes. Short enough that refresh (and its live grant re-read) does real work even
 * on a 1 h grant; HCP Draft 3 §13.4 caps access tokens at 24 h.
 */
export const DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

export type TokenSignerConfig = {
    signer: HcpTokenSigner;
    issuerUrl: string;
    resourceUrl: string;
    /** Access token lifetime in seconds. */
    accessTokenTtlSeconds?: number;
};

export type MintAccessTokenInput = {
    grantId: string;
    clientDid: string;
    oauthClientId: string;
    scope: string;
    now?: Date;
};

const trim = (url: string) => url.replace(/\/$/, '');

export const mintAccessToken = async (
    config: TokenSignerConfig,
    input: MintAccessTokenInput
): Promise<{ accessToken: string; expiresIn: number; claims: HcpAccessTokenClaims }> => {
    const ttl = config.accessTokenTtlSeconds ?? DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
    const now = input.now ?? new Date();
    const iat = Math.floor(now.getTime() / 1000);
    const claims: HcpAccessTokenClaims = {
        iss: trim(config.issuerUrl),
        aud: trim(config.resourceUrl),
        sub: input.clientDid,
        grant_id: input.grantId,
        client_id: input.oauthClientId,
        scope: input.scope,
        iat,
        exp: iat + ttl,
        jti: randomUUID(),
    };
    const accessToken = await config.signer.signJwt(claims, ACCESS_TOKEN_TYP);
    return { accessToken, expiresIn: ttl, claims };
};

export type VerifyAccessTokenResult =
    | { ok: true; claims: HcpAccessTokenClaims }
    | { ok: false; error: 'invalid_token' | 'expired_token' };

/** Signature via JWKS, `typ` at+jwt, `iss`, `aud`, `exp` (RFC 9068 §4). */
export const verifyAccessToken = async (
    config: TokenSignerConfig,
    token: string
): Promise<VerifyAccessTokenResult> => {
    try {
        const payload = await verifyWithSigner(config.signer, token, {
            issuer: trim(config.issuerUrl),
            audience: trim(config.resourceUrl),
            typ: ACCESS_TOKEN_TYP,
            requiredClaims: ['exp', 'iat', 'sub', 'jti'],
        });
        const { grant_id, client_id, scope, sub, jti, iss, aud, iat, exp } = payload;
        if (
            typeof grant_id !== 'string' ||
            typeof client_id !== 'string' ||
            typeof scope !== 'string' ||
            typeof sub !== 'string' ||
            typeof jti !== 'string' ||
            typeof iss !== 'string' ||
            typeof aud !== 'string' ||
            typeof iat !== 'number' ||
            typeof exp !== 'number'
        ) {
            return { ok: false, error: 'invalid_token' };
        }
        return {
            ok: true,
            claims: { iss, aud, sub, grant_id, client_id, scope, iat, exp, jti },
        };
    } catch (error) {
        if (error instanceof JoseErrors.JWTExpired) return { ok: false, error: 'expired_token' };
        return { ok: false, error: 'invalid_token' };
    }
};
