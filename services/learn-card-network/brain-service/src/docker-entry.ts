import './config/applyDockerStageConfig';

import { dispatchContractEvents } from '@helpers/contract-events.helpers';
import {
    purgeExpiredIntegrationEvents,
    runIntegrationEventPass,
} from '@helpers/integration-events.helpers';
import { runConsentFlowDeadlinePass } from '@helpers/consentflow-deadline.helpers';
import {
    deliverContractRequestInvites,
    expireContractRequestInvites,
} from '@helpers/contract-request-invites.helpers';
import { configureInboxBatchBodyLimit } from '@helpers/inbox-batch-http.helpers';
import { environment } from '@environment';
import Fastify from 'fastify';
import fastifyCors from '@fastify/cors';
import { fastifyTRPCPlugin } from '@trpc/server/adapters/fastify';
import type { FastifyTRPCPluginOptions } from '@trpc/server/adapters/fastify';
import { fastifyTRPCOpenApiPlugin } from 'trpc-to-openapi';
import type { CreateOpenApiFastifyPluginOptions } from 'trpc-to-openapi';
import {
    SQSClient,
    CreateQueueCommand,
    ReceiveMessageCommand,
    DeleteMessageCommand,
} from '@aws-sdk/client-sqs';

import { migrateLegacyConsentFlowContracts } from '@helpers/consentflow-legacy-migration.helpers';
import { neogma } from '@instance';
import { modelSchemaInitialization, waitForModelIndexes } from '@models';
import { ensureHcpOAuthSchema, ensureHcpV1Schema } from './hcp';
import { initializeDockerGraph } from '@helpers/docker-graph-startup.helpers';
import { appRouter, type AppRouter, createContext } from './app';
import { publicShareLinkCacheControlHeaders } from './routes';
import { registerPublicShareLinkNoStore } from './public-share-link-http';
import { openApiDocument } from './openapi';
import { inboxBatchResponseMeta } from './helpers/inbox-batch-http.helpers';
import { didFastifyPlugin } from './dids';
import { skillsViewerFastifyPlugin } from './skills-viewer';
import { statusListsFastifyPlugin } from './status-lists';
import { campaignUnsubscribeFastifyPlugin } from './campaign-unsubscribe';
import { credentialRefreshFastifyPlugin } from './credential-refresh';
import { deliverQueuedNotification } from '@helpers/notificationQueue.helpers';
import { startSkillEmbeddingBackfill } from '@helpers/skill-embedding.helpers';
import {
    createConsoleMaintenanceLogger,
    createShareLinkMaintenanceRuntime,
    createShareLinkMaintenanceScheduler,
    type ShareLinkMaintenanceScheduler,
} from '@helpers/share-link-maintenance';
import { maybeAutoSeedSkillFrameworks } from './seed/seedSkillFrameworks';

const server = Fastify({ routerOptions: { maxParamLength: 5000 } });

/**
 * The scheduled maintenance runtime is created only after the server is ready.
 * When its config is disabled/invalid it is inert, so no interval and no
 * graph/remote/signing dependency is initialized at all.
 */
let shareLinkMaintenanceScheduler: ShareLinkMaintenanceScheduler | null = null;
let contractEventTimer: ReturnType<typeof setTimeout> | null = null;
let contractEventPass: Promise<unknown> | null = null;
let contractEventsStopped = false;
let consentDeadlineTimer: NodeJS.Timeout | undefined;
let consentDeadlinePass: Promise<unknown> | null = null;
let consentDeadlineStopped = false;
let integrationEventPurgeTimer: NodeJS.Timeout | undefined;
let integrationEventPurgePass: Promise<unknown> | null = null;
let integrationEventPurgeStopped = false;
const INTEGRATION_EVENT_PURGE_INTERVAL_MS = 24 * 60 * 60_000;
// A run stays short so shutdown (which waits for it) fits an orchestrator's grace period.
const INTEGRATION_EVENT_PURGE_BUDGET_MS = 20_000;
const INTEGRATION_EVENT_PURGE_CONTINUE_MS = 60_000;
let inviteExpiryTimer: NodeJS.Timeout | undefined;
let inviteExpiryPass: Promise<unknown> | null = null;
let inviteExpiryStopped = false;

const runContractEventPass = (): void => {
    if (contractEventsStopped) return;
    contractEventPass = runIntegrationEventPass()
        .catch(() => {
            console.warn('integration_events: pass_failed');
        })
        .then(() => deliverContractRequestInvites())
        .catch(() => {
            console.warn('contract_request_invite: delivery_pending');
        })
        .then(() => dispatchContractEvents())
        .catch(() => {
            console.warn('contract_events: recovery_pending');
        })
        .finally(() => {
            contractEventPass = null;
            if (!contractEventsStopped)
                contractEventTimer = setTimeout(runContractEventPass, 60_000);
        });
};
const runConsentDeadlinePass = (): void => {
    if (consentDeadlineStopped) return;
    consentDeadlinePass = runConsentFlowDeadlinePass()
        .catch(() => {
            console.warn('consent_deadline: recovery_pending');
        })
        .finally(() => {
            consentDeadlinePass = null;
            if (!consentDeadlineStopped)
                consentDeadlineTimer = setTimeout(runConsentDeadlinePass, 60_000);
        });
};

