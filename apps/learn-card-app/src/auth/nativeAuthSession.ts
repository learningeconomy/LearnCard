import { App } from '@capacitor/app';
import type { URLOpenListenerEvent } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { nativeDigitalCredentials } from '../native-digital-credentials/plugin';
import { AuthSessionError } from '@learncard/types';
import { getLogger } from 'learn-card-base';

const log = getLogger('native-auth-session');

/** Android/fallback: the user may be reading a Keycloak error page inside Custom Tabs. */
const OVERALL_TIMEOUT_MS = 5 * 60 * 1000;
/** iOS: every native hop is a silent ticket redeem (~1-2 s); anything longer is a stuck sheet. */
const WEB_AUTH_SESSION_TIMEOUT_MS = 60 * 1000;
/** Allow a preceding native provider sheet to finish dismissing. */
const PRESENTATION_TIMEOUT_MS = 5 * 1000;
const PRESENTATION_RETRY_MS = 100;
/** Grace window after the browser closes before treating it as a cancellation. */
const BROWSER_FINISHED_GRACE_MS = 750;

export interface WebAuthSessionStartOptions {
    url: string;
    callbackScheme: string;
    ephemeral?: boolean;
}

export interface WebAuthSessionResult {
    url: string;
}

/** Native counterpart of the iOS `WebAuthSessionPlugin.swift` local plugin. */
export interface WebAuthSessionPlugin {
    start(options: WebAuthSessionStartOptions): Promise<WebAuthSessionResult>;
    cancel(): Promise<void>;
}

export interface OpenNativeAuthSessionOptions {
    /** The full callback URL must start with this (typically the redirect URI). */
    callbackUrlPrefix: string;
    /** Custom scheme the OS routes the callback URL to (the tenant bundle ID). */
    callbackScheme: string;
    /**
     * Overall time allowed before the sheet is treated as stuck and the session rejects
     * with `AuthSessionError('expired')`. Defaults to 60 s on iOS (`ASWebAuthenticationSession`,
     * sized for silent Keycloak ticket hops) and 5 min on the system-browser fallback.
     * Interactive IdP logins (e.g. ClassLink district search + federated MFA) need longer.
     */
    timeoutMs?: number;
    /**
     * iOS only. Defaults to `true`: the `ASWebAuthenticationSession` gets a private cookie jar.
     * Pass `false` to share Safari's cookies, so an IdP session the user already has in Safari
     * (e.g. a ClassLink LaunchPad launch) completes without signing in again. iOS then shows its
     * "wants to use … to sign in" consent prompt. Ignored by the system-browser fallback, which
     * always shares the browser's cookies.
     */
    ephemeral?: boolean;
}

const WebAuthSession = registerPlugin<WebAuthSessionPlugin>('WebAuthSession');

const getErrorCode = (error: unknown): string | undefined =>
    (error as { code?: string } | undefined)?.code;

const openViaWebAuthSession = async (
    plugin: WebAuthSessionPlugin,
    url: string,
    callbackScheme: string,
    timeoutMs: number = WEB_AUTH_SESSION_TIMEOUT_MS,
    ephemeral = true
): Promise<string> => {
    let timedOut = false;
    let watchdog: ReturnType<typeof setTimeout> | undefined;

    // ASWebAuthenticationSession can return true from start() yet never present
    // or call back; without a watchdog the sign-in form would spin forever.
    const expiry = new Promise<never>((_, reject) => {
        watchdog = setTimeout(() => {
            timedOut = true;
            plugin.cancel().catch(error => log.debug('Failed to cancel auth sheet', error));
            reject(new AuthSessionError('Sign-in expired. Please try again.', 'expired'));
        }, timeoutMs);
    });

    const startWhenReady = async (): Promise<WebAuthSessionResult> => {
        const deadline = Date.now() + PRESENTATION_TIMEOUT_MS;
        while (!timedOut) {
            try {
                return await plugin.start({ url, callbackScheme, ephemeral });
            } catch (error) {
                // Only retry when native confirms no session started. Retrying
                // other failures could reuse an already-consumed login ticket.
                if (getErrorCode(error) !== 'PRESENTATION_BUSY') throw error;
                if (Date.now() >= deadline) {
                    throw new AuthSessionError('Sign-in expired. Please try again.', 'expired');
                }
                await new Promise<void>(resolve => setTimeout(resolve, PRESENTATION_RETRY_MS));
            }
        }
        throw new AuthSessionError('Sign-in expired. Please try again.', 'expired');
    };

    try {
        const result = await Promise.race([startWhenReady(), expiry]);
        return result.url;
    } catch (error) {
        if (timedOut) {
            throw new AuthSessionError('Sign-in expired. Please try again.', 'expired');
        }
        if (getErrorCode(error) === 'CANCELED') {
            throw new AuthSessionError('Sign-in cancelled. Please try again.', 'no_session');
        }
        throw error;
    } finally {
        if (watchdog !== undefined) clearTimeout(watchdog);
    }
};

