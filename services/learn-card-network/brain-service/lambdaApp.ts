import serverlessHttp from 'serverless-http';
import type {
    Context,
    APIGatewayProxyResultV2,
    APIGatewayProxyEventV2,
    SQSBatchResponse,
    SQSHandler,
} from 'aws-lambda';
import { awsLambdaRequestHandler } from '@trpc/server/adapters/aws-lambda';
import * as Sentry from '@sentry/serverless';

import { appRouter, createContext } from './src/app';
import { createHcpAuthApp, hcpLambdaRequest } from './src/hcp';
import { getRecognitionOAuthServer } from './src/recognition/oauth/runtime';
import { publicShareLinkCacheControlHeaders } from './src/routes';
import { deliverQueuedNotification } from './src/helpers/notificationQueue.helpers';
import { processCampaignDispatchJob } from './src/helpers/campaign-queue.helpers';
import { startSkillEmbeddingBackfill } from './src/helpers/skill-embedding.helpers';
import { createOpenApiAwsLambdaHandler } from './src/helpers/shim';
import {
    createTrpcErrorHandler,
    sentryBeforeSend,
    getTracesSampleRate,
} from './src/helpers/sentry.helpers';
import { environment } from './src/config/environment';
import { toServerlessApplication } from './src/helpers/serverlessApplication';
import { runInboxMaintenance } from './src/helpers/inbox-maintenance.helpers';
import { purgeExpiredIntegrationEvents } from './src/helpers/integration-events.helpers';
import { expireContractRequestInvites } from './src/helpers/contract-request-invites.helpers';
import {
    inboxBatchResponseMeta,
    withInboxBatchBodyLimit,
} from './src/helpers/inbox-batch-http.helpers';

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
    ],
});

startSkillEmbeddingBackfill().catch(err =>
    console.error('Skill embedding backfill startup error:', err)
);

const handleTrpcError = createTrpcErrorHandler(Object.keys(appRouter._def.procedures));

type HttpHandler = ReturnType<typeof serverlessHttp>;

// Each of these apps is served by its own function, but this module is shared by every
// function, so import and build each app on its function's first request. Otherwise the
// tRPC handler's cold start pays for all of them. A failed import isn't retried: the
// bundler caches a failed module evaluation, so re-importing couldn't recover.
const lazyHttpHandler = (load: () => Promise<HttpHandler>): HttpHandler => {
    let handler: Promise<HttpHandler> | undefined;
    return async (event, context) => (await (handler ??= load()))(event, context);
};

// ./src/openapi also builds the whole OpenAPI document (every route's zod schemas) on load.
export const swaggerUiHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/openapi');
    return serverlessHttp(toServerlessApplication(app), { basePath: '/docs' });
});

export const skillsViewerHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/skills-viewer');
    return serverlessHttp(toServerlessApplication(app));
});

export const statusListsHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/status-lists');
    return serverlessHttp(toServerlessApplication(app));
});

// Passing the Fastify instance selects serverless-http's inject adapter, which
// drops the API Gateway source address. The HTTP server path preserves it.
export const credentialRefreshHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/credential-refresh');
    const proxy = serverlessHttp(toServerlessApplication(app.server));
    return async (event, context) => {
        await app.ready();
        return proxy(event, context);
    };
});

// LC-2464: HCP OAuth AS + MCP for auth.<tenant> hosts. Built on first request so a bad
// HCP config fails that function's requests, not every handler's cold start.
let hcpAuthProxy: ReturnType<typeof serverlessHttp> | undefined;
export const hcpAuthHandler: ReturnType<typeof serverlessHttp> = async (event, context) => {
    hcpAuthProxy ??= serverlessHttp(createHcpAuthApp(), { request: hcpLambdaRequest });
    return hcpAuthProxy(event, context);
};

let recognitionOAuthProxy: ReturnType<typeof serverlessHttp> | undefined;
export const recognitionOAuthHandler: ReturnType<typeof serverlessHttp> = async (
    event,
    context
) => {
    const oauth = getRecognitionOAuthServer();
    if (!oauth) return { statusCode: 404, body: '' };
    recognitionOAuthProxy ??= serverlessHttp(oauth.app);
    return recognitionOAuthProxy(event, context);
};

export const campaignUnsubscribeHandler = lazyHttpHandler(async () => {
    const { default: app } = await import('./src/campaign-unsubscribe');
    const proxy = serverlessHttp(toServerlessApplication(app.server));
    return async (event, context) => {
        await app.ready();
        return proxy(event, context);
    };
});

export const _openApiHandler = createOpenApiAwsLambdaHandler({
    router: appRouter,
    responseMeta: meta => {
        return {
            ...inboxBatchResponseMeta(meta),
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
                'Access-Control-Allow-Headers': 'Authorization, Content-Type',
                'Access-Control-Expose-Headers': 'X-Request-Id',
                ...publicShareLinkCacheControlHeaders(meta.paths),
            },
        };
    },
    createContext,
    onError: handleTrpcError,
});

