const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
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
