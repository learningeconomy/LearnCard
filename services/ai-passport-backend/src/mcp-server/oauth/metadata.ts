import { joinUrlPath } from '../../utils/url';
import { OAUTH_ENDPOINTS } from '../constants';

/**
 * RFC 8414 authorization-server metadata. `issuer` is advertised exactly as configured
 * (clients compare it to the protected-resource metadata), but endpoint URLs are joined so a
 * `DOMAIN` with a trailing slash can't produce `//oauth/token`.
 */
export const buildAuthorizationServerMetadata = (issuer: string) => ({
    issuer,
    authorization_endpoint: joinUrlPath(issuer, OAUTH_ENDPOINTS.AUTHORIZE),
    token_endpoint: joinUrlPath(issuer, OAUTH_ENDPOINTS.TOKEN),
    registration_endpoint: joinUrlPath(issuer, OAUTH_ENDPOINTS.REGISTER),
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256', 'plain'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic'],
    scopes_supported: ['mcp:read', 'mcp:write'],
});
