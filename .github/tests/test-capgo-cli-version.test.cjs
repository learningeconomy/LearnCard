const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');

const root = path.resolve(__dirname, '../..');
const workflows = path.join(root, '.github/workflows');

test('Capgo workflows and the app use the same supported exact CLI version', () => {
    const app = JSON.parse(
        readFileSync(path.join(root, 'apps/learn-card-app/package.json'), 'utf8')
    );
    const version = app.devDependencies['@capgo/cli'];
    const parsed = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
    assert.ok(parsed, 'app must pin an exact CLI version');
    const [major, minor, patch] = parsed.slice(1).map(Number);
    assert.ok(
        major > 8 || (major === 8 && (minor > 90 || (minor === 90 && patch >= 1))),
        'Capgo requires CLI 8.90.1 or newer'
    );

    const found = new Set();
    for (const file of readdirSync(workflows).filter(name => /\.ya?ml$/.test(name))) {
        const source = readFileSync(path.join(workflows, file), 'utf8');
        for (const match of source.matchAll(/@capgo\/cli(?:@([^\s"'\\]+))?/g)) {
            found.add(file);
            assert.equal(match[1], version, `${file} must use the app's exact CLI version`);
        }
    }
    for (const file of ['capgo-upload.yml', 'deploy.yml', 'preview-teardown.yml']) {
        assert.ok(found.has(file), `expected a Capgo CLI invocation in ${file}`);
    }
    const localCli = readFileSync(path.join(root, 'apps/learn-card-app/scripts/lc.ts'), 'utf8');
    const pins = [...localCli.matchAll(/@capgo\/cli@([^'"\s]+)/g)];
    assert.equal(pins.length, 1, 'local launcher must have exactly one Capgo CLI pin');
    assert.equal(pins[0][1], version, 'local launcher must use the same exact CLI version');
    assert.match(localCli, /const CAPGO_CLI\s*=\s*['"]@capgo\/cli@/);
});

test('local preview uses the app config and stops if channel creation fails', t => {
    const version = JSON.parse(
        readFileSync(path.join(root, 'apps/learn-card-app/package.json'), 'utf8')
    ).devDependencies['@capgo/cli'];
    const bun = execFileSync('which', ['bun'], { encoding: 'utf8' }).trim();
    const dir = mkdtempSync(path.join(tmpdir(), 'capgo-local-contract-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const calls = path.join(dir, 'calls');
    for (const command of ['bun', 'npx', 'bunx']) {
        writeFileSync(
            path.join(dir, command),
            `#!/bin/sh
if [ "${command}" = bunx ]; then
    test -f capacitor.config.ts || exit 4
    printf '%s\\n' "$PWD|$*" >> "$CALLS_FILE"
    if [ "$2" = channel ] && [ "$3" = add ]; then
        if [ "$CHANNEL_EXIT" != 0 ]; then echo 'already exists but is not accessible with this API key' >&2; fi
        exit "$CHANNEL_EXIT"
    fi
fi
exit 0
`,
            { mode: 0o755 }
        );
    }
    for (const exitCode of [0, 1]) {
        writeFileSync(calls, '');
        const result = spawnSync(
            bun,
            [
                'run',
                'apps/learn-card-app/scripts/lc.ts',
                'capgo',
                'learncard',
                'production',
                'pr-test',
            ],
            {
                cwd: root,
                env: {
                    ...process.env,
                    PATH: `${dir}:${process.env.PATH}`,
                    CAPGO_TOKEN: 'test-token',
                    CALLS_FILE: calls,
                    CHANNEL_EXIT: String(exitCode),
                },
                encoding: 'utf8',
                timeout: 30000,
            }
        );
        assert.equal(result.status, exitCode, result.stderr || result.stdout);
        const lines = readFileSync(calls, 'utf8').trim().split('\n');
        assert.equal(lines.length, exitCode === 0 ? 3 : 1);
        assert.ok(
            lines.every(line => line.startsWith(path.join(root, 'apps/learn-card-app') + '|'))
        );
        assert.ok(lines.every(line => line.includes(`|@capgo/cli@${version} `)));
        assert.match(lines[0], /@capgo\/cli@\S+ channel add pr-test com\.learncard\.app/);
        if (exitCode === 0) {
            assert.match(lines[1], / bundle upload /);
            assert.match(lines[1], / --delta /);
            assert.ok(
                lines[1].includes(` --path ${path.join(root, 'apps/learn-card-app/build')} `)
            );
            assert.match(lines[1], / --channel pr-test /);
            assert.ok(
                lines[1].includes(
                    ` --package-json ${path.join(root, 'apps/learn-card-app/package.json')} `
                )
            );
            assert.ok(lines[1].endsWith(` --node-modules ${path.join(root, 'node_modules')}`));
            const bundle = / --bundle (\S+)/.exec(lines[1]);
            assert.ok(bundle, 'upload specifies a bundle version');
            assert.ok(lines[2].includes(` channel set pr-test --bundle ${bundle[1]} `));
            assert.match(lines[2], / --self-assign /);
        }
    }
});

test('channel creation propagates CLI failures to the workflow', t => {
    const workflow = yaml.load(readFileSync(path.join(workflows, 'capgo-upload.yml'), 'utf8'));
    const step = workflow.jobs.upload.steps.find(
        item => item.name === 'Ensure CapGo channel exists'
    );
    assert.ok(step);
    const dir = mkdtempSync(path.join(tmpdir(), 'capgo-channel-contract-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const bashEnv = path.join(dir, 'bash-env');
    const argsFile = path.join(dir, 'args');
    writeFileSync(bashEnv, 'bunx() { printf "%s\\n" "$@" > "$ARGS_FILE"; return "$CLI_EXIT"; }\n');
    for (const exitCode of [0, 1]) {
        const result = spawnSync('bash', ['-e', '-c', step.run], {
            cwd: root,
            env: {
                ...process.env,
                BASH_ENV: bashEnv,
                ARGS_FILE: argsFile,
                CLI_EXIT: String(exitCode),
                CHANNEL: 'staging',
                APP_ID: 'com.learncard.app',
            },
            encoding: 'utf8',
        });
        assert.equal(result.status, exitCode, result.stderr);
        const args = readFileSync(argsFile, 'utf8').trim().split('\n');
        assert.deepEqual(args.slice(-4), ['channel', 'add', 'staging', 'com.learncard.app']);
    }
});

test('preview teardown distinguishes deletion, confirmed absence and verification failure', t => {
    const workflow = yaml.load(readFileSync(path.join(workflows, 'preview-teardown.yml'), 'utf8'));
    const steps = workflow.jobs['teardown-capgo'].steps;
    const checkout = steps.find(item => item.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout?.with?.ref, '${{ github.event.repository.default_branch }}');
    const step = steps.find(item => item.name === 'Delete Capgo channel');
    assert.ok(step);
    assert.equal(step.id, 'delete_capgo');
    assert.notEqual(step['continue-on-error'], true);

    const dir = mkdtempSync(path.join(tmpdir(), 'capgo-teardown-contract-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const bashEnv = path.join(dir, 'bash-env');
    const argsFile = path.join(dir, 'args');
    const verifierArgs = path.join(dir, 'verifier-args');
    const githubOutput = path.join(dir, 'output');
    writeFileSync(
        bashEnv,
        `bunx() {
            "$REAL_NODE" -e 'const c = require(process.cwd() + "/capacitor.config.json"); if (c.appId !== "com.learncard.app") process.exit(2)' || return 2
            printf '%s\\n' "$@" > "$ARGS_FILE"
            return "$CLI_EXIT"
        }
        node() {
            printf '%s\\n' "$@" > "$VERIFIER_ARGS"
            test "$CAPGO_TOKEN" = test-token || return 2
            return "$VERIFY_EXIT"
        }\n`
    );
    for (const scenario of [
        { cliExit: 0, verifyExit: 1, status: 0, output: 'deleted', verify: false },
        { cliExit: 1, verifyExit: 0, status: 0, output: 'absent', verify: true },
        { cliExit: 1, verifyExit: 1, status: 1, output: null, verify: true },
    ]) {
        writeFileSync(githubOutput, '');
        rmSync(verifierArgs, { force: true });
        const result = spawnSync('bash', ['-e', '-c', step.run], {
            cwd: root,
            env: {
                ...process.env,
                BASH_ENV: bashEnv,
                RUNNER_TEMP: dir,
                GITHUB_WORKSPACE: root,
                GITHUB_OUTPUT: githubOutput,
                ARGS_FILE: argsFile,
                VERIFIER_ARGS: verifierArgs,
                REAL_NODE: process.execPath,
                CLI_EXIT: String(scenario.cliExit),
                VERIFY_EXIT: String(scenario.verifyExit),
                PR_NUMBER: '123',
                CAPGO_TOKEN: 'test-token',
            },
            encoding: 'utf8',
        });
        assert.equal(result.status, scenario.status, result.stderr || result.stdout);
        const args = readFileSync(argsFile, 'utf8').trim().split('\n');
        assert.deepEqual(args.slice(-4), ['channel', 'delete', 'pr-123', 'com.learncard.app']);
        const outputs = readFileSync(githubOutput, 'utf8');
        if (scenario.output) assert.match(outputs, new RegExp(`^result=${scenario.output}$`, 'm'));
        else assert.doesNotMatch(outputs, /^result=(deleted|absent)$/m);
        if (scenario.verify) {
            assert.deepEqual(readFileSync(verifierArgs, 'utf8').trim().split('\n'), [
                path.join(root, 'scripts/verify-capgo-channel-absent.mjs'),
                'com.learncard.app',
                'pr-123',
            ]);
        } else {
            assert.throws(() => readFileSync(verifierArgs), { code: 'ENOENT' });
        }
    }
});

test('preview teardown comment reflects the channel deletion outcome', async () => {
    const workflow = yaml.load(readFileSync(path.join(workflows, 'preview-teardown.yml'), 'utf8'));
    const step = workflow.jobs['teardown-capgo'].steps.find(
        item => item.name === 'Post Capgo teardown comment'
    );
    assert.ok(step);
    assert.match(step.if, /always\(\)/);
    assert.match(step.if, /steps\.delete_capgo\.outcome\s*!=\s*'skipped'/);
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    for (const result of ['deleted', 'absent', 'error']) {
        let body;
        const script = step.with.script
            .replaceAll(
                '${{ steps.delete_capgo.outcome }}',
                result === 'error' ? 'failure' : 'success'
            )
            .replaceAll('${{ steps.delete_capgo.outputs.result }}', result);
        await new AsyncFunction('github', 'context', script)(
            {
                rest: {
                    issues: {
                        createComment: async comment => {
                            body = comment.body;
                        },
                    },
                },
            },
            {
                payload: { pull_request: { number: 123, merged: false }, action: 'closed' },
                repo: { owner: 'owner', repo: 'repo' },
            }
        );
        if (result === 'deleted') assert.match(body, /Channel `pr-123` deleted\./);
        else if (result === 'absent') assert.match(body, /already (?:absent|removed|deleted)/i);
        else assert.match(body, /Could not delete channel `pr-123`/);
    }
});
