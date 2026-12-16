import serverlessHttp from 'serverless-http';
import * as Sentry from '@sentry/serverless';
import { initBackendSentry } from '@learncard/helpers/backend-sentry';

import xApiApp from './src/xapi';
import { toServerlessApplication } from './src/helpers/serverlessApplication';

initBackendSentry(Sentry, { mongo: true });

export const xApiHandler = Sentry.AWSLambda.wrapHandler(
    serverlessHttp(toServerlessApplication(xApiApp))
);
