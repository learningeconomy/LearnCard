import { Capacitor } from '@capacitor/core';
// Subpath import (not the package barrel): the bare `'learn-card-base'` specifier
// re-exports the whole package, including React components with module-level
// `localStorage` reads that break outside a full app boot. `bootstrapTenantConfig.ts`
// uses the same subpath-import pattern for this exact reason.
import { getTenantBaseUrl } from 'learn-card-base/config/tenantConfig';
import { getResolvedTenantConfig } from '../../config/tenantConfigState';

/**
 * ClassLink sign-in PKCE + state store.
 *
 * Generates and persists a single pending ClassLink authorization attempt
 * (`state`, `nonce`, PKCE `codeVerifier`/`codeChallenge`, `redirectUri`) so the
 * callback route can verify the OIDC response before exchanging the code.
 *
 * Storage backend:
 *  - web: `sessionStorage` (cleared when the tab closes; survives the
 *    same-tab navigation to ClassLink and back).
 *  - native: `localStorage`. `@capacitor/preferences` is NOT a dependency of
 *    this app (verified against package.json), so we reuse the same
 *    web-storage primitive the app already relies on for durable
 *    native state (see `recordEmailLoginMethod.ts`). Unlike `sessionStorage`,
 *    Capacitor's WKWebView/Android WebView persists `localStorage` to disk,
 *    so the pending attempt survives the app being backgrounded (and even an
 *    OS-initiated process kill) while the system browser/ASWebAuthenticationSession
 *    is in the foreground. After a process kill the callback arrives as the app's
 *    launch URL; `AppUrlListener` routes it to the callback route via
 *    {@link isClassLinkNativeCallbackUrl} / {@link toClassLinkCallbackPath}.
 *
 * Never store or log the exchanged `code`, `id_token`, or any custom token here.
 */

/** Path the callback route listens on, for both the web origin and the native universal link. */
export const CLASSLINK_CALLBACK_PATH = '/auth/classlink/callback';
export const CLASSLINK_START_PATH = '/auth/classlink/start';
/**
 * Marks a callback-route URL as a forwarded LaunchPad launch code (native only): the code
 * came from ClassLink, not from an attempt this app started, so there is no state to check.
 */
export const CLASSLINK_LAUNCH_PARAM = 'launch';

const STORAGE_KEY = 'learncard:classlink:attempt';
/** Mirrors the Keycloak reauth intent TTL (`keycloakReauth.ts`). */
const MAX_AGE_MS = 10 * 60 * 1000;
/** 48 random bytes -> exactly 64 base64url chars (no padding), within the RFC 7636 43-128 range. */
const CODE_VERIFIER_BYTES = 48;
/** 16 random bytes -> 22 base64url chars, matching the CSPRNG id convention used elsewhere (e.g. `generateShareLinkId`). */
const ID_BYTES = 16;

export interface ClassLinkAttempt {
    state: string;
    nonce: string;
    codeVerifier: string;
    redirectUri: string;
    createdAt: number;
    redirectTo?: string;
    /** 'connect' attaches the school account to the signed-in account instead of signing in. */
    intent?: ClassLinkAttemptIntent;
}

export type ClassLinkAttemptIntent = 'signIn' | 'connect';

export interface CreateClassLinkAttemptOptions {
    /** Where to send the user after the callback completes (UI navigation only, never credentials). */
    redirectTo?: string;
    intent?: ClassLinkAttemptIntent;
}

export interface CreateClassLinkAttemptResult {
    state: string;
    nonce: string;
    codeVerifier: string;
    codeChallenge: string;
    redirectUri: string;
}

const base64UrlEncode = (bytes: Uint8Array): string => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const randomBase64Url = (byteLength: number): string =>
    base64UrlEncode(crypto.getRandomValues(new Uint8Array(byteLength)));

/** RFC 7636 S256: BASE64URL(SHA-256(ASCII(code_verifier))). */
const deriveCodeChallenge = async (codeVerifier: string): Promise<string> => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
    return base64UrlEncode(new Uint8Array(digest));
};

const getStorage = (): Storage => (Capacitor.isNativePlatform() ? localStorage : sessionStorage);

/**
 * `https://<tenant domain>/auth/classlink/callback`. Web reads the live
 * origin; native resolves the tenant's base URL from the already-bootstrapped
 * TenantConfig (same helper `getAppBaseUrl()` uses), so the universal-link
 * callback always matches the tenant that's actually running. Never hardcode a domain.
 */
export const getClassLinkRedirectUri = (): string => {
    if (Capacitor.isNativePlatform()) {
        const bundleId = getResolvedTenantConfig().native?.bundleId;
        if (!bundleId) {
            throw new Error(
                'Native ClassLink sign-in requires the tenant config native.bundleId to be set'
            );
        }
        return `${bundleId}:/${CLASSLINK_CALLBACK_PATH}`;
    }
    return `${window.location.origin}${CLASSLINK_CALLBACK_PATH}`;
};

/** Turns a native callback URL into the in-app callback route, keeping only the OAuth params. */
export const toClassLinkCallbackPath = (callbackUrl: string): string => {
    const query = callbackUrl.includes('?') ? callbackUrl.slice(callbackUrl.indexOf('?') + 1) : '';
    const source = new URLSearchParams(query.split('#')[0]);
    const params = new URLSearchParams();
    for (const key of ['code', 'state', 'error']) {
        const value = source.get(key);
        if (value) params.set(key, value);
    }
    const search = params.toString();
    return search ? `${CLASSLINK_CALLBACK_PATH}?${search}` : CLASSLINK_CALLBACK_PATH;
};

