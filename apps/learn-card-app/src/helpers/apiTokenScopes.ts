// Canonical resources from network routes, including the CLI token command's resources.
const SCOPE_RESOURCES = new Set([
    'boosts',
    'autoboosts',
    'inbox',
    'credentials',
    'shareLinks',
    'hcp',
    'presentations',
    'profiles',
    'profileManagers',
    'connections',
    'contracts',
    'contracts-data',
    'readableDelivery',
    'signingAuthorities',
    'authGrants',
    'didMetadata',
    'claimHooks',
    'skills',
    'app-store',
    'integrations',
    'contact-methods',
    'activity',
    'storage',
    'campaigns',
    '*',
]);

export const API_TOKEN_SCOPES = {
    full: '*:*',
    read: '*:read',
    profiles: 'profiles:* profileManagers:*',
    credentials: 'credentials:* presentations:* boosts:*',
    credentialsOnly: 'credentials:* presentations:*',
    contracts: 'contracts:*',
    contractDataRead: 'contracts-data:read',
    referrer: 'contracts:read contracts:write contracts-data:read',
} as const;

export const normalizeApiTokenScopes = (scope: string): string =>
    scope.trim().split(/\s+/).filter(Boolean).join(' ');

export const isValidApiTokenScopes = (scope: string): boolean => {
    const normalized = normalizeApiTokenScopes(scope);
    return (
        normalized.length > 0 &&
        normalized.split(' ').every(token => {
            const [resource, action, extra] = token.split(':');
            return (
                extra === undefined &&
                SCOPE_RESOURCES.has(resource) &&
                (['read', 'write', 'delete', '*'].includes(action) ||
                    (resource === 'contracts-data' && action === 'decrypt') ||
                    (['app-store', 'campaigns'].includes(resource) && action === 'admin') ||
                    (resource === '*' && ['decrypt', 'admin'].includes(action)))
            );
        })
    );
};
