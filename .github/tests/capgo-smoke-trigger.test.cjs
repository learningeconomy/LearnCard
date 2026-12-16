const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveCapgoSmokeTrigger } = require('../scripts/resolve-capgo-smoke-trigger.cjs');

const sha = 'a'.repeat(40);
const context = () => ({
    eventName: 'workflow_run',
    repo: { owner: 'learningeconomy', repo: 'LearnCard' },
    payload: {
        action: 'completed',
        workflow_run: {
            id: 123,
            conclusion: 'success',
            event: 'push',
            head_branch: 'main',
            head_sha: sha,
            path: '.github/workflows/capgo-staging.yml',
            repository: { full_name: 'learningeconomy/LearnCard' },
            head_repository: { full_name: 'learningeconomy/LearnCard' },
        },
    },
});
const fake = jobs => ({
    rest: {
        actions: { listJobsForWorkflowRun: {} },
        repos: {
            getContent: async ({ path, ref }) => {
                assert.equal(ref, sha);
                const text = path.endsWith('package.json')
                    ? '{"version":"1.2.3"}'
                    : "CapacitorUpdater: { defaultChannel: '1.2.0' }";
                return {
                    data: {
                        type: 'file',
                        encoding: 'base64',
                        content: Buffer.from(text).toString('base64'),
                    },
                };
            },
        },
    },
    paginate: async () => jobs,
});
const goodJob = { name: 'Upload staging bundle / Upload CapGo Bundle', conclusion: 'success' };

test('identifies a successful upload and its immutable revision and channel', async () => {
    assert.deepEqual(
        await resolveCapgoSmokeTrigger({ github: fake([goodJob]), context: context() }),
        {
            eligible: true,
            deploy_run_id: '123',
            sha,
            channel: '1.2.0-staging',
            bundle_version: '1.2.3-staging.aaaaaaa',
        }
    );
});
test('skips successful no-op deploys, failed uploads and ambiguous jobs', async () => {
    for (const jobs of [
        [],
        [{ ...goodJob, conclusion: 'skipped' }],
        [{ ...goodJob, conclusion: 'failure' }],
        [goodJob, goodJob],
    ]) {
        assert.deepEqual(
            await resolveCapgoSmokeTrigger({ github: fake(jobs), context: context() }),
            { eligible: false }
        );
    }
});
test('rejects failed, cancelled, fork, wrong workflow, and non-main events', async () => {
    for (const patch of [
        { conclusion: 'failure' },
        { conclusion: 'cancelled' },
        { head_branch: 'other' },
        { event: 'pull_request' },
        { path: 'other.yml' },
        { head_sha: 'bad' },
        { head_repository: { full_name: 'fork/repo' } },
    ]) {
        const c = context();
        Object.assign(c.payload.workflow_run, patch);
        assert.deepEqual(await resolveCapgoSmokeTrigger({ github: fake([goodJob]), context: c }), {
            eligible: false,
        });
    }
});
test('fails closed on missing or invalid revision metadata', async () => {
    const github = fake([goodJob]);
    github.rest.repos.getContent = async () => ({
        data: { type: 'file', encoding: 'base64', content: Buffer.from('{}').toString('base64') },
    });
    await assert.rejects(resolveCapgoSmokeTrigger({ github, context: context() }));
});
