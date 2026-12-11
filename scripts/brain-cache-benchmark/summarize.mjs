import assert from 'node:assert/strict';
import { appendFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { targetId } from './prepare.mjs';
import { validateTasks } from './driver.mjs';

const keys = ['producer', 'off-1', 'off-2', 'warm-1', 'warm-2'];

const seconds = ms => (ms / 1000).toFixed(2);
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;

export function evaluate(reports, jobs) {
    assert.deepEqual(
        Object.keys(reports).sort(),
        [...keys].sort(),
        'Missing or duplicate benchmark samples'
    );
    const producer = reports.producer;
    assert.equal(producer.mode, 'producer');
    assert.equal(producer.task?.id, targetId);
    assert.equal(producer.task?.status, 'success');
    assert.equal(producer.task?.code, 0);
    assert.match(producer.identity?.source ?? '', /^[a-f0-9]{40}$/);
    assert.ok(
        producer.transport.some(
            event => event.operation === 'store' && event.hash === producer.task.hash
        )
    );
    assert.ok(Array.isArray(producer.outputs) && producer.outputs.length > 0);
    const result = [];
    for (const key of keys) {
        const report = reports[key];
        const mode = key === 'producer' ? 'producer' : key.split('-')[0];
        assert.equal(report.sample, key);
        assert.equal(report.mode, mode);
        assert.deepEqual(
            report.identity,
            producer.identity,
            `Runtime/source identity differs for ${key}`
        );
        assert.equal(report.task?.id, targetId);
        assert.equal(report.task?.code, 0);
        assert.equal(report.task?.hash, producer.task.hash, `Nx task hash differs for ${key}`);
        assert.equal(report.task?.status, mode === 'warm' ? 'remote-cache' : 'success');
        assert.deepEqual(report.outputs, producer.outputs, `Pilot output bytes differ for ${key}`);
        assert.deepEqual(report.plannedIds, producer.plannedIds, `Task graph differs for ${key}`);
        const task = validateTasks(
            report.tasks,
            report.plannedIds,
            mode,
            { hash: producer.task.hash },
            report.transport
        );
        assert.deepEqual(task, report.task, `Inconsistent Brain task in ${key}`);
        for (const value of [report.commandMs, report.task.durationMs, report.planMs])
            assert.ok(Number.isFinite(value) && value >= 0, `Invalid timing for ${key}`);
        if (mode === 'warm')
            assert.ok(
                report.transport.some(
                    event => event.operation === 'hit' && event.hash === report.task.hash
                )
            );
        if (mode === 'off') assert.deepEqual(report.transport, []);
        const name =
            key === 'producer'
                ? 'Brain cache / producer'
                : `Brain cache / ${mode} / ${key.split('-')[1]}`;
        const matching = jobs.filter(job => job.name === name);
        assert.equal(matching.length, 1, `Expected one completed job ${name}`);
        const job = matching[0];
        assert.equal(job.conclusion, 'success', name);
        const created = Date.parse(job.created_at);
        const started = Date.parse(job.started_at);
        const completed = Date.parse(job.completed_at);
        assert.ok(
            Number.isFinite(created) &&
                Number.isFinite(started) &&
                Number.isFinite(completed) &&
                created <= started &&
                started <= completed,
            `Invalid job timestamps ${name}`
        );
        const download = job.steps?.find(step => step.name === 'Download producer payload');
        if (mode === 'warm')
            assert.equal(
                download?.conclusion,
                'success',
                `No successful payload download in ${name}`
            );
        const downloadMs =
            download?.conclusion === 'success'
                ? Date.parse(download.completed_at) - Date.parse(download.started_at)
                : 0;
        assert.ok(Number.isFinite(downloadMs) && downloadMs >= 0);
        result.push({
            key,
            mode,
            commandMs: report.commandMs,
            taskMs: report.task.durationMs,
            planMs: report.planMs,
            jobMs: completed - started,
            queueMs: started - created,
            downloadMs,
            cpu: report.runner.cpu ?? 'unknown',
            image: report.runner.imageVersion ?? 'unknown',
        });
    }
    return result;
}

export function formatSummary(rows) {
    const off = rows.filter(row => row.mode === 'off');
    const warm = rows.filter(row => row.mode === 'warm');
    const producer = rows.find(row => row.mode === 'producer');
    const lines = [
        '## Brain build cache diagnostic',
        '',
        'This benchmark runs the experimental publication-free pilot target on one frozen source SHA. It does not cache tests, exercise a production PR Test job, or measure merge-queue critical-path savings.',
        '',
        '| Sample | Full build graph | Brain task | Graph plan | Artifact download | Complete job | Queue wait | CPU / image |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ];
    for (const row of rows)
        lines.push(
            `| ${row.key} | ${seconds(row.commandMs)}s | ${row.mode === 'warm' ? '—' : `${seconds(row.taskMs)}s`} | ${seconds(row.planMs)}s | ${seconds(row.downloadMs)}s | ${seconds(row.jobMs)}s | ${seconds(row.queueMs)}s | ${row.cpu} / ${row.image} |`
        );
    lines.push(
        '',
        `Mean complete off job: **${seconds(mean(off.map(row => row.jobMs)))}s**; mean warm job: **${seconds(mean(warm.map(row => row.jobMs)))}s**. Difference: **${seconds(mean(off.map(row => row.jobMs)) - mean(warm.map(row => row.jobMs)))}s**. Producer job: **${seconds(producer.jobMs)}s** plus **${seconds(producer.queueMs)}s** queue wait.`,
        '',
        'Nx does not report a reliable restore duration for a cached task, so warm task times are omitted; the full build graph and complete job include restore work. All warm samples must demonstrate the same native task hash, an authenticated HTTP hit and byte-identical pilot outputs to the fresh samples. Two observations per arm and different runner CPUs can produce noise; do not extrapolate the difference to full CI or claim producer amortization without further measurements.',
        ''
    );
    return lines.join('\n');
}

async function main() {
    const directory = process.argv[2];
    const jobsFile = process.argv[3];
    assert.ok(directory && jobsFile);
    const reports = {};
    for (const entry of await readdir(directory)) {
        const file = path.join(directory, entry, 'result.json');
        const report = JSON.parse(await readFile(file, 'utf8'));
        assert.ok(!reports[report.sample], `Duplicate sample ${report.sample}`);
        reports[report.sample] = report;
    }
    const jobs = JSON.parse(await readFile(jobsFile, 'utf8'));
    const summary = formatSummary(evaluate(reports, jobs));
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
