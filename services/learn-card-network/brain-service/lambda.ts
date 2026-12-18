import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import {
    bootstrapLambda,
    CORS_PREFLIGHT_RESPONSE,
    isCorsPreflight,
} from '@learncard/service-config';
import type * as LambdaApplication from './lambdaApp';

import { base, stages } from './src/config/stageConfig';

type LambdaApp = typeof LambdaApplication;

const getApplication = bootstrapLambda<LambdaApp>({
    base,
    stages,
    stage: process.env.AWS_LAMBDA_FUNCTION_NAME
        ? process.env.LAMBDA_STAGE
        : process.env.CONFIG_STAGE,
    // Stage configuration must be installed before importing database-bound modules.
    importApp: () => import('./lambdaApp'),
});

let migrationReadiness: Promise<void> | undefined;
const ensureMigrationReady = async () => {
    if (!migrationReadiness) {
        const migration = import('./src/helpers/consentflow-legacy-migration.helpers').then(
            ({ migrateLegacyConsentFlowContracts }) => migrateLegacyConsentFlowContracts()
        );
        migrationReadiness = migration;
        migration.catch(() => {
            if (migrationReadiness === migration) migrationReadiness = undefined;
        });
    }
    await migrationReadiness;
};

const getReadyApplication = async () => {
    const application = await getApplication();
    await ensureMigrationReady();
    return application;
};

const PREFLIGHT_RESPONSE: APIGatewayProxyStructuredResultV2 = CORS_PREFLIGHT_RESPONSE;

// API Gateway routes OPTIONS to these handlers (ANY routes). Answer preflights here, before the
// secrets bundle, app import and migration check, with the same response lambdaApp returns.
const OPENAPI_PREFLIGHT_RESPONSE: APIGatewayProxyStructuredResultV2 = {
    statusCode: 204,
    headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    },
};

export const trpcHandler = async (...args: Parameters<LambdaApp['trpcHandler']>) =>
    isCorsPreflight(args[0])
        ? PREFLIGHT_RESPONSE
        : (await getReadyApplication()).trpcHandler(...args);

export const openApiHandler = async (...args: Parameters<LambdaApp['openApiHandler']>) =>
    isCorsPreflight(args[0])
        ? OPENAPI_PREFLIGHT_RESPONSE
        : (await getReadyApplication()).openApiHandler(...args);

export const _trpcHandler = async (...args: Parameters<LambdaApp['_trpcHandler']>) =>
    (await getReadyApplication())._trpcHandler(...args);

export const _openApiHandler = async (...args: Parameters<LambdaApp['_openApiHandler']>) =>
    (await getReadyApplication())._openApiHandler(...args);

export const swaggerUiHandler = async (...args: Parameters<LambdaApp['swaggerUiHandler']>) =>
    (await getReadyApplication()).swaggerUiHandler(...args);

export const skillsViewerHandler = async (...args: Parameters<LambdaApp['skillsViewerHandler']>) =>
    (await getReadyApplication()).skillsViewerHandler(...args);

export const statusListsHandler = async (...args: Parameters<LambdaApp['statusListsHandler']>) =>
    (await getReadyApplication()).statusListsHandler(...args);

export const credentialRefreshHandler = async (
    ...args: Parameters<LambdaApp['credentialRefreshHandler']>
) => (await getReadyApplication()).credentialRefreshHandler(...args);

export const inboxQueueWorker = async (...args: Parameters<LambdaApp['inboxQueueWorker']>) =>
    (await getReadyApplication()).inboxQueueWorker(...args);

export const inboxQueueDispatcher = async (
    ...args: Parameters<LambdaApp['inboxQueueDispatcher']>
) => (await getReadyApplication()).inboxQueueDispatcher(...args);

export const inboxDeadLetterWorker = async (
    ...args: Parameters<LambdaApp['inboxDeadLetterWorker']>
) => (await getReadyApplication()).inboxDeadLetterWorker(...args);

export const notificationsWorker = async (...args: Parameters<LambdaApp['notificationsWorker']>) =>
    (await getReadyApplication()).notificationsWorker(...args);

export const campaignDispatchWorker = async (
    ...args: Parameters<LambdaApp['campaignDispatchWorker']>
) => (await getReadyApplication()).campaignDispatchWorker(...args);

export const inboxMaintenanceHandler = async (
    ...args: Parameters<LambdaApp['inboxMaintenanceHandler']>
) => (await getReadyApplication()).inboxMaintenanceHandler(...args);

export const campaignUnsubscribeHandler = async (
    ...args: Parameters<LambdaApp['campaignUnsubscribeHandler']>
) => (await getReadyApplication()).campaignUnsubscribeHandler(...args);

export const hcpAuthHandler = async (...args: Parameters<LambdaApp['hcpAuthHandler']>) =>
    (await getReadyApplication()).hcpAuthHandler(...args);

export const recognitionOAuthHandler = async (
    ...args: Parameters<LambdaApp['recognitionOAuthHandler']>
) => (await getReadyApplication()).recognitionOAuthHandler(...args);
