import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { builds, cacheServer, digest, verifyCache } from './transport.mjs';
import {
    command,
    diagnostic,
    readObservation,
    startCache,
    validatePolicy,
    validateProducerContext,
    validateResults,
} from './run.mjs';

const require = createRequire(import.meta.url);
const { consumerRange, eligible, lookupRequest, selectProducer } = require('./select-producer.cjs');
const repo = { owner: 'learningeconomy', repo: 'LearnCard' };
const repository = 'learningeconomy/LearnCard';
const headSha = 'a'.repeat(40);
const baseSha = 'b'.repeat(40);
const pullRequestHeadSha = 'c'.repeat(40);
const mergeGroup = { base_sha: baseSha, head_sha: 'd'.repeat(40) };
const pullRequest = {
    base: { ref: 'main', sha: baseSha, repo: { full_name: repository } },
    head: { sha: pullRequestHeadSha, repo: { full_name: repository } },
};
const consumerContext = (eventName, eventPayload) => ({
    repo,
    eventName,
    payload: { repository: { full_name: repository }, ...eventPayload },
});

test(
    'bounded planning stops its process before returning failure',
    { timeout: 2_000 },
    async () => {
        assert.notEqual(
            await command(
                process.cwd(),
                [process.execPath, '-e', 'setInterval(() => {}, 1000)'],
                process.env,
                50
            ),
            0
        );
    }
);

test('unavailable observations and evidence writes are advisory only for consumers', async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nx-pilot-observation-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'tasks.json');
    assert.equal(await readObservation('consume', file), undefined);
    await writeFile(file, '{not-json');
    assert.equal(await readObservation('consume', file), undefined);
    await writeFile(file, '{}');
    assert.equal(await readObservation('consume', file), undefined);
    await assert.rejects(readObservation('produce', file));
    await writeFile(file, '[]');
    assert.deepEqual(await readObservation('consume', file), []);
    const fail = async () => {
        throw new Error('unavailable');
    };
    await diagnostic('consume', fail);
    await assert.rejects(diagnostic('produce', fail));
});

test('lookup aborts a stalled fetch at its remaining deadline', { timeout: 2_000 }, async t => {
    const server = createServer(() => {});
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        server.closeAllConnections();
        return new Promise(resolve => server.close(resolve));
    });
    const request = lookupRequest(Date.now() + 50);
    await assert.rejects(
        fetch(`http://127.0.0.1:${server.address().port}`, request),
        error => error.name === 'TimeoutError'
    );
    assert.equal(request.signal.aborted, true);
    assert.throws(() => lookupRequest(Date.now() - 1), /budget exhausted/);
});

test('a cache startup failure permits fresh consumer execution but fails a producer', async () => {
    const fail = async () => {
        throw new Error('loopback unavailable');
    };
    assert.equal(await startCache('consume', '/unused', fail), undefined);
    await assert.rejects(startCache('produce', '/unused', fail), /loopback unavailable/);
});

test('producer eligibility rejects untrusted branches/events, wrong workflow/repo and stale runs', () => {
    const run = {
        conclusion: 'success',
        event: 'workflow_dispatch',
        head_branch: 'main',
        path: '.github/workflows/nx-artifact-producer.yml',
        head_sha: headSha,
        head_repository: { full_name: repository },
        created_at: new Date().toISOString(),
    };
    const check = r => eligible(r, repository, baseSha);
    for (const event of ['workflow_dispatch', 'schedule', 'push']) {
        assert.equal(check({ ...run, event }), true, event);
    }
    for (const bad of [
        { conclusion: 'failure' },
        { event: 'pull_request' },
        { event: 'workflow_run' },
        { head_branch: 'feature' },
        { path: '.github/workflows/other.yml' },
        { head_repository: { full_name: 'fork/LearnCard' } },
        { head_sha: 'invalid' },
        { created_at: '2000-01-01T00:00:00Z' },
        { created_at: 'invalid' },
    ]) {
        assert.equal(check({ ...run, ...bad }), false);
    }
});

