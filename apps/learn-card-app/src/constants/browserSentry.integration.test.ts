import * as Sentry from '@sentry/react';
import { afterEach, describe, expect, it } from 'vitest';
import { browserSentryOptions, isBrowserNoise } from 'learn-card-base/config/browserSentry';
import { browserSentryBuild } from '../../../../scripts/browserSentryBuild';

const observability = {
    sentryDsn: 'https://public@example.test/1',
    sentryEnv: 'production',
    launchDarklyClientId: '',
    analyticsProvider: 'noop' as const,
};

describe('production Sentry boundary', () => {
    afterEach(async () => {
        await Sentry.close(1000);
    });

    it.each(['local', 'staging'] as const)('rejects a production DSN on %s', stage => {
        expect(browserSentryOptions({ stage, observability }, 'release')).toBeNull();
    });

    it.each(['staging', 'scouts-development', 'staging-vetpass', 'deploy-preview'])(
        'rejects %s when the tenant stage falls back to production',
        sentryEnv => {
            expect(
                browserSentryOptions(
                    { stage: 'production', observability: { ...observability, sentryEnv } },
                    'release'
                )
            ).toBeNull();
        }
    );

    it('keeps production builds without credentials map-free and isolates deployment previews', () => {
        const build = browserSentryBuild('learn-card-app', '1', '.', true, { GITHUB_SHA: 'abc' });
        expect(build.release).toBe('learn-card-app@1+abc');
        expect(build.sourcemap).toBe(false);
        const preview = browserSentryBuild('learn-card-app', '1', '.', true, {
            CONTEXT: 'deploy-preview',
            SENTRY_AUTH_TOKEN: 'unused',
            SENTRY_ORG: 'org',
            SENTRY_PROJECT: 'app',
        });
        expect(preview.release).toBe('');
        expect(preview.sourcemap).toBe(false);
    });

    it.each(['production', 'scouts-production', 'production-vetpass'])(
        'sends actionable failures only, with the build release (%s)',
        async sentryEnv => {
            const events: Sentry.Event[] = [];
            const options = browserSentryOptions(
                { stage: 'production', observability: { ...observability, sentryEnv } },
                'app@1+abc'
            );
            expect(options).not.toBeNull();
            Sentry.init({
                ...options,
                defaultIntegrations: [Sentry.inboundFiltersIntegration()],
                beforeSend: event => (isBrowserNoise(event) ? null : event),
                transport: () => ({
                    send: async envelope => {
                        for (const [header, payload] of envelope[1]) {
                            if (header.type === 'event') events.push(payload as Sentry.Event);
                        }
                        return { statusCode: 200 };
                    },
                    flush: async () => true,
                }),
            });
            for (const message of [
                'Failed to fetch',
                'Load failed',
                'ResizeObserver loop limit exceeded',
                'Loading chunk 27 failed.',
                'Failed to fetch dynamically imported module: https://example.test/a.js',
                'Firebase: Error (auth/invalid-credential).',
            ])
                Sentry.captureMessage(message);
            Sentry.captureEvent({
                exception: { values: [{ type: 'AbortError', value: 'cancelled' }] },
            });
            Sentry.captureEvent({
                exception: {
                    values: [
                        {
                            type: 'TypeError',
                            value: 'injected',
                            stacktrace: {
                                frames: [{ filename: 'chrome-extension://ext/inject.js' }],
                            },
                        },
                    ],
                },
            });
            Sentry.captureMessage('Failed to fetch encryption key from SQLite');
            Sentry.captureMessage('Firebase: Error (auth/internal-error).');
            await Sentry.flush(1000);
            expect(events.map(({ message }) => message).sort()).toEqual([
                'Failed to fetch encryption key from SQLite',
                'Firebase: Error (auth/internal-error).',
            ]);
            expect(events[0].release).toBe('app@1+abc');
        }
    );
});
