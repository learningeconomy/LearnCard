import { describe, expect, it, vi } from 'vitest';
import { initTRPC, TRPCError } from '@trpc/server';
import { fetchRequestHandler } from '@trpc/server/adapters/fetch';

import { initBackendSentry } from '../src/backend-sentry';

const production = {
    AWS_LAMBDA_FUNCTION_NAME: 'learncard-production-api',
    LAMBDA_STAGE: 'production',
    SENTRY_ENV: 'lcn-production',
    SENTRY_DSN: 'https://public@sentry.example/1',
    SENTRY_TRACES_SAMPLE_RATE: '1',
};

const setup = (env: NodeJS.ProcessEnv = production) => {
    class Integration {}

    const init = vi.fn<Parameters<typeof initBackendSentry<Integration>>[0]['AWSLambda']['init']>();
    const setHttpStatus = vi.fn();
    const captureException = vi.fn();
    const { handleTrpcError } = initBackendSentry(
        {
            AWSLambda: { init },
            Integrations: {
                Console: Integration,
                Http: Integration,
                ContextLines: Integration,
                Mongo: Integration,
            },
            captureException,
            getActiveTransaction: () => ({ setHttpStatus }),
        },
        { env }
    );

    return { handleTrpcError, captureException, setHttpStatus, options: init.mock.calls[0]![0] };
};

describe('backend Lambda Sentry isolation', () => {
    it.each(['lcn-production', 'learn-cloud-production', 'lca-api-production'])(
        'preserves the production DSN, environment and 1%% trace sampling for %s',
        environment => {
            const { options } = setup({ ...production, SENTRY_ENV: environment });
            expect(options).toMatchObject({
                dsn: production.SENTRY_DSN,
                environment,
                enabled: true,
                tracesSampleRate: 0.01,
            });
        }
    );

    it.each([
        { LAMBDA_STAGE: 'dev' },
        { LAMBDA_STAGE: 'staging', SENTRY_ENV: 'lcn-staging' },
        { IS_OFFLINE: 'true' },
        { AWS_LAMBDA_FUNCTION_NAME: undefined, CONFIG_STAGE: 'production' },
        { LAMBDA_STAGE: undefined },
        { SENTRY_ENV: 'lcn-staging' },
        { SENTRY_ENV: undefined },
        { SENTRY_DSN: undefined },
    ])('does not allow fallback telemetry for %o', overrides => {
        const { options } = setup({ ...production, ...overrides });
        expect(options).toMatchObject({ dsn: '', enabled: false, tracesSampleRate: 0 });
    });
});

describe('backend tRPC error telemetry', () => {
    it.each([
        ['UNAUTHORIZED', 401],
        ['BAD_REQUEST', 400],
        ['CONFLICT', 409],
        ['TOO_MANY_REQUESTS', 429],
        ['TIMEOUT', 408],
    ] as const)(
        'keeps %s responses and trace status, without an error event',
        async (code, status) => {
            const { handleTrpcError, setHttpStatus, captureException } = setup();
            const t = initTRPC.context<{ user: { isChallengeValid: boolean } }>().create();
            const router = t.router({
                route: t.procedure.query(() => {
                    throw new TRPCError({ code });
                }),
            });
            const response = await fetchRequestHandler({
                endpoint: '/trpc',
                req: new Request('https://local.test/trpc/route'),
                router,
                createContext: () => ({ user: { isChallengeValid: true } }),
                onError: handleTrpcError,
            });

            expect(response.status).toBe(status);
            expect(setHttpStatus).toHaveBeenCalledWith(status);
            expect(captureException).not.toHaveBeenCalled();
        }
    );

    it.each([
        ['INTERNAL_SERVER_ERROR', 500],
        ['NOT_IMPLEMENTED', 501],
        ['BAD_GATEWAY', 502],
        ['SERVICE_UNAVAILABLE', 503],
        ['GATEWAY_TIMEOUT', 504],
        ['FUTURE_TRPC_CODE', 500],
        ['toString', 500],
    ] as const)(
        'groups %s by code and route without modifying the error or sending context',
        (code, status) => {
            const { handleTrpcError, captureException, setHttpStatus, options } = setup();
            const error = new TRPCError({
                code: code as TRPCError['code'],
                message: 'Dynamic incident detail',
            });
            const stack = error.stack;
            const request = { error, path: 'contracts.consent', ctx: { secret: 'private' } };

            handleTrpcError(request);

            expect(captureException).toHaveBeenCalledExactlyOnceWith(error, {
                fingerprint: ['trpc', code, 'contracts.consent'],
                level: 'error',
            });
            expect(error.name).toBe('TRPCError');
            expect(error.stack).toBe(stack);
            expect(setHttpStatus).toHaveBeenCalledWith(status);
            const event = { event_id: 'synthetic' };
            expect(options.beforeSend(event, { originalException: error })).toBe(event);
        }
    );

    it('drops expected tRPC errors from secondary capture paths without hiding other failures', () => {
        const { options } = setup();
        const event = { event_id: 'synthetic' };
        const unauthorized = new TRPCError({ code: 'UNAUTHORIZED' });
        const rateLimited = new TRPCError({ code: 'TOO_MANY_REQUESTS' });
        const internal = new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
        const unrelated = Object.assign(new Error('upstream failure'), { code: 'FORBIDDEN' });

        expect(options.beforeSend(event, { originalException: unauthorized })).toBeNull();
        expect(options.beforeSend(event, { originalException: rateLimited })).toBeNull();
        expect(options.beforeSend(event, { originalException: internal })).toBe(event);
        expect(options.beforeSend(event, { originalException: unrelated })).toBe(event);
        expect(options.beforeSend(event, {})).toBe(event);
    });
});