test('producer only builds the checked-out main commit on trusted events', () => {
    for (const event of ['workflow_dispatch', 'schedule', 'push']) {
        assert.doesNotThrow(() =>
            validateProducerContext(headSha, headSha, 'refs/heads/main', event)
        );
    }
    assert.throws(() => validateProducerContext(headSha, baseSha, 'refs/heads/main', 'push'));
    assert.throws(() => validateProducerContext(headSha, headSha, 'refs/heads/feature', 'push'));
    assert.throws(() =>
        validateProducerContext(headSha, headSha, 'refs/heads/main', 'pull_request')
    );
});

test('the consumer range comes from the eligible event payload', () => {
    const pr = consumerContext('pull_request', { pull_request: pullRequest });
    assert.deepEqual(consumerRange(pr.eventName, pr.payload, repository), {
        baseSha,
        headSha: pullRequestHeadSha,
    });
    const queue = consumerContext('merge_group', { merge_group: mergeGroup });
    assert.deepEqual(consumerRange(queue.eventName, queue.payload, repository), { baseSha });

    const fork = { full_name: 'another-owner/LearnCard' };
    for (const [label, change] of [
        ['fork head', { head: { ...pullRequest.head, repo: fork } }],
        ['deleted head repository', { head: { ...pullRequest.head, repo: null } }],
        ['invalid head SHA', { head: { ...pullRequest.head, sha: 'HEAD' } }],
        ['foreign base repository', { base: { ...pullRequest.base, repo: fork } }],
        ['non-main base', { base: { ...pullRequest.base, ref: 'staging' } }],
        ['invalid base SHA', { base: { ...pullRequest.base, sha: 'main' } }],
    ]) {
        assert.ok(
            !consumerRange(
                pr.eventName,
                { ...pr.payload, pull_request: { ...pullRequest, ...change } },
                repository
            ),
            label
        );
    }
    for (const eventName of ['pull_request_target', 'workflow_dispatch', 'merge_group']) {
        assert.ok(!consumerRange(eventName, pr.payload, repository), eventName);
    }
    assert.ok(!consumerRange(pr.eventName, queue.payload, repository));
    assert.ok(
        !consumerRange(
            queue.eventName,
            { ...queue.payload, merge_group: { ...mergeGroup, base_sha: 'invalid' } },
            repository
        )
    );
});

test('an ineligible PR does not look up or activate any producer artifact', async () => {
    const fork = {
        ...pullRequest,
        head: { ...pullRequest.head, repo: { full_name: 'fork/LearnCard' } },
    };
    const outputs = {};
    let requests = 0;
    await selectProducer({
        context: consumerContext('pull_request', { pull_request: fork }),
        core: {
            setOutput: (key, value) => {
                outputs[key] = value;
            },
            notice() {},
        },
        github: {
            rest: {
                actions: {
                    listWorkflowRuns: async () => {
                        requests += 1;
                        return { data: { workflow_runs: [] } };
                    },
                },
            },
        },
    });
    assert.equal(requests, 0);
    assert.notEqual(outputs.active, 'true');
    assert.equal(outputs['selection-status'], 'ineligible-event');
    assert.equal(outputs['artifact-id'], undefined);
    await selectProducer({
        context: consumerContext('merge_group', { merge_group: { base_sha: 'invalid' } }),
        core: { setOutput: (key, value) => (outputs[key] = value) },
        github: {},
    });
    assert.equal(outputs['selection-status'], 'ineligible-event');
});

test('lookup failure and a non-ancestor producer select no artifact and preserve fresh fallback', async () => {
    const outputs = {};
    let artifactRequests = 0;
    const core = {
        setOutput: (k, v) => {
            outputs[k] = v;
        },
        notice() {},
    };
    const context = consumerContext('pull_request', { pull_request: pullRequest });
    await selectProducer({
        context,
        core,
        github: {
            rest: {
                actions: {
                    listWorkflowRuns: async () => {
                        throw Error('unavailable');
                    },
                },
            },
        },
    });
    assert.deepEqual(outputs, { active: 'true', 'selection-status': 'lookup-error' });
    const run = {
        conclusion: 'success',
        event: 'workflow_dispatch',
        head_branch: 'main',
        path: '.github/workflows/nx-artifact-producer.yml',
        head_sha: headSha,
        head_repository: { full_name: repository },
        created_at: new Date().toISOString(),
    };
    await selectProducer({
        context,
        core,
        github: {
            rest: {
                actions: {
                    listWorkflowRuns: async () => ({ data: { workflow_runs: [run] } }),
                    listWorkflowRunArtifacts: async () => {
                        artifactRequests += 1;
                        return { data: { artifacts: [] } };
                    },
                },
                repos: {
                    compareCommitsWithBasehead: async () => ({ data: { status: 'diverged' } }),
                },
            },
        },
    });
    assert.equal(artifactRequests, 0);
    assert.deepEqual(outputs, { active: 'true', 'selection-status': 'no-eligible-producer' });
});

