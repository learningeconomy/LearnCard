import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';

const exec = promisify(execFile);
const script = new URL('./summarize-verification.mjs', import.meta.url);

test('sanitized container names stay aligned with the stack readiness contract', async () => {
    const stack = await readFile(
        new URL('../apps/learn-card-app/scripts/verification/stack.ts', import.meta.url),
        'utf8'
    );
    const summary = await readFile(script, 'utf8');
    const literalNames = (source, name) => {
        const match = source.match(new RegExp(`const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\]`));
        assert.ok(match, `missing ${name} service list`);
        const entries = [...match[1].matchAll(/'([a-zA-Z0-9]+)'/g)];
        assert.ok(entries.length, `${name} service list must not be empty`);
        assert.equal(
            match[1].replace(/'[a-zA-Z0-9]+'/g, '').replace(/[\s,]/g, ''),
            '',
            `${name} must remain a fixed list of literal service names`
        );
        return entries.map(entry => entry[1]);
    };
    assert.deepEqual(literalNames(summary, 'services'), literalNames(stack, 'SERVICES'));
});

const fixture = async action => {
    const directory = await mkdtemp(join(tmpdir(), 'lc-summary-'));
    const run = join(directory, 'runs', 'private-run-id');
    const output = join(directory, 'summary');
    await mkdir(run, { recursive: true });
    const json = (path, value) => writeFile(path, JSON.stringify(value));
    const summarize = async (extraEnv = {}) => {
        await exec(process.execPath, [script.pathname, directory, output], {
            env: {
                ...process.env,
                GITHUB_STEP_SUMMARY: join(directory, 'github-summary.md'),
                VERIFICATION_OUTCOME: 'failure',
                TEARDOWN_OUTCOME: 'success',
                PRIVATE_LOG_DIR: join(directory, 'private'),
                ...extraEnv,
            },
        });
        return {
            data: JSON.parse(await readFile(join(output, 'summary.json'), 'utf8')),
            markdown: await readFile(join(output, 'summary.md'), 'utf8'),
            github: await readFile(join(directory, 'github-summary.md'), 'utf8'),
        };
    };
    try {
        await action({ directory, run, json, summarize });
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
};

test('retains durations and counts while excluding credentials and arbitrary labels', async () => {
    await fixture(async ({ directory, run, json, summarize }) => {
        await json(join(directory, 'startup-timings.json'), [
            { phase: 'build', status: 'passed', durationMs: 61_234, error: 'private-seed' },
            { phase: 'private-seed', status: 'passed', durationMs: 10 },
        ]);
        await json(join(run, 'timings.json'), [
            { phase: 'catalog', status: 'failed', durationMs: 120_000 },
        ]);
        await json(join(run, 'report.json'), {
            status: 'failed',
            baseUrl: 'https://private-seed.example',
            results: [
                {
                    feature: 'account',
                    status: 'failed',
                    entries: ['auth-public-email-entry', 'auth-public-email-entry', 'private-seed'],
                    durationMs: 22_000,
                    startedAt: 'private-seed',
                    error: 'private-seed',
                },
            ],
        });
        const { data, markdown, github } = await summarize();
        assert.deepEqual(data.startupTimings, [
            { phase: 'build', status: 'passed', durationMs: 61_234 },
        ]);
        assert.deepEqual(data.reports[0].timings, [
            { phase: 'catalog', status: 'failed', durationMs: 120_000 },
        ]);
        assert.equal(
            data.reports[0].features.find(value => value.feature === 'account').durationMs,
            22_000
        );
        assert.equal(
            data.reports[0].features.find(value => value.feature === 'account').completedEntries,
            1
        );
        assert.equal(
            data.reports[0].features.find(value => value.feature === 'language').durationMs,
            null
        );
        assert.match(markdown, /1m 1.2s/);
        assert.equal(github, markdown);
        assert.doesNotMatch(
            JSON.stringify(data) + markdown,
            /private-seed|private-run-id|startedAt|baseUrl/
        );
    });
});

test('publishes only fixed build failure clues, never private build log content', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await json(join(directory, 'startup-timings.json'), [
            { phase: 'build', status: 'failed', durationMs: 1200 },
        ]);
        await writeFile(
            join(directory, 'build.log'),
            'ERROR: failed to solve: lookup private-token.example on 10.1.2.3:53: no such host\n'
        );
        const { data, markdown, github } = await summarize();
        assert.deepEqual(data.buildFailure, {
            buildLog: { status: 'classified', categories: ['dns-failure'] },
            startupLog: { status: 'missing', categories: [] },
        });
        assert.match(markdown, /## Build failure clues/);
        assert.match(markdown, /diagnostic clues, not a determination of the cause/);
        assert.match(markdown, /\| Build log \| classified \| dns-failure \|/);
        assert.equal(github, markdown);
        assert.doesNotMatch(
            JSON.stringify(data) + markdown,
            /private-token|10\.1\.2\.3|build\.log/
        );
    });
});

