import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsEvents } from '../analytics/events';
import { SOCIAL_LOGIN_LOCK_KEY } from './socialLoginLock';
import { notifyGoogleSignedIn } from './signInInstrumentation';

const mocks = vi.hoisted(() => ({
    appleSignIn: vi.fn(),
    credentialFromResult: vi.fn<() => object | null>(() => ({})),
    confirmPhoneOtp: vi.fn(),
    debugEvent: vi.fn(),
    firebaseAuth: { currentUser: null as null | { getIdToken: () => Promise<string> } },
    setLoginType: vi.fn(),
    flowNumber: 0,
    getCurrentUser: vi.fn(),
    getIdToken: vi.fn(),
    googleSignIn: vi.fn(),
    isNative: true,
    logError: vi.fn(),
    logInfo: vi.fn(),
    logWarn: vi.fn(),
    newModal: vi.fn(),
    presentAlert: vi.fn(),
    presentToast: vi.fn(),
    signInWithCredential: vi.fn(),
    signInWithPopup: vi.fn(),
    track: vi.fn<(event: string, properties: Record<string, unknown>) => Promise<void>>(() =>
        Promise.resolve()
    ),
}));

vi.mock('@capacitor/core', () => ({
    Capacitor: {
        isNativePlatform: () => mocks.isNative,
    },
}));

vi.mock('@analytics', () => ({
    AnalyticsEvents: {
        LOGIN: 'login',
        SOCIAL_LOGIN_CANCELLED: 'social_login_cancelled',
        SOCIAL_LOGIN_FAILED: 'social_login_failed',
        SOCIAL_LOGIN_STARTED: 'social_login_started',
        SOCIAL_LOGIN_SUCCEEDED: 'social_login_succeeded',
    },
    LAST_LOGIN_METHOD_KEY: 'lastLoginMethod',
    createFlowLifecycle: () => {
        const id = `flow-${++mocks.flowNumber}`;
        const startedAt = Date.now();
        let terminated = false;

        return {
            id,
            startedAt,
            durationMs: () => Date.now() - startedAt,
            hasTerminated: () => terminated,
            terminate: () => {
                if (terminated) return false;
                terminated = true;
                return true;
            },
        };
    },
    useAnalytics: () => ({ track: mocks.track }),
}));

vi.mock('../components/debug/authDebugEvents', () => ({
    emitAuthDebugEvent: mocks.debugEvent,
    emitAuthError: vi.fn(),
    emitAuthSuccess: vi.fn(),
}));

vi.mock('learn-card-base/ui/overlays/useAppAlert', () => ({
    useAppAlert: () => [mocks.presentAlert],
}));

vi.mock('learn-card-base', () => ({
    authStore: { set: { typeOfLogin: mocks.setLoginType } },
    useSignInAdapter: () => ({
        signInWithGoogle: mocks.googleSignIn,
        signInWithApple: mocks.appleSignIn,
        confirmPhoneOtp: mocks.confirmPhoneOtp,
    }),
    destroyRecaptcha: vi.fn(),
    ensureRecaptcha: vi.fn(),
    getLogger: () => ({
        error: mocks.logError,
        info: mocks.logInfo,
        warn: mocks.logWarn,
    }),
    LOGIN_REDIRECTS: {},
    ModalTypes: { Cancel: 'cancel' },
    SocialLoginTypes: {
        apple: 'apple',
        google: 'google',
        passwordless: 'passwordless',
        sms: 'sms',
    },
    ToastTypeEnum: { Error: 'error', Success: 'success' },
    useModal: () => ({ closeModal: vi.fn(), newModal: mocks.newModal }),
    useToast: () => ({ presentToast: mocks.presentToast }),
}));

vi.mock('../firebase/firebase', () => ({
    auth: () => mocks.firebaseAuth,
}));

vi.mock('../components/auth/GoogleLoginHelpModal', () => ({
    default: () => null,
}));

vi.mock('../paraglide/messages.js', () => ({
    'login.social.genericError': () => 'Something went wrong. Please try again.',
    'login.social.googleStartFailed': () => 'Google sign-in failed to start.',
    'login.social.inProgress': () =>
        'A sign-in is already in progress. Finish it before trying again.',
    'login.social.popupBlocked': () =>
        'Popups are blocked in your browser. Please enable popups and try again.',
}));