test('native payload transport authenticates reads and discards consumer writes', async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nx-pilot-transport-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(path.join(dir, '12345678'), 'payload');
    const server = await cacheServer(dir);
    t.after(() => server.close());
    const url = `${server.url}/v1/cache/12345678`;
    const headers = { authorization: `Bearer ${server.token}` };
    assert.equal((await fetch(url)).status, 401);
    assert.equal(await (await fetch(url, { headers })).text(), 'payload');
    assert.equal((await fetch(url, { method: 'PUT', headers, body: 'replacement' })).status, 200);
    assert.equal(await readFile(path.join(dir, '12345678'), 'utf8'), 'payload');
    assert.equal((await fetch(`${server.url}/v1/cache/abcdef12`, { headers })).status, 404);
    assert.ok(server.events.some(e => e.operation === 'discard'));
});

test('successful selection binds the immutable artifact to the ancestor run and attempt', async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nx-pilot-selection-'));
    const previous = process.env.RUNNER_TEMP;
    process.env.RUNNER_TEMP = dir;
    t.after(async () => {
        if (previous === undefined) delete process.env.RUNNER_TEMP;
        else process.env.RUNNER_TEMP = previous;
        await rm(dir, { recursive: true, force: true });
    });
    const run = {
        id: 42,
        run_attempt: 2,
        conclusion: 'success',
        event: 'workflow_dispatch',
        head_branch: 'main',
        path: '.github/workflows/nx-artifact-producer.yml',
        head_sha: headSha,
        head_repository: { full_name: repository },
        created_at: new Date().toISOString(),
    };
    for (const [event, context] of [
        ['workflow_dispatch', consumerContext('merge_group', { merge_group: mergeGroup })],
        ['schedule', consumerContext('pull_request', { pull_request: pullRequest })],
        ['push', consumerContext('pull_request', { pull_request: pullRequest })],
    ]) {
        const outputs = {};
        const started = Date.now();
        await selectProducer({
            context,
            core: {
                setOutput: (key, value) => {
                    outputs[key] = value;
                },
                info() {},
                notice() {},
            },
            github: {
                rest: {
                    actions: {
                        listWorkflowRuns: async args => {
                            assert.equal(args.event, undefined);
                            assert.match(args.created, /^>=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
                            const cutoff = Date.parse(args.created.slice(2));
                            const retention = 7 * 24 * 60 * 60 * 1000;
                            assert.ok(
                                cutoff >= started - retention - 999 &&
                                    cutoff <= Date.now() - retention
                            );
                            return { data: { workflow_runs: [{ ...run, event }] } };
                        },
                        listWorkflowRunArtifacts: async args => {
                            assert.equal(args.run_id, 42);
                            return {
                                data: {
                                    artifacts: [
                                        {
                                            id: 7,
                                            name: 'nx-main-build-payloads',
                                            expired: false,
                                            digest: 'sha256:test',
                                        },
                                    ],
                                },
                            };
                        },
                    },
                    repos: {
                        compareCommitsWithBasehead: async args => {
                            assert.equal(args.basehead, `${headSha}...${baseSha}`);
                            return { data: { status: 'ahead' } };
                        },
                    },
                },
            },
        });
        assert.deepEqual(outputs, {
            active: 'true',
            'run-id': '42',
            'artifact-id': '7',
            'selection-status': 'selected',
        });
        assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'nx-pilot-producer.json'))), {
            runId: 42,
            runAttempt: 2,
            headSha,
            artifactId: 7,
            artifactDigest: 'sha256:test',
        });
    }
});

