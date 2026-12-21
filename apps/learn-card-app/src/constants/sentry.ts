import { isSharePrivateSession, scrubShareTelemetry } from '../components/share-links/sharePrivacy';
import * as Sentry from '@sentry/react';
import { useEffect } from 'react';
import {
    createRoutesFromChildren,
    matchRoutes,
    useLocation,
    useNavigationType,
} from 'react-router';
import { configureSentryTransport } from 'learn-card-base';
import { getResolvedTenantConfig, isTenantAnalyticsEnabled } from '../config/tenantConfigState';
import { scrubRecognitionConsentText } from '../hooks/sanitize';
let optionalTelemetryEnabled = false;
const OPTIONAL_SENTRY_ENVELOPE_ITEMS: Record<string, true> = {
    replay_event: true,
    replay_recording: true,
    transaction: true,
    profile: true,
};

/**
 * Initialize Sentry from the already validated TenantConfig.
 *
 * Call this after bootstrapTenantConfig() has resolved.
 */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const setSentryOptionalTelemetryEnabled = (enabled: boolean): void => {
    optionalTelemetryEnabled = enabled && isTenantAnalyticsEnabled();
};

export const initSentryFromTenant = (): void => {
    const config = getResolvedTenantConfig();
    const dsn = config.observability.sentryDsn;
    const env = config.observability.sentryEnv;
    const traceDomains: (string | RegExp)[] = [
        'localhost',
        ...(config.observability.sentryTraceDomains ?? []).map(
            domain => new RegExp(`^https://${escapeRegExp(domain)}`)
        ),
    ];

    if (!env || env === 'development' || !dsn || isSharePrivateSession()) return;

    Sentry.init({
        dsn,
        beforeSend: event => {
            if (isSharePrivateSession()) return null;
            // Preserve error-triggered replay only within an authorized session;
            // startup errors must not start a recorder.
            if (optionalTelemetryEnabled && event.exception) {
                void Sentry.getReplay()?.flush();
            }
            return scrubShareTelemetry(event);
        },
        beforeSendTransaction: event =>
            isSharePrivateSession() ? null : scrubShareTelemetry(event),
        beforeBreadcrumb: breadcrumb =>
            isSharePrivateSession() ? null : scrubShareTelemetry(breadcrumb),
        environment: env,
        tracePropagationTargets: traceDomains,
        integrations: [
            Sentry.feedbackIntegration({
                colorScheme: 'system',
                showBranding: false,
                autoInject: false,
            }),
            Sentry.reactRouterV6BrowserTracingIntegration({
                useEffect,
                useLocation,
                useNavigationType,
                createRoutesFromChildren,
                matchRoutes,
            }),
            Sentry.replayIntegration({
                maskAllText: true,
                blockAllMedia: true,
                beforeAddRecordingEvent: event =>
                    optionalTelemetryEnabled && !isSharePrivateSession()
                        ? scrubShareTelemetry(event)
                        : null,
            }),
            // captureConsoleIntegration removed: logger is now the only path to Sentry,
            // ensuring PII scrubbing and bugReportsEnabled gate are always applied.
        ],
        // Performance Monitoring
        // Optional performance and replay data are enabled only after the
        // authenticated profile's analytics consent has resolved.
        tracesSampler: () => (optionalTelemetryEnabled && !isSharePrivateSession() ? 0.5 : 0),
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        // Sentry Replay.stop() force-flushes a session recording. This
        // supported transport filter drops queued optional envelopes on revoke
        // while allowing error events and security reporting through.
        transport: options => {
            const transport = Sentry.makeFetchTransport(options);
            return {
                send: envelope => {
                    const [headers, items] = envelope;
                    const optionalAllowed = optionalTelemetryEnabled && !isSharePrivateSession();
                    // Replay also embeds navigation URLs in its compressed recording, outside
                    // the breadcrumb scrubbing callbacks. Drop such segments as a unit.
                    const privateReplay =
                        optionalAllowed &&
                        items.some(
                            ([itemHeaders, payload]) =>
                                itemHeaders.type === 'replay_event' &&
                                typeof payload === 'object' &&
                                payload !== null &&
                                'urls' in payload &&
                                Array.isArray(payload.urls) &&
                                payload.urls.some(
                                    url =>
                                        typeof url === 'string' &&
                                        scrubRecognitionConsentText(url) !== url
                                )
                        );
                    if (optionalAllowed && !privateReplay) return transport.send(envelope);
                    const retainedItems = items.filter(([itemHeaders]) =>
                        optionalAllowed
                            ? itemHeaders.type !== 'replay_event' &&
                              itemHeaders.type !== 'replay_recording'
                            : !OPTIONAL_SENTRY_ENVELOPE_ITEMS[itemHeaders.type]
                    );
                    if (retainedItems.length === items.length) return transport.send(envelope);
                    if (retainedItems.length === 0) return Promise.resolve({ statusCode: 200 });
                    return transport.send([headers, retainedItems] as typeof envelope);
                },
                flush: timeout => transport.flush(timeout),
            };
        },
    });

    // Wire the injectable transport so learn-card-base logger forwards to Sentry.
    // Each method opens a fresh Sentry scope so tags/extra are scoped to the
    // single event and don't bleed into unrelated events on the global scope.
    configureSentryTransport({
        // Errors: attach logger tags (scope, tenantId) + meta as extras, then capture.
        // Returns Sentry's event ID so callers (e.g. GenericErrorBoundary) can
        // attach the report to the originating event (LC-2086).
        captureException: (err, tags, extra) =>
            Sentry.withScope(scope => {
                if (tags) Object.entries(tags).forEach(([key, value]) => scope.setTag(key, value));
                if (extra)
                    Object.entries(extra).forEach(([key, value]) => scope.setExtra(key, value));
                return Sentry.captureException(err);
            }),
        // Warnings / string errors: same tag/extra injection, level forwarded as-is.
        captureMessage: (msg, level, tags, extra) =>
            Sentry.withScope(scope => {
                if (tags) Object.entries(tags).forEach(([k, v]) => scope.setTag(k, v));
                if (extra) Object.entries(extra).forEach(([k, v]) => scope.setExtra(k, v));
                Sentry.captureMessage(msg, level);
            }),
        // Info: recorded as a breadcrumb (timeline context), not a captured event.
        addBreadcrumb: opts => Sentry.addBreadcrumb(opts),
        // Escape hatch for callers that need direct scope access (e.g. logger.withContext).
        withScope: fn =>
            Sentry.withScope(scope =>
                fn({ setTag: scope.setTag.bind(scope), setExtra: scope.setExtra.bind(scope) })
            ),
    });
};
