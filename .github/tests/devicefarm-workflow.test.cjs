const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const {
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} = require('node:fs');
const { tmpdir } = require('node:os');
const { delimiter, join, resolve } = require('node:path');
const { test } = require('node:test');

const root = resolve(__dirname, '../..');
const failurePng =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j2ioAAAAASUVORK5CYII=';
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

test('CapGo preflight reads deployment metadata without starting native jobs or using credentials', () => {
    assert.deepEqual((workflow.on ?? workflow.true).workflow_run, {
        workflows: ['CapGo Staging Deploy'],
        types: ['completed'],
    });
    const job = workflow.jobs['capgo-preflight'];
    assert.deepEqual(job.permissions, { contents: 'read', actions: 'read' });
    assert.equal(job.environment, undefined);
    assert.match(job.steps[1].with.script, /resolveCapgoSmokeTrigger/);
    assert.match(job.steps[1].with.script, /device check not yet implemented/);
    assert.deepEqual(job.outputs, {
        eligible: '${{ steps.target.outputs.eligible }}',
        source_sha: '${{ steps.target.outputs.source_sha }}',
        deploy_run_id: '${{ steps.target.outputs.deploy_run_id }}',
        channel: '${{ steps.target.outputs.channel }}',
        bundle_version: '${{ steps.target.outputs.bundle_version }}',
    });
    assert.match(workflow.jobs['resolve-target'].if, /github.event_name != 'workflow_run'/);
});

