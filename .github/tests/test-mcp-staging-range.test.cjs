const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');

const {
    resolveMcpStagingRange,
    STAGING_JOB_NAME,
    MAX_RUN_LOOKUPS,
} = require('../../scripts/resolve-mcp-staging-range.cjs');

const root = path.resolve(__dirname, '../..');
const workflow = yaml.load(readFileSync(path.join(root, '.github/workflows/deploy.yml'), 'utf8'));

const fixture = t => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'learncard-mcp-staging-range-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const git = (...args) =>
        execFileSync(
            'git',
            ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args],
            { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }
        ).trim();
    git('init', '-b', 'main');
    git('config', 'user.name', 'MCP staging range fixture');
    git('config', 'user.email', 'mcp-staging-range@example.invalid');
    let n = 0;
    const commit = message => {
        n += 1;
        const target = path.join(cwd, 'services/ai-passport-backend/src/file.ts');
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, `export const n = ${n};\n`);
        git('add', '.');
        git('commit', '-m', message);
        return git('rev-parse', 'HEAD');
    };
    const warnings = [];
    const jobLookups = [];
    // jobsByRun: run id -> jobs array (or an Error to throw).
    const options = (runs, jobsByRun) => ({
        cwd,
        repo: { owner: 'learningeconomy', repo: 'LearnCard' },
        head: git('rev-parse', 'HEAD'),
        runId: 9999,
        warn: message => warnings.push(message),
        github: {
            rest: {
                actions: {
                    listWorkflowRuns: async query => ({
                        data: { workflow_runs: query.page === 1 ? runs : [] },
                    }),
                    listJobsForWorkflowRun: async query => {
                        jobLookups.push(query);
                        const jobs = jobsByRun[query.run_id];
                        if (jobs instanceof Error) throw jobs;
                        return { data: { jobs: jobs ?? [] } };
                    },
                },
            },
        },
    });
    return { git, commit, options, warnings, jobLookups };
};

const run = (id, head_sha) => ({
    id,
    event: 'push',
    head_branch: 'main',
    conclusion: 'success',
    head_sha,
});
const staging = conclusion => ({ name: STAGING_JOB_NAME, conclusion });
const other = { name: 'Deploy AI Passport Backend (AI Passport API Staging)', conclusion: 'success' };

test('the job name constant matches the staging job in deploy.yml', () => {
    assert.equal(workflow.jobs['deploy-ai-passport-mcp-staging'].name, STAGING_JOB_NAME);
});

test('a successful Deploy that skipped the MCP job does not acknowledge its changes', async t => {
    const f = fixture(t);
    const a = f.commit('A: MCP staging deployed here');
    const b = f.commit('B: MCP change merged while the switch was off');
    const c = f.commit('C: later unrelated push, Deploy succeeded, MCP job skipped');
    f.commit('D: head');
    const range = await resolveMcpStagingRange(
        f.options([run(3, c), run(2, b), run(1, a)], {
            3: [other, staging('skipped')],
            2: [other, staging('skipped')],
            1: [other, staging('success')],
        })
    );
    assert.equal(range.base, a);
    assert.equal(range.source, 'successful-deploy');
    assert.match(f.git('diff', '--name-only', range.base, range.head), /src\/file\.ts/);
    assert.deepEqual(f.jobLookups.map(q => q.run_id), [3, 2, 1]);
});

test('the newest run where the staging job succeeded is the base', async t => {
    const f = fixture(t);
    const a = f.commit('A');
    const b = f.commit('B: staging deployed');
    f.commit('C: head');
    const range = await resolveMcpStagingRange(
        f.options([run(2, b), run(1, a)], { 2: [staging('success')], 1: [staging('success')] })
    );
    assert.equal(range.base, b);
    assert.deepEqual(f.jobLookups.map(q => q.run_id), [2]);
});

test('a failed staging job is not a baseline', async t => {
    const f = fixture(t);
    const a = f.commit('A: deployed');
    const b = f.commit('B: staging job failed');
    f.commit('C: head');
    const range = await resolveMcpStagingRange(
        f.options([run(2, b), run(1, a)], { 2: [staging('failure')], 1: [staging('success')] })
    );
    assert.equal(range.base, a);
});

test('with no prior MCP staging success the range is the full tree, so the first run deploys', async t => {
    const f = fixture(t);
    const a = f.commit('A: Deploy succeeded, MCP job skipped');
    f.commit('B: head');
    const range = await resolveMcpStagingRange(f.options([run(1, a)], { 1: [staging('skipped')] }));
    assert.equal(range.source, 'full-tree');
    assert.equal(range.reason, 'no-successful-ancestor');
    // The empty tree: every file is a difference, so Nx marks ai-passport-backend affected.
    assert.match(f.git('diff', '--name-only', range.base, range.head), /services\/ai-passport-backend\/src\/file\.ts/);
});

test('jobs lookup failure falls back to the full tree instead of dropping changes', async t => {
    const f = fixture(t);
    const a = f.commit('A');
    f.commit('B: head');
    const error = Object.assign(new Error('boom'), { status: 502 });
    const range = await resolveMcpStagingRange(f.options([run(1, a)], { 1: error }));
    assert.equal(range.source, 'full-tree');
    assert.equal(range.reason, 'history-unavailable-http-502');
    assert.ok(!JSON.stringify(f.warnings).includes('boom'));
});

test(`history is scanned for at most ${MAX_RUN_LOOKUPS} runs before a catch-up deploy`, async t => {
    const f = fixture(t);
    const runs = [];
    const jobs = {};
    for (let i = MAX_RUN_LOOKUPS + 10; i >= 1; i -= 1) {
        runs.push(run(i, f.commit(`commit ${i}`)));
        jobs[i] = [staging('skipped')];
    }
    f.commit('head');
    const range = await resolveMcpStagingRange(f.options(runs.reverse(), jobs));
    assert.equal(range.source, 'full-tree');
    assert.equal(f.jobLookups.length, MAX_RUN_LOOKUPS);
});

test('the workflow gives the MCP staging selector its own range, not the shared Deploy baseline', () => {
    const steps = workflow.jobs['determine-affected'].steps;
    const env = steps.find(s => s.id === 'mcp-staging-env').env;
    assert.match(env.AFFECTED, /steps\.mcp-staging-affected\.outputs\.affected/);
    assert.match(env.NX_BASE, /steps\.mcp-staging-range\.outputs\.base/);
    assert.match(env.NX_HEAD, /steps\.mcp-staging-range\.outputs\.head/);
    const range = steps.find(s => s.id === 'mcp-staging-range');
    assert.match(range.if, /MCP_STAGING_DEPLOY_ENABLED == 'true'/);
    assert.match(range.if, /is_release != 'true'/);
    assert.match(range.with.script, /resolveMcpStagingRange/);
    assert.match(steps.find(s => s.id === 'mcp-staging-affected').run, /nx show projects --affected --base="\$NX_BASE"/);
    assert.ok(steps.findIndex(s => s.id === 'mcp-staging-range') < steps.findIndex(s => s.id === 'mcp-staging-env'));
});
