import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpus, release } from 'node:os';
import { lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { cacheServer, digest } from '../nx-artifact-cache/transport.mjs';
import { targetId, validateGraph, verifySource } from './prepare.mjs';

const hook = 'nx-cache-pilot-observer.cjs';
const outputDir = 'services/learn-card-network/brain-service/dist-cache-pilot';
const hashPattern = /^[a-f0-9]{8,64}$/;

// Compare every output file, including WASM/wrappers and declarations. The
// diagnostic does not silently treat missing outputs or symlinks as parity.
export async function outputManifest(directory) {
    const entries = [];
    const visit = async (relative = '') => {
        const dir = path.join(directory, relative);
        for (const name of (await readdir(dir)).sort()) {
            const entry = path.join(relative, name);
            const stat = await lstat(path.join(directory, entry));
            assert.ok(!stat.isSymbolicLink(), `Unexpected output symlink ${entry}`);
            if (stat.isDirectory()) await visit(entry);
            else {
                assert.ok(stat.isFile(), `Unexpected output type ${entry}`);
                const bytes = await readFile(path.join(directory, entry));
                entries.push({
                    path: entry.split(path.sep).join('/'),
                    bytes: bytes.length,
                    sha256: digest(bytes),
                });
            }
        }
    };
    await visit();
    assert.ok(entries.length, 'Pilot build did not produce any output files');
    return entries;
}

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

const command = (args, env) =>
    new Promise((resolve, reject) => {
        const child = spawn('bun', args, { env, stdio: 'inherit' });
        child.once('error', reject);
        child.once('close', code =>
            code === 0 ? resolve() : reject(new Error(`Nx exited with ${code ?? 'signal'}`))
        );
    });

async function main() {
    const mode = process.argv[2];
    assert.ok(['producer', 'off', 'warm'].includes(mode));
    const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    verifySource(source, process.env.BRAIN_BENCH_SOURCE_SHA);
    const temp = process.env.RUNNER_TEMP;
    assert.ok(temp && process.env.GITHUB_RUN_ID && process.env.GITHUB_RUN_ATTEMPT);
    const resultPath = path.join(temp, 'brain-benchmark-result');
    const payloadPath = path.join(temp, 'brain-benchmark-payload');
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
    if (mode === 'off') env.NX_SKIP_NX_CACHE = 'true';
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
        const graphPath = path.join(resultPath, 'graph.json');
        const planStarted = performance.now();
        await command(['x', 'nx', 'run', targetId, `--graph=${graphPath}`], env);
        const planMs = performance.now() - planStarted;
        const plannedIds = validateGraph(JSON.parse(await readFile(graphPath, 'utf8')));
        const manifest = mode === 'warm' ? await verifyPayload(payloadPath, identity) : undefined;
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
        const outputs = await outputManifest(outputDir);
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
