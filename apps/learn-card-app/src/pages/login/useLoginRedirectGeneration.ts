import { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Ownership token for the post-sign-in redirect. Every newer redirect attempt,
 * navigation, auth identity change, loss of redirect eligibility, or real
 * unmount bumps the counter, which invalidates any attempt still awaiting its
 * dashboard prime (#2107 review).
 *
 * The returned object is replaced whenever an outside event (navigation,
 * identity change, or eligibility change) invalidates the current attempt, so
 * an effect that depends on it re-runs and can retry the redirect.
 */
export type LoginRedirectGeneration = {
    /** Start an attempt; invalidates every earlier one. */
    begin: () => number;
    isCurrent: (generation: number) => boolean;
};

export const useLoginRedirectGeneration = (
    /** `useLocation().key`: changes on every navigation, including same-path ones. */
    locationKey: string,
    /** Changes on sign-out or a different signed-in user. */
    authIdentityKey: string,
    /**
     * False while the current auth state must not navigate (resolving,
     * recovering, profile loading). Read at commit time as well, so a prime that
     * settles before effects run still cannot commit.
     */
    authRedirectEligible: boolean = true
): LoginRedirectGeneration => {
    const generationRef = useRef(0);
    const [epoch, setEpoch] = useState(0);

    const eligibleRef = useRef(authRedirectEligible);
    eligibleRef.current = authRedirectEligible;

    // Render-time check: a short ineligible spell (ready -> recovering -> ready)
    // can pass between effect runs, so effects alone would miss it.
    const [seen, setSeen] = useState({ locationKey, authIdentityKey, authRedirectEligible });
    if (
        seen.locationKey !== locationKey ||
        seen.authIdentityKey !== authIdentityKey ||
        seen.authRedirectEligible !== authRedirectEligible
    ) {
        setSeen({ locationKey, authIdentityKey, authRedirectEligible });
        generationRef.current += 1;
        setEpoch(value => value + 1);
    }

    const mountedRef = useRef(false);
    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            // StrictMode remounts effects immediately; only a real removal cancels.
            queueMicrotask(() => {
                if (!mountedRef.current) generationRef.current += 1;
            });
        };
    }, []);

    return useMemo<LoginRedirectGeneration>(
        () => ({
            begin: () => ++generationRef.current,
            isCurrent: value => value === generationRef.current && eligibleRef.current,
        }),
        // A new object per invalidation lets dependent effects retry.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [epoch]
    );
};

/**
 * Await `prime`, then run `commit` only if `generation` still owns the redirect.
 * A cancelled attempt runs nothing and writes no state, so it cannot clobber a
 * newer attempt.
 */
export const commitLoginRedirectIfCurrent = async (
    owner: LoginRedirectGeneration,
    generation: number,
    prime: () => Promise<void>,
    commit: () => void
): Promise<boolean> => {
    await prime();
    if (!owner.isCurrent(generation)) return false;
    commit();
    return true;
};
