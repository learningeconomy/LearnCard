import { createHmac } from 'node:crypto';

import { getDidWeb } from '@learncard/helpers';
import {
    RecognitionDraftInputValidator,
    RecognitionPersonalArtworkOriginValidator,
} from '@learncard/types';

import { createRecognitionMcpApp } from './app';
import { RECOGNITION_DRAFT_SCOPE } from './auth';
import type { RecognitionSessionAwardEnrollment } from './batch-card';
import { createRecognitionBrain, createRecognitionSessionDesignBrain } from './brain';
import { parseRecognitionEndpoint } from './endpoint';
import { createRecognitionPersonalChatBrain } from './personal-chat-brain';
import { createStagingTokenVerifier } from './staging-token';

const STAGING_BRAIN_URL = 'https://staging.network.learncard.com/trpc';
const STAGING_SITE_ORIGIN = 'https://staging.learncard.ai';
const STAGING_ISSUER = new URL('/recognition/oauth', STAGING_BRAIN_URL).href;
const OAUTH_GRANT_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const BROKER_KEY = /^[a-zA-Z0-9_-]{43}$/u;
const SESSION_DESIGN_BROKER_PREFIX = 'lc-recognition-session-broker.';
const SESSION_DESIGN_BROKER_TTL_SECONDS = 30;

type SelfServePilotConnection = Pick<
    RecognitionSessionAwardEnrollment,
    'grantId' | 'recipientProfileId'
> & {
    clientId: string;
    brainToken: string;
};

type SelfServeSessionPilot = SelfServePilotConnection &
    Pick<RecognitionSessionAwardEnrollment, 'boostId'> & { subject: string };

type SelfServeSessionDesignPilot =
    | (SelfServePilotConnection & { selfServe?: false })
    | (Pick<SelfServePilotConnection, 'grantId' | 'clientId'> & { selfServe: true });

export type RecognitionSelfServeConfig = {
    resourceUrl: string;
    issuerUrl: string;
    jwksUrl: string;
    brainUrl: string;
    siteOrigin: string;
    personalArtworkOrigin?: string;
    brokerKey: Buffer;
    sessionPilot?: SelfServeSessionPilot;
    sessionDesignPilot?: SelfServeSessionDesignPilot;
};

const readPilotConnection = (
    env: NodeJS.ProcessEnv,
    grantId: string | undefined,
    brainToken: string | undefined
): SelfServePilotConnection | undefined => {
    const clientId = env.RECOGNITION_PILOT_CLIENT_ID;
    const recipient = RecognitionDraftInputValidator.shape.recipientProfileId.safeParse(
        env.RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID
    );
    if (
        !clientId ||
        !grantId ||
        !OAUTH_GRANT_ID.test(grantId) ||
        !brainToken ||
        /\s/u.test(clientId + brainToken) ||
        !recipient.success ||
        /\s/u.test(recipient.data)
    ) {
        return;
    }
    return {
        clientId,
        grantId,
        brainToken,
        recipientProfileId: recipient.data,
    };
};

const readSessionPilot = (env: NodeJS.ProcessEnv): SelfServeSessionPilot | undefined => {
    const connection = readPilotConnection(
        env,
        env.RECOGNITION_PILOT_GRANT_ID,
        env.RECOGNITION_PILOT_BRAIN_TOKEN
    );
    const boostId = RecognitionDraftInputValidator.shape.boostId.safeParse(
        env.RECOGNITION_PILOT_BOOST_ID
    );
    if (!connection || !boostId.success) return;
    return {
        ...connection,
        boostId: boostId.data,
        subject: getDidWeb(new URL(STAGING_BRAIN_URL).host, connection.recipientProfileId),
    };
};

