import assert from 'node:assert/strict';
import { appendFile, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { targetId } from './prepare.mjs';
import { validateTasks } from './driver.mjs';

const seconds = ms => `${(ms / 1000).toFixed(2)}s`;

export function evaluate(producer, warm, jobs) {
    assert.equal(producer.mode, 'producer');
    assert.equal(warm.mode, 'warm');
    assert.deepEqual(producer.identity, warm.identity);
    assert.equal(producer.task.id, targetId);
    assert.equal(producer.task.hash, warm.task.hash);
    assert.equal(producer.task.hash, warm.cold?.task?.hash);
    assert.deepEqual(producer.plannedIds, warm.plannedIds);
    assert.deepEqual(producer.outputs, warm.outputs);
    assert.deepEqual(warm.outputs, warm.normalOutputs);
    assert.deepEqual(warm.outputs, warm.cold?.outputs);
    assert.ok(producer.outputs.length > 0);
    assert.ok(
        producer.transport.some(e => e.operation === 'store' && e.hash === producer.task.hash)
    );
    validateTasks(producer.tasks, producer.plannedIds, 'producer', undefined, producer.transport);
    validateTasks(
        warm.tasks,
        warm.plannedIds,
        'warm',
        { hash: producer.task.hash },
        warm.transport
    );
    assert.deepEqual(
        validateTasks(warm.cold.tasks, warm.plannedIds, 'producer', undefined, []),
        warm.cold.task
    );
    for (const ms of [
        producer.commandMs,
        producer.task.durationMs,
        producer.planMs,
        warm.commandMs,
        warm.normalMs,
        warm.clientMs,
        warm.resolutionMs,
        warm.planMs,
        warm.cold.planMs,
        warm.cold.commandMs,
        warm.cold.task.durationMs,
    ])
        assert.ok(Number.isFinite(ms) && ms >= 0, 'Invalid timing');
    const jobFor = name => {
        const matches = jobs.filter(job => job.name === name);
        assert.equal(matches.length, 1, `Missing job ${name}`);
        const job = matches[0];
        assert.equal(job.conclusion, 'success');
        const started = Date.parse(job.started_at),
            completed = Date.parse(job.completed_at);
        assert.ok(Number.isFinite(started) && Number.isFinite(completed) && completed >= started);
        return { job, ms: completed - started };
    };
    const p = jobFor('Brain declarations / producer');
    const w = jobFor('Brain declarations / consumer');
    function stepMs(job, name) {
        const step = job.steps?.find(row => row.name === name);
        assert.equal(step?.conclusion, 'success', `Missing step ${name}`);
        const ms = Date.parse(step.completed_at) - Date.parse(step.started_at);
        assert.ok(Number.isFinite(ms) && ms >= 0);
        return ms;
    }
    return {
        producer,
        warm,
        producerJobMs: p.ms,
        consumerJobMs: w.ms,
        uploadMs: stepMs(p.job, 'Upload producer payload'),
        downloadMs: stepMs(w.job, 'Download producer payload'),
    };
}

export function formatSummary({
    producer,
    warm,
    producerJobMs,
    consumerJobMs,
    uploadMs,
    downloadMs,
}) {
    return [
        '## Brain declaration cache proof',
        '',
        `The restored pilot matched all ${warm.outputs.length} declaration and map files from both the producer and the normal Brain build. The normal JavaScript bundle was retained, and the fresh downstream client resolved and built against the restored declarations.`,
        '',
        `Producer full graph: **${seconds(producer.commandMs)}**; fresh declaration task: **${seconds(producer.task.durationMs)}**; complete producer job: **${seconds(producerJobMs)}**; payload upload: **${seconds(uploadMs)}**.`,
        '',
        `Same consumer runner: cold declaration full graph **${seconds(warm.cold.commandMs)}**, warm full graph **${seconds(warm.commandMs)}**, difference **${seconds(warm.cold.commandMs - warm.commandMs)}**; cold declaration task **${seconds(warm.cold.task.durationMs)}**. Cold graph planning: **${seconds(warm.cold.planMs)}**; warm graph planning: **${seconds(warm.planMs)}**.`,
        '',
        `Consumer normal Brain graph: **${seconds(warm.normalMs)}**; payload download: **${seconds(downloadMs)}**; downstream client build: **${seconds(warm.clientMs)}**; resolution check: **${seconds(warm.resolutionMs)}**; complete consumer job: **${seconds(consumerJobMs)}**.`,
        '',
        'One same-runner cold/warm pair, with cold always first: filesystem and toolchain warming may bias the difference. The normal and pilot builds do different work. No reliable cached-task restore duration or PR critical-path savings can be inferred. This proof does not cache tests or modify production CI.',
        '',
    ].join('\n');
}

async function main() {
    const [directory, jobsFile] = process.argv.slice(2);
    assert.ok(directory && jobsFile);
    const reports = {};
    for (const entry of await readdir(directory)) {
        const report = JSON.parse(
            await readFile(path.join(directory, entry, 'result.json'), 'utf8')
        );
        assert.ok(!reports[report.sample]);
        reports[report.sample] = report;
    }
    assert.deepEqual(Object.keys(reports).sort(), ['producer', 'warm']);
    const text = formatSummary(
        evaluate(reports.producer, reports.warm, JSON.parse(await readFile(jobsFile, 'utf8')))
    );
    console.log(text);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, text);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
