import { McpToolError } from '@learncard/mcp';
import { RecognitionDraftInputValidator } from '@learncard/types';

import { createRecognitionMcpApp } from './app';
import { RECOGNITION_DRAFT_SCOPE } from './auth';
import { createRecognitionBrain, type RecognitionBinding } from './brain';
import { parseRecognitionEndpoint } from './endpoint';
import { createStagingTokenVerifier } from './staging-token';

export type RecognitionStagingConfig = {
    resourceUrl: string;
    issuerUrl: string;
    jwksUrl: string;
    brainUrl: string;
    siteOrigin: string;
    subject: string;
    clientId: string;
    redirectUri: string;
    grantId: string;
    brainToken: string;
    boostId: string;
    port: number;
};

export const readRecognitionStagingConfig = (env: NodeJS.ProcessEnv): RecognitionStagingConfig => {
    const requireValue = (name: string): string => {
        const value = env[name];
        if (!value || /\s/u.test(value)) throw new TypeError(`Set ${name}`);
        return value;
    };

    const readEndpoint = (name: string): URL => {
        try {
            return parseRecognitionEndpoint(requireValue(name), name);
        } catch {
            throw new TypeError(`Set a valid URL in ${name}`);
        }
    };

    const resource = readEndpoint('RECOGNITION_RESOURCE_URL');
    const issuer = readEndpoint('RECOGNITION_OAUTH_ISSUER_URL');
    const issuerUrl = requireValue('RECOGNITION_OAUTH_ISSUER_URL');
    const jwks = readEndpoint('RECOGNITION_OAUTH_JWKS_URL');
    readEndpoint('RECOGNITION_PILOT_REDIRECT_URI');
    const redirectUri = requireValue('RECOGNITION_PILOT_REDIRECT_URI');

    if (resource.protocol !== 'https:' || resource.pathname !== '/') {
        throw new TypeError('Recognition staging requires a dedicated HTTPS resource origin');
    }
    if (issuer.protocol !== 'https:' || issuer.origin === resource.origin) {
        throw new TypeError('Recognition staging requires a separate HTTPS authorization server');
    }
    if (jwks.origin !== issuer.origin || jwks.pathname === '/') {
        throw new TypeError('Set a JWKS path on the Recognition authorization server');
    }

    const subject = requireValue('RECOGNITION_PILOT_SUBJECT');
    if (!/^did:[a-z0-9]+:.+$/u.test(subject))
        throw new TypeError('Set the verified LearnCard DID in RECOGNITION_PILOT_SUBJECT');

    const boostId = requireValue('RECOGNITION_PILOT_BOOST_ID');
    if (!RecognitionDraftInputValidator.shape.boostId.safeParse(boostId).success) {
        throw new TypeError('Set a badge template UUID in RECOGNITION_PILOT_BOOST_ID');
    }

    const port = Number(env.PORT ?? '8080');
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
        throw new TypeError('Set PORT to a valid TCP port');
    }

    return {
        resourceUrl: resource.href,
        issuerUrl,
        jwksUrl: jwks.href,
        brainUrl: 'https://staging.network.learncard.com/trpc',
        siteOrigin: 'https://staging.learncard.ai',
        subject,
        clientId: requireValue('RECOGNITION_PILOT_CLIENT_ID'),
        redirectUri,
        grantId: requireValue('RECOGNITION_PILOT_GRANT_ID'),
        brainToken: requireValue('RECOGNITION_PILOT_BRAIN_TOKEN'),
        boostId,
        port,
    };
};

/** Host a single operator-enrolled subject, public OAuth client, and badge template. */
export const createRecognitionStagingApp = (config: RecognitionStagingConfig) => {
    const matchesEnrollment = ({ clientId, grantId }: RecognitionBinding): boolean =>
        clientId === config.clientId && grantId === config.grantId;
    const brain = createRecognitionBrain({
        brainUrl: config.brainUrl,
        getBrainCredential: async binding =>
            matchesEnrollment(binding) ? config.brainToken : null,
    });
    const verifyToken = createStagingTokenVerifier(config);
    const readEnrolledBadge = async (binding: RecognitionBinding, signal?: AbortSignal) => {
        const page = await brain.listRecognitionTemplates(binding, { limit: 1 }, signal);
        const [badge] = page.records;
        // Brain can omit unavailable templates while still returning a cursor for the wider grant.
        return page.nextCursor === undefined &&
            page.records.length === 1 &&
            badge?.boostId === config.boostId
            ? badge
            : undefined;
    };

    return createRecognitionMcpApp({
        auth: {
            issuerUrl: config.issuerUrl,
            resourceUrl: config.resourceUrl,
            getClient: async clientId =>
                clientId === config.clientId
                    ? {
                          client_id: clientId,
                          redirect_uris: [config.redirectUri],
                          grant_types: ['authorization_code'],
                          response_types: ['code'],
                          token_endpoint_auth_method: 'none',
                      }
                    : undefined,
            verifyOAuthAccessToken: async token => {
                const claims = await verifyToken(token);
                return claims?.scopes.length === 1 && claims.scopes[0] === RECOGNITION_DRAFT_SCOPE
                    ? claims
                    : null;
            },
            resolveGrant: async binding => {
                if (binding.subject !== config.subject || !matchesEnrollment(binding)) return null;
                const currentGrant = await brain.resolveGrant(binding);
                return currentGrant === config.grantId && (await readEnrolledBadge(binding))
                    ? currentGrant
                    : null;
            },
        },
        brain: {
            listRecognitionTemplates: async (binding, input, signal) => {
                if (input?.cursor) return { records: [] };
                const badge = await readEnrolledBadge(binding, signal);
                if (!badge) throw new McpToolError('forbidden', 'The pilot badge is unavailable.');
                return { records: [badge] };
            },
            draftRecognition: (binding, input, signal) => {
                if (input.boostId !== config.boostId) {
                    throw new McpToolError('forbidden', 'Only the enrolled badge can be drafted.');
                }
                return brain.draftRecognition(binding, input, signal);
            },
        },
        batchReview: { brain, siteOrigin: config.siteOrigin },
    });
};
