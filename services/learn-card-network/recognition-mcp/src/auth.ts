import {
    createOAuthProxyProvider,
    InsufficientScopeError,
    InvalidTokenError,
    McpToolError,
    ServerError,
    type McpAuthOptions,
    type McpToolContext,
    type OAuthProxyOptions,
} from '@learncard/mcp';

import type { RecognitionBinding } from './brain';
import { fetchRecognitionEndpoint, parseRecognitionEndpoint } from './endpoint';

export const RECOGNITION_DRAFT_SCOPE = 'recognition:draft';

export type RecognitionOAuthClaims = {
    issuer: string;
    audience: string;
    subject: string;
    clientId: string;
    /** Exact Recognition grant bound to the token by the verified authorization. */
    grantId: string;
    scopes: readonly string[];
    /** OAuth expiration time in Unix seconds. */
    expiresAt: number;
};

type OAuthGrantBinding = Pick<RecognitionOAuthClaims, 'subject' | 'clientId' | 'grantId'>;

export type RecognitionMcpAuthOptions = Omit<
    OAuthProxyOptions,
    'authorizationServerUrl' | 'verifyAccessToken' | 'fetch'
> & {
    /** Exact issuer identifier published by the authorization server. */
    issuerUrl: string;
    /** Dedicated MCP origin. Discovery advertises the canonical URL, including its root slash. */
    resourceUrl: string;
    authorizationServerUrl?: string;
    /** Verify the access token cryptographically or by introspection. Return null if invalid. */
    verifyOAuthAccessToken: (token: string) => Promise<RecognitionOAuthClaims | null>;
    /** Return the exact grant ID if the verified subject, client and grant are still bound. */
    resolveGrant: (binding: OAuthGrantBinding) => Promise<string | null>;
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

export const getRecognitionBinding = (context: McpToolContext): RecognitionBinding => {
    const grantId = context.authInfo?.extra?.grantId;
    const clientId = context.authInfo?.extra?.clientId;

    if (
        !isIdentifier(grantId) ||
        !isIdentifier(clientId) ||
        clientId !== context.authInfo?.clientId ||
        !context.authInfo.scopes.includes(RECOGNITION_DRAFT_SCOPE)
    ) {
        throw new McpToolError('unauthorized', 'Connect an authorized Recognition account');
    }

    return { grantId, clientId };
};

export const createRecognitionMcpAuth = ({
    issuerUrl,
    resourceUrl,
    authorizationServerUrl = issuerUrl,
    verifyOAuthAccessToken,
    resolveGrant,
    ...proxyOptions
}: RecognitionMcpAuthOptions): McpAuthOptions => {
    const audience = getRootResourceUrl(resourceUrl);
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
                !isIdentifier(claims.grantId) ||
                !Number.isFinite(claims.expiresAt) ||
                claims.expiresAt <= Date.now() / 1000
            ) {
                throw new InvalidTokenError('Invalid or expired Recognition access token');
            }

            if (!Array.isArray(claims.scopes) || !claims.scopes.includes(RECOGNITION_DRAFT_SCOPE)) {
                throw new InsufficientScopeError('Recognition draft access is required');
            }

            const { subject, clientId, grantId, expiresAt } = claims;
            let liveGrantId: string | null;
            try {
                liveGrantId = await resolveGrant({ subject, clientId, grantId });
            } catch {
                throw new ServerError('Recognition authorization is unavailable');
            }

            if (liveGrantId !== grantId) {
                throw new InvalidTokenError('Recognition access is unavailable');
            }

            return {
                token,
                clientId,
                scopes: [RECOGNITION_DRAFT_SCOPE],
                expiresAt,
                extra: { grantId, clientId },
            };
        },
    });

    return {
        provider,
        issuerUrl,
        preserveIssuerIdentifier: true,
        baseUrl: audience,
        scopesSupported: [RECOGNITION_DRAFT_SCOPE],
        requiredScopes: [RECOGNITION_DRAFT_SCOPE],
    };
};
