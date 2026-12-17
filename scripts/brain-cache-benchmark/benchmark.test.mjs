import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { digest } from '../nx-artifact-cache/transport.mjs';
import { outputManifest, validateTasks, verifyPayload } from './driver.mjs';
import { targetId, validateGraph, verifySource } from './prepare.mjs';
import { evaluate, formatSummary } from './summarize.mjs';

const hash = '12345678';
const prerequisite = 'types:build';
const ids = [targetId, prerequisite].sort();
const task = (id, status = 'success') => ({
    id,
    hash: id === targetId ? hash : '87654321',
    code: 0,
    status,
    durationMs: 100,
});
const graph = () => ({
    tasks: {
        tasks: {
            [targetId]: {
                id: targetId,
                target: { project: 'network-brain-service', target: 'build-cache-pilot' },
            },
            [prerequisite]: { id: prerequisite, target: { project: 'types', target: 'build' } },
        },
        dependencies: { [targetId]: [prerequisite], [prerequisite]: [] },
    },
    graph: {
        nodes: {
            'network-brain-service': {
                data: { targets: { 'build-cache-pilot': { cache: true } } },
            },
            types: { data: { targets: { build: { cache: true } } } },
        },
    },
});

test('requires full graph and forbids unexpected task types and cacheable prerequisites', () => {
    assert.deepEqual(validateGraph(graph()), ids);
    const missing = graph();
    missing.tasks.dependencies[targetId] = [];
    assert.throws(() => validateGraph(missing), /prerequisite/);
    const unexpected = graph();
    unexpected.tasks.tasks[prerequisite].target.target = 'test';
    unexpected.graph.nodes.types.data.targets.test = { cache: false };
    assert.throws(() => validateGraph(unexpected), /Unexpected prerequisite/);
    const cacheable = graph();
    cacheable.tasks.tasks[prerequisite].id = 'other:build';
    assert.throws(() => validateGraph(cacheable), /Unexpected cacheable/);
    verifySource('a'.repeat(40), 'a'.repeat(40));
    assert.throws(() => verifySource('b'.repeat(40), 'a'.repeat(40)), /checkout/);
});

test('warm run requires a native hit for Brain and fresh prerequisites', () => {
    const rows = [task(prerequisite), task(targetId, 'remote-cache')];
    const events = [{ operation: 'hit', hash }];
    assert.equal(validateTasks(rows, ids, 'warm', { hash }, events).id, targetId);
    assert.throws(() => validateTasks(rows, ids, 'warm', { hash: '55555555' }, events), /hash/);
    assert.throws(() => validateTasks(rows, ids, 'warm', { hash }, []), /hit/);
    assert.throws(() =>
        validateTasks([task(prerequisite, 'remote-cache'), rows[1]], ids, 'warm', { hash }, events)
    );
    assert.throws(() => validateTasks([rows[1]], ids, 'warm', { hash }, events), /planned graph/);
});

test('output comparison hashes all files and rejects symlinks', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brain-output-'));
    try {
        await mkdir(path.join(dir, 'sub'));
        await writeFile(path.join(dir, 'sub', 'file'), 'one');
        const first = await outputManifest(dir);
        await writeFile(path.join(dir, 'sub', 'file'), 'two');
        assert.notDeepEqual(await outputManifest(dir), first);
        await symlink('sub/file', path.join(dir, 'link'));
        await assert.rejects(outputManifest(dir), /symlink/);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('payload checks identity, exact files, length and digest before use', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'brain-payload-'));
    try {
        const archive = Buffer.from('archive');
        const identity = { source: 'a'.repeat(40) };
        await writeFile(path.join(dir, hash), archive);
        await writeFile(
            path.join(dir, 'manifest.json'),
            JSON.stringify({
                version: 1,
                identity,
                target: targetId,
                hash,
                bytes: archive.length,
                sha256: digest(archive),
            })
        );
        assert.equal((await verifyPayload(dir, identity)).hash, hash);
        await assert.rejects(verifyPayload(dir, { source: 'b'.repeat(40) }));
        await writeFile(path.join(dir, hash), 'tamper!');
        await assert.rejects(verifyPayload(dir, identity));
        await writeFile(path.join(dir, hash), archive);
        await writeFile(path.join(dir, 'extra'), '');
        await assert.rejects(verifyPayload(dir, identity));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

test('summary requires matched hashes, output bytes, hits and completed jobs', () => {
    const identity = { source: 'a'.repeat(40) };
    const outputs = [{ path: 'dist.js', bytes: 1, sha256: 'digest' }];
    const reports = {};
    const jobs = [];
    for (const sample of ['producer', 'off-1', 'off-2', 'warm-1', 'warm-2']) {
        const mode = sample === 'producer' ? sample : sample.split('-')[0];
        const brain = task(targetId, mode === 'warm' ? 'remote-cache' : 'success');
        const transport =
            mode === 'producer'
                ? [{ operation: 'store', hash }]
                : mode === 'warm'
                  ? [{ operation: 'hit', hash }]
                  : [];
        reports[sample] = {
            sample,
            mode,
            identity: { ...identity },
            task: brain,
            tasks: [task(prerequisite), brain],
            plannedIds: ids,
            outputs: structuredClone(outputs),
            transport,
            planMs: 5,
            commandMs: 500,
            runner: {},
        };
        jobs.push({
            name:
                sample === 'producer'
                    ? 'Brain cache / producer'
                    : `Brain cache / ${mode} / ${sample.split('-')[1]}`,
            conclusion: 'success',
            created_at: '2026-01-01T00:00:00Z',
            started_at: '2026-01-01T00:00:01Z',
            completed_at: '2026-01-01T00:00:05Z',
            steps:
                mode === 'warm'
                    ? [
                          {
                              name: 'Download producer payload',
                              conclusion: 'success',
                              started_at: '2026-01-01T00:00:02Z',
                              completed_at: '2026-01-01T00:00:03Z',
                          },
                      ]
                    : [],
        });
    }
    const summary = formatSummary(evaluate(reports, jobs));
    assert.match(summary, /does not cache tests/);
    assert.match(summary, /warm-1 \| [^|]+ \| — \|/);
    assert.match(summary, /does not report a reliable restore duration/);
    const changed = structuredClone(reports);
    changed['warm-1'].outputs[0].sha256 = 'different';
    assert.throws(() => evaluate(changed, jobs), /output bytes/);
    const miss = structuredClone(reports);
    miss['warm-1'].transport = [];
    assert.throws(() => evaluate(miss, jobs), /hit/);
    const otherSource = structuredClone(reports);
    otherSource['off-1'].identity.source = 'b'.repeat(40);
    assert.throws(() => evaluate(otherSource, jobs), /identity/);
    assert.throws(() => evaluate(reports, jobs.slice(1)), /completed job/);
});