const readSessionDesignPilot = (
    env: NodeJS.ProcessEnv
): SelfServeSessionDesignPilot | undefined => {
    const grantId = env.RECOGNITION_SESSION_DESIGN_GRANT_ID;
    if (env.RECOGNITION_SESSION_DESIGN_SELF_SERVE !== 'true') {
        return readPilotConnection(env, grantId, env.RECOGNITION_SESSION_DESIGN_BRAIN_TOKEN);
    }

    const clientId = env.RECOGNITION_PILOT_CLIENT_ID;
    if (!grantId || !OAUTH_GRANT_ID.test(grantId) || grantId === env.RECOGNITION_PILOT_GRANT_ID) {
        throw new TypeError(
            'Set a distinct RECOGNITION_SESSION_DESIGN_GRANT_ID for open enrollment'
        );
    }
    if (!clientId || !URL.canParse(clientId)) {
        throw new TypeError('Set RECOGNITION_PILOT_CLIENT_ID to an exact HTTPS CIMD URL');
    }
    const clientUrl = parseRecognitionEndpoint(clientId, 'Recognition pilot client');
    if (
        clientUrl.protocol !== 'https:' ||
        clientUrl.pathname === '/' ||
        clientUrl.href !== clientId
    ) {
        throw new TypeError('Set RECOGNITION_PILOT_CLIENT_ID to an exact HTTPS CIMD URL');
    }
    return { grantId, clientId, selfServe: true };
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
        personalArtworkOrigin: RecognitionPersonalArtworkOriginValidator.optional().parse(
            env.RECOGNITION_PERSONAL_ARTWORK_ORIGIN || undefined
        ),
        brokerKey,
        sessionPilot: readSessionPilot(env),
        sessionDesignPilot: readSessionDesignPilot(env),
    };
};

export const createRecognitionSelfServeApp = ({
    brokerKey,
    brainUrl,
    siteOrigin,
    personalArtworkOrigin,
    sessionPilot,
    sessionDesignPilot,
    ...tokenConfig
}: RecognitionSelfServeConfig) => {
    const designPilot =
        sessionDesignPilot?.grantId === sessionPilot?.grantId ? undefined : sessionDesignPilot;
    const designBrain =
        designPilot &&
        createRecognitionSessionDesignBrain({
            brainUrl,
            getBrainCredential: async ({ grantId, clientId, subject, expiresAt }) => {
                if (grantId !== designPilot.grantId || clientId !== designPilot.clientId) {
                    return null;
                }
                if (!designPilot.selfServe) return designPilot.brainToken;
                const now = Math.floor(Date.now() / 1000);
                if (!subject || expiresAt === undefined || expiresAt <= now) return null;
                const expiry = Math.min(expiresAt, now + SESSION_DESIGN_BROKER_TTL_SECONDS);
                const payload = Buffer.from(
                    JSON.stringify([grantId, clientId, subject, expiry])
                ).toString('base64url');
                // The learner's OAuth token stays at the MCP resource that validated it.
                const assertion = SESSION_DESIGN_BROKER_PREFIX + payload;
                const mac = createHmac('sha256', brokerKey).update(assertion).digest('base64url');
                return `${assertion}.${mac}`;
            },
        });
    const brain = createRecognitionBrain({
        brainUrl,
        getBrainCredential: async ({ grantId, clientId }) => {
            if (sessionPilot?.grantId === grantId) {
                return clientId === sessionPilot.clientId ? sessionPilot.brainToken : null;
            }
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
            resolveSessionDesignGrant: async authorization => {
                if (
                    !designPilot?.selfServe ||
                    authorization.grantId !== designPilot.grantId ||
                    authorization.clientId !== designPilot.clientId
                ) {
                    return null;
                }
                return designBrain?.resolveGrant(authorization, authorization.subject) ?? null;
            },
            resolveGrant: async ({ subject, ...binding }) => {
                if (designPilot?.grantId === binding.grantId) {
                    return !designPilot.selfServe &&
                        designBrain &&
                        binding.clientId === designPilot.clientId
                        ? designBrain.resolveGrant(binding, subject)
                        : null;
                }
                if (sessionPilot?.grantId !== binding.grantId) {
                    return brain.resolveGrant(binding, subject);
                }
                if (
                    subject !== sessionPilot.subject ||
                    binding.clientId !== sessionPilot.clientId
                ) {
                    return null;
                }
                if ((await brain.resolveGrant(binding, subject)) !== sessionPilot.grantId)
                    return null;
                const page = await brain.listRecognitionTemplates(binding, { limit: 1 });
                if (
                    page.nextCursor !== undefined ||
                    page.records.length !== 1 ||
                    page.records[0]?.boostId !== sessionPilot.boostId
                ) {
                    return null;
                }
                return sessionPilot.grantId;
            },
        },
        brain,
        batchReview: { brain, siteOrigin },
        personalSend: {
            siteOrigin,
            artworkOrigin: personalArtworkOrigin,
            brokerKey,
            chatBrain: createRecognitionPersonalChatBrain(brainUrl, brokerKey),
        },
        sessionAward: sessionPilot && {
            grantId: sessionPilot.grantId,
            boostId: sessionPilot.boostId,
            recipientProfileId: sessionPilot.recipientProfileId,
            learnerOnly: true,
        },
        sessionDesign: designPilot &&
            designBrain && {
                grantId: designPilot.grantId,
                brain: designBrain,
                siteOrigin,
            },
    });
};
