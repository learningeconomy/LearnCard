import cache from '@cache';
import { environment, getRecognitionOAuthRuntimeEnvironment } from '@environment';

import { createCimdResolver } from '../../oauth/cimd';
import { createRedisKv, type OAuthKv } from '../../oauth/kv';
import { createRecognitionOAuthServer, type RecognitionOAuthServer } from './server';
import { createRecognitionSigner } from './signer';

export const readRecognitionBrokerKey = (
    settings = getRecognitionOAuthRuntimeEnvironment()
): Buffer | undefined => {
    if (!settings.RECOGNITION_OAUTH_ISSUER_URL || environment.LAMBDA_STAGE === 'production') {
        return;
    }
    const key = settings.RECOGNITION_OAUTH_BROKER_KEY;
    if (!key || !/^[A-Za-z0-9_-]{43}$/u.test(key)) {
        throw new Error('Set a 32-byte base64url RECOGNITION_OAUTH_BROKER_KEY');
    }
    const decoded = Buffer.from(key, 'base64url');
    if (decoded.toString('base64url') !== key) {
        throw new Error('Set a canonical RECOGNITION_OAUTH_BROKER_KEY');
    }
    return decoded;
};

export const getRecognitionOAuthKv = (): OAuthKv => {
    if (!cache.redis) throw new Error('Recognition OAuth needs shared Redis');
    return createRedisKv(cache.redis, 'recognition-oauth:');
};

export const isPersonalChatPilot = (
    clientId: string,
    profileId: string,
    settings = getRecognitionOAuthRuntimeEnvironment()
): boolean =>
    environment.LAMBDA_STAGE !== 'production' &&
    clientId === settings.RECOGNITION_PERSONAL_CHAT_CLIENT_ID &&
    profileId === settings.RECOGNITION_PERSONAL_CHAT_SENDER_PROFILE_ID;

let server: RecognitionOAuthServer | undefined;

export const getRecognitionOAuthServer = (): RecognitionOAuthServer | undefined => {
    const settings = getRecognitionOAuthRuntimeEnvironment();
    const issuerUrl = settings.RECOGNITION_OAUTH_ISSUER_URL;
    if (!issuerUrl || !readRecognitionBrokerKey(settings)) return;
    if (server) return server;

    const resourceUrl = settings.RECOGNITION_RESOURCE_URL;
    const siteUrl = settings.RECOGNITION_SITE_URL;
    const signingKey = settings.RECOGNITION_OAUTH_SIGNING_KEY;
    if (!resourceUrl || !siteUrl || !signingKey) {
        throw new Error(
            'Set the Recognition resource, LearnCard site, and dedicated staging signer'
        );
    }
    const kv = getRecognitionOAuthKv();
    server = createRecognitionOAuthServer({
        issuerUrl,
        resourceUrl,
        consentUrl: new URL('/recognition/connect', siteUrl).href,
        allowLoopbackConsent: !environment.LAMBDA_STAGE && environment.NODE_ENV !== 'production',
        signer: createRecognitionSigner(Buffer.from(signingKey, 'base64').toString('utf8')),
        kv,
        ...(settings.RECOGNITION_PERSONAL_CHAT_CLIENT_ID &&
            settings.RECOGNITION_PERSONAL_CHAT_SENDER_PROFILE_ID && {
                allowPersonalSendInChat: (clientId: string, _subject: string, profileId: string) =>
                    isPersonalChatPilot(clientId, profileId),
            }),
        cimd: createCimdResolver({ cache: kv, reservedIds: [issuerUrl, resourceUrl] }),
    });
    return server;
};
