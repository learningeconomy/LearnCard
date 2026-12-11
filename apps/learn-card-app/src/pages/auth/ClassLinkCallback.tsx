import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import {
    usePathQuery,
    useToast,
    ToastTypeEnum,
    authUserStore,
    SocialLoginTypes,
    redirectStore,
} from 'learn-card-base';
import { useClassLinkExchangeCode } from 'learn-card-base/react-query/mutations/firebase';
import { useFirebase } from '../../hooks/useFirebase';
import { useAuthCoordinator } from '../../providers/AuthCoordinatorProvider';
import { consumeClassLinkAttempt, CLASSLINK_START_PATH } from '../../auth/classlink/classlinkPkce';
import {
    claimClassLinkCallback,
    getClassLinkCallbackKey,
} from '../../auth/classlink/classlinkCallbackGuard';
import { CLASSLINK_TIMEOUT_ERROR } from '../../auth/classlink/startClassLinkLogin';
import {
    setClassLinkDisplayName,
    clearClassLinkDisplayName,
} from '../../auth/classlink/classlinkDisplayName';
import {
    beginClassLinkSignInTiming,
    finishClassLinkSignInTiming,
    markClassLinkCallbackPageLoad,
    markClassLinkSignIn,
} from '../../auth/classlink/classlinkSignInTiming';
import { getLogger } from 'learn-card-base';
import * as m from '../../paraglide/messages.js';

const log = getLogger('classlink');

const RELAUNCH_KEY = 'classlink-relaunch-at';

/** Message for an `error` param on the ClassLink sign-in callback. */
const getClassLinkCallbackErrorMessage = (error: string, fallback: string): string => {
    if (error === 'access_denied') return m['login.classlink.cancelled']();
    if (error === CLASSLINK_TIMEOUT_ERROR) return m['login.classlink.timedOut']();
    return fallback;
};

/**
 * A launch from the ClassLink dashboard arrives with a code we did not request (no stored
 * state/PKCE attempt). Never exchange it; restart our own sign-in once instead. The student
 * already has a ClassLink session, so this completes without another login.
 */
const shouldRestartLaunch = (code: string | null): boolean => {
    if (!code) return false;
    const last = Number(sessionStorage.getItem(RELAUNCH_KEY) ?? 0);
    if (Date.now() - last < 2 * 60 * 1000) return false;
    sessionStorage.setItem(RELAUNCH_KEY, String(Date.now()));
    // Time the restarted sign-in from this page's load, which is the student's tile click.
    beginClassLinkSignInTiming({ fromPageLoad: true });
    markClassLinkSignIn('launchCodeRestarted');
    return true;
};

