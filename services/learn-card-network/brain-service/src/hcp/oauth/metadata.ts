import type { HcpOAuthUrls } from './types';

const trim = (url: string) => url.replace(/\/$/, '');

/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728) for the HCP Provider (§13.5).
 */
export const buildProtectedResourceMetadata = (
    urls: HcpOAuthUrls,
    scopesSupported: string[]
): Record<string, unknown> => {
    const resource = trim(urls.resourceUrl ?? urls.issuerUrl);
    const issuer = trim(urls.issuerUrl);
    return {
        resource,
        authorization_servers: [issuer],
        bearer_methods_supported: ['header'],
        scopes_supported: scopesSupported,
        resource_documentation: 'https://github.com/loyalagents/hcp-spec',
    };
};

/** Authorization Server Metadata (RFC 8414) for the HCP AS. */
export const buildAuthorizationServerMetadata = (
    urls: HcpOAuthUrls,
    scopesSupported: string[]
): Record<string, unknown> => {
    const issuer = trim(urls.issuerUrl);
    return {
        issuer,
        authorization_endpoint: `${issuer}/oauth/authorize`,
        token_endpoint: `${issuer}/oauth/token`,
        registration_endpoint: `${issuer}/oauth/register`,
        scopes_supported: scopesSupported,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        // RFC 9207: authorization responses and error redirects carry `iss`.
        authorization_response_iss_parameter_supported: true,
    };
};

/** Default scopes advertised before a grant narrows them (§6.1.1 registered set sample). */
export const DEFAULT_SCOPES_SUPPORTED = [
    'hcp:general_preferences:read',
    'hcp:general_preferences:write',
    'hcp:health_context:read',
    'hcp:education_learner_profile:read',
];

/** What a request without `scope` gets: the least useful read access, never writes. */
export const MINIMAL_READ_SCOPES = ['hcp:general_preferences:read'] as const;

/**
 * The scopes an empty or missing `scope` resolves to: the minimal read set this AS
 * issues, else every read scope it issues. Never a write or the whole list.
 */
export const defaultScopes = (scopesSupported: readonly string[]): string[] => {
    const minimal = MINIMAL_READ_SCOPES.filter(scope => scopesSupported.includes(scope));
    if (minimal.length > 0) return minimal;
    return scopesSupported.filter(scope => scope.endsWith(':read')).sort();
};

/**
 * A Bearer challenge for 401/403 (RFC 6750 §3, RFC 9728 §5.1). `scope` names the scopes
 * this resource offers, so a client that reads it (MCP scope selection) knows what to
 * ask for at authorize.
 */
export const bearerChallenge = (input: {
    scope: readonly string[];
    resourceMetadataUrl: string;
    error?: string;
    errorDescription?: string;
}): string => {
    const params = [
        'realm="hcp"',
        ...(input.error ? [`error="${input.error}"`] : []),
        ...(input.errorDescription ? [`error_description="${input.errorDescription}"`] : []),
        `scope="${input.scope.join(' ')}"`,
        `resource_metadata="${input.resourceMetadataUrl}"`,
    ];
    return `Bearer ${params.join(', ')}`;
};