/** Android (and the iOS fallback): Custom Tabs / SFSafariViewController + a deep-link listener. */
const openViaSystemBrowser = async (
    url: string,
    { callbackUrlPrefix, timeoutMs = OVERALL_TIMEOUT_MS }: OpenNativeAuthSessionOptions
): Promise<string> => {
    let urlListener: PluginListenerHandle | undefined;
    let finishedListener: PluginListenerHandle | undefined;
    let overallTimer: ReturnType<typeof setTimeout> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    let providerCallbackToken: string | undefined;
    let stopped = false;

    const result = new Promise<string>((resolve, reject) => {
        overallTimer = setTimeout(() => {
            reject(new AuthSessionError('Sign-in expired. Please try again.', 'expired'));
        }, timeoutMs);

        const setup = async (): Promise<void> => {
            // Listener must be live before the browser opens: the redirect can
            // return before this function would otherwise finish awaiting setup.
            urlListener = await App.addListener('appUrlOpen', (event: URLOpenListenerEvent) => {
                if (event.url.startsWith(callbackUrlPrefix)) resolve(event.url);
            });
            finishedListener = await Browser.addListener('browserFinished', () => {
                graceTimer = setTimeout(() => {
                    reject(
                        new AuthSessionError('Sign-in cancelled. Please try again.', 'no_session')
                    );
                }, BROWSER_FINISHED_GRACE_MS);
            });
            if (
                Capacitor.getPlatform() === 'android' &&
                Capacitor.isPluginAvailable('NativeDigitalCredentials')
            ) {
                const context = await nativeDigitalCredentials.getPendingRequest();
                if (stopped) return;
                if (context.isProvider) {
                    // Older native binaries cannot deliver this callback into the provider.
                    // Fail before opening a browser rather than stranding the selected request.
                    if (!context.pending || !context.authCallbackRouting) {
                        throw new AuthSessionError(
                            'Sign-in unavailable. Please try again.',
                            'no_session'
                        );
                    }
                    const registration = await nativeDigitalCredentials.beginAuthCallback({
                        requestId: context.pending.requestId,
                        callbackUrlPrefix,
                        timeoutMs,
                    });
                    if (stopped) {
                        await nativeDigitalCredentials.endAuthCallback({
                            token: registration.token,
                        });
                        return;
                    }
                    providerCallbackToken = registration.token;
                }
            }
            if (!stopped) await Browser.open({ url, toolbarColor: '#FFFFFF' });
        };

        setup().catch(reject);
    });

    try {
        return await result;
    } finally {
        stopped = true;
        if (overallTimer !== undefined) clearTimeout(overallTimer);
        if (graceTimer !== undefined) clearTimeout(graceTimer);
        try {
            await urlListener?.remove();
        } catch (error) {
            log.debug('Failed to remove appUrlOpen listener', error);
        }
        try {
            await finishedListener?.remove();
        } catch (error) {
            log.debug('Failed to remove browserFinished listener', error);
        }
        if (providerCallbackToken) {
            try {
                await nativeDigitalCredentials.endAuthCallback({ token: providerCallbackToken });
            } catch (error) {
                log.debug('Failed to remove provider auth callback', error);
            }
        }
        try {
            await Browser.close();
        } catch (error) {
            log.debug('Failed to close in-app browser', error);
        }
    }
};

/**
 * Open `url` in a system auth sheet and resolve with the full callback URL.
 * iOS uses the local `WebAuthSession` plugin (`ASWebAuthenticationSession`)
 * when available; Android, and iOS without the plugin, fall back to
 * `@capacitor/browser` + an `appUrlOpen` listener.
 *
 * Rejects with `AuthSessionError`: `reason: 'no_session'` when the user closes the
 * sheet, `reason: 'expired'` when `options.timeoutMs` (or the platform default) elapses.
 */
export const openNativeAuthSession = async (
    url: string,
    options: OpenNativeAuthSessionOptions
): Promise<string> => {
    if (Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('WebAuthSession')) {
        return openViaWebAuthSession(
            WebAuthSession,
            url,
            options.callbackScheme,
            options.timeoutMs,
            options.ephemeral
        );
    }
    return openViaSystemBrowser(url, options);
};