test('reports a missing private build log without inventing a failure category', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await json(join(directory, 'startup-timings.json'), [
            { phase: 'build', status: 'failed', durationMs: 1 },
        ]);
        const { data, markdown } = await summarize();
        assert.deepEqual(data.buildFailure, {
            buildLog: { status: 'missing', categories: [] },
            startupLog: { status: 'missing', categories: [] },
        });
        assert.match(markdown, /\| Build log \| missing \|/);
        assert.match(markdown, /\| Startup log \| missing \|/);
    });
});

test('reports startup and build logs independently, including pre-build failures', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await json(join(directory, 'startup-timings.json'), [
            { phase: 'build', status: 'failed', durationMs: 500 },
        ]);
        const privateDirectory = join(directory, 'private');
        await mkdir(privateDirectory);
        await writeFile(
            join(privateDirectory, 'startup.log'),
            'Error: Cannot connect to the Docker daemon at unix:///private-token.sock\n'
        );
        let { data, markdown } = await summarize();
        assert.deepEqual(data.buildFailure, {
            buildLog: { status: 'missing', categories: [] },
            startupLog: { status: 'classified', categories: ['daemon-unavailable'] },
        });
        assert.match(markdown, /\| Startup log \| classified \| daemon-unavailable \|/);
        assert.doesNotMatch(JSON.stringify(data) + markdown, /private-token|startup\.log|unix:/);

        await writeFile(join(directory, 'build.log'), 'ERROR: no space left on device\n');
        ({ data, markdown } = await summarize());
        assert.deepEqual(data.buildFailure, {
            buildLog: { status: 'classified', categories: ['disk-full'] },
            startupLog: { status: 'classified', categories: ['daemon-unavailable'] },
        });
        assert.match(markdown, /\| Build log \| classified \| disk-full \|/);

        ({ data } = await summarize({ PRIVATE_LOG_DIR: '' }));
        assert.deepEqual(data.buildFailure.startupLog, { status: 'unavailable', categories: [] });
    });
});

test('does not classify a build log without a failed build timing', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await writeFile(
            join(directory, 'build.log'),
            'ERROR: no space left on device private-token'
        );
        for (const timings of [
            [{ phase: 'build', status: 'passed', durationMs: 10 }],
            [{ phase: 'build', status: 'running', durationMs: 10 }],
            [],
        ]) {
            await json(join(directory, 'startup-timings.json'), timings);
            const { data, markdown } = await summarize();
            assert.equal(data.buildFailure, null);
            assert.doesNotMatch(markdown, /Build failure clues|disk-full|private-token/);
        }
    });
});

test('handles invalid, missing and partial timing records without publishing raw values', async () => {
    await fixture(async ({ directory, run, json, summarize }) => {
        await json(join(directory, 'startup-timings.json'), [
            { phase: 'build', status: 'private-seed', durationMs: 'private-seed' },
            { phase: 'compose', status: 'failed', durationMs: -1 },
            { phase: 'readiness', status: 'running', durationMs: null },
            { phase: 'prepare', status: 'passed', durationMs: 1e100 },
            null,
        ]);
        await writeFile(join(run, 'timings.json'), '[{"phase":');
        // No report: preserve startup failure timings without inventing a successful run.
        const { data, markdown } = await summarize();
        assert.equal(data.reports[0].status, 'unreadable');
        assert.deepEqual(data.reports[0].timings, []);
        assert.ok(data.startupTimings.every(value => value.durationMs === null));
        assert.doesNotMatch(JSON.stringify(data) + markdown, /private-seed|1e\+100/);
    });
});

