import { describe, expect, it } from 'bun:test';
import { preparePythonOpenApi } from './prepare-python-openapi';

describe('Python OpenAPI compatibility', () => {
    it('rewrites only null-only schema nodes and leaves example payloads intact', () => {
        const example = { schema: { type: 'null' }, type: 'null' };
        const document = {
            paths: {
                '/hcp': {
                    get: {
                        responses: {
                            200: {
                                content: {
                                    'application/json': {
                                        example,
                                        schema: {
                                            type: 'object',
                                            required: ['relationship'],
                                            properties: {
                                                relationship: {
                                                    type: 'null',
                                                    description: 'Null only',
                                                },
                                                regular: { type: 'string' },
                                                nested: {
                                                    items: {
                                                        anyOf: [
                                                            { type: 'null' },
                                                            { type: 'string' },
                                                        ],
                                                    },
                                                },
                                                constrained: {
                                                    type: 'null',
                                                    enum: [null, 'other'],
                                                },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            },
            components: { schemas: { Component: { type: 'null', default: null } } },
        };
        preparePythonOpenApi(document);
        const properties =
            document.paths['/hcp'].get.responses[200].content['application/json'].schema.properties;
        expect(properties.relationship).toEqual({ enum: [null], description: 'Null only' });
        expect(properties.regular).toEqual({ type: 'string' });
        expect(properties.nested.items.anyOf).toEqual([{ type: 'null' }, { type: 'string' }]);
        expect(properties.constrained).toEqual({ enum: [null] });
        expect(document.components.schemas.Component).toEqual({ enum: [null], default: null });
        expect(example).toEqual({ schema: { type: 'null' }, type: 'null' });
    });

    it('rejects contradictory and malformed null-only enums rather than widening them', () => {
        for (const schema of [
            { type: 'null', enum: ['other'] },
            { type: 'null', enum: 'bad' },
            { type: 'null', const: 'other' },
        ]) {
            expect(() =>
                preparePythonOpenApi({ components: { schemas: { Example: schema } } })
            ).toThrow();
        }
    });
});
