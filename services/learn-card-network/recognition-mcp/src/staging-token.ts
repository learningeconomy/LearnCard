import { RecognitionPersonalProfileIdValidator } from '@learncard/types';
import { createRemoteJWKSet, customFetch, errors, jwtVerify } from 'jose';

import type { RecognitionOAuthClaims } from './auth';
import { fetchRecognitionEndpoint, parseRecognitionEndpoint } from './endpoint';

type StagingTokenOptions = {
    issuerUrl: string;
    resourceUrl: string;
    jwksUrl: string;
};

// RFC 6749 scope token characters exclude a space, double quote, and backslash.
const INVALID_OAUTH_SCOPE_CHARACTER = /[^!#-\x5B\x5D-~]/;
const SESSION_DESIGN_IAT_SKEW_SECONDS = 30;
const SESSION_DESIGN_MAX_TOKEN_LIFETIME_SECONDS = 15 * 60;
const optionalPersonalProfileId = RecognitionPersonalProfileIdValidator.optional();

const isIdentifier = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value === value.trim();

const isTimestamp = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value);

/** Verify the issuer's RFC 9068 access token before the host checks live enrollment. */
export const createStagingTokenVerifier = ({
    issuerUrl,
    resourceUrl,
    jwksUrl,
}: StagingTokenOptions): ((token: string) => Promise<RecognitionOAuthClaims | null>) => {
    const jwks = createRemoteJWKSet(parseRecognitionEndpoint(jwksUrl, 'Recognition signing keys'), {
        timeoutDuration: 3_000,
        [customFetch]: (input, init) =>
            fetchRecognitionEndpoint(input, { ...init, credentials: 'omit' }),
    });

    return async token => {
        try {
            const { payload } = await jwtVerify(token, jwks, {
                algorithms: ['RS256', 'PS256', 'ES256'],
                issuer: issuerUrl,
                audience: resourceUrl,
                typ: 'at+jwt',
                requiredClaims: ['sub', 'client_id', 'grant_id', 'scope', 'exp', 'iat', 'jti'],
            });
            const {
                sub: subject,
                client_id: clientId,
                grant_id: grantId,
                personal_profile_id: personalProfileId,
                exp: expiresAt,
                iat,
                jti,
                scope,
            } = payload;

            const personalProfile = optionalPersonalProfileId.safeParse(personalProfileId);

            // jose accepts audience arrays. Recognition accepts one exact resource.
            if (
                payload.aud !== resourceUrl ||
                !isIdentifier(subject) ||
                !isIdentifier(clientId) ||
                !isIdentifier(grantId) ||
                !isIdentifier(jti) ||
                !isTimestamp(expiresAt) ||
                !isTimestamp(iat) ||
                typeof scope !== 'string' ||
                !personalProfile.success
            ) {
                return null;
            }

            const scopes = scope.split(' ');
            if (scopes.some(value => !value || INVALID_OAUTH_SCOPE_CHARACTER.test(value))) {
                return null;
            }
            const sessionDesignOptIn = payload.session_design_opt_in === true;
            const personalSendInChat = payload.personal_send_in_chat === true;
            const templatesEnabled = payload.personal_templates_enabled === true;
            if (
                (personalSendInChat && (personalProfileId === undefined || sessionDesignOptIn)) ||
                (templatesEnabled && !personalSendInChat)
            ) {
                return null;
            }
            // Allow issuer clock skew on iat while leaving jwtVerify's expiration check strict.
            if (
                sessionDesignOptIn &&
                (!Number.isSafeInteger(expiresAt) ||
                    !Number.isSafeInteger(iat) ||
                    iat > Math.floor(Date.now() / 1000) + SESSION_DESIGN_IAT_SKEW_SECONDS ||
                    expiresAt <= iat ||
                    expiresAt - iat > SESSION_DESIGN_MAX_TOKEN_LIFETIME_SECONDS)
            ) {
                return null;
            }

            return {
                issuer: issuerUrl,
                audience: resourceUrl,
                subject,
                clientId,
                grantId,
                ...(personalProfile.data !== undefined && {
                    personalProfileId: personalProfile.data,
                }),
                scopes,
                expiresAt,
                ...(sessionDesignOptIn && { sessionDesignOptIn: true as const }),
                ...(personalSendInChat && { personalSendInChat: true as const }),
                ...(templatesEnabled && { templatesEnabled: true as const }),
            };
        } catch (error) {
            if (
                error instanceof errors.JWKSTimeout ||
                error instanceof errors.JWKSInvalid ||
                !(error instanceof errors.JOSEError) ||
                error.code === 'ERR_JOSE_GENERIC'
            ) {
                // eslint-disable-next-line preserve-caught-error -- Keep upstream errors and token data private.
                throw new Error('Recognition signing keys are unavailable');
            }

            return null;
        }
    };
};
