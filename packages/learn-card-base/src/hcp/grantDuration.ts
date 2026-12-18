/**
 * LC-2462: how long a person lets an app use their info, i.e. an HCP grant's duration.
 * Shared by the Consent Flow picker and the app detail page. The brain enforces it: the
 * grant ends at its `expiresAt` and every call after that is refused.
 */
import type { ConsentFlowContractHcp } from '@learncard/types';

export type GrantDuration = ConsentFlowContractHcp['duration'];

/** Shortest first. `ongoing` lasts until the person stops sharing (a persistent grant). */
export const GRANT_DURATIONS = [
    '1h',
    '4h',
    '24h',
    'ongoing',
] as const satisfies readonly GrantDuration[];

const HOUR_MS = 60 * 60 * 1000;

/** Each duration's length; null for ongoing. */
export const GRANT_DURATION_MS: Record<GrantDuration, number | null> = {
    '1h': HOUR_MS,
    '4h': 4 * HOUR_MS,
    '24h': 24 * HOUR_MS,
    ongoing: null,
};

/** The design's default pick. Never ongoing: HCP Draft 3 §6.1.4 makes that its own act. */
export const DEFAULT_GRANT_DURATION: GrantDuration = '1h';

export const isGrantDuration = (value: unknown): value is GrantDuration =>
    GRANT_DURATIONS.some(duration => duration === value);

/** What a person may pick under a contract that offers up to `max`. */
export const grantDurationsUpTo = (max: GrantDuration): GrantDuration[] =>
    GRANT_DURATIONS.slice(0, GRANT_DURATIONS.indexOf(max) + 1);

/**
 * The pick a consent screen starts on, the same the brain uses when none is sent: 1 hour
 * for an OAuth client's sign-in, otherwise the contract's own duration.
 */
export const initialGrantDuration = (
    max: GrantDuration,
    { oauthClient }: { oauthClient: boolean }
): GrantDuration => (oauthClient ? DEFAULT_GRANT_DURATION : max);

/** When a grant picked at `now` for `duration` ends (ISO), or null when it is ongoing. */
export const grantExpiresAt = (duration: GrantDuration, now: Date = new Date()): string | null => {
    const ms = GRANT_DURATION_MS[duration];
    return ms === null ? null : new Date(now.getTime() + ms).toISOString();
};

/**
 * LC-2462 review: when an app's access really ends, the earliest of the ends given (the
 * grant's own, the person's consent, the contract's). null or undefined is no limit, so the
 * result is null only when none of them ends. Mirrors the app detail page's earlierEnd.
 */
export const earliestEnd = (...ends: (string | null | undefined)[]): string | null => {
    let earliest: string | null = null;
    for (const end of ends) {
        if (end && (earliest === null || Date.parse(end) < Date.parse(earliest))) earliest = end;
    }
    return earliest;
};
