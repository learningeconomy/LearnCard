import type { TenantConfig } from './tenantConfigSchema';
import { getExpectedFirebaseAuthCode } from '../logging/firebaseAuthLogging';

// Only known transport failures, not arbitrary messages mentioning a network or timeout.
const ignoreErrors = [
    /^(?:(?:TypeError|NetworkError|Error): )?(?:Failed to fetch|Load failed|Network request failed|NetworkError when attempting to fetch resource\.?|Network Error)$/i,
    /^ResizeObserver loop (?:limit exceeded|completed with undelivered notifications\.?)$/,
    /^(?:ChunkLoadError: )?Loading (?:CSS )?chunk .+ failed/,
    /^(?:TypeError: )?(?:Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module)/i,
    /^(?:AbortError: |The operation was aborted\.?$|signal is aborted without reason$)/i,
];
const denyUrls = [/^(?:chrome|moz|safari-web)-extension:\/\//i];

export const replaySessionRate = 0.01;
export const replayErrorRate = 0.1;
export const traceRate = 0.05;

/** Reject non-production builds even if a cached or fallback tenant points at production. */
export const browserSentryOptions = (
    {
        stage,
        observability: { sentryDsn, sentryEnv },
    }: Pick<TenantConfig, 'stage' | 'observability'>,
    release: string | undefined
) => {
    if (
        !release ||
        stage !== 'production' ||
        !sentryDsn ||
        !sentryEnv ||
        !/^(?:production|production-vetpass|scouts-production)$/.test(sentryEnv)
    ) {
        return null;
    }

    return { dsn: sentryDsn, environment: sentryEnv, release, ignoreErrors, denyUrls };
};

/** Some browsers supply only the exception type, not the standard abort message. */
export const isBrowserNoise = (event: {
    message?: string;
    exception?: { values?: { type?: string; value?: string }[] };
}): boolean => {
    const exception = event.exception?.values?.[0];
    return (
        exception?.type === 'AbortError' ||
        Boolean(getExpectedFirebaseAuthCode(exception?.value ?? event.message))
    );
};