const producerRun = (id, overrides = {}) => ({
    id,
    run_attempt: 1,
    conclusion: 'success',
    event: 'push',
    head_branch: 'main',
    path: '.github/workflows/nx-artifact-producer.yml',
    head_sha: id.toString(16).padStart(40, '0'),
    head_repository: { full_name: repository },
    created_at: new Date().toISOString(),
    ...overrides,
});

const withProducerTemp = async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nx-pilot-ordered-selection-'));
    const previous = process.env.RUNNER_TEMP;
    process.env.RUNNER_TEMP = dir;
    t.after(async () => {
        if (previous === undefined) delete process.env.RUNNER_TEMP;
        else process.env.RUNNER_TEMP = previous;
        await rm(dir, { recursive: true, force: true });
    });
    return dir;
};

const runSelection = async ({ list, compare, artifacts }) => {
    const outputs = {};
    await selectProducer({
        context: consumerContext('pull_request', { pull_request: pullRequest }),
        core: {
            setOutput: (key, value) => (outputs[key] = value),
            info() {},
            notice() {},
        },
        github: {
            rest: {
                actions: { listWorkflowRuns: list, listWorkflowRunArtifacts: artifacts },
                repos: { compareCommitsWithBasehead: compare },
            },
        },
    });
    return outputs;
};

test('parallel ancestry probes remain bounded and select the newest available ancestor in order', async t => {
    const dir = await withProducerTemp(t);
    const runs = Array.from({ length: 10 }, (_, i) => producerRun(i + 1));
    let active = 0;
    let peak = 0;
    const artifactsSeen = [];
    const outputs = await runSelection({
        list: async () => ({ data: { workflow_runs: runs, total_count: runs.length } }),
        compare: async ({ basehead }) => {
            const id = parseInt(basehead.slice(0, 40), 16);
            peak = Math.max(peak, ++active);
            // Later candidates finish first; they must not overtake earlier ones.
            await new Promise(resolve => setTimeout(resolve, id === 7 ? 20 : 2));
            active--;
            return { data: { status: id < 7 ? 'diverged' : 'ahead' } };
        },
        artifacts: async ({ run_id }) => {
            artifactsSeen.push(run_id);
            return { data: { artifacts: [{ name: 'nx-main-build-payloads', id: 900 + run_id }] } };
        },
    });
    assert.equal(peak, 4);
    assert.deepEqual(artifactsSeen, [7]);
    assert.equal(outputs['run-id'], '7');
    assert.equal(outputs['selection-status'], 'selected');
    assert.equal(JSON.parse(await readFile(path.join(dir, 'nx-pilot-producer.json'))).runId, 7);
});

test('uncertain earlier ancestry fails closed even when a later candidate is an ancestor', async t => {
    await withProducerTemp(t);
    for (const earlier of ['error', 'timeout', 'unknown']) {
        let artifactRequests = 0;
        const outputs = await runSelection({
            list: async () => ({ data: { workflow_runs: [producerRun(1), producerRun(2)] } }),
            compare: async ({ basehead }) => {
                if (basehead.startsWith(producerRun(1).head_sha)) {
                    await new Promise(resolve => setTimeout(resolve, 5));
                    if (earlier === 'timeout')
                        throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
                    if (earlier === 'error') throw new Error('unavailable');
                    return { data: { status: 'unexpected' } };
                }
                return { data: { status: 'ahead' } };
            },
            artifacts: async () => {
                artifactRequests++;
                return { data: { artifacts: [] } };
            },
        });
        assert.equal(outputs['selection-status'], 'lookup-error', earlier);
        assert.equal(outputs['artifact-id'], undefined);
        assert.equal(artifactRequests, 0);
    }
});

test('a selected candidate aborts stalled later probes without discarding the verified result', async t => {
    await withProducerTemp(t);
    let aborted = false;
    const outputs = await runSelection({
        list: async () => ({ data: { workflow_runs: [producerRun(1), producerRun(2)] } }),
        compare: async ({ basehead, request }) => {
            if (basehead.startsWith(producerRun(1).head_sha))
                return { data: { status: 'identical' } };
            return await new Promise((resolve, reject) => {
                request.signal.addEventListener(
                    'abort',
                    () => {
                        aborted = true;
                        reject(new Error('aborted'));
                    },
                    { once: true }
                );
            });
        },
        artifacts: async () => ({
            data: { artifacts: [{ name: 'nx-main-build-payloads', id: 1 }] },
        }),
    });
    assert.equal(outputs['selection-status'], 'selected');
    assert.equal(outputs['run-id'], '1');
    assert.equal(aborted, true);
});