// Docker has no daily maintenance Lambda, so feed retention runs on its own daily timer.
const runIntegrationEventPurgePass = (): void => {
    if (integrationEventPurgeStopped) return;
    let hasMore = false;

    integrationEventPurgePass = purgeExpiredIntegrationEvents({
        limit: 500,
        budgetMs: INTEGRATION_EVENT_PURGE_BUDGET_MS,
    })
        .then(summary => {
            hasMore = summary.hasMore;
        })
        .catch(() => {
            console.warn('integration_events: purge_pending');
        })
        .finally(() => {
            integrationEventPurgePass = null;
            // Work left over after a full budget continues soon instead of tomorrow.
            if (!integrationEventPurgeStopped)
                integrationEventPurgeTimer = setTimeout(
                    runIntegrationEventPurgePass,
                    hasMore
                        ? INTEGRATION_EVENT_PURGE_CONTINUE_MS
                        : INTEGRATION_EVENT_PURGE_INTERVAL_MS
                );
        });
};

/** Docker has no daily scheduler, so overdue contract request invites are expired hourly. */
const runInviteExpiryPass = (): void => {
    if (inviteExpiryStopped) return;
    inviteExpiryPass = expireContractRequestInvites()
        .catch(() => {
            console.warn('contract_request_invite: expiry_pending');
        })
        .finally(() => {
            inviteExpiryPass = null;
            if (!inviteExpiryStopped)
                inviteExpiryTimer = setTimeout(runInviteExpiryPass, 60 * 60_000);
        });
};

server.addHook('onClose', async () => {
    integrationEventPurgeStopped = true;
    clearTimeout(integrationEventPurgeTimer);
    await integrationEventPurgePass;
    inviteExpiryStopped = true;
    clearTimeout(inviteExpiryTimer);
    await inviteExpiryPass;
    contractEventsStopped = true;
    if (contractEventTimer) clearTimeout(contractEventTimer);
    await contractEventPass;
    await shareLinkMaintenanceScheduler?.stop();
    consentDeadlineStopped = true;
    clearTimeout(consentDeadlineTimer);
    await consentDeadlinePass;
});
// Register before either OpenAPI or tRPC registers its wildcard route. The hook raises the
// parser ceiling for those shared routes, then narrows it back to 4 MiB only for batch issuance.
// Registering this later would leave the already-created adapter routes at Fastify's 1 MiB limit.
configureInboxBatchBodyLimit(server);

server.addHook('onRequest', (request, _reply, done) => {
    type RawWithEmitter = typeof request.raw & {
        on?: (...args: unknown[]) => unknown;
        once?: (...args: unknown[]) => unknown;
        off?: (...args: unknown[]) => unknown;
        emit?: (...args: unknown[]) => unknown;
        removeListener?: (...args: unknown[]) => unknown;
    };

    const raw = request.raw as RawWithEmitter;
    const decorated = request as unknown as Record<string, unknown>;

    const ensureMethod = (method: 'on' | 'once' | 'off' | 'emit' | 'removeListener') => {
        if (typeof decorated[method] === 'function') return;

        if (typeof raw[method] === 'function') {
            decorated[method] = raw[method].bind(raw);
            return;
        }

        if (method === 'off' && typeof raw.removeListener === 'function') {
            decorated.off = raw.removeListener.bind(raw);
        }
    };

    ensureMethod('on');
    ensureMethod('once');
    ensureMethod('emit');
    ensureMethod('removeListener');
    ensureMethod('off');

    if (decorated.socket === undefined) decorated.socket = raw.socket as unknown;
    if (decorated.connection === undefined) decorated.connection = raw.connection as unknown;
    if (decorated.headers === undefined) decorated.headers = raw.headers as unknown;

    done();
});

server.register(fastifyCors);

server.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
        allowMethodOverride: true,
        router: appRouter,
        createContext,
        responseMeta: ({ paths }) => ({
            headers: publicShareLinkCacheControlHeaders(paths),
        }),
        onError({ path, error }) {
            // report to error monitoring
            console.error(`Error in tRPC handler on path '${path}':`, error);
        },
    } satisfies FastifyTRPCPluginOptions<AppRouter>['trpcOptions'],
});

server.register(fastifyTRPCOpenApiPlugin, {
    responseMeta: inboxBatchResponseMeta,
    basePath: '/api',
    router: appRouter,
    createContext,
    onError({ path, error }) {
        // report to error monitoring
        console.error(`Error in API handler on path '${path}':`, error);
    },
} satisfies CreateOpenApiFastifyPluginOptions<AppRouter>);