test('supports older reports using only validated numeric timestamp differences', async () => {
    await fixture(async ({ run, json, summarize }) => {
        await json(join(run, 'report.json'), {
            status: 'passed',
            results: [
                {
                    feature: 'account',
                    status: 'passed',
                    startedAt: '2026-10-19T00:00:00.000Z',
                    finishedAt: '2026-10-19T00:00:12.345Z',
                },
                { feature: 'language', status: 'failed', durationMs: 'private-seed' },
                {
                    feature: 'contacts',
                    status: 'failed',
                    startedAt: '2026-10-19T00:00:12.345Z',
                    finishedAt: '2026-10-19T00:00:00.000Z',
                },
            ],
        });
        const { data } = await summarize();
        const features = data.reports[0].features;
        assert.equal(features.find(value => value.feature === 'account').durationMs, 12_345);
        assert.equal(features.find(value => value.feature === 'language').durationMs, null);
        assert.equal(features.find(value => value.feature === 'contacts').durationMs, null);
        assert.deepEqual(data.startupTimings, []);
    });
});

test('includes startup and script subphases without exposing directory, script or actor identifiers', async () => {
    await fixture(async ({ directory, run, json, summarize }) => {
        const startup = join(directory, 'startup', 'private-startup-id');
        const scriptRun = join(directory, 'scripts', 'private-script-name');
        await mkdir(startup, { recursive: true });
        await mkdir(scriptRun, { recursive: true });
        await json(join(startup, 'timings.json'), [
            { phase: 'command-total', status: 'passed', durationMs: 90_000 },
            { phase: 'startup', status: 'passed', durationMs: 30_000 },
            { phase: 'bootstrap', status: 'passed', durationMs: 50_000 },
            {
                phase: 'bootstrap-learner-sign-in',
                status: 'passed',
                durationMs: 25_000,
                actor: 'private-actor',
            },
            { phase: 'bootstrap-recipient-reload', status: 'passed', durationMs: 5_000 },
            { phase: 'post-bootstrap-doctor', status: 'passed', durationMs: 1_000 },
            { phase: 'private-actor', status: 'passed', durationMs: 2 },
        ]);
        await json(join(scriptRun, 'timings.json'), [
            { phase: 'command-total', status: 'failed', durationMs: 45_000 },
            { phase: 'script-stack-check', status: 'passed', durationMs: 500 },
            {
                phase: 'script-execution',
                status: 'failed',
                durationMs: 30_000,
                error: 'private-token',
            },
            { phase: 'script-evidence-close', status: 'passed', durationMs: 5_000 },
            { phase: 'private-token', status: 'passed', durationMs: 123 },
        ]);
        await json(join(scriptRun, 'report.json'), {
            script: 'private-script-name',
            actors: ['private-actor'],
        });
        await json(join(run, 'report.json'), { status: 'passed', results: [] });
        const { data, markdown } = await summarize({
            STARTUP_OUTCOME: 'success',
            SCRIPT_OUTCOME: 'failure',
            VERIFICATION_OUTCOME: 'skipped',
        });
        assert.equal(data.run, 'failure');
        assert.deepEqual(data.commandOutcomes, {
            startup: 'success',
            script: 'failure',
            catalog: 'skipped',
        });
        assert.equal(data.startupCommands[0].timings.length, 6);
        assert.equal(data.scriptCommands[0].timings.length, 4);
        assert.equal(
            data.startupCommands[0].timings.find(
                value => value.phase === 'bootstrap-learner-sign-in'
            ).durationMs,
            25_000
        );
        assert.match(markdown, /Startup command 1/);
        assert.match(markdown, /Script command 1/);
        assert.match(markdown, /do not add them together/);
        assert.match(markdown, /full workflow duration/);
        assert.doesNotMatch(
            JSON.stringify(data) + markdown,
            /private-startup-id|private-script-name|private-actor|private-token/
        );
    });
});

