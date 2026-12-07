/**
 * Refresh tokens for the HCP OAuth AS (LC-2464).
 *
 * Opaque (`hcp_rt_` + 32 random bytes); only the SHA-256 is stored (HcpV1RefreshToken).
 * Issued only to clients whose grant_types include `refresh_token`. Every use rotates
 * (OAuth 2.1 §4.3.1). Limits:
 *  - temporary grant: the family ends at the grant's expiry, never later (HCP Draft 3
 *    §6.1.4, §13.4);
 *  - persistent ("ongoing") grant: 14 days idle, 90 days absolute;
 *  - always: the live grant is re-read on every refresh (§13.6, §6.2.2).
 *
 * Reuse: concurrent refresh of one token is normal (TS SDK, Claude Code, Cursor). The
 * immediately previous token presented again within REFRESH_GRACE_SECONDS of its
 * rotation, by the same client for the same resource, gets the same successor pair back.
 * Any other reuse revokes the token family (not the HCP grant) and records an audit event.
 */
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    hkdfSync,
    randomBytes,
    randomUUID,
} from 'node:crypto';

import type { StoredGrant, StoredRefreshToken } from '../v1/store/port';

export const REFRESH_TOKEN_PREFIX = 'hcp_rt_';
export const REFRESH_IDLE_MS = 14 * 24 * 60 * 60 * 1000;
export const REFRESH_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;
export const REFRESH_GRACE_SECONDS = 30;
export { REFRESH_REUSE_EVENT } from '../v1/schemas';

export const newRefreshToken = (): string =>
    `${REFRESH_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

export const hashRefreshToken = (token: string): string =>
    createHash('sha256').update(token, 'utf8').digest('base64url');

const minIso = (a: string, b: string) => (Date.parse(a) <= Date.parse(b) ? a : b);

/**
 * The family's hard end: 90 days for a persistent grant; the grant's own expiry (never
 * later than 90 days) for a temporary one.
 */
export const familyAbsoluteExpiry = (grant: Pick<StoredGrant, 'expiresAt'>, now: Date): string => {
    const cap = new Date(now.getTime() + REFRESH_ABSOLUTE_MS).toISOString();
    return grant.expiresAt ? minIso(grant.expiresAt, cap) : cap;
};

export const idleExpiry = (absoluteExpiresAt: string, now: Date): string =>
    minIso(new Date(now.getTime() + REFRESH_IDLE_MS).toISOString(), absoluteExpiresAt);

export const refreshRecord = (input: {
    token: string;
    familyId?: string;
    grant: Pick<StoredGrant, 'grantId' | 'subjectDid' | 'expiresAt'>;
    clientId: string;
    resource: string;
    scope: string;
    now: Date;
    absoluteExpiresAt?: string;
}): StoredRefreshToken => {
    const absoluteExpiresAt = input.absoluteExpiresAt
        ? input.grant.expiresAt
            ? minIso(input.absoluteExpiresAt, input.grant.expiresAt)
            : input.absoluteExpiresAt
        : familyAbsoluteExpiry(input.grant, input.now);
    return {
        tokenHash: hashRefreshToken(input.token),
        familyId: input.familyId ?? randomUUID(),
        grantId: input.grant.grantId,
        subjectDid: input.grant.subjectDid,
        clientId: input.clientId,
        resource: input.resource,
        scope: input.scope,
        status: 'active',
        issuedAt: input.now.toISOString(),
        idleExpiresAt: idleExpiry(absoluteExpiresAt, input.now),
        absoluteExpiresAt,
        replacedByHash: null,
        revokedReason: null,
    };
};

/** Dead by time: idle limit, absolute limit, or (temporary grant) the grant's expiry. */
export const refreshExpired = (
    record: Pick<StoredRefreshToken, 'idleExpiresAt' | 'absoluteExpiresAt'>,
    grant: Pick<StoredGrant, 'expiresAt'> | null,
    now: Date
): boolean => {
    const t = now.getTime();
    if (Date.parse(record.idleExpiresAt) <= t) return true;
    if (Date.parse(record.absoluteExpiresAt) <= t) return true;
    if (grant?.expiresAt && Date.parse(grant.expiresAt) <= t) return true;
    return false;
};

// ---------------------------------------------------------------------------------------
// Grace window: the successor pair, sealed under a key only the old token's holder has
// ---------------------------------------------------------------------------------------

export const graceKey = (tokenHash: string) => `rt-grace:${tokenHash}`;

const graceCipherKey = (oldToken: string) =>
    Buffer.from(hkdfSync('sha256', oldToken, 'hcp-oauth-refresh-grace', 'aes-256-gcm', 32));

/**
 * The successor response is stored for REFRESH_GRACE_SECONDS, encrypted with a key
 * derived from the *old* refresh token: the KV holds nothing usable without it.
 */
export const sealGraceResponse = (oldToken: string, response: unknown): string => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', graceCipherKey(oldToken), iv);
    const body = Buffer.concat([cipher.update(JSON.stringify(response), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
};

export const openGraceResponse = <T>(oldToken: string, sealed: string): T | null => {
    try {
        const raw = Buffer.from(sealed, 'base64url');
        const decipher = createDecipheriv(
            'aes-256-gcm',
            graceCipherKey(oldToken),
            raw.subarray(0, 12)
        );
        decipher.setAuthTag(raw.subarray(12, 28));
        const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
        return JSON.parse(plain.toString('utf8')) as T;
    } catch {
        return null;
    }
};
