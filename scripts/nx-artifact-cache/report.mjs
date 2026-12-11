import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builds } from './transport.mjs';

const allowedBuilds = new Set(builds.map(project => `${project}:build`));

// These figures are meaningful only when the pilot observed and validated every
// planned task. A fallback is not a zero-hit observation or a hash miss.
export function cacheReport({
    selectionOutcome,
    selectionStatus,
    downloadOutcome,
    testOutcome,
    producerRunId,
    pilot,
}) {
    let availability;
    if (selectionOutcome === 'skipped') availability = 'not-enabled-or-ineligible';
    else if (selectionOutcome !== 'success') availability = 'selection-unavailable';
    else if (selectionStatus === 'selected') {
        availability =
            downloadOutcome === 'success' ? 'artifact-downloaded' : 'download-unavailable';
    } else if (
        ['no-eligible-producer', 'lookup-error', 'ineligible-event'].includes(selectionStatus)
    ) {
        availability = selectionStatus;
    } else availability = 'selection-unavailable';

    const observed =
        pilot?.mode === 'consume' &&
        pilot.observationValidated === true &&
        Array.isArray(pilot.tasks);
    const builds = observed ? pilot.tasks.filter(task => allowedBuilds.has(task.id)) : [];
    return {
        version: 1,
        availability,
        selectionStatus: selectionStatus || null,
        downloadOutcome: downloadOutcome || null,
        testOutcome: testOutcome || null,
        producerRunId: /^\d+$/.test(producerRunId ?? '') ? producerRunId : null,
        cacheState: typeof pilot?.cacheState === 'string' ? pilot.cacheState : null,
        eligibleBuilds: observed ? builds.length : null,
        buildHits: observed ? builds.filter(task => task.status === 'remote-cache').length : null,
        freshBuilds: observed ? builds.filter(task => task.status === 'success').length : null,
        liveConsumed:
            observed && typeof pilot.liveConsumed === 'boolean' ? pilot.liveConsumed : null,
    };
}

export function formatSummary(report) {
    const count = value => (value === null ? 'unknown' : String(value));
    const observationNote =
        report.eligibleBuilds === null && report.testOutcome === 'failure'
            ? 'The test step failed; task observations were not validated, so counts are unknown, not cache misses.'
            : 'Unknown counts mean task observations were not validated; they are not cache misses.';
    return [
        '### Nx build cache availability',
        '',
        `Availability: **${report.availability}**; download: ${report.downloadOutcome ?? 'unknown'}; test step: ${report.testOutcome ?? 'unknown'}.`,
        `Pilot state: ${report.cacheState ?? 'not observed'}; producer run: ${report.producerRunId ?? 'none'}.`,
        '',
        `Eligible builds scheduled: **${count(report.eligibleBuilds)}**; observed build hits: **${count(report.buildHits)}**; eligible builds run fresh: **${count(report.freshBuilds)}**.`,
        `Verified live consumption: **${report.liveConsumed === null ? 'unknown' : report.liveConsumed}**.`,
        '',
        `${observationNote} Tests are always run fresh.`,
        '',
    ].join('\n');
}

async function main() {
    const temp = process.env.RUNNER_TEMP;
    const pilot = await readFile(path.join(temp, 'nx-pilot', 'result.json'), 'utf8')
        .then(JSON.parse)
        .catch(() => null);
    const report = cacheReport({
        selectionOutcome: process.env.LC_NX_SELECTION_OUTCOME,
        selectionStatus: process.env.LC_NX_SELECTION_STATUS,
        downloadOutcome: process.env.LC_NX_DOWNLOAD_OUTCOME,
        testOutcome: process.env.LC_NX_TEST_OUTCOME,
        producerRunId: process.env.LC_NX_PRODUCER_RUN_ID,
        pilot,
    });
    const output = path.join(temp, 'nx-cache-summary');
    await mkdir(output, { recursive: true });
    await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
    if (process.env.GITHUB_STEP_SUMMARY)
        await appendFile(process.env.GITHUB_STEP_SUMMARY, formatSummary(report));
    console.log(formatSummary(report));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await main();
}
