/** Normalize equivalent null-only schemas for OpenAPI Generator 7.25.0's Python backend.
 * The generator crashes on `type: null`, but correctly handles `enum: [null]`.
 * Operate only on a temporary export: the served OpenAPI document is unchanged.
 */

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const schemaMaps = ['properties', 'patternProperties', '$defs', 'definitions', 'dependentSchemas'];
const schemaChildren = [
    'items',
    'additionalItems',
    'additionalProperties',
    'unevaluatedProperties',
    'unevaluatedItems',
    'propertyNames',
    'contains',
    'not',
    'if',
    'then',
    'else',
    'contentSchema',
];
const schemaArrays = ['allOf', 'anyOf', 'oneOf', 'prefixItems'];

export const preparePythonOpenApi = (document: JsonObject): void => {
    const visitSchema = (schema: unknown, unionBranch = false): void => {
        if (!isObject(schema)) return;

        // Leave union branches alone: the generator already handles those and
        // rewriting them can change its treatment of otherwise nullable fields.
        if (schema.type === 'null' && !unionBranch) {
            if (
                ('enum' in schema &&
                    (!Array.isArray(schema.enum) || !schema.enum.includes(null))) ||
                ('const' in schema && schema.const !== null)
            ) {
                throw new Error('Cannot normalize an unsatisfiable null-only schema');
            }
            schema.enum = [null];
            delete schema.type;
        }

        for (const key of schemaMaps) {
            const map = schema[key];
            if (isObject(map)) Object.values(map).forEach(value => visitSchema(value));
        }
        for (const key of schemaChildren) {
            const child = schema[key];
            if (Array.isArray(child)) child.forEach(value => visitSchema(value));
            else visitSchema(child);
        }
        for (const key of schemaArrays) {
            const children = schema[key];
            if (Array.isArray(children))
                children.forEach(value => visitSchema(value, key === 'anyOf' || key === 'oneOf'));
        }
    };

    // Find OpenAPI schema positions without interpreting examples, defaults or
    // extension payloads as schemas. Traverse each schema via schema keywords.
    const visitDocument = (node: unknown): void => {
        if (Array.isArray(node)) {
            node.forEach(visitDocument);
        } else if (isObject(node)) {
            for (const [key, value] of Object.entries(node)) {
                if (key === 'schema') visitSchema(value);
                else if (key === 'schemas' && isObject(value))
                    Object.values(value).forEach(entry => visitSchema(entry));
                else if (
                    !['example', 'examples', 'default', 'enum', 'const'].includes(key) &&
                    !key.startsWith('x-')
                ) {
                    visitDocument(value);
                }
            }
        }
    };
    visitDocument(document);
};

if (import.meta.main) {
    const path = process.argv[2];
    if (!path) throw new Error('Usage: bun prepare-python-openapi.ts OPENAPI_JSON');
    const document = await Bun.file(path).json();
    if (!isObject(document)) throw new Error('OpenAPI document must be an object');
    preparePythonOpenApi(document);
    await Bun.write(path, `${JSON.stringify(document, null, 2)}\n`);
}
