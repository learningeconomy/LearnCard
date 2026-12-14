import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
    collectSmokeLogDiagnostics,
    renderSmokeSummary,
    safeSmokeTestName,
    safeSmokeText,
    smokePlatformAlerts,
    smokeReportFailed,
    type SmokeDeviceRun,
    type SmokeLogDiagnostics,
    type SmokeResultFile,
} from './smokeResult';
import { patchSmokeCapacitorConfig } from './patchSmokeNativeConfig';

describe('renderSmokeSummary', () => {
    const passed: SmokeDeviceRun = {
        platform: 'android',
        device: 'Samsung Galaxy S25-15.0',
        run: 1,
        status: 'passed',
        durationSeconds: 40,
        buildId: 'build-1',
        sessionId: 'session-ok',
        sessionUrl: 'https://example.test/device-farm/job/session-ok',
        detail: null,
    };

    it('links each device session and fails the report when iOS is missing', () => {
        const summary = renderSmokeSummary([
            { platform: 'android', device: passed.device, runs: [passed] },
        ]);

        expect(summary).toContain('## Native smoke — AWS Device Farm');
        expect(summary).toContain('| Last checkpoint | Failed checkpoint | Failure class |');
        expect(summary).toContain('https://example.test/device-farm/job/session-ok');
        const withVideo = renderSmokeSummary(
            [
                {
                    platform: 'android',
                    device: passed.device,
                    runs: [{ ...passed, videoUrl: 'https://example.test/pass.mp4' }],
                },
            ],
            [],
            { android: 'https://github.com/example/repo/actions/runs/1/artifacts/2' }
        );
        expect(withVideo).toContain(
            '[GitHub evidence](https://github.com/example/repo/actions/runs/1/artifacts/2)'
        );
        expect(withVideo).not.toContain('https://example.test/pass.mp4');
        expect(summary).toContain('android: 1/1 passed.');
        const hostile = renderSmokeSummary([
            {
                platform: 'android',
                device: 'Galaxy|S25\\15',
                runs: [{ ...passed, device: 'Galaxy|S25\\15' }],
            },
        ]);
        expect(hostile).toContain('Galaxy\\|S25\\\\15');
        expect(summary).toContain('ios: no result.');
        expect(
            smokeReportFailed([{ platform: 'android', device: passed.device, runs: [passed] }])
        ).toBe(true);
    });

    it('links direct media for the first failure without attaching it to other runs', () => {
        const videoUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/2';
        const screenshotUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/3';
        const bundleUrl = 'https://github.com/example/repo/actions/runs/1/artifacts/4';
        const failure: SmokeDeviceRun = {
            ...passed,
            status: 'failed',
            lastCheckpoint: 'wallet-rendered',
            failedCheckpoint: 'credential-details-open',
            failureClass: 'test',
            assertion: 'Expected Capstone Project',
            videoStatus: 'Device Farm video downloaded',
            screenshotStatus: 'Failure screenshot downloaded',
        };
        const files: SmokeResultFile[] = [
            {
                platform: 'android',
                device: passed.device,
                runs: [failure, { ...failure, device: 'Galaxy second framework' }],
            },
        ];
        const evidenceUrls = { android: bundleUrl };
        const alerts = smokePlatformAlerts(files, [], evidenceUrls, {
            android: { videoUrl, screenshotUrl },
        });
        const summary = renderSmokeSummary(files, [], evidenceUrls, alerts);

        expect(alerts[0]).toMatchObject({
            lastCheckpoint: 'wallet-rendered',
            videoUrl,
            screenshotUrl,
        });
        expect(alerts[0]?.reason).toBe(
            'test — failed at credential-details-open — last checkpoint: wallet-rendered — Expected Capstone Project'
        );
        expect(summary).toContain(`[GitHub evidence (screenshot and video)](${bundleUrl})`);
        expect(summary).toContain('[run](https://example.test/device-farm/job/session-ok)');
        expect(summary).toContain(
            `### First failure evidence\n\n- android (${passed.device}) · [Video](${videoUrl}) · [Failure screenshot](${screenshotUrl})`
        );
        expect(summary.split(videoUrl)).toHaveLength(2);
        expect(summary.split(screenshotUrl)).toHaveLength(2);
    });

    it('keeps passing checkpoints and explains missing failure logs without exposing presigned media', () => {
        const signedUrl = 'https://example.test/recording.mp4?X-Amz-Signature=hidden';
        const files: SmokeResultFile[] = [
            {
                platform: 'android',
                device: passed.device,
                runs: [{ ...passed, lastCheckpoint: 'credential-details-open' }],
                cleanup: { status: 'deleted', poolArn: 'android-pool' },
            },
            {
                platform: 'ios',
                device: 'iPhone 16',
                runs: [
                    {
                        ...passed,
                        platform: 'ios',
                        device: 'iPhone 16',
                        status: 'error',
                        detail: `Host unavailable at ${signedUrl}`,
                        videoUrl: signedUrl,
                        evidenceWarnings: [
                            'Device Farm job artifact screenshot lookup failed',
                            'Device Farm suite lookup failed (AccessDeniedException)',
                        ],
                    },
                ],
            },
        ];
        const alerts = smokePlatformAlerts(files, [], {}, { ios: { videoUrl: signedUrl } });
        const summary = renderSmokeSummary(files, [], {}, alerts);

        expect(alerts[0]?.lastCheckpoint).toBe('credential-details-open');
        expect(alerts[1]?.reason).toBe(
            'infra — failed checkpoint: unavailable — last checkpoint: unavailable — assertion: unavailable — Device Farm detail: Host unavailable at [url redacted] — Device Farm suite lookup failed (AccessDeniedException)'
        );
        expect(alerts[1]?.videoUrl).toBeUndefined();
        expect(summary).toContain('assertion: unavailable — Device Farm detail: Host unavailable');
        expect(summary).toContain(
            '- ios (iPhone 16) · Video unavailable · Failure screenshot unavailable'
        );
        expect(summary).not.toContain(signedUrl);
    });

    it('provides a concise, redacted sign-in error while retaining full details in the summary', () => {
        const detail =
            "androidx.test.espresso.PerformException: Error performing 'type text(demo@example.test)' on view '(large WebView matcher)'";
        const files: SmokeResultFile[] = [
            {
                platform: 'android',
                device: passed.device,
                runs: [
                    {
                        ...passed,
                        status: 'failed',
                        failureClass: 'test',
                        failedCheckpoint: 'demo-sign-in',
                        lastCheckpoint: 'web-bundle-loaded',
                        screenshotCapture: 'suppressed_auth',
                        detail,
                    },
                ],
                cleanup: { status: 'deleted', poolArn: 'pool' },
            },
        ];
        const [alert] = smokePlatformAlerts(
            files,
            [],
            {},
            {
                android: {
                    screenshotUrl: 'https://github.com/example/repo/actions/runs/1/artifacts/4',
                },
            }
        );
        expect(alert).toMatchObject({
            failureClass: 'test',
            failedCheckpoint: 'demo-sign-in',
            lastCheckpoint: 'web-bundle-loaded',
            screenshotCapture: 'suppressed_auth',
            errorSummary: 'Text entry failed during sign-in (Espresso).',
        });
        expect(renderSmokeSummary(files, [])).toContain('PerformException');
        expect(JSON.stringify(alert)).not.toContain('demo@example.test');
        expect(alert?.screenshotUrl).toBeUndefined();
    });

    it('reports a cleanup failure separately from the last reached checkpoint', () => {
        const alerts = smokePlatformAlerts(
            [
                {
                    platform: 'android',
                    device: passed.device,
                    runs: [{ ...passed, lastCheckpoint: 'credential-details-open' }],
                    cleanup: {
                        status: 'failed',
                        poolArn: 'android-pool',
                        detail: 'DeleteDevicePool denied. Contact admin@example.test',
                    },
                },
            ],
            [],
            {}
        );

        expect(alerts[0]?.reason).toBe(
            'infra — device pool cleanup unconfirmed — failed checkpoint: unavailable — last checkpoint: credential-details-open — assertion: unavailable — DeleteDevicePool denied. Contact [email redacted]'
        );
    });
});

