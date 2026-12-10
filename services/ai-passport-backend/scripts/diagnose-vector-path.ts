// Vector-path diagnosis for a learner. Run it inside the MCP or API container:
//
//   bun --conditions=development scripts/diagnose-vector-path.ts <learnerDid>
//
// get_answer_about_user can answer without touching embeddings or Qdrant (it returns early when
// the consent receipt is empty, and its bounded search swallows non-consent errors), so a text
// answer proves nothing about that path. This runs the same code without the swallowing:
//
//   consent   the learner's consent receipt has credential URIs (a fixture that exercises the path)
//   coverage  consented credentials have vectors in every collection (Qdrant read; throws on error)
//   search    a topic search runs end to end (query embedding + Qdrant search; throws on error)
//
// It prints one JSON line per step, {"step","ok","ms","name","count"}, then {"step":"result","ok"}.
// The exit code is 1 unless every step passed. It never prints the DID, credential URIs, secrets,
// error messages or response bodies: only step names, timings, error class names and counts.
import { runWithAiPrivacyContext } from '../src/ai/privacy';
import { withOwnerOperation } from '../src/services/dataErasure';

export const VECTOR_PATH_STEPS = ['consent', 'coverage', 'search'] as const;
export type VectorPathStep = (typeof VECTOR_PATH_STEPS)[number];

export type VectorPathLine = {
    step: VectorPathStep;
    ok: boolean;
    ms: number;
    name: string | null;
    count: number | null;
};

export type VectorPathCoverage = {
    missingUris: readonly string[];
    partialUris: readonly string[];
    indexedUris: readonly string[];
};

/** The calls this script makes, so tests can pass fakes. */
export type VectorPathDeps = {
    diagnose: (did: string) => Promise<VectorPathCoverage>;
    search: (did: string) => Promise<readonly unknown[]>;
};

const errorName = (error: unknown): string => (error instanceof Error ? error.name : 'Error');

export const runVectorPathDiagnosis = async (
    did: string,
    deps: VectorPathDeps,
    write: (line: VectorPathLine) => void = () => undefined
): Promise<{ ok: boolean; lines: VectorPathLine[] }> => {
    const lines: VectorPathLine[] = [];
    const record = (line: VectorPathLine) => {
        lines.push(line);
        write(line);
    };
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);

    let coverage: VectorPathCoverage;
    try {
        coverage = await deps.diagnose(did);
    } catch (error) {
        // The coverage read covers consent and Qdrant, so name the step that failed.
        for (const step of ['consent', 'coverage'] as const)
            record({ step, ok: false, ms: elapsed(), name: errorName(error), count: null });
        record({ step: 'search', ok: false, ms: 0, name: 'skipped', count: null });
        return { ok: false, lines };
    }

    const consented =
        coverage.missingUris.length + coverage.partialUris.length + coverage.indexedUris.length;
    record({
        step: 'consent',
        ok: consented > 0,
        ms: elapsed(),
        name: consented > 0 ? null : 'EmptyConsent',
        count: consented,
    });
    record({
        step: 'coverage',
        ok: coverage.indexedUris.length > 0,
        ms: elapsed(),
        name: coverage.indexedUris.length > 0 ? null : 'NoIndexedCredentials',
        count: coverage.indexedUris.length,
    });

    const searchStartedAt = performance.now();
    try {
        const hits = await deps.search(did);
        record({
            step: 'search',
            ok: true,
            ms: Math.round(performance.now() - searchStartedAt),
            name: null,
            count: hits.length,
        });
    } catch (error) {
        record({
            step: 'search',
            ok: false,
            ms: Math.round(performance.now() - searchStartedAt),
            name: errorName(error),
            count: null,
        });
    }

    return { ok: lines.every(line => line.ok), lines };
};

if (import.meta.main) {
    const [learnerDid, ...extra] = process.argv.slice(2);
    if (!learnerDid || extra.length) {
        process.stdout.write(`${JSON.stringify({ step: 'result', ok: false, name: 'Usage' })}\n`);
        process.exit(1);
    }
    // A timed-out SDK request may reject later; it has already been reported.
    process.on('unhandledRejection', () => undefined);

    const { diagnoseConsentedCredentialVectors } =
        await import('../src/services/consentedCredentialVectorDiagnostics');
    const { searchCredentialContextsByTopic } = await import('../src/services/credentialSearch');

    // Same owner context as the MCP controllers. No answer model call: the search embeds the
    // fixed query and reads Qdrant, and its errors are not swallowed here.
    const { ok } = await runWithAiPrivacyContext(learnerDid, () =>
        withOwnerOperation(learnerDid, () =>
            runVectorPathDiagnosis(
                learnerDid,
                {
                    diagnose: did => diagnoseConsentedCredentialVectors(did),
                    search: did =>
                        searchCredentialContextsByTopic('learning', did, {
                            limit: 1,
                            expandQueries: false,
                        }),
                },
                line => process.stdout.write(`${JSON.stringify(line)}\n`)
            )
        )
    ).catch(() => {
        process.stdout.write(`${JSON.stringify({ step: 'script', ok: false })}\n`);
        return { ok: false };
    });

    process.stdout.write(`${JSON.stringify({ step: 'result', ok })}\n`);
    // Network clients keep sockets open; the diagnosis is complete.
    process.exit(ok ? 0 : 1);
}