test('retains fixed navigation steps while stripping raw errors, URLs and arbitrary labels', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        const scriptRun = join(directory, 'scripts', 'private-script-name');
        await mkdir(scriptRun, { recursive: true });
        await json(join(scriptRun, 'actions.json'), [
            {
                label: 'message-listing-setup',
                status: 'passed',
                startedAt: '2026-10-27T00:00:00.000Z',
                finishedAt: '2026-10-27T00:00:01.500Z',
                url: 'https://private-token.example',
                actor: 'private-seed',
            },
            {
                label: 'message-sign-in',
                status: 'failed',
                durationMs: 120_000,
                error: 'TimeoutError: page.goto: Timeout exceeded at https://private-token.example with private-seed',
                screenshot: '/private-evidence.png',
            },
            { label: 'message-partner-app-ready', status: 'passed', durationMs: 2000 },
            {
                label: 'message-partner-seed',
                status: 'failed',
                durationMs: 90000,
                error: 'private-seed',
            },
            { label: 'unknown-message-goto', status: 'passed', durationMs: 11 },
            {
                label: 'unknown-message-redirect',
                status: 'failed',
                durationMs: 30_000,
                error: 'private-token https://private-token.example',
            },
            { label: 'unknown-message-dialog-count', status: 'passed', durationMs: 3 },
            {
                label: 'unknown-message-route-login',
                status: 'passed',
                durationMs: 1,
                url: 'private-token',
            },
            {
                label: 'unknown-message-dialog-excluded',
                status: 'passed',
                durationMs: 1,
                error: 'private-token',
            },
            { label: 'unknown-message-route-private-token', status: 'passed', durationMs: 1 },
            { label: 'tour-navigates-and-highlights', status: 'passed', durationMs: 12 },
            { label: 'tour-preview', status: 'passed', durationMs: 1 },
            { label: 'tour-first-heading', status: 'passed', durationMs: 2 },
            { label: 'tour-next-click', status: 'passed', durationMs: 3 },
            { label: 'tour-launchpad-url', status: 'passed', durationMs: 4 },
            {
                label: 'tour-second-heading',
                status: 'failed',
                durationMs: 5,
                error: 'private-token',
            },
            { label: 'tour-opens-final-control', status: 'passed', durationMs: 13 },
            { label: 'message-open-debug-panel', status: 'passed', durationMs: 15 },
            { label: 'message-debug-panel-visible', status: 'passed', durationMs: 2 },
            { label: 'message-debug-toggle-click', status: 'passed', durationMs: 13 },
            { label: 'message-select-debug-messages', status: 'passed', durationMs: 16 },
            {
                label: 'message-expand-debug-preview',
                status: 'failed',
                durationMs: 30_000,
                error: 'TimeoutError: locator.click: private-token',
            },
            { label: 'private-seed', status: 'failed', durationMs: 1 },
            { label: 'message-open-preview', status: 'private-token', durationMs: -1 },
            null,
        ]);
        const { data, markdown, github } = await summarize();
        assert.deepEqual(data.scriptCommands, [
            {
                timings: [],
                messageNavigation: [
                    { step: 'message-listing-setup', status: 'passed', durationMs: 1500 },
                    {
                        step: 'message-sign-in',
                        status: 'failed',
                        durationMs: 120_000,
                        failedOperation: 'page.goto',
                    },
                    { step: 'message-partner-app-ready', status: 'passed', durationMs: 2000 },
                    {
                        step: 'message-partner-seed',
                        status: 'failed',
                        durationMs: 90000,
                        failedOperation: 'other',
                    },
                    { step: 'unknown-message-goto', status: 'passed', durationMs: 11 },
                    {
                        step: 'unknown-message-redirect',
                        status: 'failed',
                        durationMs: 30_000,
                        failedOperation: 'other',
                    },
                    { step: 'unknown-message-dialog-count', status: 'passed', durationMs: 3 },
                    { step: 'unknown-message-route-login', status: 'passed', durationMs: 1 },
                    { step: 'unknown-message-dialog-excluded', status: 'passed', durationMs: 1 },
                    { step: 'tour-navigates-and-highlights', status: 'passed', durationMs: 12 },
                    { step: 'tour-preview', status: 'passed', durationMs: 1 },
                    { step: 'tour-first-heading', status: 'passed', durationMs: 2 },
                    { step: 'tour-next-click', status: 'passed', durationMs: 3 },
                    { step: 'tour-launchpad-url', status: 'passed', durationMs: 4 },
                    {
                        step: 'tour-second-heading',
                        status: 'failed',
                        durationMs: 5,
                        failedOperation: 'other',
                    },
                    { step: 'tour-opens-final-control', status: 'passed', durationMs: 13 },
                    { step: 'message-open-debug-panel', status: 'passed', durationMs: 15 },
                    { step: 'message-debug-panel-visible', status: 'passed', durationMs: 2 },
                    { step: 'message-debug-toggle-click', status: 'passed', durationMs: 13 },
                    { step: 'message-select-debug-messages', status: 'passed', durationMs: 16 },
                    {
                        step: 'message-expand-debug-preview',
                        status: 'failed',
                        durationMs: 30_000,
                        failedOperation: 'locator.click',
                    },
                    { step: 'message-open-preview', status: 'unknown', durationMs: null },
                ],
            },
        ]);
        assert.match(markdown, /message-sign-in \| failed \| 2m 0.0s/);
        assert.equal(github, markdown);
        assert.doesNotMatch(
            JSON.stringify(data) + markdown,
            /private-seed|private-token|private-script-name|private-evidence|startedAt|finishedAt/
        );
    });
});

