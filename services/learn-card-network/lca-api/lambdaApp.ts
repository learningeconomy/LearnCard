import serverlessHttp from 'serverless-http';
import type { Context, APIGatewayProxyResultV2, APIGatewayProxyEventV2 } from 'aws-lambda';
import { awsLambdaRequestHandler } from '@trpc/server/adapters/aws-lambda';
import * as Sentry from '@sentry/serverless';

import { appRouter, createContext } from './src/app';
import { getEmptyLearnCard } from './src/helpers/learnCard.helpers';
import { createOpenApiAwsLambdaHandler } from './src/helpers/shim';
import {
    handleTrpcError,
    sentryBeforeSend,
    getTracesSampleRate,
} from './src/helpers/sentry.helpers';
import { environment } from './src/config/environment';
import { toServerlessApplication } from './src/helpers/serverlessApplication';
import { ensureUserKeysIndexes } from './src/models';
import { runEscrowHoldReminders } from './src/jobs/escrowHoldReminders';
import { runAccountDeletionRetry } from './src/jobs/accountDeletionRetry';
import { runTranscriptDeliveryReconciler } from './src/jobs/transcriptDeliveryReconciler';
import { runTranscriptIssuerRetry } from './src/jobs/transcriptIssuerRetry';
import { runEscrowBlobRewrap } from './src/jobs/escrowBlobRewrap';
import { checkEscrowRemoteConfig } from './src/services/escrow-enclave';
import { createRetryingOnce } from './src/helpers/retryingOnce';

checkEscrowRemoteConfig();

// Retry global startup (WASM + user-keys) without caching failures, and without
// letting an escrow migration reject unrelated calls.
const ensureStartup = createRetryingOnce(() =>
    Promise.all([
        getEmptyLearnCard(), // Load WASM in for better cold starts
        ensureUserKeysIndexes(),
    ])
);

// Start during init for faster first requests. API requests don't wait for it: createContext
// builds the DIDKit wallet on demand (shared with this prewarm), and requests already proceed
// when the user-keys index migration fails. Each request restarts it if a previous try failed.
const startStartup = () => {
    ensureStartup().catch(error => {
        console.error('lca-api startup failed; the next request retries', error);
    });
};
startStartup();

const isWarmupEvent = (event: APIGatewayProxyEventV2): boolean =>
    'source' in event && event.source === 'serverless-plugin-warmup';

Sentry.AWSLambda.init({
    dsn: environment.SENTRY_DSN,
    environment: environment.SENTRY_ENV,
    enabled: Boolean(environment.SENTRY_DSN),
    tracesSampleRate: getTracesSampleRate(),
    beforeSend: sentryBeforeSend,
    integrations: [
        new Sentry.Integrations.Console(),
        new Sentry.Integrations.Http({ tracing: true }),
        new Sentry.Integrations.ContextLines(),
        new Sentry.Integrations.Mongo(),
    ],
});

type HttpHandler = ReturnType<typeof serverlessHttp>;

// The Swagger UI and did:web apps are served by their own functions, but this module is
// shared by every function, so import and build each on its function's first request.
// A failed import isn't retried: the bundler caches a failed module evaluation.
const lazyHttpHandler = (load: () => Promise<HttpHandler>): HttpHandler => {
    let handler: Promise<HttpHandler> | undefined;
    return async (event, context) => (await (handler ??= load()))(event, context);
};

// ./src/openapi also builds the whole OpenAPI document (every route's zod schemas) on load.
export const swaggerUiHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/openapi');
    return serverlessHttp(toServerlessApplication(app), { basePath: '/docs' });
});

export const didWebHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/dids');
    return serverlessHttp(toServerlessApplication(app));
});

export const _openApiHandler = createOpenApiAwsLambdaHandler({
    router: appRouter,
    responseMeta: () => {
        return {
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
                'Access-Control-Allow-Headers': 'Authorization, Content-Type',
            },
        };
    },
    createContext,
    onError: handleTrpcError,
});

export const _trpcHandler = awsLambdaRequestHandler({
    router: appRouter,
    createContext,
    onError: handleTrpcError,
    responseMeta: () => {
        return {
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': '*',
                'Access-Control-Allow-Headers': 'authorization',
            },
        };
    },
});

export const openApiHandler = Sentry.AWSLambda.wrapHandler(
    async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyResultV2> => {
        startStartup();

        if (isWarmupEvent(event)) {
            console.log('[Warmup] Initializing LearnCard...');
            await getEmptyLearnCard();
            console.log('[Warmup] Done!');
            return 'All done! 😄';
        }

        if (event.requestContext.http.method === 'OPTIONS') {
            return {
                statusCode: 200,
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Headers': '*',
                    'Access-Control-Allow-Methods': '*',
                },
            };
        }

        return _openApiHandler(event, context);
    }
);

export const trpcHandler = Sentry.AWSLambda.wrapHandler(
    async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyResultV2> => {
        startStartup();

        if (isWarmupEvent(event)) {
            console.log('[Warmup] Initializing LearnCard...');
            await getEmptyLearnCard();
            console.log('[Warmup] Done!');
            return 'All done! 😄';
        }

        if (event.requestContext.http.method === 'OPTIONS') {
            return {
                statusCode: 200,
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Headers': '*',
                    'Access-Control-Allow-Methods': '*',
                },
            };
        }

        return _trpcHandler(event, context);
    }
);

// Scheduled (EventBridge) functions, not API-Gateway-triggered: they share
// ensureStartup with the handlers above; warmup/OPTIONS handling doesn't apply.
export const escrowHoldRemindersHandler = Sentry.AWSLambda.wrapHandler(async (): Promise<void> => {
    await ensureStartup();
    const counts = await runEscrowHoldReminders();
    console.log('[escrow-hold-reminders] completed', counts);
});

// P9.3: migrates escrow blobs off a retiring enclave key for accounts that
// never sign in again (P9.2 already covers accounts that do, on next login).
export const escrowBlobRewrapHandler = Sentry.AWSLambda.wrapHandler(async (): Promise<void> => {
    await ensureStartup();
    const counts = await runEscrowBlobRewrap();
    console.log('[escrow-blob-rewrap] completed', counts);
});

export const accountDeletionRetryHandler = Sentry.AWSLambda.wrapHandler(async (): Promise<void> => {
    await ensureStartup();
    const counts = await runAccountDeletionRetry();
    console.log('[account-deletion-retry] completed', counts);
});

// Alerts on transcripts the server linked to a delivery that no wallet has claimed yet.
export const transcriptDeliveryReconcilerHandler = Sentry.AWSLambda.wrapHandler(
    async (): Promise<void> => {
        await ensureStartup();
        const counts = await runTranscriptDeliveryReconciler();
        console.log('[transcript-delivery-reconciler] completed', counts);
    }
);

// Re-sends transcript requests whose issuer was unreachable or busy (bounded attempts).
export const transcriptIssuerRetryHandler = Sentry.AWSLambda.wrapHandler(
    async (): Promise<void> => {
        await ensureStartup();
        const counts = await runTranscriptIssuerRetry();
        console.log('[transcript-issuer-retry] completed', counts);
    }
);