test('parallel probing never compares or selects untrusted producer runs', async t => {
    await withProducerTemp(t);
    const untrusted = producerRun(1, { head_repository: { full_name: 'fork/LearnCard' } });
    const valid = producerRun(2);
    const compared = [];
    const outputs = await runSelection({
        list: async () => ({ data: { workflow_runs: [untrusted, valid] } }),
        compare: async ({ basehead }) => {
            compared.push(basehead);
            return { data: { status: 'ahead' } };
        },
        artifacts: async ({ run_id }) => ({
            data: { artifacts: [{ name: 'nx-main-build-payloads', id: run_id }] },
        }),
    });
    assert.deepEqual(compared, [`${valid.head_sha}...${baseSha}`]);
    assert.equal(outputs['run-id'], '2');
});

test('lookup pages beyond 100 results and memoizes ancestry for repeated producer commits', async t => {
    await withProducerTemp(t);
    const repeated = producerRun(1).head_sha;
    const newer = Array.from({ length: 100 }, (_, i) => producerRun(i + 1, { head_sha: repeated }));
    const older = producerRun(101);
    const pages = [];
    const compared = [];
    const outputs = await runSelection({
        list: async ({ page }) => {
            pages.push(page);
            return { data: { workflow_runs: page === 1 ? newer : [older], total_count: 101 } };
        },
        compare: async ({ basehead }) => {
            compared.push(basehead);
            return { data: { status: basehead.startsWith(repeated) ? 'behind' : 'ahead' } };
        },
        artifacts: async () => ({
            data: { artifacts: [{ name: 'nx-main-build-payloads', id: 101 }] },
        }),
    });
    assert.deepEqual(pages, [1, 2]);
    assert.equal(compared.length, 2);
    assert.equal(outputs['run-id'], '101');
});

test('an incomplete producer listing is reported as unavailable, not an absence', async () => {
    const outputs = await runSelection({
        list: async () => ({ data: { workflow_runs: [], total_count: 101 } }),
        compare: async () => {
            throw new Error('unexpected comparison');
        },
        artifacts: async () => {
            throw new Error('unexpected download');
        },
    });
    assert.equal(outputs['selection-status'], 'lookup-error');
});

