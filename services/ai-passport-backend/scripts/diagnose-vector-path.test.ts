import { describe, expect, test } from 'bun:test';

import { runVectorPathDiagnosis, type VectorPathDeps } from './diagnose-vector-path';

// Fakes only: nothing here reaches Qdrant, Bedrock or any real endpoint.
const LEARNER = 'did:web:synthetic.invalid:users:private-learner';
const URI = 'urn:synthetic:private-credential-uri';

const deps = (overrides: Partial<VectorPathDeps> = {}): VectorPathDeps => ({
    diagnose: async () => ({ missingUris: [], partialUris: [], indexedUris: [URI] }),
    search: async () => [{}],
    ...overrides,
});

describe('runVectorPathDiagnosis', () => {
    test('passes when consent is populated, vectors exist and search runs', async () => {
        const { ok, lines } = await runVectorPathDiagnosis(LEARNER, deps());

        expect(ok).toBe(true);
        expect(lines.map(line => [line.step, line.ok])).toEqual([
            ['consent', true],
            ['coverage', true],
            ['search', true],
        ]);
    });

    test('an empty consent receipt fails, so a text answer cannot stand in for it', async () => {
        const { ok, lines } = await runVectorPathDiagnosis(
            LEARNER,
            deps({ diagnose: async () => ({ missingUris: [], partialUris: [], indexedUris: [] }) })
        );

        expect(ok).toBe(false);
        expect(lines.find(line => line.step === 'consent')).toMatchObject({
            ok: false,
            name: 'EmptyConsent',
        });
    });

    test('consented credentials with no vectors fail the coverage step', async () => {
        const { ok, lines } = await runVectorPathDiagnosis(
            LEARNER,
            deps({
                diagnose: async () => ({ missingUris: [URI], partialUris: [], indexedUris: [] }),
            })
        );

        expect(ok).toBe(false);
        expect(lines.find(line => line.step === 'coverage')).toMatchObject({ ok: false, count: 0 });
    });

    test('an embedding or Qdrant error in the search fails instead of returning no hits', async () => {
        const { ok, lines } = await runVectorPathDiagnosis(
            LEARNER,
            deps({
                search: async () => {
                    throw new TypeError(`embedding failed for ${LEARNER} ${URI}`);
                },
            })
        );

        expect(ok).toBe(false);
        expect(lines.find(line => line.step === 'search')).toMatchObject({
            ok: false,
            name: 'TypeError',
        });
    });

    test('a coverage read error fails the consent and coverage steps and skips the search', async () => {
        const { ok, lines } = await runVectorPathDiagnosis(
            LEARNER,
            deps({
                diagnose: async () => {
                    throw new Error('qdrant unreachable');
                },
            })
        );

        expect(ok).toBe(false);
        expect(lines.map(line => [line.step, line.ok])).toEqual([
            ['consent', false],
            ['coverage', false],
            ['search', false],
        ]);
    });

    test('output never contains the DID, a credential URI, or an error message', async () => {
        const written: string[] = [];
        await runVectorPathDiagnosis(
            LEARNER,
            deps({
                search: async () => {
                    throw new Error(`secret ${LEARNER} ${URI}`);
                },
            }),
            line => written.push(JSON.stringify(line))
        );

        const output = written.join('\n');
        for (const secret of [LEARNER, URI, 'secret']) expect(output).not.toContain(secret);
    });
});
