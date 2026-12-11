import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
    usePathQuery,
    useToast,
    ToastTypeEnum,
    authUserStore,
    SocialLoginTypes,
    redirectStore,
} from 'learn-card-base';
import {
    useClassLinkExchangeCode,
    useClassLinkExchangeLaunchCode,
} from 'learn-card-base/react-query/mutations/firebase';
import { useFirebase } from '../../hooks/useFirebase';
import { useAuthCoordinator } from '../../providers/AuthCoordinatorProvider';
import {
    consumeClassLinkAttempt,
    CLASSLINK_LAUNCH_PARAM,
    CLASSLINK_START_PATH,
} from '../../auth/classlink/classlinkPkce';
import {
    claimClassLinkCallback,
    getClassLinkCallbackKey,
} from '../../auth/classlink/classlinkCallbackGuard';
import { CLASSLINK_TIMEOUT_ERROR } from '../../auth/classlink/startClassLinkLogin';
import {
    setClassLinkDisplayName,
    clearClassLinkDisplayName,
} from '../../auth/classlink/classlinkDisplayName';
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
    return true;
};

type ClassLinkResponse = { token: string; displayName?: string };

/**
 * Asks the student to confirm the account from a LaunchPad launch code before signing in.
 * Such a code carries no state of ours, so without this a crafted link holding someone
 * else's code could sign the student into the wrong account (login CSRF).
 */
const LaunchConfirm: React.FC<{ name?: string; onAnswer: (ok: boolean) => void }> = ({
    name,
    onAnswer,
}) => (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-white px-6 font-poppins">
        <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="classlink-launch-confirm-title"
            className="flex w-full max-w-sm flex-col items-center gap-4 text-center"
        >
            <h1
                id="classlink-launch-confirm-title"
                className="text-xl font-semibold text-grayscale-900"
            >
                {name
                    ? m['login.classlink.launchConfirm.title']({ name })
                    : m['login.classlink.launchConfirm.titleNoName']()}
            </h1>
            <p className="text-grayscale-700">{m['login.classlink.launchConfirm.body']()}</p>
            <button
                type="button"
                className="w-full rounded-full bg-grayscale-900 py-3 font-semibold text-white"
                onClick={() => onAnswer(true)}
            >
                {m['login.classlink.launchConfirm.continue']()}
            </button>
            <button
                type="button"
                className="w-full rounded-full border border-grayscale-300 py-3 font-semibold text-grayscale-900"
                onClick={() => onAnswer(false)}
            >
                {m['login.classlink.launchConfirm.cancel']()}
            </button>
        </div>
    </div>
);

const ClassLinkSignInCallback: React.FC<{ onSignInComplete?: () => void }> = ({
    onSignInComplete,
}) => {
    const query = usePathQuery();
    const navigate = useNavigate();
    const { logout: coordinatorLogout, state, walletReady } = useAuthCoordinator();
    const { signInWithCustomFirebaseToken } = useFirebase();
    const { mutateAsync: exchangeCode } = useClassLinkExchangeCode();
    const { mutateAsync: exchangeLaunchCode } = useClassLinkExchangeLaunchCode();
    const [launchConfirm, setLaunchConfirm] = useState<{
        name?: string;
        resolve: (ok: boolean) => void;
    } | null>(null);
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
            if (error) {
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

            // Native LaunchPad launch: ClassLinkStart forwarded ClassLink's own code. The
            // auth sheet cannot see the student's ClassLink session, so restarting our own
            // sign-in (as on web) would show ClassLink's login form; redeem the code instead.
            const isLaunch = query.get(CLASSLINK_LAUNCH_PARAM) === '1' && !state && !!code;
            let redirectTo: string | undefined;
            let exchange: () => Promise<ClassLinkResponse>;

            if (isLaunch && code) {
                exchange = () => exchangeLaunchCode({ code });
            } else {
                if (!state && shouldRestartLaunch(code)) {
                    navigate(CLASSLINK_START_PATH, { replace: true });
                    return;
                }

                if (!code || !state) {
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
                    presentToast(m['login.classlink.expired'](), {
                        type: ToastTypeEnum.Error,
                        hasDismissButton: true,
                    });
                    navigate('/login', { replace: true });
                    return;
                }
                redirectTo = attempt.redirectTo;
                exchange = () =>
                    exchangeCode({
                        code,
                        codeVerifier: attempt.codeVerifier,
                        redirectUri: attempt.redirectUri,
                        nonce: attempt.nonce,
                    });
            }

            try {
                const response = await exchange();

                if (response?.token) {
                    if (isLaunch) {
                        const confirmed = await new Promise<boolean>(resolve =>
                            setLaunchConfirm({ name: response.displayName, resolve })
                        );
                        setLaunchConfirm(null);
                        if (!confirmed) {
                            presentToast(m['login.classlink.cancelled'](), {
                                type: ToastTypeEnum.Error,
                                hasDismissButton: true,
                            });
                            navigate('/login', { replace: true });
                            return;
                        }
                    }
                    if (hasPreviousSession) {
                        await coordinatorLogout();
                    }
                    // Throws on failure so the catch below shows the error and returns to
                    // /login, instead of landing on /wallet without a session.
                    setClassLinkDisplayName(response.displayName);
                    await signInWithCustomFirebaseToken(response.token, {
                        loginMethod: SocialLoginTypes.classlink,
                        throwOnError: true,
                    });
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
                    navigate(destination || redirectTo || '/wallet', { replace: true });
                } else {
                    throw new Error('No token returned');
                }
            } catch (e) {
                clearClassLinkDisplayName();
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
        exchangeLaunchCode,
        presentToast,
        hasPreviousSession,
        onSignInComplete,
    ]);

    return launchConfirm ? (
        <LaunchConfirm name={launchConfirm.name} onAnswer={launchConfirm.resolve} />
    ) : null;
};

export default ClassLinkSignInCallback;
