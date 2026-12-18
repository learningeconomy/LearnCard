import {
    createOAuthProxyProvider,
    DEFAULT_OAUTH_PATHS,
    InsufficientScopeError,
    InvalidTokenError,
    McpToolError,
    ServerError,
    type McpAuthOptions,
    type McpToolContext,
    type OAuthProxyOptions,
} from '@learncard/mcp';
import {
    RecognitionPersonalProfileIdValidator,
    RecognitionPersonalWalletDidValidator,
} from '@learncard/types';

import type { RecognitionBinding } from './brain';
import { fetchRecognitionEndpoint, parseRecognitionEndpoint } from './endpoint';

export const RECOGNITION_DRAFT_SCOPE = 'recognition:draft';
export const RECOGNITION_AUTHOR_SCOPE = 'recognition:author';

type RecognitionScope = typeof RECOGNITION_DRAFT_SCOPE | typeof RECOGNITION_AUTHOR_SCOPE;

// Associate challenges with the provider-verifiable AuthInfo object. Token claims and request
// parameters cannot supply this metadata or change where clients look for authorization.
const scopeChallenges = new WeakMap<
    NonNullable<McpToolContext['authInfo']>,
    ReadonlyMap<RecognitionScope, string>
>();

export type RecognitionOAuthClaims = {
    issuer: string;
    audience: string;
    subject: string;
    clientId: string;
    /** Exact Recognition grant bound to the token by the verified authorization. */
    grantId?: string;
    /** Separately consented authority to author templates in the organization. */
    authorGrantId?: string;
    /** A personal connection can prepare a wallet preview, with no organization grant. */
    personalProfileId?: string;
    /** Durable personal badge permission issued by LearnCard after separate consent. */
    personalSendInChat?: true;
    templatesEnabled?: true;
    scopes: readonly string[];
    /** OAuth expiration time in Unix seconds. */
    expiresAt: number;
    sessionDesignOptIn?: true;
};

type OAuthGrantBinding = Pick<RecognitionOAuthClaims, 'subject' | 'clientId'> & { grantId: string };

type SessionDesignAuthorization = OAuthGrantBinding & Pick<RecognitionOAuthClaims, 'expiresAt'>;
export type PersonalChatAuthorization = OAuthGrantBinding & {
    expiresAt: number;
    profileId: string;
    templatesEnabled?: true;
};
const sessionDesignAuthorizations = new WeakMap<
    NonNullable<McpToolContext['authInfo']>,
    SessionDesignAuthorization
>();
const personalChatAuthorizations = new WeakMap<
    NonNullable<McpToolContext['authInfo']>,
    PersonalChatAuthorization
>();

export const getSessionDesignAuthorization = (context: McpToolContext) =>
    context.authInfo && sessionDesignAuthorizations.get(context.authInfo);

export const getPersonalChatAuthorization = (context: McpToolContext) =>
    context.authInfo && personalChatAuthorizations.get(context.authInfo);

export type RecognitionMcpAuthOptions = Omit<
    OAuthProxyOptions,
    'authorizationServerUrl' | 'verifyAccessToken' | 'fetch'
> & {
    /** Exact issuer identifier published by the authorization server. */
    issuerUrl: string;
    /** Dedicated MCP origin. Discovery advertises the canonical URL, including its root slash. */
    resourceUrl: string;
    authorizationServerUrl?: string;
    externalAuthorizationServer?: boolean;
    /** Verify the access token cryptographically or by introspection. Return null if invalid. */
    verifyOAuthAccessToken: (token: string) => Promise<RecognitionOAuthClaims | null>;
    /** Return the exact grant ID if the verified subject, client and grant are still bound. */
    resolveGrant: (binding: OAuthGrantBinding) => Promise<string | null>;
    resolveSessionDesignGrant?: (
        authorization: SessionDesignAuthorization
    ) => Promise<string | null>;
    /** Enable the author scope only when the host can resolve its separate live binding. */
    resolveAuthorGrant?: (binding: OAuthGrantBinding) => Promise<string | null>;
    allowPersonalSend?: boolean;
};

const getRootResourceUrl = (value: string): string => {
    const url = parseRecognitionEndpoint(value, 'Recognition MCP resource');
    if (url.pathname !== '/') {
        throw new TypeError('Recognition MCP requires a dedicated origin');
    }

    return url.href;
};

const isIdentifier = (value: unknown): value is string =>
    typeof value === 'string' && value.length > 0 && value === value.trim();

