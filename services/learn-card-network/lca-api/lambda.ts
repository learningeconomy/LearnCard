import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';
import {
    bootstrapLambda,
    CORS_PREFLIGHT_RESPONSE,
    isCorsPreflight,
} from '@learncard/service-config';

import { base, stages } from './src/config/stageConfig';

type LambdaApp = typeof import('./lambdaApp');

const getApplication = bootstrapLambda<LambdaApp>({
    base,
    stages,
    stage: process.env.AWS_LAMBDA_FUNCTION_NAME
        ? process.env.LAMBDA_STAGE
        : process.env.CONFIG_STAGE,
    importApp: () => import('./lambdaApp'),
});

const PREFLIGHT_RESPONSE: APIGatewayProxyStructuredResultV2 = CORS_PREFLIGHT_RESPONSE;

// API Gateway routes OPTIONS to these handlers (ANY routes). Answer preflights here, before the
// secrets bundle and app import, with the same response lambdaApp returns.
export const trpcHandler = async (...args: Parameters<LambdaApp['trpcHandler']>) =>
    isCorsPreflight(args[0]) ? PREFLIGHT_RESPONSE : (await getApplication()).trpcHandler(...args);

export const openApiHandler = async (...args: Parameters<LambdaApp['openApiHandler']>) =>
    isCorsPreflight(args[0])
        ? PREFLIGHT_RESPONSE
        : (await getApplication()).openApiHandler(...args);

export const swaggerUiHandler = async (...args: Parameters<LambdaApp['swaggerUiHandler']>) =>
    (await getApplication()).swaggerUiHandler(...args);

export const didWebHandler = async (...args: Parameters<LambdaApp['didWebHandler']>) =>
    (await getApplication()).didWebHandler(...args);

// Preserve the local/offline handler name without importing the full API for OIDC.
export { handler as oidcHandler } from './oidcLambda';

// Scheduled (EventBridge) escrow jobs share the API bootstrap: they need Mongo/Postmark from the bundle.
export const escrowHoldRemindersHandler = async (
    ...args: Parameters<LambdaApp['escrowHoldRemindersHandler']>
) => (await getApplication()).escrowHoldRemindersHandler(...args);

export const escrowBlobRewrapHandler = async (
    ...args: Parameters<LambdaApp['escrowBlobRewrapHandler']>
) => (await getApplication()).escrowBlobRewrapHandler(...args);

export const accountDeletionRetryHandler = async (
    ...args: Parameters<LambdaApp['accountDeletionRetryHandler']>
) => (await getApplication()).accountDeletionRetryHandler(...args);

export const transcriptDeliveryReconcilerHandler = async (
    ...args: Parameters<LambdaApp['transcriptDeliveryReconcilerHandler']>
) => (await getApplication()).transcriptDeliveryReconcilerHandler(...args);

export const transcriptIssuerRetryHandler = async (
    ...args: Parameters<LambdaApp['transcriptIssuerRetryHandler']>
) => (await getApplication()).transcriptIssuerRetryHandler(...args);
