import serverlessHttp from 'serverless-http';
import * as Sentry from '@sentry/serverless';
import { initBackendSentry } from '@learncard/helpers/backend-sentry';

import didWebApp from './src/dids';
import { toServerlessApplication } from './src/helpers/serverlessApplication';

initBackendSentry(Sentry, { mongo: true });

export const didWebHandler = Sentry.AWSLambda.wrapHandler(
    serverlessHttp(toServerlessApplication(didWebApp))
);
