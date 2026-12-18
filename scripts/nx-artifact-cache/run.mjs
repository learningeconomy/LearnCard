import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile, readdir, rm, appendFile } from 'node:fs/promises';
import { cpus, release } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { builds, cacheServer, digest, json, verifyCache } from './transport.mjs';
import { consumerRange, trustedProducerEvent } from './select-producer.cjs';

const hook = 'nx-cache-pilot-observer.cjs';
const allowed = builds.map(project => `${project}:build`);

export function validateProducerContext(sourceSha, githubSha, ref, event) {
    assert.equal(sourceSha, githubSha);
    assert.equal(ref, 'refs/heads/main');
    assert.ok(trustedProducerEvent(event), 'Expected a trusted producer event');
}

export function validatePolicy(graph) {
    for (const task of Object.values(graph.tasks.tasks)) {
        const target = graph.graph.nodes[task.target.project].data.targets[task.target.target];
        if (allowed.includes(task.id)) {
            assert.equal(target.cache, true);
            assert.deepEqual(target.inputs, ['sdkBuild', '^sdkBuild']);
        } else {
            assert.notEqual(target.cache, true, `Unaudited cacheable task: ${task.id}`);
        }
    }
}

export function validateResults(tasks, graph) {
    assert.deepEqual(tasks.map(task => task.id).sort(), Object.keys(graph.tasks.tasks).sort());
    for (const task of tasks) {
        assert.equal(task.code, 0, task.id);
        assert.ok(['success', 'remote-cache'].includes(task.status), task.id);
        if (!allowed.includes(task.id)) assert.equal(task.status, 'success', task.id);
    }
}

export const command = (cwd, args, env, timeoutMs = 0) =>
    new Promise((resolve, reject) => {
        const child = spawn(args[0], args.slice(1), {
            cwd,
            env,
            stdio: 'inherit',
            detached: timeoutMs > 0,
        });
        const timer = timeoutMs
            ? setTimeout(() => {
                  // Planning is read-only and owns this process group. Stop its workers
                  // before restoring configuration and starting the fresh fallback.
                  try {
                      process.kill(-child.pid, 'SIGKILL');
                  } catch (error) {
                      if (error.code !== 'ESRCH') child.kill('SIGKILL');
                  }
              }, timeoutMs)
            : undefined;
        child.on('error', error => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', code => {
            clearTimeout(timer);
            resolve(code ?? 1);
        });
    });

export async function readObservation(mode, file) {
    try {
        const tasks = await json(file);
        assert.ok(
            Array.isArray(tasks) &&
                tasks.every(
                    task =>
                        typeof task?.id === 'string' &&
                        typeof task.target === 'string' &&
                        typeof task.hash === 'string' &&
                        typeof task.status === 'string' &&
                        Number.isInteger(task.code)
                )
        );
        return tasks;
    } catch (error) {
        if (mode === 'produce') throw error;
        return undefined;
    }
}

export async function diagnostic(mode, write) {
    try {
        await write();
    } catch (error) {
        if (mode === 'produce') throw error;
        console.warn('Nx artifact pilot: diagnostic output unavailable');
    }
}

export async function startCache(mode, cache, start = cacheServer) {
    try {
        return await start(cache, { writable: mode === 'produce' });
    } catch (error) {
        if (mode === 'produce') throw error;
        return undefined;
    }
}

