const { writeFileSync } = require('node:fs');
const path = require('node:path');

const workflow = 'nx-artifact-producer.yml';
const artifactName = 'nx-main-build-payloads';
const isCommitSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
exports.trustedProducerEvent = event => ['workflow_dispatch', 'schedule', 'push'].includes(event);

exports.consumerRange = (eventName, payload, repository) => {
    if (eventName === 'merge_group') {
        const baseSha = payload?.merge_group?.base_sha;
        if (isCommitSha(baseSha)) return { baseSha };
        return undefined;
    }

    const pr = payload?.pull_request;
    if (
        eventName === 'pull_request' &&
        repository &&
        pr?.base?.ref === 'main' &&
        pr.base.repo?.full_name === repository &&
        pr.head?.repo?.full_name === repository &&
        isCommitSha(pr.base.sha) &&
        isCommitSha(pr.head.sha)
    )
        return { baseSha: pr.base.sha, headSha: pr.head.sha };
    return undefined;
};

// github-script v8 uses fetch: request.timeout is not forwarded by Octokit.
exports.lookupRequest = deadline => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error('Lookup budget exhausted');
    return { signal: AbortSignal.timeout(Math.min(5_000, remaining)) };
};

exports.eligible = (run, repository, baseSha, now = Date.now()) =>
    run.conclusion === 'success' &&
    exports.trustedProducerEvent(run.event) &&
    run.head_branch === 'main' &&
    run.path === `.github/workflows/${workflow}` &&
    run.head_repository?.full_name === repository &&
    isCommitSha(run.head_sha) &&
    isCommitSha(baseSha) &&
    now - Date.parse(run.created_at) >= 0 &&
    now - Date.parse(run.created_at) < 7 * 24 * 60 * 60 * 1000;

exports.selectProducer = async ({ github, context, core }) => {
    const repo = context.repo;
    const repository = `${repo.owner}/${repo.repo}`;
    const range = exports.consumerRange(context.eventName, context.payload, repository);
    if (!range) {
        core.setOutput('selection-status', 'ineligible-event');
        return;
    }
    core.setOutput('active', 'true');
    const { baseSha } = range;
    const deadline = Date.now() + 20_000;
    // GitHub's documented date format has second precision. Round down so a
    // producer near the seven-day boundary is not excluded by the API filter.
    const cutoff = Math.floor((Date.now() - 7 * 24 * 60 * 60 * 1000) / 1000) * 1000;
    const created = `>=${new Date(cutoff).toISOString().replace('.000Z', 'Z')}`;
    const controller = new AbortController();
    const request = () => ({
        signal: AbortSignal.any([controller.signal, exports.lookupRequest(deadline).signal]),
    });
    const comparisons = new Map();
    // Return a settled result immediately on rejection: later probes may still
    // be in flight when an earlier candidate is selected and the lookup ends.
    const compare = run => {
        if (!comparisons.has(run.head_sha)) {
            const probe = Promise.resolve()
                .then(() =>
                    github.rest.repos.compareCommitsWithBasehead({
                        ...repo,
                        basehead: `${run.head_sha}...${baseSha}`,
                        request: request(),
                    })
                )
                .then(
                    result => ({ status: result?.data?.status }),
                    error => ({ error })
                );
            comparisons.set(run.head_sha, probe);
        }
        return comparisons.get(run.head_sha);
    };
    try {
        const perPage = 100;
        for (let page = 1; ; page++) {
            const { data } = await github.rest.actions.listWorkflowRuns({
                ...repo,
                workflow_id: workflow,
                branch: 'main',
                status: 'success',
                created,
                per_page: perPage,
                page,
                request: request(),
            });
            if (!Array.isArray(data?.workflow_runs)) throw new Error('Invalid producer listing');
            const candidates = data.workflow_runs.filter(run =>
                exports.eligible(run, repository, baseSha)
            );
            // Probe up to four candidate SHAs in parallel, but consume results in
            // listing order so only the newest eligible, verified ancestor wins.
            for (let i = 0; i < candidates.length; i += 4) {
                const batch = candidates.slice(i, i + 4);
                const probes = batch.map(compare);
                for (let j = 0; j < batch.length; j++) {
                    const run = batch[j];
                    const comparison = await probes[j];
                    if (comparison.error) throw comparison.error;
                    if (!['ahead', 'identical', 'behind', 'diverged'].includes(comparison.status))
                        throw new Error('Invalid ancestry result');
                    if (!['ahead', 'identical'].includes(comparison.status)) continue;
                    const { data: artifacts } = await github.rest.actions.listWorkflowRunArtifacts({
                        ...repo,
                        run_id: run.id,
                        per_page: 100,
                        request: request(),
                    });
                    const matches = artifacts.artifacts.filter(
                        a => a.name === artifactName && !a.expired
                    );
                    if (matches.length !== 1) continue;
                    const producer = {
                        runId: run.id,
                        runAttempt: run.run_attempt,
                        headSha: run.head_sha,
                        artifactId: matches[0].id,
                        artifactDigest: matches[0].digest,
                    };
                    writeFileSync(
                        path.join(process.env.RUNNER_TEMP, 'nx-pilot-producer.json'),
                        JSON.stringify(producer)
                    );
                    core.setOutput('run-id', String(run.id));
                    core.setOutput('artifact-id', String(matches[0].id));
                    core.setOutput('selection-status', 'selected');
                    core.info(`Selected main producer ${run.id} at ${run.head_sha}`);
                    return;
                }
            }
            const seen = (page - 1) * perPage + data.workflow_runs.length;
            if (data.workflow_runs.length < perPage) {
                if (Number.isInteger(data.total_count) && data.total_count > seen)
                    throw new Error('Incomplete producer listing');
                break;
            }
            if (Number.isInteger(data.total_count) && seen >= data.total_count) break;
        }
        core.setOutput('selection-status', 'no-eligible-producer');
        core.notice('No eligible main producer; the pilot will execute without shared cache.');
    } catch {
        // Cache availability must never replace or prevent the required tests.
        core.setOutput('selection-status', 'lookup-error');
        core.notice('Producer lookup unavailable; the pilot will execute without shared cache.');
    } finally {
        controller.abort();
    }
};
