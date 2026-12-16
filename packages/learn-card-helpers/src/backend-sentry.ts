import type { TRPCError } from '@trpc/server';
import { getHTTPStatusCodeFromError } from '@trpc/server/http';
import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc';

const isExpectedTrpcCode = (code: string): boolean =>
    code !== 'INTERNAL_SERVER_ERROR' &&
    Object.prototype.hasOwnProperty.call(TRPC_ERROR_CODES_BY_KEY, code);

type TrpcCapture = {
    captureException: (
        error: TRPCError,
        context: { fingerprint: string[]; level: 'error' }
    ) => void;
    getActiveTransaction: () => { setHttpStatus: (status: number) => void } | undefined;
};

type TrpcErrorOptions = { error: TRPCError; path?: string };

/** Capture an unexpected RPC failure without uploading its request context or modifying it. */
const handleTrpcError = (sentry: TrpcCapture, { error, path }: TrpcErrorOptions): void => {
    const expected = isExpectedTrpcCode(error.code);
    if (!expected) {
        sentry.captureException(error, {
            fingerprint: ['trpc', error.code, path ?? 'unknown'],
            level: 'error',
        });
    }

    sentry
        .getActiveTransaction()
        ?.setHttpStatus(expected ? getHTTPStatusCodeFromError(error) : 500);
};

// Filter tRPC exceptions that reached other capture paths, not normal Error objects
// (e.g. a database/HTTP error may also carry a `code` field).
const beforeSend = <Event>(
    event: Event,
    { originalException }: { originalException?: unknown }
): Event | null => {
    if (
        originalException instanceof Error &&
        originalException.name === 'TRPCError' &&
        'code' in originalException &&
        typeof originalException.code === 'string' &&
        isExpectedTrpcCode(originalException.code)
    ) {
        return null;
    }

    return event;
};

type LambdaSentryOptions<Integration> = {
    dsn: string;
    environment: string;
    enabled: boolean;
    tracesSampleRate: number;
    beforeSend: typeof beforeSend;
    defaultIntegrations?: false;
    integrations?: Integration[];
};

type LambdaSentry<Integration> = {
    AWSLambda: { init: (options: LambdaSentryOptions<Integration>) => void };
    Integrations: {
        Console: new () => Integration;
        Http: new (options: { tracing: true }) => Integration;
        ContextLines: new () => Integration;
        Mongo: new () => Integration;
    };
};

/** Configure Lambda telemetry after its stage config and runtime secrets have loaded. */
export const initBackendSentry = <Integration>(
    sentry: LambdaSentry<Integration> & TrpcCapture,
    { mongo = false, env = process.env }: { mongo?: boolean; env?: NodeJS.ProcessEnv } = {}
): { handleTrpcError: (options: TrpcErrorOptions) => void } => {
    const environment = env.SENTRY_ENV || 'local';
    const isProduction =
        Boolean(env.AWS_LAMBDA_FUNCTION_NAME) &&
        env.IS_OFFLINE !== 'true' &&
        env.LAMBDA_STAGE === 'production' &&
        (environment === 'production' || environment.endsWith('-production'));
    const dsn = isProduction ? env.SENTRY_DSN?.trim() || '' : '';
    const enabled = Boolean(dsn);

    // Explicit empty DSN and zero sampling prevent the SDK from falling back to
    // SENTRY_DSN/SENTRY_TRACES_SAMPLE_RATE outside production.
    sentry.AWSLambda.init({
        dsn,
        environment,
        enabled,
        tracesSampleRate: enabled ? 0.01 : 0,
        beforeSend,
        ...(enabled
            ? {
                  integrations: [
                      new sentry.Integrations.Console(),
                      new sentry.Integrations.Http({ tracing: true }),
                      new sentry.Integrations.ContextLines(),
                      ...(mongo ? [new sentry.Integrations.Mongo()] : []),
                  ],
              }
            : { defaultIntegrations: false }),
    });

    return { handleTrpcError: options => handleTrpcError(sentry, options) };
};
