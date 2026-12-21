import { expect } from 'vitest';
import { MAX_REPORTED_COUNT, TRANSCRIPT_EVENT_SCHEMA } from './transcriptTelemetry';

/**
 * Test-only privacy check, independent of the production sanitizer: every property of a
 * transcript event payload is declared in the schema, and every value is an allowed enum
 * value, a boolean, a small non-negative integer, or a random `tr_` request ref.
 */
export const expectPayloadMatchesSchema = (
    event: string,
    payload: Record<string, unknown>
): void => {
    const schema = (
        TRANSCRIPT_EVENT_SCHEMA as Record<
            string,
            Record<string, { kind: string; values?: readonly string[] }>
        >
    )[event];
    expect(schema, `no schema for ${event}`).toBeDefined();
    for (const [key, value] of Object.entries(payload)) {
        const spec = schema[key];
        expect(spec, `${event}.${key} is not an allowed property`).toBeDefined();
        if (spec.kind === 'enum') expect(spec.values).toContain(value);
        else if (spec.kind === 'boolean') expect(typeof value).toBe('boolean');
        else if (spec.kind === 'count') {
            expect(Number.isInteger(value)).toBe(true);
            expect(value as number).toBeGreaterThanOrEqual(0);
            expect(value as number).toBeLessThanOrEqual(MAX_REPORTED_COUNT);
        } else {
            expect(spec.kind).toBe('ref');
            expect(value).toMatch(/^tr_[0-9a-f]{12}$/);
        }
    }
};
