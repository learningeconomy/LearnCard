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

/**
 * Where the PRM for `resourceUrl` lives (RFC 9728 §3.1): the well-known segment goes
 * between the host and the resource's path, so `https://auth.x/mcp` has its metadata at
 * `https://auth.x/.well-known/oauth-protected-resource/mcp`.
 */
export const protectedResourceMetadataUrl = (resourceUrl: string): string => {
    const url = new URL(trim(resourceUrl));
    const path = url.pathname === '/' ? '' : url.pathname;
    return `${url.origin}/.well-known/oauth-protected-resource${path}`;
};

export const JWKS_PATH = '/.well-known/jwks.json';

/** Authorization Server Metadata (RFC 8414) for the HCP AS. */
export const buildAuthorizationServerMetadata = (
    urls: HcpOAuthUrls,
    scopesSupported: string[],
    features: { cimd?: boolean; dcr?: boolean } = { dcr: true }
): Record<string, unknown> => {
    const issuer = trim(urls.issuerUrl);
    return {
        issuer,
        authorization_endpoint: `${issuer}/oauth/authorize`,
        token_endpoint: `${issuer}/oauth/token`,
        ...(features.dcr ? { registration_endpoint: `${issuer}/oauth/register` } : {}),
        jwks_uri: `${issuer}${JWKS_PATH}`,
        // offline_access is accepted as a no-op but not listed: refresh follows the
        // client's grant_types, and listing it makes clients ask for it.
        scopes_supported: scopesSupported,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'],
        // RFC 9207 / CIMD -03 §7: authorization responses and error redirects carry `iss`.
        authorization_response_iss_parameter_supported: true,
        // CIMD -03 §8.
        ...(features.cimd ? { client_id_metadata_document_supported: true } : {}),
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
