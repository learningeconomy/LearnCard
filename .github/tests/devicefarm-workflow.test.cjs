const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { test } = require('node:test');

const root = resolve(__dirname, '../..');
const workflow = JSON.parse(
    execFileSync(
        'ruby',
        [
            '-rjson',
            '-ryaml',
            '-e',
            'puts JSON.generate(YAML.load_file(ARGV.fetch(0), aliases: true))',
            join(root, '.github/workflows/native-smoke-devicefarm.yml'),
        ],
        { encoding: 'utf8' }
    )
);

test('only main workflow code authorizes a target, without signing or OIDC permissions', () => {
    const resolver = workflow.jobs['resolve-target'];
    assert.equal(resolver.if, "github.ref == 'refs/heads/main'");
    assert.equal(resolver.environment, undefined);
    assert.deepEqual(resolver.permissions, { contents: 'read', 'pull-requests': 'read' });
    const checkout = resolver.steps.find(step => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkout.with.ref, '${{ github.sha }}');
    assert.equal(checkout.with['persist-credentials'], false);
    const gate = resolver.steps.find(step => step.id === 'target');
    assert.match(gate.with.script, /resolveDeviceFarmTarget/);
    assert.deepEqual(gate.env, {
        SMOKE_PR_NUMBER: '${{ inputs.pr_number }}',
        SMOKE_REVIEWED_SHA: '${{ inputs.reviewed_sha }}',
    });
    // Dispatch input must remain data rather than interpolated JavaScript.
    assert.doesNotMatch(gate.with.script, /\$\{\{/);
    assert.equal(resolver.outputs.source_sha, '${{ steps.target.outputs.sha }}');
    assert.match(gate.with.script, /devicefarm-source\.json/);
});

test('native jobs depend on authorization and separate source from the trusted controller', () => {
    for (const platform of ['android', 'ios']) {
        const job = workflow.jobs[platform];
        assert.equal(job.needs, 'resolve-target');
        assert.equal(job.if, "github.ref == 'refs/heads/main'");
        assert.equal(job.environment, 'devicefarm-smoke-staging');
        assert.equal(job.env.SMOKE_SOURCE_SHA, '${{ needs.resolve-target.outputs.source_sha }}');
        const checkouts = job.steps.filter(step => step.uses?.startsWith('actions/checkout@'));
        assert.deepEqual(
            checkouts.map(step => step.with),
            [
                {
                    ref: '${{ needs.resolve-target.outputs.source_sha }}',
                    path: 'candidate',
                    'persist-credentials': false,
                },
                { ref: '${{ github.sha }}', path: 'control', 'persist-credentials': false },
            ]
        );
        const commands = job.steps.filter(step => step.run);
        const install = commands.find(step => step.name === 'Install workspace dependencies');
        assert.equal(install['working-directory'], 'candidate');
        for (const step of commands) {
            if (step['working-directory']) {
                assert.match(step['working-directory'], /^candidate(?:\/|$)/);
            }
            if (step.run.includes('devicefarm-smoke.ts')) {
                assert.match(step.run, /^bun control\/apps\/learn-card-app\/scripts\//);
            }
        }
        const run = commands.find(step => step.run.endsWith('devicefarm-smoke.ts run'));
        assert.ok(run, 'Device Farm scheduling must use the trusted controller');
        if (platform === 'android') {
            assert.match(run.env.SMOKE_TEST_APK, /\/candidate\/apps\/learn-card-app\//);
            const build = commands.find(step => step.name === 'Build debug APK');
            assert.equal(
                build.env.GRADLE_PROJECT_DIRECTORY,
                '${{ github.workspace }}/candidate/apps/learn-card-app/android'
            );
        }
        const patch = commands.find(step => step.run.includes('patch-native-config'));
        assert.match(patch.run, new RegExp(`patch-native-config ${platform} candidate/apps/`));
    }
    assert.match(workflow.jobs.report.if, /needs\.resolve-target\.result == 'success'/);
});

test('the trusted CLI patches the selected config without needing a candidate controller', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-config-'));
    try {
        const script = join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts');
        for (const platform of ['android', 'ios']) {
            const file = join(temporary, `${platform}.json`);
            writeFileSync(
                file,
                JSON.stringify({
                    appId: 'com.learncard.app',
                    plugins: { CapacitorUpdater: { autoUpdate: true, defaultChannel: '1.0.16' } },
                })
            );
            execFileSync('bun', [script, 'patch-native-config', platform, file], {
                cwd: temporary,
                encoding: 'utf8',
            });
            const config = JSON.parse(readFileSync(file, 'utf8'));
            assert.equal(config.plugins.CapacitorUpdater.autoUpdate, false);
            assert.equal(config.plugins.CapacitorUpdater.defaultChannel, '1.0.16');
            assert.equal(config.appId, 'com.learncard.app');
            if (platform === 'android')
                assert.equal(config.android.webContentsDebuggingEnabled, true);
        }
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});