test('manifest validates exact trusted run, runtime identity, three targets and payload integrity', async t => {
    const dir = await mkdtemp(path.join(tmpdir(), 'nx-pilot-manifest-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const identity = { node: 'test-runtime', lock: 'lock-digest' };
    const producer = { headSha, runId: 42, runAttempt: 1 };
    const entries = [];
    for (const [i, name] of builds.entries()) {
        const hash = `${12345678 + i}`;
        const bytes = Buffer.from(name);
        await writeFile(path.join(dir, hash), bytes);
        entries.push({ id: `${name}:build`, hash, bytes: bytes.length, sha256: digest(bytes) });
    }
    const manifest = {
        version: 1,
        identity,
        sourceSha: headSha,
        runId: '42',
        runAttempt: '1',
        entries,
    };
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    await verifyCache(dir, identity, producer);
    await assert.rejects(verifyCache(dir, { ...identity, lock: 'changed' }, producer));
    await assert.rejects(verifyCache(dir, identity, { ...producer, runId: 43 }));
    await assert.rejects(verifyCache(dir, identity, { ...producer, headSha: baseSha }));
    await writeFile(path.join(dir, entries[0].hash), 'corrupted');
    await assert.rejects(verifyCache(dir, identity, producer));
    await rm(path.join(dir, entries[0].hash));
    await symlink(path.join(dir, entries[1].hash), path.join(dir, entries[0].hash));
    await assert.rejects(verifyCache(dir, identity, producer));
});

test('policy rejects cached tests or unaudited builds; observations reject cached/missing/failed tests', () => {
    const graph = {
        tasks: {
            tasks: {
                'core:build': { id: 'core:build', target: { project: 'core', target: 'build' } },
                'core:test': { id: 'core:test', target: { project: 'core', target: 'test' } },
            },
        },
        graph: {
            nodes: {
                core: {
                    data: {
                        targets: {
                            build: { cache: true, inputs: ['sdkBuild', '^sdkBuild'] },
                            test: { cache: false },
                        },
                    },
                },
            },
        },
    };
    validatePolicy(graph);
    graph.graph.nodes.core.data.targets.test.cache = true;
    assert.throws(() => validatePolicy(graph));
    graph.graph.nodes.core.data.targets.test.cache = false;
    const tasks = [
        { id: 'core:build', status: 'remote-cache', code: 0 },
        { id: 'core:test', status: 'success', code: 0 },
    ];
    validateResults(tasks, graph);
    assert.throws(() => validateResults(tasks.slice(0, 1), graph));
    assert.throws(() => validateResults([tasks[0], { ...tasks[1], status: 'local-cache' }], graph));
    assert.throws(() => validateResults([tasks[0], { ...tasks[1], code: 1 }], graph));
});

test('workflow uses trusted build artifacts and retains required fresh test execution', async () => {
    const workflow = await readFile('.github/workflows/test.yml', 'utf8');
    const testJob = workflow.split('\n    Test:\n')[1];
    const select = testJob.split('id: nx-pilot\n')[1].split('timeout-minutes:')[0];
    const download = testJob.split('id: nx-pilot-download\n')[1].split('- name: Run tests')[0];
    const run = testJob
        .split('id: tests\n')[1]
        .split('- name: Upload numeric build cache evidence')[0];
    assert.match(
        select,
        /github.event_name == 'merge_group' && vars.LC_NX_ARTIFACT_PILOT == 'true'/
    );
    assert.match(select, /github.event_name == 'pull_request'/);
    assert.match(select, /github.event.pull_request.base.repo.full_name == github.repository/);
    assert.match(select, /github.event.pull_request.head.repo.full_name == github.repository/);
    assert.match(select, /github.event.pull_request.base.ref == 'main'/);
    assert.match(select, /vars.LC_NX_PR_BUILD_CACHE != 'false'/);
    assert.doesNotMatch(workflow, /pull_request_target:/);
    assert.match(testJob, /permissions:\n\s+contents: read\n\s+actions: read\n\s+steps:/);
    assert.match(download, /artifact-ids: \$\{\{ steps.nx-pilot.outputs.artifact-id \}\}/);
    assert.match(download, /run-id: \$\{\{ steps.nx-pilot.outputs.run-id \}\}/);
    assert.match(download, /continue-on-error: true/);
    assert.match(run, /timeout-minutes: 25/);
    assert.doesNotMatch(run, /continue-on-error: true/);
    assert.match(run, /bunx nx affected --target=test --base="\$NX_BASE" --head="\$NX_HEAD"/);
    assert.match(
        run,
        /steps\.nx-pilot\.outputs\.active == 'true' &&\s*\(github\.event_name == 'merge_group' \|\| steps\.nx-pilot-download\.outcome == 'success'\)/
    );
    const evidence = testJob
        .split('- name: Upload numeric build cache evidence')[1]
        .split('- name: Summarize test retries')[0];
    assert.match(
        evidence,
        /format\('\{0\}-\{1\}', github.event_name == 'pull_request' && 'nx-pilot-pr-evidence' \|\| 'nx-pilot-queue-evidence', github.run_attempt\)/
    );
    const producer = await readFile('.github/workflows/nx-artifact-producer.yml', 'utf8');
    assert.match(producer, /if: github.ref == 'refs\/heads\/main'/);
    assert.match(producer, /workflow_dispatch:/);
    assert.match(producer, /schedule:\s*\n\s*- cron: '23 5 \* \* \*'/);
    assert.match(producer, /push:\s*\n\s*branches: \[main\]/);
    assert.doesNotMatch(producer, /pull_request_target|pull_request:/);
    assert.match(producer, /nx-pilot-payloads/);
    assert.doesNotMatch(producer, /\.nx-cache|node_modules\/\.cache/);
});