test('never copies an unknown failed operation or arbitrary assertion text', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        const scriptRun = join(directory, 'scripts', 'private-script-name');
        await mkdir(scriptRun, { recursive: true });
        await json(join(scriptRun, 'actions.json'), [
            {
                label: 'message-install-and-open',
                status: 'failed',
                error: 'Error: private-token: locator.click: https://private-token.example',
            },
        ]);
        const { data, markdown } = await summarize();
        assert.equal(data.scriptCommands[0].messageNavigation[0].failedOperation, 'other');
        assert.doesNotMatch(JSON.stringify(data) + markdown, /private-token|locator.click|https:/);
    });
});

test('ignores malformed navigation evidence without inventing a passing step', async () => {
    await fixture(async ({ directory, summarize }) => {
        const scriptRun = join(directory, 'scripts', 'private-script-name');
        await mkdir(scriptRun, { recursive: true });
        for (const value of ['{', '{"label":"message-sign-in","status":"passed"}']) {
            await writeFile(join(scriptRun, 'actions.json'), value);
            const { data } = await summarize();
            assert.deepEqual(data.scriptCommands, []);
        }
    });
});

test('preserves interrupted and malformed command timings with skipped downstream commands', async () => {
    await fixture(async ({ directory, summarize }) => {
        const startup = join(directory, 'startup', 'private-startup-id');
        const scriptRun = join(directory, 'scripts', 'private-script-name');
        await mkdir(startup, { recursive: true });
        await mkdir(scriptRun, { recursive: true });
        await writeFile(
            join(startup, 'timings.json'),
            JSON.stringify([
                { phase: 'command-total', status: 'interrupted', durationMs: 500 },
                { phase: 'bootstrap', status: 'running', durationMs: null },
                { phase: 'bootstrap-learner-sign-in', status: 'private-error', durationMs: -1 },
            ])
        );
        await writeFile(join(scriptRun, 'timings.json'), '{');
        const { data, markdown } = await summarize({
            STARTUP_OUTCOME: 'cancelled',
            SCRIPT_OUTCOME: 'skipped',
            VERIFICATION_OUTCOME: 'skipped',
        });
        assert.equal(data.run, 'cancelled');
        assert.equal(data.startupCommands[0].timings[0].status, 'interrupted');
        assert.deepEqual(data.startupCommands[0].timings.at(-1), {
            phase: 'bootstrap-learner-sign-in',
            status: 'unknown',
            durationMs: null,
        });
        assert.deepEqual(data.scriptCommands, []);
        assert.equal(data.reports[0].status, 'unreadable');
        assert.doesNotMatch(
            JSON.stringify(data) + markdown,
            /private-error|private-script-name|private-startup-id/
        );
    });
});

test('reduces a startup failure report to fixed service names and Docker states', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await json(join(directory, 'startup-failure.json'), {
            error: 'Error: private-seed',
            failures: [
                {
                    service: 'brain',
                    state: {
                        Status: 'exited',
                        ExitCode: 1,
                        Error: 'private-seed',
                        Health: { Status: 'unhealthy', Log: ['private-seed'] },
                    },
                    log: '/tmp/private-seed/brain.log',
                },
                { service: 'neo4j', state: 'missing', log: '/tmp/private-seed/neo4j.log' },
                { service: 'api', state: { Status: 'private-seed' } },
                { service: 'private-seed', state: { Status: 'running' } },
            ],
        });
        const { data, markdown } = await summarize({ STARTUP_OUTCOME: 'failure' });
        assert.deepEqual(data.startupFailure, [
            { service: 'brain', status: 'exited', health: 'unhealthy' },
            { service: 'api', status: 'unknown', health: 'none' },
            { service: 'neo4j', status: 'missing', health: 'none' },
        ]);
        assert.match(markdown, /\| brain \| exited \| unhealthy \|/);
        assert.doesNotMatch(JSON.stringify(data) + markdown, /private-seed|\/tmp\//);
    });
});