// Personal connections bind to the wallet controller, not a mutable did:web handle.
export const isPersonalSenderDid = (value: unknown): value is string =>
    RecognitionPersonalWalletDidValidator.safeParse(value).success;

const getBindingForScope = (
    context: McpToolContext,
    scope: RecognitionScope,
    grantField: 'grantId' | 'authorGrantId'
): RecognitionBinding => {
    const { authInfo } = context;
    const grantId = authInfo?.extra?.[grantField];
    const clientId = authInfo?.extra?.clientId;
    if (authInfo && !authInfo.scopes.includes(scope)) {
        const challenge = scopeChallenges.get(authInfo)?.get(scope);
        if (challenge) {
            throw new McpToolError('unauthorized', 'Authorize this Recognition action', challenge);
        }
    }

    if (
        !isIdentifier(grantId) ||
        !isIdentifier(clientId) ||
        clientId !== authInfo?.clientId ||
        !authInfo.scopes.includes(scope)
    ) {
        throw new McpToolError('unauthorized', 'Connect an authorized Recognition account');
    }

    return { grantId, clientId };
};

export const getRecognitionBinding = (context: McpToolContext): RecognitionBinding =>
    getBindingForScope(context, RECOGNITION_DRAFT_SCOPE, 'grantId');

export const getRecognitionAuthorBinding = (context: McpToolContext): RecognitionBinding =>
    getBindingForScope(context, RECOGNITION_AUTHOR_SCOPE, 'authorGrantId');