test('only main workflow code authorizes a target, without signing or OIDC permissions', () => {
    const resolver = workflow.jobs['resolve-target'];
    assert.equal(resolver.if, "github.ref == 'refs/heads/main' && github.event_name != 'workflow_run'");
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

test('native jobs share one Bun cache writer and one staging web build each', () => {
    assert.deepEqual(
        workflow.jobs.android['runs-on'],
        workflow.jobs.ios['runs-on'],
        'The shared Bun package cache assumes matching runner labels'
    );
    const android = workflow.jobs.android.steps;
    const ios = workflow.jobs.ios.steps;
    const androidBun = android.find(step => step.uses?.startsWith('oven-sh/setup-bun@'));
    const iosBun = ios.find(step => step.uses?.startsWith('oven-sh/setup-bun@'));
    const androidRestore = android.find(step => step.uses?.startsWith('actions/cache/restore@'));
    const iosRestore = ios.find(step => step.uses?.startsWith('actions/cache/restore@'));
    const writeCache = android.find(step => step.uses?.startsWith('actions/cache/save@'));
    assert.ok(androidBun && iosBun, 'Both native jobs must set up Bun');
    assert.ok(androidRestore && iosRestore, 'Both native jobs must restore the Bun package cache');
    assert.ok(writeCache, 'Android must save the Bun package cache');
    assert.equal(iosBun.with['no-cache'], true);
    assert.equal(androidBun.with['no-cache'], undefined);
    assert.equal(iosBun.with['bun-version'], androidBun.with['bun-version']);
    assert.deepEqual(iosRestore.with, androidRestore.with);
    assert.equal(writeCache.with.path, androidRestore.with.path);
    assert.equal(androidRestore.id, 'bun-package-cache');
    assert.equal(writeCache.with.key, '${{ steps.bun-package-cache.outputs.cache-primary-key }}');
    assert.equal(
        writeCache.if,
        `steps.${androidRestore.id}.outputs.cache-hit != 'true' && steps.${androidRestore.id}.outputs.cache-primary-key != ''`
    );
    assert.equal(writeCache['continue-on-error'], true);
    const saveIndex = android.indexOf(writeCache);
    assert.equal(android[saveIndex - 1].name, 'Install workspace dependencies');
    assert.equal(android[saveIndex + 1].name, 'Build workspace dependencies');
    const packageWriters = [...android, ...ios].filter(
        step =>
            /^actions\/cache(?:\/save)?@/.test(step.uses ?? '') &&
            step.with?.path === androidRestore.with.path
    );
    assert.deepEqual(packageWriters, [writeCache]);

    for (const steps of [android, ios]) {
        const install = steps.find(step => step.name === 'Install workspace dependencies');
        assert.equal(install.run, 'bun install --frozen-lockfile');
        const webBuilds = steps.filter(step => step.run === 'bun run build');
        assert.equal(webBuilds.length, 1);
        assert.equal(webBuilds[0]['working-directory'], 'candidate/apps/learn-card-app');
        assert.ok(webBuilds[0].env.VITE_NODE_ENV);
    }
});

test('the dependency step builds only prerequisites when supported and honors older candidates', () => {
    const step = steps => steps.find(item => item.name === 'Build workspace dependencies').run;
    const build = step(workflow.jobs.android.steps);
    assert.equal(step(workflow.jobs.ios.steps), build);
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-build-dependencies-'));
    try {
        const projectDir = join(temporary, 'apps/learn-card-app');
        mkdirSync(projectDir, { recursive: true });
        writeFileSync(join(temporary, 'bunx'), '#!/bin/sh\nprintf "%s\\n" "$*"\n', {
            mode: 0o700,
        });
        const env = {
            ...process.env,
            PATH: `${temporary}${delimiter}${process.env.PATH}`,
        };
        const project = join(projectDir, 'project.json');
        for (const [targets, log, expected] of [
            [
                { 'build-dependencies': { executor: 'nx:noop' } },
                'Using the LearnCard dependency-only Nx target.',
                'nx run learn-card-app:build-dependencies',
            ],
            [
                { build: { executor: 'nx:run-script' } },
                'The dependency-only target is unavailable in this checkout. Using the full LearnCard Nx build.',
                'nx build learn-card-app',
            ],
        ]) {
            writeFileSync(project, JSON.stringify({ targets }));
            const output = execFileSync('bash', ['-e', '-c', build], {
                cwd: temporary,
                env,
                encoding: 'utf8',
            });
            assert.equal(output, `${log}\n${expected}\n`);
        }
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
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

test('native jobs publish direct failure media while keeping the evidence bundle and JSON uploads', () => {
    const summary = workflow.jobs.report.steps.find(step => step.id === 'summary');
    for (const platform of ['android', 'ios']) {
        const job = workflow.jobs[platform];
        const collect = job.steps.find(step => step.name === 'Collect Device Farm evidence');
        const evidence = job.steps.find(step => step.name === 'Upload Device Farm evidence');
        const result = job.steps.find(step => step.name === 'Upload device results');
        assert.equal(collect.id, 'collect-evidence');
        assert.equal(evidence.uses, 'actions/upload-artifact@v7');
        assert.equal(evidence.with.name, `devicefarm-evidence-${platform}`);
        assert.equal(
            evidence.with.path,
            '${{ runner.temp }}/smoke-evidence/${{ steps.collect-evidence.outputs.single_video }}'
        );
        assert.equal(
            evidence.with.archive,
            "${{ steps.collect-evidence.outputs.single_video == '' }}"
        );
        assert.equal(evidence.with['if-no-files-found'], 'ignore');
        assert.equal(job.outputs.evidence_url, '${{ steps.evidence.outputs.artifact-url }}');
        assert.equal(result.uses, 'actions/upload-artifact@v7');

        const failureVideo = job.steps.find(step => step.id === 'failure-video');
        const failureScreenshot = job.steps.find(step => step.id === 'failure-screenshot');
        for (const [upload, field] of [
            [failureVideo, 'failure_video'],
            [failureScreenshot, 'failure_screenshot'],
        ]) {
            assert.equal(upload.uses, 'actions/upload-artifact@v7');
            assert.equal(
                upload.with.path,
                '${{ runner.temp }}/smoke-evidence/${{ steps.collect-evidence.outputs.' +
                    field +
                    ' }}'
            );
            assert.equal(upload.with.archive, false);
            assert.equal(upload.with['if-no-files-found'], 'ignore');
            assert.ok(
                upload.if.includes(`always() && steps.collect-evidence.outputs.${field} != ''`)
            );
        }
        assert.match(
            failureVideo.if,
            /steps\.collect-evidence\.outputs\.failure_video != steps\.collect-evidence\.outputs\.single_video/
        );
        assert.match(job.outputs.failure_video_url, /steps\.failure-video\.outputs\.artifact-url/);
        assert.match(
            job.outputs.failure_video_url,
            /steps\.collect-evidence\.outputs\.failure_video == steps\.collect-evidence\.outputs\.single_video\s+&&\s+steps\.evidence\.outputs\.artifact-url/
        );
        assert.equal(
            job.outputs.failure_screenshot_url,
            '${{ steps.failure-screenshot.outputs.artifact-url }}'
        );
        const envPrefix = `SMOKE_${platform.toUpperCase()}`;
        assert.equal(
            summary.env[`${envPrefix}_FAILURE_VIDEO_URL`],
            '${{ needs.' + platform + '.outputs.failure_video_url }}'
        );
        assert.equal(
            summary.env[`${envPrefix}_FAILURE_SCREENSHOT_URL`],
            '${{ needs.' + platform + '.outputs.failure_screenshot_url }}'
        );
    }
});

test('selects a sole recording and the first failed sample’s media for direct upload', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-video-'));
    try {
        const script = join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts');
        const mock = join(temporary, 'fetch.js');
        const recording = {
            status: 'passed',
            videoUrl: 'https://example.test/video.mp4?X-Amz-Signature=secret-value',
        };
        const failed = { ...recording, status: 'failed' };
        const withScreenshot = { ...failed, screenshotUrl: 'https://example.test/screenshot.png' };
        const clip = 'ios-run-1-iPhone-16.mp4';
        const secondClip = 'ios-run-2-iPhone-16.mp4';
        const screenshot = 'ios-run-1-iPhone-16-failure.png';
        const cases = [
            ['recording only', [recording], [clip], { single_video: clip }],
            [
                'sole failed recording',
                [failed],
                [clip],
                { single_video: clip, failure_video: clip },
            ],
            [
                'with screenshot',
                [withScreenshot],
                [screenshot, clip],
                { failure_video: clip, failure_screenshot: screenshot },
            ],
            [
                'only screenshot',
                [{ ...withScreenshot, videoUrl: undefined }],
                [screenshot],
                { failure_screenshot: screenshot },
            ],
            [
                'with assertion excerpt',
                [{ ...failed, automationLogUrl: 'https://example.test/log.txt' }],
                ['ios-run-1-iPhone-16-failure.txt', clip],
                { failure_video: clip },
            ],
            ['two passing recordings', [recording, recording], [clip, secondClip], {}],
            [
                'multiple failures keep the first failure’s media together',
                [recording, failed, withScreenshot],
                [clip, secondClip, 'ios-run-3-iPhone-16-failure.png', 'ios-run-3-iPhone-16.mp4'],
                { failure_video: secondClip },
            ],
            ['no evidence', [{ status: 'passed' }], [], {}],
            ['no result', null, null, {}],
        ];
        writeFileSync(
            mock,
            `globalThis.fetch = async url => new Response(url.endsWith('screenshot.png')
                ? Buffer.from(${JSON.stringify(failurePng)}, 'base64')
                : url.endsWith('log.txt') ? 'XCTAssertTrue failed: Credential was not tappable'
                : 'video');`
        );
        for (const [name, runs, files, expectedOutputs] of cases) {
            const fixture = mkdtempSync(join(temporary, 'case-'));
            const source = join(fixture, 'private.json');
            const report = join(fixture, 'report.json');
            const evidence = join(fixture, 'evidence');
            const output = join(fixture, 'github-output');
            writeFileSync(output, '');
            if (runs) {
                writeFileSync(
                    source,
                    JSON.stringify({
                        platform: 'ios',
                        device: 'iPhone 16',
                        runs: runs.map((run, index) => ({
                            ...run,
                            run: index + 1,
                            device: 'iPhone 16',
                        })),
                    })
                );
            }
            execFileSync('bun', ['--preload', mock, script, 'evidence'], {
                env: {
                    ...process.env,
                    SMOKE_OUT: source,
                    SMOKE_REPORT_OUT: report,
                    SMOKE_EVIDENCE_DIR: evidence,
                    GITHUB_OUTPUT: output,
                },
            });
            const outputs = readFileSync(output, 'utf8')
                .split('\n')
                .map(line => line.split('='))
                .filter(([, filename]) => filename);
            assert.deepEqual(Object.fromEntries(outputs), expectedOutputs, name);
            if (files) assert.deepEqual(readdirSync(evidence).sort(), files, name);
        }
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});

test('collects green checkpoints, a late failure and its screenshot without exposing signed URLs', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-evidence-'));
    try {
        const script = join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts');
        const mock = join(temporary, 'fetch.js');
        const source = join(temporary, 'private.json');
        const results = join(temporary, 'results');
        const report = join(results, 'ios.json');
        const evidence = join(temporary, 'evidence');
        const output = join(temporary, 'github-output');
        const message = 'XCTAssertTrue failed - Credential did not become tappable';
        const failedTest = 'testDemoEmailSignInOpensCredentialDetails';
        const interruptedMessage = 'XCTAssertTrue failed - Credential details did not open';
        const interruptedLog = [
            'LC_SMOKE_CHECKPOINT wallet-rendered',
            'LC_SMOKE_FAILURE credential-details-open test',
            `${interruptedMessage} token=secret-value`,
            'LC_SMOKE_CHECKPOINT credential-details-open',
        ].join('\n');
        const evidenceUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/2';
        const videoUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/3';
        const screenshotUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/4';
        mkdirSync(results);
        writeFileSync(
            mock,
            `let sentPartialLog = false;
            globalThis.fetch = async url => new Response(url.includes('screenshot.png')
                ? Buffer.from(${JSON.stringify(failurePng)}, 'base64')
                : url.includes('passed.txt') ? 'LC_SMOKE_CHECKPOINT credential-details-open'
                : url.includes('interrupted.txt')
                ? new ReadableStream({ pull(controller) {
                    if (sentPartialLog) throw new DOMException('Interrupted log', 'TimeoutError');
                    sentPartialLog = true;
                    controller.enqueue(new TextEncoder().encode(${JSON.stringify(interruptedLog)}));
                } })
                : url.includes('log.txt')
                ? new ReadableStream({ start(controller) {
                    const encoder = new TextEncoder();
                    controller.enqueue(encoder.encode('LC_SMOKE_CHECKPOINT web-bundle-loaded\\n'));
                    controller.enqueue(encoder.encode('irrelevant device log\\n'.repeat(30_000)));
                    controller.enqueue(encoder.encode('x'.repeat(65 * 1024)));
                    controller.enqueue(encoder.encode(${JSON.stringify(
                        `\nINSTRUMENTATION_STATUS: stream=LC_SMOKE_CHECKPOINT wallet-rendered\nLC_SMOKE_FAILURE credential-details-open test\n/tmp/SmokeUITests.swift:88: error: ${message.slice(0, 10)}`
                    )}));
                    controller.enqueue(encoder.encode(${JSON.stringify(
                        `${message.slice(10)} token=secret-value`
                    )}));
                    controller.close();
                } })
                : 'video')`
        );
        writeFileSync(
            source,
            JSON.stringify({
                platform: 'ios',
                device: 'iPhone 16',
                cleanup: { status: 'deleted', poolArn: 'pool' },
                runs: [
                    {
                        platform: 'ios',
                        device: 'iPhone 16',
                        run: 3,
                        status: 'passed',
                        buildId: 'no-video-run',
                        artifactLookupAttempted: true,
                        automationLogUrl: 'https://example.test/passed.txt',
                    },
                    {
                        platform: 'ios',
                        device: 'iPhone 16',
                        os: '18.6.2',
                        run: 1,
                        status: 'failed',
                        durationSeconds: 675,
                        buildId: 'run',
                        sessionUrl: 'https://example.test/console',
                        failedTest,
                        artifactLookupAttempted: true,
                        videoUrl: 'https://example.test/video.mp4?X-Amz-Signature=secret-value',
                        automationLogUrl:
                            'https://example.test/log.txt?X-Amz-Signature=secret-value',
                        screenshotUrl:
                            'https://example.test/screenshot.png?X-Amz-Signature=secret-value',
                    },
                    {
                        platform: 'ios',
                        device: 'iPhone 16',
                        run: 2,
                        status: 'timed_out',
                        buildId: 'timed-out-run',
                        detail: 'Timed out waiting for Device Farm',
                    },
                    {
                        platform: 'ios',
                        device: 'iPhone 16',
                        run: 4,
                        status: 'failed',
                        buildId: 'interrupted-log-run',
                        artifactLookupAttempted: true,
                        automationLogUrl:
                            'https://example.test/interrupted.txt?X-Amz-Signature=secret-value',
                    },
                ],
            })
        );
        execFileSync('bun', ['--preload', mock, script, 'evidence'], {
            env: {
                ...process.env,
                SMOKE_OUT: source,
                SMOKE_REPORT_OUT: report,
                SMOKE_EVIDENCE_DIR: evidence,
            },
        });
        assert.deepEqual(readdirSync(evidence).sort(), [
            'ios-run-1-iPhone-16-failure.png',
            'ios-run-1-iPhone-16-failure.txt',
            'ios-run-1-iPhone-16.mp4',
            'ios-run-4-iPhone-16-failure.txt',
        ]);
        const excerpt = readFileSync(join(evidence, 'ios-run-1-iPhone-16-failure.txt'), 'utf8');
        const uploaded = readFileSync(report, 'utf8');
        assert.ok(excerpt.includes(message));
        assert.doesNotMatch(excerpt, /secret-value|irrelevant device log|SmokeUITests.swift/);
        assert.doesNotMatch(uploaded, /secret-value|videoUrl|automationLogUrl|screenshotUrl/);
        const [passed, failed, , interrupted] = JSON.parse(uploaded).runs;
        assert.equal(interrupted.lastCheckpoint, 'wallet-rendered');
        assert.equal(interrupted.failedCheckpoint, 'credential-details-open');
        assert.equal(interrupted.failureClass, 'test');
        assert.deepEqual(interrupted.evidenceWarnings, [
            'Automation log download failed (timed out)',
        ]);
        assert.equal(interrupted.assertion, `${interruptedMessage} [secret redacted]`);
        assert.equal(
            readFileSync(join(evidence, 'ios-run-4-iPhone-16-failure.txt'), 'utf8'),
            `${interruptedMessage} [secret redacted]\n`
        );
        assert.equal(failed.lastCheckpoint, 'wallet-rendered');
        assert.equal(failed.failedCheckpoint, 'credential-details-open');
        assert.equal(failed.failureClass, 'test');
        assert.equal(passed.lastCheckpoint, 'credential-details-open');
        assert.equal(passed.failureClass, undefined);
        assert.deepEqual(
            readFileSync(join(evidence, 'ios-run-1-iPhone-16-failure.png')),
            Buffer.from(failurePng, 'base64')
        );
        assert.throws(
            () =>
                execFileSync('bun', [script, 'summarize', results], {
                    env: {
                        ...process.env,
                        GITHUB_OUTPUT: output,
                        SMOKE_IOS_EVIDENCE_URL: evidenceUrl,
                        SMOKE_IOS_FAILURE_VIDEO_URL: videoUrl,
                        SMOKE_IOS_FAILURE_SCREENSHOT_URL: screenshotUrl,
                    },
                    encoding: 'utf8',
                }),
            error => {
                assert.equal(error.status, 1);
                assert.ok(error.stdout.includes(message));
                assert.ok(error.stdout.includes(failedTest));
                assert.match(error.stdout, /ios run 2: Video lookup was not attempted/);
                assert.match(error.stdout, /ios run 3: No video returned by Device Farm/);
                assert.match(error.stdout, /GitHub evidence.*artifacts\/2/);
                assert.ok(error.stdout.includes(`[Video](${videoUrl})`));
                assert.ok(error.stdout.includes(`[Failure screenshot](${screenshotUrl})`));
                assert.match(error.stdout, /wallet-rendered \| credential-details-open \| test/);
                assert.match(error.stdout, /Failure screenshot downloaded/);
                return true;
            }
        );
        const alerts = JSON.parse(readFileSync(output, 'utf8').trim().split('platform_alerts=')[1]);
        const alert = alerts.find(item => item.platform === 'ios');
        assert.equal(alert.device, 'iPhone 16');
        assert.equal(alert.os, '18.6.2');
        assert.match(
            alert.reason,
            /test — failed at credential-details-open — last checkpoint: wallet-rendered/
        );
        assert.ok(alert.reason.includes(`${failedTest} — ${message}`));
        assert.equal(alert.evidenceUrl, evidenceUrl);
        assert.equal(alert.videoUrl, videoUrl);
        assert.equal(alert.screenshotUrl, screenshotUrl);
        assert.equal(alert.lastCheckpoint, 'wallet-rendered');
        assert.equal(alert.sessionUrl, 'https://example.test/console');
        assert.deepEqual(alerts[0], {
            platform: 'android',
            reason: 'infra — no Device Farm result — failed checkpoint: unavailable — last checkpoint: unavailable — assertion: unavailable',
        });
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});

test('Slack reports scheduled and manual outcomes on main when delivery is configured', () => {
    const job = workflow.jobs['notify-slack'];
    assert.deepEqual(job.needs, ['android', 'ios', 'report']);
    assert.equal(
        job.if,
        "always() && !cancelled() && github.ref == 'refs/heads/main' && github.event_name != 'workflow_run' && vars.DEVICEFARM_SMOKE_SLACK_CHANNEL_ID != ''"
    );
});

const renderSlackAlert = ({ android, ios, summary, alerts }) => {
    const step = workflow.jobs['notify-slack'].steps.find(
        item => item.name === 'Post to the configured Slack channel'
    );
    const script = step.run
        .split("<<'JS'\n")[1]
        .split('\nJS')[0]
        .replace(
            "import { escapeSlackText, postReleaseAlert } from './scripts/release-alerts/slack.mjs';",
            "import { escapeSlackText } from './scripts/release-alerts/slack.mjs';\n" +
                'const postReleaseAlert = async ({ text }) => console.log(text);'
        );
    return execFileSync('node', ['--input-type=module'], {
        input: script,
        encoding: 'utf8',
        cwd: root,
        env: {
            ...process.env,
            GITHUB_SERVER_URL: 'https://github.com',
            GITHUB_REPOSITORY: 'example/repo',
            GITHUB_RUN_ID: '1',
            ANDROID: android,
            IOS: ios,
            SUMMARY: summary,
            PLATFORM_ALERTS: JSON.stringify(alerts),
        },
    });
};

test('Slack reports recovered failures as warnings instead of failed alerts', () => {
    const slack = renderSlackAlert({
        android: 'success',
        ios: 'success',
        summary: 'success',
        alerts: [
            {
                platform: 'android',
                device: 'Galaxy',
                flakyCount: 1,
                reason: 'test — first attempt failed',
            },
        ],
    });
    assert.match(slack, /Device Farm smoke\* · :warning: Flaky/);
    assert.match(slack, /Android\* · Flaky \(1 recovered\)/);
    assert.match(slack, /first attempt failed/);
    assert.doesNotMatch(slack, /:x: Failed/);
});

test('Slack links the named evidence and Device Farm run for a classified failure', () => {
    const evidenceUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/2';
    const videoUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/3';
    const screenshotUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/4';
    const sessionUrl =
        'https://us-west-2.console.aws.amazon.com/devicefarm/home?region=us-west-2#/projects/abc/runs/def/jobs/00000';
    const slack = renderSlackAlert({
        android: 'failure',
        ios: 'failure',
        summary: 'failure',
        alerts: [
            {
                platform: 'ios',
                device: 'iPhone 16',
                os: '18.6.2',
                lastCheckpoint: 'wallet-rendered',
                reason: 'test — failed at credential-details-open — last checkpoint: wallet-rendered — [secret redacted] <@U123>',
                evidenceUrl,
                evidenceLabel: 'GitHub evidence (screenshot and video)',
                videoUrl,
                screenshotUrl,
                sessionUrl,
            },
            {
                platform: 'android',
                reason: 'infra — no Device Farm result',
                evidenceUrl: 'https://example.test/screenshot.png?X-Amz-Signature=hidden',
                videoUrl: 'https://example.test/video.mp4?X-Amz-Signature=hidden',
                screenshotUrl: 'https://example.test/fake-screenshot',
                sessionUrl: 'https://example.test/fake-run',
            },
        ],
    });
    assert.equal(slack.split('\n')[0], '*Device Farm smoke* · :x: Failed');
    assert.ok(slack.includes('\n*iOS* · Failed · iPhone 16 · iOS 18.6.2'));
    assert.ok(slack.includes(`<${evidenceUrl}|GitHub evidence (screenshot and video)>`));
    assert.ok(slack.includes(`<${videoUrl}|Video>`));
    assert.ok(slack.includes(`<${screenshotUrl}|Failure screenshot>`));
    assert.ok(slack.includes(`<${sessionUrl}|Device Farm>`));
    assert.ok(slack.includes('failed at credential-details-open'));
    assert.ok(slack.includes('[secret redacted] &lt;@U123&gt;'));
    assert.equal(slack.match(/wallet-rendered/g)?.length, 1);
    assert.ok(
        slack.includes(
            '\n*Android* · Failed\n  infra — no Device Farm result · Video link unavailable · Failure screenshot link unavailable'
        )
    );
    assert.doesNotMatch(slack, /X-Amz-Signature|fake-run|fake-screenshot/);
});

test('Slack labels passing devices with their reported models, OS versions and checkpoints', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-slack-'));
    try {
        const output = join(temporary, 'github-output');
        const results = join(temporary, 'results');
        mkdirSync(results);
        const devices = [
            ['android', 'Galaxy S25+ & Lab', '15'],
            ['ios', 'iPhone 16', '18.6.2'],
        ];
        for (const [platform, device, os] of devices) {
            writeFileSync(
                join(results, `${platform}.json`),
                JSON.stringify({
                    platform,
                    device,
                    cleanup: { status: 'deleted', poolArn: 'pool' },
                    runs: [
                        {
                            platform,
                            device,
                            os,
                            run: 1,
                            status: 'passed',
                            lastCheckpoint: 'credential-details-open',
                            videoStatus: 'Video unavailable; evidence lookup had errors',
                        },
                    ],
                })
            );
        }
        execFileSync(
            'bun',
            [join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts'), 'summarize', results],
            { env: { ...process.env, GITHUB_OUTPUT: output } }
        );
        const alerts = JSON.parse(readFileSync(output, 'utf8').trim().split('platform_alerts=')[1]);
        const slack = renderSlackAlert({
            android: 'success',
            ios: 'success',
            summary: 'success',
            alerts,
        });
        assert.equal(slack.split('\n')[0], '*Device Farm smoke* · :white_check_mark: Passed');
        assert.ok(
            slack.includes(
                '\n*Android* · Passed · Galaxy S25+ &amp; Lab · Android 15 · Last checkpoint: credential-details-open'
            )
        );
        assert.ok(
            slack.includes(
                '\n*iOS* · Passed · iPhone 16 · iOS 18.6.2 · Last checkpoint: credential-details-open'
            )
        );
        assert.ok(
            slack.includes('<https://github.com/example/repo/actions/runs/1|View smoke summary>')
        );
        assert.doesNotMatch(slack, /evidence lookup had errors/);
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});

test('Slack handles an unavailable OS and a device that was not scheduled', () => {
    const slack = renderSlackAlert({
        android: 'success',
        ios: 'success',
        summary: 'success',
        alerts: [
            { platform: 'android', device: 'Galaxy S25+' },
            { platform: 'ios', scheduled: false },
        ],
    });
    assert.ok(
        slack.includes('\n*Android* · Passed · Galaxy S25+ · Last checkpoint: unavailable\n')
    );
    assert.ok(slack.includes('\n*iOS* · Skipped\n'));
    assert.doesNotMatch(slack, /undefined|null/);
});

test('AWS CLI failures retain the redacted AWS diagnostic in stderr and the result', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-aws-error-'));
    try {
        const script = join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts');
        const binary = join(temporary, 'aws');
        const appPackage = join(temporary, 'app.ipa');
        const testPackage = join(temporary, 'tests.zip');
        const result = join(temporary, 'result.json');
        const message =
            'An error occurred (AccessDeniedException) when calling the ListDevices operation: denied';
        writeFileSync(appPackage, 'mock app package');
        writeFileSync(testPackage, 'mock test package');
        writeFileSync(
            binary,
            `#!/bin/sh\nprintf '%s\\n' '${'irrelevant CLI warning '.repeat(16)}' '${message} token=secret-value' >&2\nexit 1\n`,
            { mode: 0o700 }
        );
        assert.throws(
            () =>
                execFileSync('bun', [script, 'run'], {
                    env: {
                        ...process.env,
                        PATH: [temporary, process.env.PATH].join(delimiter),
                        SMOKE_PLATFORM: 'ios',
                        SMOKE_RUNS: '1',
                        SMOKE_APP: appPackage,
                        SMOKE_TEST_PACKAGE: testPackage,
                        SMOKE_OUT: result,
                    },
                    encoding: 'utf8',
                    stdio: 'pipe',
                }),
            error => {
                assert.equal(error.status, 1);
                assert.equal(error.stderr.trim(), `${message} [secret redacted]`);
                assert.doesNotMatch(error.stdout, /secret-value|Command failed/);
                return true;
            }
        );
        assert.equal(
            JSON.parse(readFileSync(result, 'utf8')).runs[0].detail,
            `${message} [secret redacted]`
        );
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});

test('ScheduleRun classifies only single-attempt, explicit modeled CLI rejections as definite', () => {
    const temporary = mkdtempSync(join(tmpdir(), 'devicefarm-schedule-cli-'));
    try {
        const script = join(root, 'apps/learn-card-app/scripts/devicefarm-smoke.ts');
        const appPackage = join(temporary, 'app.ipa');
        const testPackage = join(temporary, 'tests.zip');
        const result = join(temporary, 'result.json');
        const calls = join(temporary, 'calls');
        writeFileSync(appPackage, 'app');
        writeFileSync(testPackage, 'tests');
        writeFileSync(join(temporary, 'curl'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
        writeFileSync(
            join(temporary, 'aws'),
            `#!/bin/sh
printf '%s:%s\\n' "$2" "$AWS_MAX_ATTEMPTS" >> "$CALLS_FILE"
case "$2" in
  list-devices) printf '%s\\n' '{"devices":[{"arn":"arn:aws:devicefarm:us-west-2::device:iphone-16","name":"iPhone 16","platform":"IOS","os":"18","formFactor":"PHONE","fleetType":"PUBLIC"}]}' ;;
  create-upload) printf '%s\\n' '{"upload":{"arn":"upload","url":"https://upload"}}' ;;
  get-upload) printf '%s\\n' '{"upload":{"status":"SUCCEEDED"}}' ;;
  create-device-pool) printf '%s\\n' '{"devicePool":{"arn":"pool"}}' ;;
  schedule-run) if [ "$CLI_MODE" = missing ]; then printf '%s\\n' '{}'; exit 0; fi; printf '%s\\n' "$CLI_MESSAGE" >&2; exit "$CLI_EXIT" ;;
  delete-device-pool) printf '%s\\n' '{}' ;;
  get-device-pool) printf '%s\\n' 'An error occurred (NotFoundException) when calling the GetDevicePool operation: absent' >&2; exit 254 ;;
  *) exit 2 ;;
esac
`,
            { mode: 0o700 }
        );
        for (const [message, exit, mode, expected] of [
            [
                'An error occurred (ArgumentException) when calling the ScheduleRun operation: invalid',
                '254',
                '',
                'deleted',
            ],
            [
                'An error occurred (LimitExceededException) when calling the ScheduleRun operation: limit',
                '254',
                '',
                'deleted',
            ],
            [
                'An error occurred (ArgumentException) when calling the ScheduleRun operation: invalid',
                '1',
                '',
                'failed',
            ],
            [
                'An error occurred (ArgumentException) when calling the Other operation: invalid',
                '254',
                '',
                'failed',
            ],
            [
                'An error occurred (InternalServiceException) when calling the ScheduleRun operation: failed',
                '254',
                '',
                'failed',
            ],
            [
                'An error occurred (ArgumentException) when calling the ScheduleRun operation',
                '254',
                '',
                'failed',
            ],
            ['', '0', 'missing', 'failed'],
        ]) {
            writeFileSync(calls, '');
            try {
                execFileSync('bun', [script, 'run'], {
                    encoding: 'utf8',
                    stdio: 'pipe',
                    env: {
                        ...process.env,
                        PATH: [temporary, process.env.PATH].join(delimiter),
                        AWS_MAX_ATTEMPTS: '7',
                        CALLS_FILE: calls,
                        CLI_MESSAGE: message,
                        CLI_EXIT: exit,
                        CLI_MODE: mode,
                        SMOKE_PLATFORM: 'ios',
                        SMOKE_RUNS: '1',
                        SMOKE_APP: appPackage,
                        SMOKE_TEST_PACKAGE: testPackage,
                        SMOKE_OUT: result,
                    },
                });
                assert.fail('the smoke must fail when ScheduleRun does not return a run');
            } catch (error) {
                assert.equal(error.status, 1);
            }
            assert.equal(
                JSON.parse(readFileSync(result, 'utf8')).cleanup.status,
                expected,
                message
            );
            const invocations = readFileSync(calls, 'utf8').trim().split('\n');
            assert.ok(invocations.includes('schedule-run:1'));
            assert.ok(invocations.includes('list-devices:7'));
        }
    } finally {
        rmSync(temporary, { recursive: true, force: true });
    }
});