/** Native ClassLink auth sessions currently open in this JS context. */
let nativeSessionsInFlight = 0;

/**
 * Marks a native ClassLink auth session as open (`true`) or settled (`false`). While one is
 * open, its own `appUrlOpen` listener owns the callback, so AppUrlListener must not route it.
 */
export const setClassLinkNativeSessionInFlight = (inFlight: boolean): void => {
    nativeSessionsInFlight = Math.max(0, nativeSessionsInFlight + (inFlight ? 1 : -1));
};

/**
 * True while a native ClassLink auth session started in this JS context is still open.
 * False after a cold start (the session that opened the sheet died with the old context).
 */
export const isClassLinkNativeSessionInFlight = (): boolean => nativeSessionsInFlight > 0;

/**
 * True when `url` is this tenant's native ClassLink callback (custom bundle-ID scheme).
 * False on web or when the tenant has no `native.bundleId`.
 */
export const isClassLinkNativeCallbackUrl = (url: string): boolean => {
    if (!Capacitor.isNativePlatform()) return false;
    let redirectUri: string;
    try {
        redirectUri = getClassLinkRedirectUri();
    } catch {
        return false;
    }
    if (!url.startsWith(redirectUri)) return false;
    const rest = url.slice(redirectUri.length);
    return rest === '' || rest.startsWith('?') || rest.startsWith('#');
};

const isClassLinkAttempt = (value: unknown): value is ClassLinkAttempt =>
    typeof value === 'object' &&
    value !== null &&
    'state' in value &&
    typeof value.state === 'string' &&
    !!value.state &&
    'nonce' in value &&
    typeof value.nonce === 'string' &&
    !!value.nonce &&
    'codeVerifier' in value &&
    typeof value.codeVerifier === 'string' &&
    !!value.codeVerifier &&
    'redirectUri' in value &&
    typeof value.redirectUri === 'string' &&
    !!value.redirectUri &&
    'createdAt' in value &&
    typeof value.createdAt === 'number' &&
    (!('redirectTo' in value) ||
        value.redirectTo === undefined ||
        typeof value.redirectTo === 'string') &&
    (!('intent' in value) ||
        value.intent === undefined ||
        value.intent === 'signIn' ||
        value.intent === 'connect');

/** Start a new ClassLink sign-in attempt: generates + persists state, overwriting any prior pending attempt. */
export const createClassLinkAttempt = async (
    options: CreateClassLinkAttemptOptions = {}
): Promise<CreateClassLinkAttemptResult> => {
    const state = randomBase64Url(ID_BYTES);
    const nonce = randomBase64Url(ID_BYTES);
    const codeVerifier = randomBase64Url(CODE_VERIFIER_BYTES);
    const codeChallenge = await deriveCodeChallenge(codeVerifier);
    const redirectUri = getClassLinkRedirectUri();

    const attempt: ClassLinkAttempt = {
        state,
        nonce,
        codeVerifier,
        redirectUri,
        createdAt: Date.now(),
        ...(options.redirectTo ? { redirectTo: options.redirectTo } : {}),
        ...(options.intent === 'connect' ? { intent: 'connect' as const } : {}),
    };

    getStorage().setItem(STORAGE_KEY, JSON.stringify(attempt));

    return { state, nonce, codeVerifier, codeChallenge, redirectUri };
};

/**
 * Reads the pending attempt's intent without consuming it (UI routing only). Returns
 * 'connect' only for a connect attempt that matches the callback's `state` and is within
 * the 10-minute window, so a stranded connect attempt cannot capture unrelated callbacks
 * (e.g. a state-less ClassLink LaunchPad launch, which must go to the sign-in relaunch).
 */
export const peekClassLinkAttemptIntent = (
    state: string | null | undefined
): ClassLinkAttemptIntent => {
    if (!state) return 'signIn';
    try {
        const parsed: unknown = JSON.parse(getStorage().getItem(STORAGE_KEY) ?? 'null');
        if (!isClassLinkAttempt(parsed) || parsed.intent !== 'connect') return 'signIn';
        if (parsed.state !== state) return 'signIn';
        const age = Date.now() - parsed.createdAt;
        return age >= 0 && age <= MAX_AGE_MS ? 'connect' : 'signIn';
    } catch {
        return 'signIn';
    }
};

export type ClassLinkPage = 'start' | ClassLinkAttemptIntent;

/** Match the public routes, including the optional trailing slash accepted by React Router. */
export const getClassLinkPage = (pathname: string, search: string): ClassLinkPage | null => {
    const path = pathname.toLowerCase().replace(/\/$/, '');
    if (path === CLASSLINK_START_PATH) return 'start';
    if (path === CLASSLINK_CALLBACK_PATH) {
        return peekClassLinkAttemptIntent(new URLSearchParams(search).get('state'));
    }
    return null;
};

/**
 * Single-use: always deletes the pending attempt on read (even on mismatch),
 * so a given stored attempt can only ever be consumed once. Returns `null` if
 * nothing is pending, the record is malformed, the `state` doesn't match, or
 * the attempt is older than 10 minutes (or has a clock-skewed future timestamp).
 */
export const consumeClassLinkAttempt = async (state: string): Promise<ClassLinkAttempt | null> => {
    const storage = getStorage();
    const raw = storage.getItem(STORAGE_KEY);
    storage.removeItem(STORAGE_KEY);

    if (!raw) return null;

    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }

    if (!isClassLinkAttempt(parsed)) return null;
    if (parsed.state !== state) return null;

    const age = Date.now() - parsed.createdAt;
    if (age < 0 || age > MAX_AGE_MS) return null;

    return parsed;
};
