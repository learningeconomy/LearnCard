import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpus, release } from 'node:os';
import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { cacheServer, digest } from '../nx-artifact-cache/transport.mjs';
import { targetId, validateGraph, verifySource } from './prepare.mjs';
import {
    declarationManifest,
    overlayDeclarations,
    validateClientOutputs,
} from './declarations.mjs';

const hook = 'nx-cache-pilot-observer.cjs';
const outputDir = 'services/learn-card-network/brain-service/dist-declarations-pilot';
const normalDir = 'services/learn-card-network/brain-service/dist';
const hashPattern = /^[a-f0-9]{8,64}$/;

export async function verifyPayload(directory, expected) {
    const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
    assert.equal(manifest.version, 1);
    assert.deepEqual(manifest.identity, expected);
    assert.equal(manifest.target, targetId);
    assert.match(manifest.hash, hashPattern);
    assert.deepEqual((await readdir(directory)).sort(), ['manifest.json', manifest.hash].sort());
    const file = path.join(directory, manifest.hash);
    const stat = await lstat(file);
    assert.ok(stat.isFile() && !stat.isSymbolicLink());
    assert.ok(manifest.bytes > 0 && manifest.bytes <= 128 * 1024 * 1024);
    assert.equal(stat.size, manifest.bytes);
    assert.equal(digest(await readFile(file)), manifest.sha256);
    return manifest;
}

export function validateTasks(tasks, plannedIds, mode, manifest, events) {
    assert.ok(Array.isArray(tasks));
    assert.deepEqual(
        tasks.map(task => task.id).sort(),
        plannedIds,
        'Observed tasks differ from the planned graph'
    );
    for (const task of tasks) {
        assert.equal(task.code, 0, task.id);
        assert.match(task.hash, hashPattern);
        assert.equal(
            task.status,
            mode === 'warm' && task.id === targetId ? 'remote-cache' : 'success',
            task.id
        );
    }
    const task = tasks.find(row => row.id === targetId);
    assert.ok(task, 'Brain pilot task was not observed');
    if (mode === 'warm') {
        assert.equal(task.hash, manifest.hash, 'Warm task hash must match producer');
        assert.ok(
            events.some(event => event.operation === 'hit' && event.hash === task.hash),
            'No matching native HTTP hit'
        );
    }
    return task;
}

export const command = (args, env, options = {}) =>
    new Promise((resolve, reject) => {
        const child = spawn('bun', args, { ...options, env, stdio: 'inherit' });
        child.once('error', reject);
        child.once('close', code =>
            code === 0 ? resolve() : reject(new Error(`Nx exited with ${code ?? 'signal'}`))
        );
    });

