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

export const _trpcHandler = async (...args: Parameters<LambdaApp['_trpcHandler']>) =>
    (await getApplication())._trpcHandler(...args);

export const _openApiHandler = async (...args: Parameters<LambdaApp['_openApiHandler']>) =>
    (await getApplication())._openApiHandler(...args);

export const shareContentHandler = async (...args: Parameters<LambdaApp['shareContentHandler']>) =>
    (await getApplication()).shareContentHandler(...args);

export const swaggerUiHandler = async (...args: Parameters<LambdaApp['swaggerUiHandler']>) =>
    (await getApplication()).swaggerUiHandler(...args);
