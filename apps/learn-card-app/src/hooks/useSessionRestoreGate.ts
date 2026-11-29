import { useEffect, useState } from 'react';
import { isRestoringProfile, type AuthGateState } from 'learn-card-base/auth-status/authStatus';

/** Longest the start-up loader waits for the profile; after this the app renders with what it has. */
export const SESSION_RESTORE_TIMEOUT_MS = 8000;

/**
 * Whether a returning user's session is still coming back: the wallet is up but the profile isn't
 * loaded, so signed-in UI would render with an empty name and avatar. AppRouter keeps its start-up
 * loader up while this is true.
 *
 * The loader never traps anyone: it is skipped offline (the profile can't load), gives up after
 * SESSION_RESTORE_TIMEOUT_MS, and runs once per session. Later `loading` states, such as switching
 * accounts, keep the app on screen. Signing out starts a new session.
 */
export const useSessionRestoreGate = (status: AuthGateState, isOffline: boolean): boolean => {
    const [restored, setRestored] = useState(false);
    const [timedOut, setTimedOut] = useState(false);

    const profileLoading = isRestoringProfile(status);
    const nowRestored =
        status.tag === 'unauthenticated'
            ? false
            : restored || (status.tag === 'ready' && !profileLoading);
    if (nowRestored !== restored) setRestored(nowRestored);

    const holding = profileLoading && !isOffline && !nowRestored;

    useEffect(() => {
        if (!holding) {
            setTimedOut(false);
            return;
        }
        const timer = setTimeout(() => setTimedOut(true), SESSION_RESTORE_TIMEOUT_MS);
        return () => clearTimeout(timer);
    }, [holding]);

    return holding && !timedOut;
};
