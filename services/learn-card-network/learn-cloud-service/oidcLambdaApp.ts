import serverlessHttp from 'serverless-http';
import * as Sentry from '@sentry/serverless';
import { initBackendSentry } from '@learncard/helpers/backend-sentry';

import oidcApp from './src/oidc';
import { toServerlessApplication } from './src/helpers/serverlessApplication';

initBackendSentry(Sentry, { mongo: true });

export const oidcHandler = Sentry.AWSLambda.wrapHandler(
    serverlessHttp(toServerlessApplication(oidcApp))
);