/**
 * LC-2187: the Fastify OpenAPI adapter has no `responseMeta` hook, so the
 * no-store contract for the anonymous public share-link routes is applied at
 * the adapter boundary itself. It never depends on a cache layer above.
 */
registerPublicShareLinkNoStore(server);

server.get('/docs/openapi.json', () => openApiDocument);

const SCALAR_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <title>LearnCloud Network API</title>
    <meta name="viewport" content="width=device-width, initial-scale=1" />
</head>
<body>
    <script id="api-reference" data-url="./docs/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
</body>
</html>`;

server.get('/docs', (_request, reply) => {
    return reply.type('text/html').send(SCALAR_HTML);
});

server.register(didFastifyPlugin);
server.register(skillsViewerFastifyPlugin);
server.register(statusListsFastifyPlugin);
server.register(credentialRefreshFastifyPlugin);
server.register(campaignUnsubscribeFastifyPlugin);

(async () => {
    try {
        // Do not compile the legacy backfill while this process is still creating
        // schema rules or Neo4j is populating their indexes. It remains mandatory
        // before accepting traffic, and is safe to retry if peer schema changes race it.
        await initializeDockerGraph({
            schemaInitialization: modelSchemaInitialization,
            waitForIndexes: waitForModelIndexes,
            migrateLegacyContracts: migrateLegacyConsentFlowContracts,
        });
        // HCP's own schema step, after the steps above so its DDL doesn't race the migration.
        // Required before serving: a failure stops startup instead of serving without it.
        await ensureHcpV1Schema();
        // The HCP OAuth client lock constraint: required before serving (a failure stops
        // startup, unlike the best-effort index list above), after the migration so the
        // DDL doesn't race it.
        await ensureHcpOAuthSchema();
        await server.listen({ host: '0.0.0.0', port: Number(environment.PORT || 3000) });

        try {
            await maybeAutoSeedSkillFrameworks(neogma.queryRunner.run.bind(neogma.queryRunner), {
                log: console,
            });
        } catch (error) {
            console.error('Skill framework auto-bootstrap failed', error);
        }

        try {
            await startSkillEmbeddingBackfill();
        } catch (error) {
            console.error('Skill embedding backfill failed', error);
        }

        contractEventTimer = setTimeout(runContractEventPass, 60_000);
        consentDeadlineTimer = setTimeout(runConsentDeadlinePass, 60_000);
        integrationEventPurgeTimer = setTimeout(runIntegrationEventPurgePass, 60_000);
        inviteExpiryTimer = setTimeout(runInviteExpiryPass, 60_000);

        // Explicit startup after readiness. Disabled/invalid config stays inert.
        const maintenanceRuntime = createShareLinkMaintenanceRuntime();

        if (maintenanceRuntime.resolution.status === 'enabled') {
            shareLinkMaintenanceScheduler = createShareLinkMaintenanceScheduler({
                runOnce: () => maintenanceRuntime.runOnce(),
                intervalMs: maintenanceRuntime.resolution.config.intervalMs,
                logger: createConsoleMaintenanceLogger(),
            });
            shareLinkMaintenanceScheduler.start();
        }
    } catch (err) {
        console.error(err);
        process.exit(1);
    }
})();

const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    console.log(`Received ${signal}; closing server and draining maintenance`);
    try {
        await server.close();
    } catch (error) {
        console.error('Server shutdown failed', error);
    }
    process.exit(0);
};

process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
});
process.once('SIGINT', () => {
    void shutdown('SIGINT');
});

const pollUrl = environment.NOTIFICATIONS_QUEUE_POLL_URL;

if (pollUrl) {
    (async () => {
        const parts = pollUrl.split('/');

        const queueName = parts.pop();
        const baseUrl = parts.join('/');

        const sqs = new SQSClient({
            apiVersion: 'latest',
            region: environment.AWS_REGION,
            endpoint: baseUrl,
        });

        await sqs.send(new CreateQueueCommand({ QueueName: queueName }));

        const receiveMessage = async () => {
            const command = new ReceiveMessageCommand({
                QueueUrl: pollUrl,
                MaxNumberOfMessages: 1,
                WaitTimeSeconds: 20,
            });

            const { Messages: messages } = await sqs.send(command);

            if (messages) {
                await Promise.all(
                    messages.map(async message => {
                        try {
                            await deliverQueuedNotification(message.Body ?? '');

                            const deleteCommand = new DeleteMessageCommand({
                                QueueUrl: pollUrl,
                                ReceiptHandle: message.ReceiptHandle,
                            });

                            return await sqs.send(deleteCommand);
                        } catch (error) {
                            console.error('Notification queue record failed', {
                                messageId: message.MessageId,
                                error,
                            });

                            return;
                        }
                    })
                );
            }
        };

        setInterval(receiveMessage, 10_000);
    })();
}