vi.mock('../config/bootstrapTenantConfig', () => ({
    getAppBaseUrl: () => 'https://learncard.app',
    getFirebaseDynamicLinkDomain: () => 'learncard.page.link',
    getFirebaseRedirectDomain: () => 'learncard.app',
    getNativeBundleId: () => 'com.learncard.app',
}));

import useFirebase from './useFirebase';

const getTrackedEvents = (event: string) =>
    mocks.track.mock.calls.filter(([trackedEvent]) => trackedEvent === event);

describe('useFirebase social login hardening', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.firebaseAuth.currentUser = null;
        mocks.flowNumber = 0;
        mocks.isNative = true;
        mocks.credentialFromResult.mockReturnValue({});
        mocks.signInWithCredential.mockResolvedValue({});
        localStorage.clear();
    });

    it('keeps an invalid SMS code in the retry flow without reporting the provider payload', async () => {
        const failure = Object.assign(new Error('Provider response contained private data'), {
            code: 'auth/invalid-verification-code',
        });
        mocks.confirmPhoneOtp.mockRejectedValueOnce(failure);
        const { result } = renderHook(() => useFirebase());
        const onSuccess = vi.fn();
        const onError = vi.fn();

        await result.current.verifySmsAuthCode('123456', onSuccess, onError);

        expect(onSuccess).not.toHaveBeenCalled();
        expect(onError).toHaveBeenCalledWith(expect.stringContaining(failure.code));
        expect(mocks.logWarn).toHaveBeenCalledExactlyOnceWith('SMS code confirmation failed', {
            code: failure.code,
        });
        expect(mocks.logError).not.toHaveBeenCalled();
    });

    it('allows only one provider attempt while a social login is pending', async () => {
        let resolveGoogleSignIn:
            ((value: { user: object; credential: object }) => void) | undefined;
        const googleUser = { uid: 'google-user' };

        mocks.googleSignIn.mockReturnValue(
            new Promise(resolve => {
                resolveGoogleSignIn = resolve;
            })
        );
        mocks.getCurrentUser.mockResolvedValue({ user: googleUser });
        mocks.getIdToken.mockResolvedValue({ token: 'not-recorded' });

        const { result } = renderHook(() => useFirebase());

        let googleAttempt: Promise<boolean> | undefined;
        await act(async () => {
            googleAttempt = result.current.googleLogin();
            await result.current.appleLogin();
        });

        expect(mocks.googleSignIn).toHaveBeenCalledOnce();
        expect(mocks.appleSignIn).not.toHaveBeenCalled();
        expect(localStorage.getItem(SOCIAL_LOGIN_LOCK_KEY)).toBeNull();
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_STARTED)).toHaveLength(1);

        await act(async () => {
            resolveGoogleSignIn?.({ user: googleUser, credential: {} });
            await googleAttempt;
        });

        const started = getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_STARTED)[0]![1];
        const succeeded = getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_SUCCEEDED)[0]![1];

        expect(succeeded.flow_id).toBe(started.flow_id);
        expect(succeeded).toMatchObject({ provider: 'google', auth_surface: 'native_sdk' });
        expect(JSON.stringify(mocks.track.mock.calls)).not.toContain('not-recorded');
    });

    it('shares the social-login lease across hook instances', async () => {
        mocks.isNative = false;

        let resolveGoogleSignIn:
            ((value: { user: object; credential: object }) => void) | undefined;
        const googleUser = { uid: 'google-user' };

        mocks.googleSignIn.mockReturnValue(
            new Promise(resolve => {
                resolveGoogleSignIn = resolve;
            })
        );
        mocks.getCurrentUser.mockResolvedValue({ user: googleUser });
        mocks.getIdToken.mockResolvedValue({ token: 'not-recorded' });

        const firstTab = renderHook(() => useFirebase());
        const secondTab = renderHook(() => useFirebase());

        let googleAttempt: Promise<boolean> | undefined;
        await act(async () => {
            googleAttempt = firstTab.result.current.googleLogin();
            await secondTab.result.current.appleLogin();
        });

        expect(mocks.googleSignIn).toHaveBeenCalledOnce();
        expect(mocks.signInWithPopup).not.toHaveBeenCalled();
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_STARTED)).toHaveLength(1);
        expect(mocks.presentToast).toHaveBeenCalledWith(
            'A sign-in is already in progress. Finish it before trying again.',
            expect.objectContaining({ hasDismissButton: true })
        );

        await act(async () => {
            resolveGoogleSignIn?.({ user: googleUser, credential: {} });
            await googleAttempt;
        });

        mocks.appleSignIn.mockResolvedValue({ id: 'apple-user', providerType: 'firebase' });

        await act(async () => {
            await secondTab.result.current.appleLogin();
        });

        expect(mocks.appleSignIn).toHaveBeenCalledOnce();
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_STARTED)).toHaveLength(2);
    });

    it('invokes the adapter synchronously after acquiring the web lease', async () => {
        mocks.isNative = false;

        let resolveAppleSignIn:
            ((value: { user: { getIdToken: () => Promise<string> } }) => void) | undefined;
        mocks.appleSignIn.mockReturnValue(
            new Promise(resolve => {
                resolveAppleSignIn = resolve;
            })
        );

        const { result } = renderHook(() => useFirebase());
        let appleAttempt: Promise<boolean> | undefined;

        act(() => {
            appleAttempt = result.current.appleLogin();
            expect(mocks.appleSignIn).toHaveBeenCalledOnce();
        });

        await act(async () => {
            resolveAppleSignIn?.({
                user: { getIdToken: () => Promise.resolve('not-recorded') },
            });
            await appleAttempt;
        });
    });

    it('releases the web lease when the page is abandoned', async () => {
        mocks.isNative = false;

        let resolveGoogleSignIn:
            ((value: { user: object; credential: object }) => void) | undefined;
        const googleUser = { uid: 'google-user' };

        mocks.googleSignIn.mockReturnValue(
            new Promise(resolve => {
                resolveGoogleSignIn = resolve;
            })
        );
        mocks.getCurrentUser.mockResolvedValue({ user: googleUser });
        mocks.getIdToken.mockResolvedValue({ token: 'not-recorded' });

        const { result } = renderHook(() => useFirebase());
        let googleAttempt: Promise<boolean> | undefined;

        act(() => {
            googleAttempt = result.current.googleLogin();
        });

        expect(localStorage.getItem(SOCIAL_LOGIN_LOCK_KEY)).not.toBeNull();

        act(() => {
            window.dispatchEvent(new Event('pagehide'));
        });

        expect(localStorage.getItem(SOCIAL_LOGIN_LOCK_KEY)).toBeNull();

        await act(async () => {
            resolveGoogleSignIn?.({ user: googleUser, credential: {} });
            await googleAttempt;
        });

        localStorage.setItem(SOCIAL_LOGIN_LOCK_KEY, 'sentinel');
        window.dispatchEvent(new Event('pagehide'));
        expect(localStorage.getItem(SOCIAL_LOGIN_LOCK_KEY)).toBe('sentinel');
    });

    it('releases the web lease when the popup is closed', async () => {
        mocks.isNative = false;
        mocks.googleSignIn.mockRejectedValue({ code: 'auth/popup-closed-by-user' });

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.googleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_CANCELLED)).toHaveLength(1);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)).toHaveLength(0);

        const appleUser = { getIdToken: vi.fn(() => Promise.resolve('not-recorded')) };
        mocks.signInWithPopup.mockResolvedValue({ user: appleUser });

        await act(async () => {
            await result.current.appleLogin();
        });

        expect(mocks.appleSignIn).toHaveBeenCalledOnce();
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_STARTED)).toHaveLength(2);
    });

    it('records native Google cancellation without recording the provider message', async () => {
        mocks.googleSignIn.mockRejectedValue({
            code: null,
            message:
                'Authorization canceled. https://learncard.app/__/auth/handler?code=oauth-secret&state=state-secret',
        });

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.googleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_CANCELLED)).toHaveLength(1);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)).toHaveLength(0);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_SUCCEEDED)).toHaveLength(0);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_CANCELLED)[0]![1]).toMatchObject({
            provider: 'google',
            auth_surface: 'native_sdk',
            reason: 'native_cancelled',
        });

        const recordedData = JSON.stringify({
            analytics: mocks.track.mock.calls,
            debug: mocks.debugEvent.mock.calls,
            errors: mocks.logError.mock.calls,
            info: mocks.logInfo.mock.calls,
            warnings: mocks.logWarn.mock.calls,
        });

        expect(recordedData).not.toContain('oauth-secret');
        expect(recordedData).not.toContain('state-secret');
        expect(recordedData).not.toContain('/__/auth/handler');
    });

    it('does not treat an unrelated Apple message containing 1001 as cancellation', async () => {
        mocks.appleSignIn.mockRejectedValue({
            message: 'Request 1001 failed unexpectedly',
        });

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.appleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_CANCELLED)).toHaveLength(0);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)).toHaveLength(1);
        expect(mocks.presentAlert).toHaveBeenCalledWith('Something went wrong. Please try again.');
    });

    it('shows feedback and classifies a missing Apple popup result', async () => {
        mocks.isNative = false;
        mocks.appleSignIn.mockRejectedValue(new Error('Missing popup result'));

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.appleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)[0]![1]).toMatchObject({
            failure_reason: 'missing_popup_result',
        });
        expect(mocks.presentAlert).toHaveBeenCalledWith('Something went wrong. Please try again.');
    });

    it.each([
        [{ code: 'network-request-failed' }, 'network'],
        [new Error('missing initial state'), 'missing_initial_state'],
        [new Error('INTERNAL ASSERTION FAILED'), 'provider_internal'],
    ] as const)('keeps Google startup failure %s out of error reporting', async (error, reason) => {
        mocks.googleSignIn.mockRejectedValueOnce(error);
        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.googleLogin();
        });

        expect(mocks.newModal).toHaveBeenCalledOnce();
        expect(mocks.logWarn).toHaveBeenCalledWith(
            'Google login did not complete',
            expect.objectContaining({ failureReason: reason })
        );
        expect(mocks.logError).not.toHaveBeenCalled();
    });

    it('shows feedback when Google returns without a user', async () => {
        mocks.googleSignIn.mockRejectedValue(new Error('No authenticated user after sign-in'));

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.googleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)[0]![1]).toMatchObject({
            failure_reason: 'missing_user',
        });
        expect(mocks.newModal).toHaveBeenCalledOnce();
    });

    it('shows feedback when native Apple auth returns without a current user', async () => {
        mocks.appleSignIn.mockRejectedValue(new Error('No authenticated user after sign-in'));

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.appleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)[0]![1]).toMatchObject({
            failure_reason: 'missing_user',
        });
        expect(mocks.presentAlert).toHaveBeenCalledWith('Something went wrong. Please try again.');
    });

    it('shows feedback and classifies a missing Apple credential', async () => {
        mocks.isNative = false;
        mocks.appleSignIn.mockRejectedValue(new Error('Missing OAuth credential'));

        const { result } = renderHook(() => useFirebase());

        await act(async () => {
            await result.current.appleLogin();
        });

        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_FAILED)[0]![1]).toMatchObject({
            failure_reason: 'missing_credential',
        });
        expect(mocks.presentAlert).toHaveBeenCalledWith('Something went wrong. Please try again.');
    });

    it('records the login method after a successful web Apple login', async () => {
        mocks.isNative = false;
        mocks.appleSignIn.mockResolvedValue({ id: 'apple-user', providerType: 'firebase' });

        const { result } = renderHook(() => useFirebase());
        let loginSucceeded = false;

        await act(async () => {
            loginSucceeded = await result.current.appleLogin();
        });

        expect(loginSucceeded).toBe(true);
        expect(mocks.setLoginType).toHaveBeenCalledWith('apple');
    });

    it('records Google login before credential sync completes, without double counting', async () => {
        let finishSync: (() => void) | undefined;
        mocks.googleSignIn.mockImplementation(async () => {
            notifyGoogleSignedIn();
            await new Promise<void>(resolve => {
                finishSync = resolve;
            });
            return { id: 'google-user', providerType: 'firebase' };
        });
        const { result } = renderHook(() => useFirebase());
        let attempt: Promise<boolean> | undefined;

        act(() => {
            attempt = result.current.googleLogin();
        });
        expect(getTrackedEvents(AnalyticsEvents.LOGIN)).toHaveLength(1);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_SUCCEEDED)).toHaveLength(0);

        await act(async () => {
            finishSync?.();
            await attempt;
        });
        expect(getTrackedEvents(AnalyticsEvents.LOGIN)).toHaveLength(1);
        expect(getTrackedEvents(AnalyticsEvents.SOCIAL_LOGIN_SUCCEEDED)).toHaveLength(1);
    });
});