export const createRecognitionMcpAuth = ({
    issuerUrl,
    resourceUrl,
    authorizationServerUrl = issuerUrl,
    externalAuthorizationServer,
    verifyOAuthAccessToken,
    resolveGrant,
    resolveSessionDesignGrant,
    resolveAuthorGrant,
    allowPersonalSend,
    ...proxyOptions
}: RecognitionMcpAuthOptions): McpAuthOptions => {
    const audience = getRootResourceUrl(resourceUrl);
    const metadataUrl = new URL(DEFAULT_OAUTH_PATHS.PROTECTED_RESOURCE_METADATA, audience).href;
    const supportedScopes: RecognitionScope[] = resolveAuthorGrant
        ? [RECOGNITION_DRAFT_SCOPE, RECOGNITION_AUTHOR_SCOPE]
        : [RECOGNITION_DRAFT_SCOPE];
    const challenges = new Map(
        supportedScopes.map(scope => [
            scope,
            'Bearer resource_metadata="' +
                metadataUrl +
                '", error="insufficient_scope", ' +
                'error_description="Authorize this Recognition action", scope="' +
                scope +
                '"',
        ])
    );
    const issuer = parseRecognitionEndpoint(issuerUrl, 'Recognition OAuth issuer');
    // A bare origin is canonical when the issuer publishes it without a trailing slash.
    if (issuer.href !== issuerUrl && issuer.origin !== issuerUrl) {
        throw new TypeError('Set the Recognition OAuth issuer to its canonical URL');
    }
    const proxyBase = parseRecognitionEndpoint(
        authorizationServerUrl,
        'Recognition authorization server'
    ).href;
    const { authorizePath, tokenPath, revocationPath, registrationPath } = proxyOptions;
    if (
        [authorizePath, tokenPath, revocationPath, registrationPath].some(
            path => path !== undefined && !path.startsWith('/')
        )
    ) {
        throw new TypeError('Recognition OAuth endpoint paths must begin with a slash');
    }

    const provider = createOAuthProxyProvider({
        ...proxyOptions,
        authorizationServerUrl: proxyBase,
        fetch: fetchRecognitionEndpoint,
        verifyAccessToken: async token => {
            let claims: RecognitionOAuthClaims | null;
            try {
                claims = await verifyOAuthAccessToken(token);
            } catch {
                throw new ServerError('Recognition authorization is unavailable');
            }

            if (
                !claims ||
                claims.issuer !== issuerUrl ||
                claims.audience !== audience ||
                !isIdentifier(claims.subject) ||
                !isIdentifier(claims.clientId) ||
                !Number.isFinite(claims.expiresAt) ||
                claims.expiresAt <= Date.now() / 1000
            ) {
                throw new InvalidTokenError('Invalid or expired Recognition access token');
            }

            const hasDraftScope =
                Array.isArray(claims.scopes) && claims.scopes.includes(RECOGNITION_DRAFT_SCOPE);
            const hasAuthorScope =
                Array.isArray(claims.scopes) && claims.scopes.includes(RECOGNITION_AUTHOR_SCOPE);
            if (
                (claims.personalSendInChat && claims.personalProfileId === undefined) ||
                (claims.templatesEnabled && !claims.personalSendInChat)
            ) {
                throw new InvalidTokenError('Invalid Recognition personal connection');
            }
            if (claims.personalProfileId !== undefined) {
                if (
                    !allowPersonalSend ||
                    !hasDraftScope ||
                    claims.scopes.length !== 1 ||
                    claims.authorGrantId !== undefined ||
                    claims.sessionDesignOptIn !== undefined ||
                    !isPersonalSenderDid(claims.subject) ||
                    !RecognitionPersonalProfileIdValidator.safeParse(claims.personalProfileId)
                        .success
                ) {
                    throw new InvalidTokenError('Invalid Recognition personal connection');
                }

                // Personal grants never enter the organization tools' authorization binding.
                const authorization = {
                    token,
                    clientId: claims.clientId,
                    scopes: [RECOGNITION_DRAFT_SCOPE],
                    expiresAt: claims.expiresAt,
                    extra: {
                        clientId: claims.clientId,
                        personalProfileId: claims.personalProfileId,
                        personalSenderDid: claims.subject,
                    },
                };
                scopeChallenges.set(authorization, challenges);
                if (claims.personalSendInChat) {
                    if (!isIdentifier(claims.grantId) || !Number.isSafeInteger(claims.expiresAt)) {
                        throw new InvalidTokenError('Invalid Recognition personal connection');
                    }
                    personalChatAuthorizations.set(authorization, {
                        grantId: claims.grantId,
                        subject: claims.subject,
                        clientId: claims.clientId,
                        expiresAt: claims.expiresAt,
                        profileId: claims.personalProfileId,
                        ...(claims.templatesEnabled && { templatesEnabled: true }),
                    });
                }
                return authorization;
            }

            if (!hasDraftScope && !(hasAuthorScope && resolveAuthorGrant)) {
                throw new InsufficientScopeError('An authorized Recognition scope is required');
            }

            const { subject, clientId, grantId, authorGrantId, expiresAt } = claims;
            const authorizeGrant = async (
                id: string | undefined,
                resolveBinding: (binding: OAuthGrantBinding) => Promise<string | null>
            ): Promise<string> => {
                if (!isIdentifier(id)) {
                    throw new InvalidTokenError('Invalid or expired Recognition access token');
                }

                let liveGrantId: string | null;
                try {
                    liveGrantId = await resolveBinding({ subject, clientId, grantId: id });
                } catch {
                    throw new ServerError('Recognition authorization is unavailable');
                }
                if (liveGrantId !== id) {
                    throw new InvalidTokenError('Recognition access is unavailable');
                }

                return id;
            };

            const scopes: string[] = [];
            const extra: Record<string, string> = { clientId };
            let sessionDesignAuthorization: SessionDesignAuthorization | undefined;
            if (hasDraftScope) {
                if (claims.sessionDesignOptIn) {
                    if (!resolveSessionDesignGrant) {
                        throw new InvalidTokenError('Session badges are unavailable');
                    }
                    extra.grantId = await authorizeGrant(grantId, binding =>
                        resolveSessionDesignGrant({ ...binding, expiresAt })
                    );
                    sessionDesignAuthorization = {
                        grantId: extra.grantId,
                        clientId,
                        subject,
                        expiresAt,
                    };
                } else {
                    extra.grantId = await authorizeGrant(grantId, resolveGrant);
                }
                scopes.push(RECOGNITION_DRAFT_SCOPE);
            }
            if (hasAuthorScope && resolveAuthorGrant) {
                if (authorGrantId === extra.grantId) {
                    throw new InvalidTokenError('Recognition requires a separate author grant');
                }
                extra.authorGrantId = await authorizeGrant(authorGrantId, resolveAuthorGrant);
                scopes.push(RECOGNITION_AUTHOR_SCOPE);
            }

            const authorization = { token, clientId, scopes, expiresAt, extra };
            scopeChallenges.set(authorization, challenges);
            if (sessionDesignAuthorization) {
                sessionDesignAuthorizations.set(authorization, sessionDesignAuthorization);
            }
            return authorization;
        },
    });

    return {
        provider,
        issuerUrl,
        preserveIssuerIdentifier: true,
        externalAuthorizationServer,
        baseUrl: audience,
        scopesSupported: supportedScopes,
        requiredScopes: resolveAuthorGrant ? [] : [RECOGNITION_DRAFT_SCOPE],
    };
};