async function main() {
    const mode = process.argv[2];
    assert.ok(['producer', 'warm'].includes(mode));
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    verifySource(source, process.env.BRAIN_BENCH_SOURCE_SHA);
    const temp = process.env.RUNNER_TEMP;
    assert.ok(temp && process.env.GITHUB_RUN_ID && process.env.GITHUB_RUN_ATTEMPT);
    const resultPath = path.join(temp, 'brain-declarations-result');
    const payloadPath = path.join(temp, 'brain-declarations-payload');
    await mkdir(resultPath, { recursive: true });
    const original = await readFile('nx.json', 'utf8');
    const observer = await readFile(new URL('../nx-artifact-cache/observe.cjs', import.meta.url));
    const identity = {
        source,
        runId: process.env.GITHUB_RUN_ID,
        runAttempt: process.env.GITHUB_RUN_ATTEMPT,
        node: process.version,
        bun: execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
        nx: JSON.parse(await readFile('node_modules/nx/package.json', 'utf8')).version,
        platform: process.platform,
        arch: process.arch,
        lock: digest(await readFile('bun.lock')),
        nxConfig: digest(original),
        observer: digest(observer),
        nodeEnv: process.env.NODE_ENV ?? '',
        nodeOptionsDigest: digest(process.env.NODE_OPTIONS ?? ''),
    };
    const env = {
        ...process.env,
        NX_DAEMON: 'false',
        NX_ISOLATE_PLUGINS: 'false',
        NX_TUI: 'false',
        NX_NO_CLOUD: 'true',
        NX_CACHE_FAILURES: 'false',
        NX_CACHE_DIRECTORY: path.join(resultPath, 'local-cache'),
        NX_WORKSPACE_DATA_DIRECTORY: path.join(resultPath, 'workspace-data'),
        LC_NX_PILOT_TASKS: path.join(resultPath, 'tasks.json'),
    };
    for (const key of [
        'NX_SKIP_NX_CACHE',
        'NX_SKIP_REMOTE_CACHE',
        'NX_SELF_HOSTED_REMOTE_CACHE_SERVER',
        'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN',
    ])
        delete env[key];
    for (const key of ['SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT', 'NODE_PATH'])
        delete env[key];
    env.SENTRY_BUILD_TELEMETRY = 'false';
    let server;
    let hookCreated = false;
    try {
        await rm(outputDir, { recursive: true, force: true });
        await writeFile(hook, observer, { flag: 'wx' });
        hookCreated = true;
        const config = JSON.parse(original);
        config.plugins = [...(config.plugins ?? []), `./${hook}`];
        await writeFile('nx.json', JSON.stringify(config));
        // Graph planning and execution both retain every dependency task. Running
        // with --excludeTaskDependencies would invalidate the dependent-output
        // hashing proof and could produce an unsafe or incomparable cache key.
        let normalOutputs;
        let normalMs;
        if (mode === 'warm') {
            // Build normally and capture the complete declaration tree first.
            // This uses no supplied Sentry token and cannot export Nx cache data.
            const start = performance.now();
            await command(['x', 'nx', 'run', 'network-brain-service:build'], {
                ...env,
                NX_SKIP_NX_CACHE: 'true',
            });
            normalMs = performance.now() - start;
            normalOutputs = await declarationManifest(normalDir);
            // Do not reuse metadata or local results created by the normal build.
            await rm(env.NX_CACHE_DIRECTORY, { recursive: true, force: true });
            await rm(env.NX_WORKSPACE_DATA_DIRECTORY, { recursive: true, force: true });
        }
        const graphPath = path.join(resultPath, 'graph.json');
        const planStarted = performance.now();
        await command(['x', 'nx', 'run', targetId, `--graph=${graphPath}`], env);
        const planMs = performance.now() - planStarted;
        const plannedIds = validateGraph(JSON.parse(await readFile(graphPath, 'utf8')));
        const manifest = mode === 'warm' ? await verifyPayload(payloadPath, identity) : undefined;
        let cold;
        if (mode === 'warm') {
            // Same runner, graph and source as the warm pass; cache reads and
            // writes are disabled and workspace state is separate.
            const coldEnv = {
                ...env,
                NX_SKIP_NX_CACHE: 'true',
                NX_CACHE_DIRECTORY: path.join(resultPath, 'cold-local-cache'),
                NX_WORKSPACE_DATA_DIRECTORY: path.join(resultPath, 'cold-workspace-data'),
                LC_NX_PILOT_TASKS: path.join(resultPath, 'cold-tasks.json'),
            };
            const coldGraphPath = path.join(resultPath, 'cold-graph.json');
            const coldPlanStart = performance.now();
            await command(['x', 'nx', 'run', targetId, `--graph=${coldGraphPath}`], coldEnv);
            const planMs = performance.now() - coldPlanStart;
            assert.deepEqual(
                validateGraph(JSON.parse(await readFile(coldGraphPath, 'utf8'))),
                plannedIds,
                'Cold and warm task graphs differ'
            );
            await rm(outputDir, { recursive: true, force: true });
            const coldStart = performance.now();
            await command(['x', 'nx', 'run', targetId], coldEnv);
            const commandMs = performance.now() - coldStart;
            const tasks = JSON.parse(await readFile(coldEnv.LC_NX_PILOT_TASKS, 'utf8'));
            const task = validateTasks(tasks, plannedIds, 'producer', undefined, []);
            assert.equal(task.hash, manifest.hash, 'Cold task hash differs from producer');
            const outputs = await declarationManifest(outputDir, true);
            assert.deepEqual(outputs, manifest.outputs, 'Cold and producer declarations differ');
            assert.deepEqual(outputs, normalOutputs, 'Cold and normal declarations differ');
            cold = { planMs, commandMs, task, tasks, outputs };
            await rm(outputDir, { recursive: true, force: true });
        }
        if (mode !== 'off') {
            server = await cacheServer(payloadPath, { writable: mode === 'producer' });
            env.NX_SELF_HOSTED_REMOTE_CACHE_SERVER = server.url;
            env.NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN = server.token;
        }
        const started = performance.now();
        await command(['x', 'nx', 'run', targetId], env);
        const commandMs = performance.now() - started;
        const tasks = JSON.parse(await readFile(env.LC_NX_PILOT_TASKS, 'utf8'));
        const task = validateTasks(tasks, plannedIds, mode, manifest, server?.events ?? []);
        const outputs = await declarationManifest(outputDir, true);
        let clientMs;
        let resolutionMs;
        if (mode === 'warm') {
            assert.deepEqual(
                outputs,
                manifest.outputs,
                'Producer and restored declaration trees differ'
            );
            await overlayDeclarations(outputDir, normalDir, normalOutputs);
            // Run the real client build directly so Nx cannot rebuild Brain over
            // the declarations just restored. Trace its normal TypeScript config
            // first and prove it resolves the installed package's dist entrypoint.
            const startResolution = performance.now();
            const trace = execFileSync(
                'bun',
                [
                    'x',
                    'tsc',
                    '-p',
                    'packages/learn-card-network/brain-client/tsconfig.json',
                    '--noEmit',
                    '--traceResolution',
                ],
                { env, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 }
            );
            resolutionMs = performance.now() - startResolution;
            assert.match(
                trace,
                /successfully resolved to ['"]\/[^'"]*brain-service\/dist\/index\.d\.ts['"]/i,
                'Client did not resolve restored Brain declarations'
            );
            const clientStart = performance.now();
            const clientDir = 'packages/learn-card-network/brain-client';
            await rm(path.join(clientDir, 'dist'), { recursive: true, force: true });
            await command(['run', 'build'], env, { cwd: clientDir });
            await validateClientOutputs(path.join(clientDir, 'dist'));
            clientMs = performance.now() - clientStart;
            assert.deepEqual(
                await declarationManifest(normalDir),
                normalOutputs,
                'Client changed restored declarations'
            );
        }
        if (mode === 'producer') {
            const archive = await readFile(path.join(payloadPath, task.hash));
            assert.ok(
                server.events.some(event => event.operation === 'store' && event.hash === task.hash)
            );
            // Prerequisites also build freshly on the producer. Export only the
            // Brain archive, so warm consumers must rebuild all prerequisites.
            for (const name of await readdir(payloadPath)) {
                assert.match(name, hashPattern);
                if (name !== task.hash) await rm(path.join(payloadPath, name));
            }
            await writeFile(
                path.join(payloadPath, 'manifest.json'),
                JSON.stringify(
                    {
                        version: 1,
                        identity,
                        target: targetId,
                        hash: task.hash,
                        bytes: archive.length,
                        sha256: digest(archive),
                        outputs,
                    },
                    null,
                    2
                )
            );
            await verifyPayload(payloadPath, identity);
        }
        await writeFile(
            path.join(resultPath, 'result.json'),
            JSON.stringify(
                {
                    version: 1,
                    mode,
                    sample: process.env.BRAIN_BENCH_SAMPLE,
                    identity,
                    runner: {
                        imageOS: process.env.ImageOS,
                        imageVersion: process.env.ImageVersion,
                        kernel: release(),
                        cpu: cpus()[0]?.model,
                        cpuCount: cpus().length,
                    },
                    task,
                    tasks,
                    plannedIds,
                    planMs,
                    commandMs,
                    cold,
                    normalMs,
                    clientMs,
                    resolutionMs,
                    normalOutputs,
                    outputs,
                    transport: server?.events ?? [],
                },
                null,
                2
            )
        );
    } finally {
        if (server) await server.close();
        await writeFile('nx.json', original);
        if (hookCreated) await rm(hook, { force: true });
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await main();