describe('native smoke log markers', () => {
    it('accepts only known screenshot capture markers', () => {
        for (const status of ['suppressed_auth', 'saved', 'capture_failed'] as const) {
            const diagnostics: SmokeLogDiagnostics = { assertions: new Set() };
            collectSmokeLogDiagnostics(`LC_SMOKE_SCREENSHOT ${status}`, diagnostics);
            expect(diagnostics.screenshotCapture).toBe(status);
        }
        const diagnostics: SmokeLogDiagnostics = { assertions: new Set() };
        collectSmokeLogDiagnostics('LC_SMOKE_SCREENSHOT saved-but-forged', diagnostics);
        expect(diagnostics.screenshotCapture).toBeUndefined();
    });
    it('accepts explicit classification and checkpoint values and ignores unknown markers', () => {
        const diagnostics: SmokeLogDiagnostics = { assertions: new Set() };
        collectSmokeLogDiagnostics(
            [
                'INSTRUMENTATION_STATUS: stream=LC_SMOKE_CHECKPOINT web-bundle-loaded',
                'LC_SMOKE_CHECKPOINT forged-checkpoint',
                'LC_SMOKE_FAILURE demo-sign-in backend/staging',
                'LC_SMOKE_FAILURE credential-details-open forged-class',
            ].join('\n'),
            diagnostics
        );

        expect(diagnostics).toEqual({
            assertions: new Set(),
            lastCheckpoint: 'web-bundle-loaded',
            failedCheckpoint: 'demo-sign-in',
            failureClass: 'backend/staging',
        });
    });
});

