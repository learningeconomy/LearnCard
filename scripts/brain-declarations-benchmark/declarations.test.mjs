import assert from 'node:assert/strict';
import {
    chmod,
    mkdtemp,
    mkdir,
    readFile,
    realpath,
    rm,
    symlink,
    writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    declarationManifest,
    overlayDeclarations,
    validateClientOutputs,
} from './declarations.mjs';
import { validateGraph, targetId } from './prepare.mjs';
import { command, validateTasks } from './driver.mjs';
import { evaluate, formatSummary } from './summarize.mjs';

async function write(root, file, content) {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), content);
}

test('client build runs Bun in the client directory and requires freshly generated products', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'brain-client-probe-'));
    try {
        const bin = path.join(root, 'bin');
        const client = path.join(root, 'client');
        const output = path.join(client, 'dist');
        const probe = path.join(root, 'invocation');
        await mkdir(bin);
        await mkdir(client);
        await writeFile(
            path.join(bin, 'bun'),
            '#!/bin/sh\nprintf "%s\\n%s %s\\n" "$PWD" "$1" "$2" > "$CLIENT_PROBE"\n'
        );
        await chmod(path.join(bin, 'bun'), 0o755);
        await command(
            ['run', 'build'],
            { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLIENT_PROBE: probe },
            { cwd: client }
        );
        assert.equal(await readFile(probe, 'utf8'), `${await realpath(client)}\nrun build\n`);
        await assert.rejects(validateClientOutputs(output));
        for (const name of [
            'index.cjs',
            'brain-client.esm.js',
            'brain-client.cjs.development.cjs',
            'brain-client.cjs.production.min.cjs',
            'index.d.ts',
            'index.d.cts',
        ])
            await write(output, name, 'generated');
        await validateClientOutputs(output);
        await writeFile(path.join(output, 'index.d.ts'), '');
        await assert.rejects(validateClientOutputs(output), /empty client output/);
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test('compares all declaration and map paths and bytes, retaining bundle on overlay', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'brain-dts-'));
    const normal = path.join(root, 'normal'),
        pilot = path.join(root, 'pilot');
    try {
        for (const dir of [normal, pilot]) {
            await write(dir, 'index.d.ts', 'export type X = 1');
            await write(dir, 'index.d.ts.map', '{"sources":["../src/index.ts"]}');
            await write(dir, 'nested/foo.d.ts', 'export type Y = 2');
        }
        await write(normal, 'index.js', 'bundle');
        const expected = await declarationManifest(normal);
        assert.deepEqual(await declarationManifest(pilot, true), expected);
        await overlayDeclarations(pilot, normal, expected);
        assert.equal(await readFile(path.join(normal, 'index.js'), 'utf8'), 'bundle');
        await write(pilot, 'nested/foo.d.ts', 'changed');
        await assert.rejects(overlayDeclarations(pilot, normal, expected), /do not match/);
        await write(pilot, 'nested/foo.d.ts', 'export type Y = 2');
        await write(pilot, 'unexpected.json', '{}');
        await assert.rejects(declarationManifest(pilot, true), /Unexpected pilot output/);
        await rm(path.join(pilot, 'unexpected.json'));
        await symlink('index.d.ts', path.join(pilot, 'alias.d.ts'));
        await assert.rejects(declarationManifest(pilot, true), /symlink/);
    } finally {
        await rm(root, { force: true, recursive: true });
    }
});

test('requires prerequisites and a native hit for the declaration task', () => {
    const dependency = 'types:build';
    const graph = {
        tasks: {
            tasks: {
                [targetId]: {
                    id: targetId,
                    target: {
                        project: 'network-brain-service',
                        target: 'build-cache-declarations-pilot',
                    },
                },
                [dependency]: { id: dependency, target: { project: 'types', target: 'build' } },
            },
            dependencies: { [targetId]: [dependency] },
        },
        graph: {
            nodes: {
                'network-brain-service': {
                    data: { targets: { 'build-cache-declarations-pilot': { cache: true } } },
                },
                types: { data: { targets: { build: { cache: true } } } },
            },
        },
    };
    const ids = validateGraph(graph);
    const rows = [
        { id: dependency, hash: '87654321', code: 0, status: 'success' },
        { id: targetId, hash: '12345678', code: 0, status: 'remote-cache' },
    ];
    assert.equal(
        validateTasks(rows, ids, 'warm', { hash: '12345678' }, [
            { operation: 'hit', hash: '12345678' },
        ]).id,
        targetId
    );
    assert.throws(() => validateTasks(rows, ids, 'warm', { hash: '12345678' }, []), /hit/);
    graph.tasks.dependencies[targetId] = [];
    assert.throws(() => validateGraph(graph), /prerequisite/);
});

test('summary requires identical normal output and real cache hit', () => {
    const hash = '12345678';
    const ids = [targetId, 'types:build'].sort();
    const base = { id: targetId, hash, code: 0, status: 'success', durationMs: 1000 };
    const dependency = { id: 'types:build', hash: '87654321', code: 0, status: 'success' };
    const outputs = [{ path: 'index.d.ts', bytes: 3, sha256: 'abc' }];
    const producer = {
        mode: 'producer',
        identity: { source: 'a'.repeat(40) },
        task: base,
        tasks: [base, dependency],
        plannedIds: ids,
        outputs,
        transport: [{ operation: 'store', hash }],
        commandMs: 2000,
        planMs: 100,
    };
    const warmTask = { ...base, status: 'remote-cache', durationMs: 0 };
    const warm = {
        mode: 'warm',
        identity: { ...producer.identity },
        task: warmTask,
        tasks: [warmTask, dependency],
        plannedIds: ids,
        outputs: structuredClone(outputs),
        normalOutputs: structuredClone(outputs),
        cold: {
            task: { ...base },
            tasks: [{ ...base }, dependency],
            outputs: structuredClone(outputs),
            commandMs: 2000,
            planMs: 100,
        },
        transport: [{ operation: 'hit', hash }],
        commandMs: 1000,
        normalMs: 3000,
        clientMs: 4000,
        resolutionMs: 500,
        planMs: 100,
    };
    const step = name => ({
        name,
        conclusion: 'success',
        started_at: '2026-01-01T00:00:01Z',
        completed_at: '2026-01-01T00:00:02Z',
    });
    const job = (name, stepName) => ({
        name,
        conclusion: 'success',
        started_at: '2026-01-01T00:00:00Z',
        completed_at: '2026-01-01T00:00:10Z',
        steps: [step(stepName)],
    });
    const jobs = [
        job('Brain declarations / producer', 'Upload producer payload'),
        job('Brain declarations / consumer', 'Download producer payload'),
    ];
    assert.match(
        formatSummary(evaluate(producer, warm, jobs)),
        /No reliable cached-task restore duration/
    );
    const bad = structuredClone(warm);
    bad.normalOutputs[0].sha256 = 'different';
    assert.throws(() => evaluate(producer, bad, jobs));
    const miss = structuredClone(warm);
    miss.transport = [];
    assert.throws(() => evaluate(producer, miss, jobs), /hit/);
    const coldMiss = structuredClone(warm);
    coldMiss.cold.tasks[0].status = 'remote-cache';
    assert.throws(() => evaluate(producer, coldMiss, jobs));
    const coldHash = structuredClone(warm);
    coldHash.cold.task.hash = '99999999';
    assert.throws(() => evaluate(producer, coldHash, jobs));
    const coldOutput = structuredClone(warm);
    coldOutput.cold.outputs[0].sha256 = 'different';
    assert.throws(() => evaluate(producer, coldOutput, jobs));
});