test('omits the startup failure section when startup did not fail', async () => {
    await fixture(async ({ summarize }) => {
        const { data, markdown } = await summarize();
        assert.equal(data.startupFailure, null);
        assert.doesNotMatch(markdown, /Startup failure/);
    });
});

test('reports only allowlisted readiness probes and warmup timings', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        await json(join(directory, 'readiness.json'), {
            token: 'private-token',
            directory: '/tmp/private-path',
            failures: ['private-error'],
            ok: 'private-token',
            containers: 'private-error',
            frontend: 'private-token',
            services: {
                brain: {
                    ok: true,
                    portOwned: true,
                    imageOwned: true,
                    id: 'private-id',
                    log: '/tmp/private-path',
                },
                cloud: {
                    ok: false,
                    portOwned: false,
                    imageOwned: 'private-token',
                    error: 'private-error',
                    url: 'https://private.example',
                },
                api: { ok: 'private-token' },
                brainDid: { ok: true, url: 'https://private.example' },
                cloudDid: { ok: false },
                apiDid: { ok: true },
                brainHostGatewayDid: { ok: false, error: 'private-error' },
                cloudHostGatewayDid: { ok: true },
                apiHostGatewayDid: { ok: true },
                notificationQueue: { ok: false, error: 'private-error' },
                frontend: { ok: false, fatal: true, error: 'private-error' },
                'private-probe': { ok: true },
            },
        });
        await json(join(directory, 'warmup-timings.json'), [
            { phase: 'warmup-seed', status: 'passed', durationMs: 123.4, token: 'private-token' },
            { phase: 'warmup-seed-idle', status: 'failed', durationMs: -1, error: 'private-error' },
            { phase: 'warmup-http-crawl', status: 'running', durationMs: null },
            { phase: 'warmup-final-idle', status: 'private-error', durationMs: 'private-token' },
            { phase: 'warmup-total', status: 'interrupted', durationMs: 1e100 },
            { phase: 'private-probe', status: 'passed', durationMs: 20 },
        ]);
        const { data, markdown, github } = await summarize();
        assert.deepEqual(
            data.readinessProbes.map(value => value.probe),
            [
                'overall',
                'containerCountMatches',
                'frontendProcess',
                'brain',
                'cloud',
                'api',
                'neo4j',
                'mongodb',
                'redis',
                'redis2',
                'redis3',
                'elasticmq',
                'brainDid',
                'cloudDid',
                'apiDid',
                'brainHostGatewayDid',
                'cloudHostGatewayDid',
                'apiHostGatewayDid',
                'notificationQueue',
                'frontend',
                'frontend.fatal',
                'brain.portOwned',
                'cloud.portOwned',
                'api.portOwned',
                'neo4j.portOwned',
                'mongodb.portOwned',
                'brain.imageOwned',
                'cloud.imageOwned',
                'api.imageOwned',
            ]
        );
        const status = probe => data.readinessProbes.find(value => value.probe === probe).status;
        assert.equal(status('overall'), 'unknown');
        assert.equal(status('containerCountMatches'), 'unknown');
        assert.equal(status('frontendProcess'), 'unknown');
        assert.equal(status('brain'), true);
        assert.equal(status('cloud'), false);
        assert.equal(status('api'), 'unknown');
        assert.equal(status('neo4j'), 'missing');
        assert.equal(status('brainDid'), true);
        assert.equal(status('brainHostGatewayDid'), false);
        assert.equal(status('notificationQueue'), false);
        assert.equal(status('frontend'), false);
        assert.equal(status('frontend.fatal'), true);
        assert.equal(status('brain.portOwned'), true);
        assert.equal(status('cloud.portOwned'), false);
        assert.equal(status('brain.imageOwned'), true);
        assert.equal(status('cloud.imageOwned'), 'unknown');
        assert.equal(status('neo4j.portOwned'), 'missing');
        assert.deepEqual(data.warmupTimings, [
            { phase: 'warmup-seed', status: 'passed', durationMs: 123 },
            { phase: 'warmup-seed-idle', status: 'failed', durationMs: null },
            { phase: 'warmup-http-crawl', status: 'running', durationMs: null },
            { phase: 'warmup-final-idle', status: 'unknown', durationMs: null },
            { phase: 'warmup-total', status: 'interrupted', durationMs: null },
        ]);
        assert.match(markdown, /\| brainHostGatewayDid \| false \|/);
        assert.match(markdown, /\| warmup-http-crawl \| running \| — \|/);
        assert.match(markdown, /last observed values/);
        assert.equal(github, markdown);
        assert.doesNotMatch(
            JSON.stringify(data) + markdown + github,
            /private-token|private-error|private-probe|private-id|private-path|private\.example/
        );
    });
});

