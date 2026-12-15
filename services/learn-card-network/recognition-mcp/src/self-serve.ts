import { createHmac } from 'node:crypto';

import { createRecognitionMcpApp } from './app';
import { RECOGNITION_DRAFT_SCOPE } from './auth';
import { createRecognitionBrain } from './brain';
import { parseRecognitionEndpoint } from './endpoint';
import { createStagingTokenVerifier } from './staging-token';

const STAGING_BRAIN_URL = 'https://staging.network.learncard.com/trpc';
const STAGING_SITE_ORIGIN = 'https://staging.learncard.ai';
const STAGING_ISSUER = new URL('/recognition/oauth', STAGING_BRAIN_URL).href;
const OAUTH_GRANT_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const BROKER_KEY = /^[a-zA-Z0-9_-]{43}$/u;

export type RecognitionSelfServeConfig = {
    resourceUrl: string;
    issuerUrl: string;
    jwksUrl: string;
    brainUrl: string;
    siteOrigin: string;
    brokerKey: Buffer;
};

export const readRecognitionSelfServeConfig = (
    env: NodeJS.ProcessEnv
): RecognitionSelfServeConfig => {
    const resourceUrl = env.RECOGNITION_RESOURCE_URL;
    const issuerUrl = env.RECOGNITION_OAUTH_ISSUER_URL;
    const jwksUrl = env.RECOGNITION_OAUTH_JWKS_URL;
    const encodedKey = env.RECOGNITION_OAUTH_BROKER_KEY;

    if (!resourceUrl || /\s/u.test(resourceUrl)) {
        throw new TypeError('Set RECOGNITION_RESOURCE_URL to a dedicated HTTPS origin');
    }
    const resource = parseRecognitionEndpoint(resourceUrl, 'Recognition resource');
    if (
        resource.protocol !== 'https:' ||
        resource.pathname !== '/' ||
        resource.origin === new URL(STAGING_ISSUER).origin
    ) {
        throw new TypeError('Set RECOGNITION_RESOURCE_URL to a dedicated HTTPS origin');
    }
    if (issuerUrl !== STAGING_ISSUER || jwksUrl !== `${issuerUrl}/jwks.json`) {
        throw new TypeError('Set the staging Brain Recognition OAuth issuer and JWKS URLs');
    }
    if (!encodedKey || !BROKER_KEY.test(encodedKey)) {
        throw new TypeError('Set RECOGNITION_OAUTH_BROKER_KEY to a 32-byte base64url key');
    }
    const brokerKey = Buffer.from(encodedKey, 'base64url');
    if (brokerKey.length !== 32 || brokerKey.toString('base64url') !== encodedKey) {
        throw new TypeError('Set RECOGNITION_OAUTH_BROKER_KEY to a 32-byte base64url key');
    }

    return {
        resourceUrl: resource.href,
        issuerUrl,
        jwksUrl,
        brainUrl: STAGING_BRAIN_URL,
        siteOrigin: STAGING_SITE_ORIGIN,
        brokerKey,
    };
};

export const createRecognitionSelfServeApp = ({
    brokerKey,
    brainUrl,
    siteOrigin,
    ...tokenConfig
}: RecognitionSelfServeConfig) => {
    const brain = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async ({ grantId, clientId }) => {
            if (!OAUTH_GRANT_ID.test(grantId)) return null;
            const mac = createHmac('sha256', brokerKey)
                .update(JSON.stringify([grantId, clientId]))
                .digest('base64url');
            return `lc-recognition-oauth.${grantId}.${mac}`;
        },
    });
    const verifyToken = createStagingTokenVerifier(tokenConfig);

    return createRecognitionMcpApp({
        auth: {
            issuerUrl: tokenConfig.issuerUrl,
            resourceUrl: tokenConfig.resourceUrl,
            externalAuthorizationServer: true,
            allowPersonalSend: true,
            authorizePath: '/authorize',
            tokenPath: '/token',
            getClient: async () => undefined,
            verifyOAuthAccessToken: async token => {
                const claims = await verifyToken(token);
                return claims?.scopes.length === 1 && claims.scopes[0] === RECOGNITION_DRAFT_SCOPE
                    ? claims
                    : null;
            },
            resolveGrant: ({ subject, ...binding }) => brain.resolveGrant(binding, subject),
        },
        brain,
        batchReview: { brain, siteOrigin },
        personalSend: { siteOrigin },
    });
};
