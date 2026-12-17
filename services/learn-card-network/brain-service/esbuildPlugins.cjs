const { sentryEsbuildPlugin } = require('@sentry/esbuild-plugin');
const { withSentryRateLimitRetry } = require('../../../scripts/sentry-rate-limit-retry.cjs');
const purePlugins = require('./pureEsbuildPlugins.cjs');

module.exports = [
    ...purePlugins,
    withSentryRateLimitRetry(
        sentryEsbuildPlugin({
            telemetry: process.env.SENTRY_BUILD_TELEMETRY !== 'false',
            authToken: process.env.SENTRY_AUTH_TOKEN,
            org: process.env.SENTRY_ORG,
            project: process.env.SENTRY_PROJECT,
        })
    ),
];
