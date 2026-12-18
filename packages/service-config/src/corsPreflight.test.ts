import { describe, expect, it } from 'vitest';

import { CORS_PREFLIGHT_RESPONSE, isCorsPreflight } from './corsPreflight';

describe('isCorsPreflight', () => {
    it('matches an HTTP API v2 OPTIONS event', () => {
        expect(isCorsPreflight({ requestContext: { http: { method: 'OPTIONS' } } })).toBe(true);
    });

    it('ignores other methods, other event shapes and missing events', () => {
        expect(isCorsPreflight({ requestContext: { http: { method: 'GET' } } })).toBe(false);
        expect(isCorsPreflight({ httpMethod: 'OPTIONS' })).toBe(false);
        expect(isCorsPreflight({ source: 'aws.events' })).toBe(false);
        expect(isCorsPreflight(undefined)).toBe(false);
        expect(isCorsPreflight(null)).toBe(false);
    });
});

describe('CORS_PREFLIGHT_RESPONSE', () => {
    it('allows any origin, header and method', () => {
        expect(CORS_PREFLIGHT_RESPONSE).toEqual({
            statusCode: 200,
            headers: {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Allow-Methods': '*',
            },
        });
    });
});
