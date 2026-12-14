import { useCallback, useEffect, useState } from 'react';
import type { ClassLinkPage } from '../../auth/classlink/classlinkPkce';

const AUTH_SETTLE_TIMEOUT_MS = 30_000;

/** Carry the ClassLink status across a successful callback's navigation, just for the
 * existing wallet boot gate. Recovery, setup and error screens retain their normal UI. */
export const useClassLinkDestinationProgress = (
    page: ClassLinkPage | null,
    initializing: boolean,
    awaitingAuthSession = false
) => {
    const [signInComplete, setSignInComplete] = useState(false);
    const onSignInComplete = useCallback(() => setSignInComplete(true), []);

    useEffect(() => {
        if (!signInComplete || page) return;
        // A successful Firebase sign-in and the coordinator's session notification
        // are separate events. Bridge the brief idle gap too; if no session ever
        // arrives, return to the existing logged-out UI rather than a stuck loader.
        if (awaitingAuthSession) {
            const timeout = window.setTimeout(
                () => setSignInComplete(false),
                AUTH_SETTLE_TIMEOUT_MS
            );
            return () => window.clearTimeout(timeout);
        }
        if (!initializing) setSignInComplete(false);
    }, [signInComplete, page, initializing, awaitingAuthSession]);

    return {
        onSignInComplete,
        showDestinationProgress: signInComplete && !page && (initializing || awaitingAuthSession),
    };
};