export async function runPilot(mode) {
    assert.ok(['produce', 'consume'].includes(mode));
    assert.equal(process.env.CI, 'true');
    assert.equal(process.env.GITHUB_ACTIONS, 'true');
    const workspace = process.cwd();
    const sourceSha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    // A caller which freezes its test range (e.g. Deploy proof publication) must
    // observe exactly the same range we execute, not a separately selected base.
    const event = process.env.GITHUB_EVENT_NAME;
    const baseSha =
        process.env.NX_BASE || (event === 'merge_group' ? process.env.LC_NX_PILOT_BASE : undefined);
    let pullRequest;
    if (mode === 'produce') {
        validateProducerContext(sourceSha, process.env.GITHUB_SHA, process.env.GITHUB_REF, event);
    } else {
        assert.match(baseSha, /^[a-f0-9]{40}$/);
        if (event === 'pull_request') {
            pullRequest = consumerRange(
                event,
                await json(process.env.GITHUB_EVENT_PATH),
                process.env.GITHUB_REPOSITORY
            );
            assert.ok(pullRequest, 'Expected a same-repository PR targeting main');
            // GITHUB_SHA is the synthetic merge commit, while Test checks out the PR head.
            assert.equal(sourceSha, pullRequest.headSha);
            assert.equal(process.env.NX_HEAD, sourceSha);
        } else {
            assert.equal(event, 'merge_group');
            assert.equal(sourceSha, process.env.GITHUB_SHA);
            if (process.env.NX_HEAD) assert.equal(process.env.NX_HEAD, sourceSha);
        }
    }
    const output = path.join(process.env.RUNNER_TEMP, 'nx-pilot');
    const cache = path.join(process.env.RUNNER_TEMP, 'nx-pilot-payloads');
    await mkdir(output, { recursive: false });
    const started = performance.now();
    const timings = {};
    const phase = async (name, fn) => {
        const start = performance.now();
        try {
            return await fn();
        } finally {
            timings[name] = performance.now() - start;
        }
    };
    const env = {
        ...process.env,
        NX_DAEMON: 'false',
        NX_ISOLATE_PLUGINS: 'false',
        NX_NO_CLOUD: 'true',
        NX_CACHE_FAILURES: 'false',
        NX_TUI: 'false',
        NX_CACHE_DIRECTORY: path.join(output, 'local-cache'),
        NX_WORKSPACE_DATA_DIRECTORY: path.join(output, 'workspace-data'),
        LC_NX_PILOT_TASKS: path.join(output, 'tasks.json'),
    };
    for (const key of [
        'NX_SKIP_NX_CACHE',
        'NX_SKIP_REMOTE_CACHE',
        'NX_SELF_HOSTED_REMOTE_CACHE_SERVER',
        'NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN',
    ])
        delete env[key];
    const nx =
        mode === 'produce'
            ? ['bun', 'x', 'nx', 'run-many', '--target=build', `--projects=${builds.join(',')}`]
            : [
                  'bun',
                  'x',
                  'nx',
                  'affected',
                  '--target=test',
                  `--base=${baseSha}`,
                  `--head=${sourceSha}`,
              ];
    const original = await readFile('nx.json', 'utf8');
    let server;
    let graph;
    let producer;
    let manifest;
    let cacheState = mode === 'produce' ? 'producing' : 'unavailable';
    let exitCode = 1;
    let tasks = [];
    let hookCreated = false;
    let observationValidated = false;
    const restore = async () => {
        await writeFile('nx.json', original);
        if (hookCreated) {
            await rm(hook, { force: true });
            hookCreated = false;
        }
    };
    const identity = {
        node: process.version,
        bun: execFileSync('bun', ['--version'], { encoding: 'utf8' }).trim(),
        nx: (await json('node_modules/nx/package.json')).version,
        platform: process.platform,
        arch: process.arch,
        lock: digest(await readFile('bun.lock')),
        nodeEnv: process.env.NODE_ENV ?? '',
        nodeOptions: process.env.NODE_OPTIONS ?? '',
        observer: digest(await readFile(new URL('./observe.cjs', import.meta.url))),
        driver: digest(await readFile(fileURLToPath(import.meta.url))),
        transport: digest(await readFile(new URL('./transport.mjs', import.meta.url))),
    };
    try {
        // This uniform, relative hook changes the hashed nx.json identically for
        // publisher and consumer. No target/input/cache definitions are replaced.
        try {
            await writeFile(hook, await readFile(new URL('./observe.cjs', import.meta.url)), {
                flag: 'wx',
            });
            hookCreated = true;
            const config = JSON.parse(original);
            config.plugins = [...(config.plugins ?? []), `./${hook}`];
            await writeFile('nx.json', JSON.stringify(config));
            assert.equal(
                await phase('planMs', () =>
                    command(
                        workspace,
                        [...nx, `--graph=${path.join(output, 'graph.json')}`],
                        env,
                        30_000
                    )
                ),
                0
            );
            graph = await json(path.join(output, 'graph.json'));
            assert.ok(graph?.tasks?.tasks && graph?.graph?.nodes);
        } catch (error) {
            if (mode === 'produce') throw error;
            cacheState = 'plan-unavailable';
            await restore();
            env.NX_SKIP_NX_CACHE = 'true';
            env.NX_WORKSPACE_DATA_DIRECTORY = path.join(output, 'fallback-workspace-data');
            exitCode = await phase('commandMs', () => command(workspace, nx, env));
            return exitCode;
        }
        let policyValid = true;
        try {
            validatePolicy(graph);
        } catch {
            policyValid = false;
            if (mode === 'produce')
                throw new Error('Producer cache policy is outside the audited scope');
            cacheState = 'policy-mismatch';
        }
        if (mode === 'consume' && policyValid) {
            try {
                producer = await json(path.join(process.env.RUNNER_TEMP, 'nx-pilot-producer.json'));
                manifest = await phase('verifyMs', () => verifyCache(cache, identity, producer));
                cacheState = 'verified';
            } catch {
                cacheState = 'unavailable-or-incompatible';
            }
            if (manifest && pullRequest) {
                // Producer selection checks the event base. Main can move before the job
                // freezes its affected range, so check the verified SHA against that base too.
                try {
                    await phase('ancestryMs', () =>
                        execFileSync(
                            'git',
                            ['merge-base', '--is-ancestor', manifest.sourceSha, baseSha],
                            { stdio: 'ignore' }
                        )
                    );
                } catch (error) {
                    cacheState =
                        error.status === 1
                            ? 'producer-not-ancestor'
                            : 'producer-ancestry-unavailable';
                }
            }
        }
        if (mode === 'produce' || cacheState === 'verified') {
            server = await startCache(mode, cache);
            if (server) {
                env.NX_SELF_HOSTED_REMOTE_CACHE_SERVER = server.url;
                env.NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN = server.token;
            } else cacheState = 'server-unavailable';
        }
        if (!server) {
            // Missing/expired/incompatible artifacts never substitute for tests.
            env.NX_SKIP_NX_CACHE = 'true';
            console.log(`Nx artifact pilot: ${cacheState}; executing without cache`);
        }
        const commandExit = await phase('commandMs', () => command(workspace, nx, env));
        exitCode = commandExit;
        const observed = Object.keys(graph.tasks.tasks).length
            ? await readObservation(mode, env.LC_NX_PILOT_TASKS)
            : [];
        if (observed === undefined) cacheState = 'observation-unavailable';
        else {
            tasks = observed;
            if (commandExit === 0) {
                try {
                    validateResults(tasks, graph);
                    observationValidated = true;
                } catch (error) {
                    // Valid observations contradicting fresh successful tests are
                    // correctness failures, not optional diagnostic failures.
                    cacheState = 'invalid-task-results';
                    exitCode = 1;
                    throw error;
                }
            }
        }
        if (mode === 'produce' && exitCode === 0) {
            const entries = [];
            for (const id of allowed) {
                const task = tasks.find(row => row.id === id);
                assert.equal(task?.status, 'success', `Producer must build ${id} freshly`);
                const bytes = await readFile(path.join(cache, task.hash));
                entries.push({ id, hash: task.hash, bytes: bytes.length, sha256: digest(bytes) });
            }
            manifest = {
                version: 1,
                sourceSha,
                identity,
                runId: process.env.GITHUB_RUN_ID,
                runAttempt: process.env.GITHUB_RUN_ATTEMPT,
                entries,
            };
            await writeFile(path.join(cache, 'manifest.json'), JSON.stringify(manifest));
            await verifyCache(cache, identity, {
                headSha: sourceSha,
                runId: process.env.GITHUB_RUN_ID,
                runAttempt: process.env.GITHUB_RUN_ATTEMPT,
            });
        }
        return exitCode;
    } catch (error) {
        exitCode ||= 1;
        throw error;
    } finally {
        if (server) await server.close();
        await restore();
        const coverage = [];
        // Only numeric/project coverage goes into the diagnostic artifact.
        if (process.env.LC_CI_TEST_REPORT_DIR) {
            for (const dir of await readdir(process.env.LC_CI_TEST_REPORT_DIR).catch(() => [])) {
                const report = await json(
                    path.join(process.env.LC_CI_TEST_REPORT_DIR, dir, 'report.json')
                ).catch(() => null);
                if (report)
                    coverage.push({
                        project: report.project,
                        counts: report.counts,
                        reason: report.reason,
                    });
            }
        }
        const hits = tasks.filter(t => t.status === 'remote-cache');
        const liveConsumed =
            mode === 'consume' &&
            cacheState === 'verified' &&
            observationValidated &&
            exitCode === 0 &&
            tasks.some(t => t.target === 'test' && t.status === 'success') &&
            hits.length > 0 &&
            hits.every(
                t =>
                    manifest.entries.some(e => e.id === t.id && e.hash === t.hash) &&
                    server.events.some(e => e.operation === 'hit' && e.hash === t.hash)
            );
        const report = {
            version: 1,
            mode,
            event,
            runId: process.env.GITHUB_RUN_ID,
            runAttempt: process.env.GITHUB_RUN_ATTEMPT,
            sourceSha,
            baseSha,
            queueBaseSha: event === 'merge_group' ? process.env.LC_NX_PILOT_BASE : undefined,
            prBaseSha: pullRequest?.baseSha,
            producer,
            cacheState,
            liveConsumed,
            observationValidated,
            exitCode,
            identity,
            productionConfigSha256: digest(original),
            runner: {
                imageOS: process.env.ImageOS,
                imageVersion: process.env.ImageVersion,
                kernel: release(),
                cpu: cpus()[0]?.model,
                cpuCount: cpus().length,
            },
            tasks,
            coverage,
            timings,
            totalMs: performance.now() - started,
            transport: server?.events ?? [],
        };
        await diagnostic(mode, () =>
            writeFile(path.join(output, 'result.json'), JSON.stringify(report, null, 2))
        );
        await diagnostic(mode, async () => {
            for (const dir of ['local-cache', 'workspace-data', 'fallback-workspace-data']) {
                await rm(path.join(output, dir), { recursive: true, force: true });
            }
        });
        if (process.env.GITHUB_STEP_SUMMARY)
            await diagnostic(mode, () =>
                appendFile(
                    process.env.GITHUB_STEP_SUMMARY,
                    `\n### Nx artifact pilot\n\nSource: \`${sourceSha}\` · event: \`${report.event}\`\n\n` +
                        `Cache: ${cacheState}; build hits: ${hits.length}; freshly executed test targets: ${tasks.filter(t => t.target === 'test' && t.status === 'success').length}.\n\n` +
                        `Build cache consumption verified: **${liveConsumed}**. Producer run: ${producer?.runId ?? 'none'}.\n`
                )
            );
    }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = await runPilot(process.argv[2]);
}