test('reports overall readiness and extra owned containers even when every named probe passes', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        const names = [
            'brain',
            'cloud',
            'api',
            'neo4j',
            'mongodb',
            'redis',
            'redis2',
            'redis3',
            'elasticmq',
            'brainDid',
            'cloudDid',
            'apiDid',
            'brainHostGatewayDid',
            'cloudHostGatewayDid',
            'apiHostGatewayDid',
            'notificationQueue',
            'frontend',
        ];
        const services = Object.fromEntries(
            names.map(name => [name, { ok: true, portOwned: true, imageOwned: true }])
        );
        await json(join(directory, 'readiness.json'), {
            ok: false,
            frontend: true,
            // A duplicate token-labelled container can make top-level readiness fail
            // even when every named service and endpoint probe succeeds.
            containers: Array(10).fill('private-container-id'),
            services,
        });
        const { data, markdown, github } = await summarize();
        const status = probe => data.readinessProbes.find(value => value.probe === probe).status;
        assert.equal(status('overall'), false);
        assert.equal(status('containerCountMatches'), false);
        assert.equal(status('frontendProcess'), true);
        assert.equal(status('frontend'), true);
        assert.equal(status('frontend.fatal'), 'missing');
        assert.ok(names.every(name => status(name) === true));
        assert.match(markdown, /\| overall \| false \|/);
        assert.match(markdown, /\| containerCountMatches \| false \|/);
        assert.doesNotMatch(JSON.stringify(data) + markdown + github, /private-container-id/);

        await json(join(directory, 'readiness.json'), {
            ok: true,
            frontend: false,
            containers: Array(9).fill('private-container-id'),
            services,
        });
        const valid = await summarize();
        const current = probe =>
            valid.data.readinessProbes.find(value => value.probe === probe).status;
        assert.equal(current('overall'), true);
        assert.equal(current('containerCountMatches'), true);
        assert.equal(current('frontendProcess'), false);
    });
});

test('handles missing and malformed readiness and warmup data without publishing it', async () => {
    await fixture(async ({ directory, json, summarize }) => {
        const missing = await summarize();
        assert.equal(missing.data.readinessProbes, null);
        assert.deepEqual(missing.data.warmupTimings, []);
        assert.doesNotMatch(
            missing.markdown,
            /Last completed readiness probes|Frontend warmup breakdown/
        );

        await writeFile(join(directory, 'readiness.json'), '{"services":"private-error"');
        await writeFile(join(directory, 'warmup-timings.json'), '[{"private-token":');
        const malformed = await summarize();
        assert.equal(malformed.data.readinessProbes, null);
        assert.deepEqual(malformed.data.warmupTimings, []);
        assert.doesNotMatch(JSON.stringify(malformed.data) + malformed.markdown, /private-/);

        await json(join(directory, 'readiness.json'), { services: {} });
        const noWarmup = await summarize();
        assert.match(noWarmup.markdown, /Frontend warmup timings unavailable/);
        for (const probe of [
            'overall',
            'containerCountMatches',
            'frontendProcess',
            'frontend.fatal',
        ])
            assert.equal(
                noWarmup.data.readinessProbes.find(value => value.probe === probe).status,
                'missing'
            );

        await json(join(directory, 'readiness.json'), { services: [] });
        await json(join(directory, 'warmup-timings.json'), { phase: 'warmup-seed' });
        const wrongType = await summarize();
        assert.equal(wrongType.data.readinessProbes, null);
        assert.deepEqual(wrongType.data.warmupTimings, []);
    });
});