const ClassLinkSignInCallback: React.FC<{ onSignInComplete?: () => void }> = ({
    onSignInComplete,
}) => {
    const query = usePathQuery();
    const navigate = useNavigate();
    const { logout: coordinatorLogout, state, walletReady } = useAuthCoordinator();
    const { signInWithCustomFirebaseToken } = useFirebase();
    const { mutateAsync: exchangeCode } = useClassLinkExchangeCode();
    const { presentToast } = useToast();
    const hasRun = useRef(false);
    const currentAuthUser = authUserStore.get.currentUser();
    // Seeded/local-key startup can have a ready wallet before the auth-user store is
    // populated. The explicit account switch still needs the normal logout cleanup.
    const hasPreviousSession = Boolean(
        currentAuthUser ||
        walletReady ||
        state.status === 'ready' ||
        ('authUser' in state && state.authUser)
    );

    useEffect(() => {
        if (hasRun.current) return;
        hasRun.current = true;

        const code = query.get('code');
        const state = query.get('state');
        const error = query.get('error');
        // A second instance for the same callback (remount) must not re-consume the
        // single-use attempt or exchange the code twice.
        const release = claimClassLinkCallback(getClassLinkCallbackKey({ code, state, error }));
        if (!release) return;

        const processCallback = async () => {
            clearClassLinkDisplayName();
            markClassLinkCallbackPageLoad();
            markClassLinkSignIn('callbackStarted');
            if (error) {
                finishClassLinkSignInTiming('failed');
                // Clear the abandoned attempt so it cannot be replayed later.
                if (state) await consumeClassLinkAttempt(state);
                presentToast(
                    getClassLinkCallbackErrorMessage(error, m['login.classlink.failed']()),
                    {
                        type: ToastTypeEnum.Error,
                        hasDismissButton: true,
                    }
                );
                navigate('/login', { replace: true });
                return;
            }

            if (!state && shouldRestartLaunch(code)) {
                navigate(CLASSLINK_START_PATH, { replace: true });
                return;
            }

            if (!code || !state) {
                finishClassLinkSignInTiming('failed');
                presentToast(m['login.classlink.expired'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                navigate('/login', { replace: true });
                return;
            }

            const attempt = await consumeClassLinkAttempt(state);
            if (!attempt && shouldRestartLaunch(code)) {
                navigate(CLASSLINK_START_PATH, { replace: true });
                return;
            }
            if (!attempt) {
                finishClassLinkSignInTiming('failed');
                presentToast(m['login.classlink.expired'](), {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                navigate('/login', { replace: true });
                return;
            }

            try {
                const response = await exchangeCode({
                    code,
                    codeVerifier: attempt.codeVerifier,
                    redirectUri: attempt.redirectUri,
                    nonce: attempt.nonce,
                });

                markClassLinkSignIn('codeExchanged');

                if (response?.token) {
                    if (hasPreviousSession) {
                        await coordinatorLogout();
                        markClassLinkSignIn('previousSessionSignedOut');
                    }
                    // Throws on failure so the catch below shows the error and returns to
                    // /login, instead of landing on /wallet without a session.
                    setClassLinkDisplayName(response.displayName);
                    await signInWithCustomFirebaseToken(response.token, {
                        loginMethod: SocialLoginTypes.classlink,
                        throwOnError: true,
                    });
                    markClassLinkSignIn('firebaseSignedIn');
                    // The provider destination belongs to this WebView, not the persisted
                    // PKCE attempt (which may outlive a canceled Android activity).
                    const requestRedirect = redirectStore.get.requestRedirect();
                    const destination =
                        requestRedirect &&
                        redirectStore.get.lcnRedirect() === requestRedirect.destination
                            ? requestRedirect.destination
                            : undefined;
                    if (requestRedirect && destination)
                        redirectStore.set.clearRequestRedirect(requestRedirect.requestId);
                    onSignInComplete?.();
                    navigate(destination || attempt.redirectTo || '/wallet', { replace: true });
                } else {
                    throw new Error('No token returned');
                }
            } catch (e) {
                clearClassLinkDisplayName();
                finishClassLinkSignInTiming('failed');
                log.error('ClassLink exchange failed', e);

                const trpcError = e as { data?: { code?: string }; message?: string };
                const code = trpcError.data?.code;

                let errorMessage: string = m['login.classlink.failed']();
                if (
                    code === 'BAD_REQUEST' ||
                    code === 'CONFLICT' ||
                    code === 'PRECONDITION_FAILED' ||
                    code === 'TOO_MANY_REQUESTS'
                ) {
                    errorMessage = trpcError.message || errorMessage;
                } else if (code === 'SERVICE_UNAVAILABLE') {
                    errorMessage = m['login.classlink.unavailable']();
                }

                presentToast(errorMessage, {
                    type: ToastTypeEnum.Error,
                    hasDismissButton: true,
                });
                navigate('/login', { replace: true });
            }
        };

        void processCallback().finally(release);
    }, [
        query,
        navigate,
        coordinatorLogout,
        signInWithCustomFirebaseToken,
        exchangeCode,
        presentToast,
        hasPreviousSession,
        onSignInComplete,
    ]);

    return null;
};

export default ClassLinkSignInCallback;
