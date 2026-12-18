import { useSyncExternalStore } from 'react';
import { configureLoggerContext } from 'learn-card-base/logging/logger';
import { FirebaseProvider } from '../../analytics/providers/firebase';
import { scrubRecognitionConsentText } from '../../hooks/sanitize';
import * as Sentry from '@sentry/react';

export const isShareViewerPath = (pathname: string): boolean => /^\/s(?:\/|$)/.test(pathname);

const isShareRoute = () =>
    typeof window !== 'undefined' &&
    (isShareViewerPath(window.location.pathname) || window.location.pathname === '/unsubscribe');
let privateSession = isShareRoute();
let privacyConfigured = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
export const useSharePrivateSession = (): boolean =>
    useSyncExternalStore(subscribe, isSharePrivateSession, () => false);

/** Sticky for this document: do not resume a recorder with private content in its buffers. */
export const isSharePrivateSession = (): boolean => privateSession || isShareRoute();
export const enterSharePrivacy = (): void => {
    if (privacyConfigured) return;
    privacyConfigured = true;
    privateSession = true;
    configureLoggerContext({
        bugReportsEnabled: false,
        diagnosticLogCollectionEnabled: false,
        diagnosticIdentity: null,
    });
    // Callers suppress capture during render; notify other mounted consumers afterward.
    queueMicrotask(() => listeners.forEach(listener => listener()));
    void FirebaseProvider.disableCollectionIfStarted().catch(() => {});
    void Sentry.getReplay()?.stop();
};

/** Protects private links and consent requests even before their routes mount. */
export const scrubShareTelemetry = <T>(value: T): T => {
    // Ancestors mark true cycles. Later paths to an already scrubbed object get a marker,
    // not the clone: a shared reference would fan out again when Sentry stringifies it.
    const ancestors = new WeakSet<object>();
    const seen = new WeakSet<object>();
    const scrub = (item: unknown, name?: string): unknown => {
        if (typeof item === 'string') {
            if (name === 'request' && /^[A-Za-z0-9_-]{43}$/u.test(item)) return '[redacted]';
            return scrubRecognitionConsentText(item)
                .replace(/(\/s\/[^\s?#"'<>]+)(?:\?[^\s#"'<>]*)?#[^\s"'<>]*/g, '$1#[redacted]')
                .replace(/(\/unsubscribe\?)[^\s"'<>]*/g, '$1[redacted]');
        }
        if (!item || typeof item !== 'object' || item instanceof Date) return item;
        if (ancestors.has(item)) return '[Circular]';
        if (seen.has(item)) return '[Shared]';
        ancestors.add(item);
        seen.add(item);
        try {
            return Array.isArray(item)
                ? item.map(child => scrub(child))
                : Object.fromEntries(
                      Object.entries(item).map(([key, child]) => [key, scrub(child, key)])
                  );
        } finally {
            ancestors.delete(item);
        }
    };
    return scrub(value) as T;
};
