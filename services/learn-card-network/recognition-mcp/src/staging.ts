import { AsyncLocalStorage } from 'node:async_hooks';

import { McpToolError } from '@learncard/mcp';
import { RecognitionDraftInputValidator, type RecognitionTemplate } from '@learncard/types';
import express from 'express';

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
    sessionRecipientProfileId?: string;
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

    const sessionRecipientProfileId = env.RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID;
    if (
        sessionRecipientProfileId !== undefined &&
        (/\s/u.test(sessionRecipientProfileId) ||
            !RecognitionDraftInputValidator.shape.recipientProfileId.safeParse(
                sessionRecipientProfileId
            ).success)
    ) {
        throw new TypeError('Set a profile ID in RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID');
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
        ...(sessionRecipientProfileId ? { sessionRecipientProfileId } : {}),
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
    const requestEnrollment = new AsyncLocalStorage<{ badge?: RecognitionTemplate }>();
    const readEnrolledBadge = async (binding: RecognitionBinding) => {
        const page = await brain.listRecognitionTemplates(binding, { limit: 1 });
        const [badge] = page.records;
        // Brain can omit unavailable templates while still returning a cursor for the wider grant.
        return page.nextCursor === undefined &&
            page.records.length === 1 &&
            badge?.boostId === config.boostId
            ? badge
            : undefined;
    };

    const recognition = createRecognitionMcpApp({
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
                const enrollment = requestEnrollment.getStore();
                if (!enrollment) return null;

                const currentGrant = await brain.resolveGrant(binding);
                if (currentGrant !== config.grantId) return null;

                // Recheck the badge on every request and let the list tool reuse that same read.
                enrollment.badge = await readEnrolledBadge(binding);
                return enrollment.badge ? currentGrant : null;
            },
        },
        brain: {
            listRecognitionTemplates: async (_binding, input) => {
                if (input?.cursor) return { records: [] };
                const badge = requestEnrollment.getStore()?.badge;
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
        sessionAward: config.sessionRecipientProfileId
            ? {
                  grantId: config.grantId,
                  boostId: config.boostId,
                  recipientProfileId: config.sessionRecipientProfileId,
              }
            : undefined,
    });

    const app = express();
    app.use((req, res, next) => {
        requestEnrollment.run({}, () => recognition(req, res, next));
    });
    return app;
};