describe('structured test names', () => {
    const method = 'testDemoEmailSignInOpensCredentialDetails';

    it('keeps the XCTest method and omits its qualifier', () => {
        expect(safeSmokeTestName(method)).toBe(method);
        expect(safeSmokeTestName(`SmokeSignInWalletUITests/${method}`)).toBe(method);
        expect(safeSmokeTestName(`AKIAABCDEFGHIJKLMNOP/${method}`)).toBe(method);
    });

    it('continues to redact unstructured names and free-form diagnostics', () => {
        expect(safeSmokeTestName(`https://example.test/${method}?token=secret`)).toBe(
            '[url redacted]'
        );
        expect(safeSmokeTestName(`${method} token=secret-value`)).toBe(
            '[value redacted] [secret redacted]'
        );
        expect(safeSmokeText(`Assertion failed for ${method}`)).toBe(
            'Assertion failed for [value redacted]'
        );
    });
});

describe('patchSmokeCapacitorConfig', () => {
    const raw = {
        appId: 'com.learncard.app',
        plugins: {
            CapacitorUpdater: { autoUpdate: true, defaultChannel: '1.0.13' },
        },
    };

    it('turns off Capgo and enables Android WebView debugging without dropping the channel', () => {
        const android = patchSmokeCapacitorConfig(raw, 'android');
        const updater = (
            android.plugins as { CapacitorUpdater: { autoUpdate: boolean; defaultChannel: string } }
        ).CapacitorUpdater;

        expect(updater.autoUpdate).toBe(false);
        expect(updater.defaultChannel).toBe('1.0.13');
        expect(android.android).toEqual({ webContentsDebuggingEnabled: true });
        expect(
            (raw.plugins as { CapacitorUpdater: { autoUpdate: boolean } }).CapacitorUpdater
                .autoUpdate
        ).toBe(true);
    });

    it('does not add the Android debugging flag to the iOS config', () => {
        const ios = patchSmokeCapacitorConfig(raw, 'ios');
        expect(ios.android).toBeUndefined();
    });

    it('refuses to ship a smoke build whose Capgo plugin block is missing', () => {
        expect(() => patchSmokeCapacitorConfig({ appId: 'com.learncard.app' }, 'ios')).toThrow(
            /CapacitorUpdater is missing/
        );
    });
});

describe('smoke flow', () => {
    const flow = readFileSync(
        resolve(dirname(fileURLToPath(import.meta.url)), '../../maestro/smoke-signin-wallet.yaml'),
        'utf8'
    );

    it('launches fresh, signs in with the demo account, and waits for a credential card', () => {
        expect(flow).toContain('appId: com.learncard.app');
        expect(flow).toContain('androidWebViewHierarchy: devtools');
        expect(flow).toContain('clearState: true');
        expect(flow).toContain('id: login-email');
        expect(flow).toContain('demo@learningeconomy.io');
        expect(flow).toContain('id: login-email-submit');
        expect(flow).toContain('id: wallet-heading');
        expect(flow).toContain("id: 'credential-card-.*'");
        expect(flow).toContain('Sign in with Email');
        expect(flow).toContain('Passport');
        expect(flow).toContain('Credential card');
    });
});