export const _trpcHandler = withInboxBatchBodyLimit(
    awsLambdaRequestHandler({
        allowMethodOverride: true,
        router: appRouter,
        createContext,
        onError: handleTrpcError,
        responseMeta: ({ paths }) => {
            return {
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Methods': '*',
                    'Access-Control-Allow-Headers': 'authorization',
                    'Access-Control-Expose-Headers': 'X-Request-Id',
                    ...publicShareLinkCacheControlHeaders(paths),
                },
            };
        },
    }),
    'trpc'
);

export const openApiHandler = Sentry.AWSLambda.wrapHandler(
    async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyResultV2> => {
        if (event.requestContext.http.method === 'OPTIONS') {
            return {
                statusCode: 204,
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
                    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
                    'Access-Control-Expose-Headers': 'X-Request-Id',
                    'X-Request-Id': event.requestContext.requestId,
                },
            };
        }

        return _openApiHandler(event, context);
    }
);

export const trpcHandler = Sentry.AWSLambda.wrapHandler(
    async (event: APIGatewayProxyEventV2, context: Context): Promise<APIGatewayProxyResultV2> => {
        if (event.requestContext.http.method === 'OPTIONS') {
            return {
                statusCode: 200,
                headers: {
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Allow-Headers': '*',
                    'Access-Control-Allow-Methods': '*',
                    'Access-Control-Expose-Headers': 'X-Request-Id',
                    'X-Request-Id': event.requestContext.requestId,
                },
            };
        }

        const result = await _trpcHandler(event, context);
        return {
            ...result,
            headers: {
                ...result.headers,
                'Access-Control-Expose-Headers': 'X-Request-Id',
                'X-Request-Id': event.requestContext.requestId,
            },
        };
    }
);

export const inboxQueueWorker: SQSHandler = Sentry.AWSLambda.wrapHandler(async event => {
    const { processInboxQueueMessage } = await import('./src/helpers/inbox-queue.helpers');
    const batchItemFailures = [];
    for (const record of event.Records) {
        try {
            await processInboxQueueMessage(record.body);
        } catch {
            console.error('Inbox worker message failed', { messageId: record.messageId });
            batchItemFailures.push({ itemIdentifier: record.messageId });
        }
    }
    return { batchItemFailures } satisfies SQSBatchResponse;
});

export const inboxQueueDispatcher = Sentry.AWSLambda.wrapHandler(
    async (_event: unknown, context: Context): Promise<void> => {
        const { dispatchInboxJobs } = await import('./src/helpers/inbox-queue.helpers');
        // Share one clock across publication and recovery, retaining five seconds for shutdown.
        const deadline = Date.now() + Math.max(0, context.getRemainingTimeInMillis() - 5_000);
        await dispatchInboxJobs(deadline);
    }
);

export const inboxDeadLetterWorker: SQSHandler = Sentry.AWSLambda.wrapHandler(async event => {
    const { processInboxDeadLetter } = await import('./src/helpers/inbox-queue.helpers');
    const batchItemFailures = [];
    for (const record of event.Records) {
        try {
            await processInboxDeadLetter(record.body);
        } catch {
            console.error('Inbox dead-letter processing failed', { messageId: record.messageId });
            batchItemFailures.push({ itemIdentifier: record.messageId });
        }
    }
    return { batchItemFailures } satisfies SQSBatchResponse;
});

export const notificationsWorker: SQSHandler = Sentry.AWSLambda.wrapHandler(async event => {
    const batchItemFailures = await Promise.all(
        event.Records.map(async record => {
            try {
                await deliverQueuedNotification(record.body);

                return undefined;
            } catch (error) {
                console.error('Notification queue record failed', {
                    messageId: record.messageId,
                    error,
                });

                return { itemIdentifier: record.messageId };
            }
        })
    );

    return {
        batchItemFailures: batchItemFailures.filter(
            (failure): failure is { itemIdentifier: string } => failure !== undefined
        ),
    } satisfies SQSBatchResponse;
});

export const campaignDispatchWorker: SQSHandler = Sentry.AWSLambda.wrapHandler(async event => {
    // batchSize=1; throwing lets SQS apply the construct's retry/DLQ policy.
    for (const record of event.Records) {
        await processCampaignDispatchJob(JSON.parse(record.body));
    }
});

export const inboxMaintenanceHandler = Sentry.AWSLambda.wrapHandler(async (): Promise<void> => {
    // Daily retention for the integration change feed. It must not block inbox maintenance.
    try {
        const purged = await purgeExpiredIntegrationEvents({ limit: 500, budgetMs: 120_000 });
        console.log('Integration event retention completed', purged);
    } catch {
        console.warn('integration_events: purge_pending');
    }

    const counts = await runInboxMaintenance();
    console.log('Universal Inbox maintenance completed', counts);

    // Same daily schedule. A failure here must not fail the inbox maintenance run.
    try {
        const expired = await expireContractRequestInvites();
        console.log('Contract request invite expiry completed', { expired });
    } catch {
        console.warn('contract_request_invite: expiry_pending');
    }
});
