/**
 * Refresh token family limits for the HCP OAuth AS (LC-2464), here so a v1 grant change
 * can move a grant's families with it (LC-2462); oauth/refresh.ts re-exports them.
 */
import type { StoredGrant } from '../store/port';

export const REFRESH_IDLE_MS = 14 * 24 * 60 * 60 * 1000;
export const REFRESH_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;

export const minIso = (a: string, b: string) => (Date.parse(a) <= Date.parse(b) ? a : b);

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
