/** The preflight answer the services' tRPC/OpenAPI handlers already return. */
export const CORS_PREFLIGHT_RESPONSE = {
    statusCode: 200,
    headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': '*',
    },
};

/**
 * True for an API Gateway (HTTP API, payload v2) CORS preflight. Lambda entry points check
 * this before bootstrapping, so a cold preflight is answered without waiting for the secrets
 * bundle, the full app import, DIDKit or database connections. The answer never depends on
 * any of those.
 */
export const isCorsPreflight = (event: unknown): boolean =>
    (event as { requestContext?: { http?: { method?: unknown } } } | null | undefined)
        ?.requestContext?.http?.method === 'OPTIONS';
