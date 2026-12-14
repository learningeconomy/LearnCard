import { stripVTControlCharacters } from 'node:util';

export type SmokePlatform = 'android' | 'ios';

export type SmokeRunStatus = 'passed' | 'failed' | 'error' | 'timed_out';

const CHECKPOINTS = [
    'app-launched',
    'web-bundle-loaded',
    'native-bridge-ready',
    'demo-sign-in',
    'wallet-rendered',
    'credential-details-open',
] as const;
const FAILURE_CLASSES = ['app', 'test', 'backend/staging', 'infra'] as const;
type SmokeCheckpoint = (typeof CHECKPOINTS)[number];
type SmokeFailureClass = (typeof FAILURE_CLASSES)[number];
type SmokeScreenshotCapture = 'suppressed_auth' | 'saved' | 'capture_failed';

export type SmokeFailureMedia = Partial<
    Record<SmokePlatform, { videoUrl?: string; screenshotUrl?: string }>
>;

export type SmokePlatformAlert = {
    platform: SmokePlatform;
    device?: string;
    os?: string;
    scheduled?: false;
    reason?: string;
    failureClass?: SmokeFailureClass;
    failedCheckpoint?: SmokeCheckpoint;
    errorSummary?: string;
    cleanupIssue?: string;
    screenshotCapture?: SmokeScreenshotCapture;
    evidenceWarning?: string;
    lastCheckpoint?: SmokeCheckpoint;
    sessionUrl?: string | null;
    evidenceUrl?: string;
    evidenceLabel?: string;
    videoUrl?: string;
    screenshotUrl?: string;
};

/** One native smoke execution on one device. */
export type SmokeDeviceRun = {
    platform: SmokePlatform;
    device: string;
    run: number;
    status: SmokeRunStatus;
    durationSeconds: number | null;
    buildId: string | null;
    sessionId: string | null;
    sessionUrl: string | null;
    videoUrl?: string | null;
    automationLogUrl?: string | null;
    screenshotUrl?: string | null;
    artifactLookupAttempted?: boolean;
    os?: string;
    failedTest?: string;
    assertion?: string;
    lastCheckpoint?: SmokeCheckpoint;
    failedCheckpoint?: SmokeCheckpoint;
    failureClass?: SmokeFailureClass;
    videoStatus?: string;
    screenshotStatus?: string;
    screenshotCapture?: SmokeScreenshotCapture;
    evidenceWarnings?: string[];
    detail: string | null;
};

export type SmokeResultFile = {
    platform: SmokePlatform;
    device: string;
    runs: SmokeDeviceRun[];
    cleanup?: DevicePoolCleanup;
};

export type DevicePoolCleanup =
    { status: 'deleted'; poolArn: string } | { status: 'failed'; poolArn: string; detail: string };

const EXPECTED_PLATFORMS: SmokePlatform[] = ['android', 'ios'];

const isPlatform = (value: unknown): value is SmokePlatform =>
    value === 'android' || value === 'ios';

export const readSmokeResultFiles = (files: unknown[]): SmokeResultFile[] =>
    files.flatMap(file => {
        if (!file || typeof file !== 'object') return [];
        const record = file as Partial<SmokeResultFile>;
        if (!isPlatform(record.platform) || typeof record.device !== 'string') return [];
        if (!Array.isArray(record.runs)) return [];
        const { cleanup } = record;
        const validCleanup =
            typeof cleanup?.poolArn === 'string' &&
            cleanup.poolArn.length > 0 &&
            (cleanup.status === 'deleted' ||
                (cleanup.status === 'failed' && typeof cleanup.detail === 'string'));
        return [
            {
                platform: record.platform,
                device: record.device,
                runs: record.runs,
                cleanup: validCleanup ? cleanup : undefined,
            },
        ];
    });

export const safeSmokeText = (value: string): string =>
    stripVTControlCharacters(value)
        .replace(/https?:\/\/[^\s<>]+/gi, '[url redacted]')
        .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '[email redacted]')
        .replace(
            /\b(?:bearer\s+|(?:password|token|secret|api[_ -]?key)\s*[:=]\s*)[^\s,;]+/gi,
            '[secret redacted]'
        )
        .replace(/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b|\b[\w./+=-]{40,}\b/g, '[value redacted]')
        .replace(/\p{Cc}+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 320);

// Device Farm can report a bare XCTest method or a suite-qualified identifier.
export const safeSmokeTestName = (value: string): string => {
    const method =
        value.length <= 160
            ? /^(?:[A-Za-z_]\w*[./])*(test(?:[A-Z][a-z0-9]+)+(?:\(\))?)$/.exec(value)?.[1]
            : undefined;
    return method ?? safeSmokeText(value);
};

export type SmokeLogDiagnostics = {
    assertions: Set<string>;
    lastCheckpoint?: SmokeCheckpoint;
    failedCheckpoint?: SmokeCheckpoint;
    failureClass?: SmokeFailureClass;
    screenshotCapture?: SmokeScreenshotCapture;
};

export const collectSmokeLogDiagnostics = (log: string, diagnostics: SmokeLogDiagnostics): void => {
    for (const line of log.split(/\r?\n/)) {
        const screenshot =
            /\bLC_SMOKE_SCREENSHOT (suppressed_auth|saved|capture_failed)(?=$|[\s'"])/.exec(
                line
            )?.[1];
        if (
            screenshot === 'suppressed_auth' ||
            screenshot === 'saved' ||
            screenshot === 'capture_failed'
        ) {
            diagnostics.screenshotCapture = screenshot;
        }
        const reached = /\bLC_SMOKE_CHECKPOINT ([\w-]+)(?=$|[\s'"])/.exec(line)?.[1];
        const checkpoint = CHECKPOINTS.find(value => value === reached);
        if (
            checkpoint &&
            (!diagnostics.lastCheckpoint ||
                CHECKPOINTS.indexOf(checkpoint) > CHECKPOINTS.indexOf(diagnostics.lastCheckpoint))
        ) {
            diagnostics.lastCheckpoint = checkpoint;
        }
        const failure = /\bLC_SMOKE_FAILURE ([\w-]+) ([\w/]+)(?=$|[\s'"])/.exec(line);
        if (failure) {
            const failedCheckpoint = CHECKPOINTS.find(value => value === failure[1]);
            const failureClass = FAILURE_CLASSES.find(value => value === failure[2]);
            if (failedCheckpoint && failureClass) {
                diagnostics.failedCheckpoint = failedCheckpoint;
                diagnostics.failureClass = failureClass;
            }
        }
        if (diagnostics.assertions.size >= 5) continue;
        const match = line.match(
            /\b(XCT(?:Assert\w* failed|Fail(?: failed)?)\b.*|(?:Assertion(?:Failed)?Error|IllegalStateException|NoMatchingViewException):\s*.+)/
        );
        if (match) diagnostics.assertions.add(safeSmokeText(match[1]!));
    }
};

const failureClassFor = (run: SmokeDeviceRun): SmokeFailureClass =>
    run.failureClass ?? (run.status === 'failed' ? 'test' : 'infra');

const failureDetail = (run: SmokeDeviceRun): string => {
    const assertion = run.assertion ? safeSmokeText(run.assertion) : '';
    if (assertion) return assertion;
    const providerDetail = run.detail ? safeSmokeText(run.detail) : '';
    return providerDetail
        ? `assertion: unavailable — Device Farm detail: ${providerDetail}`
        : 'assertion: unavailable';
};

// Keep the full sanitized provider detail in the GitHub summary. Slack gets a
// shorter diagnostic, and only describes a text-entry failure when the provider
// actually reported that specific Espresso error.
const slackErrorSummary = (run: SmokeDeviceRun): string => {
    const detail = run.assertion || run.detail || '';
    if (
        run.failedCheckpoint === 'demo-sign-in' &&
        /\bPerformException: Error performing ['"]type text/i.test(detail)
    ) {
        return 'Text entry failed during sign-in (Espresso).';
    }
    const safe = safeSmokeText(detail);
    return safe.length > 180 ? `${safe.slice(0, 177)}...` : safe;
};

const githubArtifactUrl = (url?: string): string | undefined =>
    url && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+\/artifacts\/\d+$/.test(url)
        ? url
        : undefined;

const evidenceLabel = (run: SmokeDeviceRun): string => {
    const media = [
        run.screenshotStatus === 'Failure screenshot downloaded' ? 'screenshot' : '',
        run.videoStatus === 'Device Farm video downloaded' ? 'video' : '',
    ].filter(Boolean);
    return media.length ? `GitHub evidence (${media.join(' and ')})` : 'GitHub evidence';
};

export const smokePlatformAlerts = (
    files: SmokeResultFile[],
    missingPlatforms: SmokePlatform[],
    evidenceUrls: Partial<Record<SmokePlatform, string>>,
    failureMedia: SmokeFailureMedia = {}
): SmokePlatformAlert[] =>
    EXPECTED_PLATFORMS.map(platform => {
        const file = files.find(candidate => candidate.platform === platform);
        const failure = file?.runs.find(sample => sample.status !== 'passed');
        const run = failure ?? file?.runs[0];
        if (!run) {
            return file || missingPlatforms.includes(platform)
                ? {
                      platform,
                      failureClass: 'infra',
                      errorSummary: 'No Device Farm result was produced.',
                      reason: 'infra — no Device Farm result — failed checkpoint: unavailable — last checkpoint: unavailable — assertion: unavailable',
                  }
                : { platform, scheduled: false };
        }

        const alert: SmokePlatformAlert = {
            platform,
            device: safeSmokeText(
                typeof run.device === 'string' ? run.device : (file?.device ?? '')
            ),
            os: typeof run.os === 'string' ? safeSmokeText(run.os) : undefined,
            lastCheckpoint: run.lastCheckpoint,
            sessionUrl: run.sessionUrl,
            evidenceUrl: evidenceUrls[platform],
            evidenceLabel: evidenceLabel(run),
        };
        if (file?.cleanup?.status !== 'deleted') {
            alert.cleanupIssue = 'Device pool cleanup unconfirmed.';
        }
        if (failure) {
            const media = failureMedia[platform];
            const logWarning = failure.assertion
                ? undefined
                : failure.evidenceWarnings?.find(warning =>
                      /^(?:Device Farm (?:job|suite|test) lookup|Device Farm (?:job|test) artifact (?:file|log) lookup|Automation log download) failed\b/.test(
                          warning
                      )
                  );
            alert.videoUrl = githubArtifactUrl(media?.videoUrl);
            alert.screenshotUrl =
                failure.screenshotCapture === 'suppressed_auth'
                    ? undefined
                    : githubArtifactUrl(media?.screenshotUrl);
            alert.failureClass = failureClassFor(failure);
            alert.failedCheckpoint = failure.failedCheckpoint;
            alert.errorSummary = slackErrorSummary(failure);
            alert.screenshotCapture = failure.screenshotCapture;
            const evidenceWarning = failure.evidenceWarnings?.find(warning =>
                /lookup failed|download failed/i.test(warning)
            );
            if (evidenceWarning) alert.evidenceWarning = safeSmokeText(evidenceWarning);
            alert.reason = [
                failureClassFor(failure),
                failure.failedCheckpoint
                    ? `failed at ${failure.failedCheckpoint}`
                    : 'failed checkpoint: unavailable',
                `last checkpoint: ${failure.lastCheckpoint ?? 'unavailable'}`,
                failure.failedTest ? safeSmokeTestName(failure.failedTest) : '',
                failureDetail(failure),
                logWarning ? safeSmokeText(logWarning) : '',
            ]
                .filter(Boolean)
                .join(' — ');
        } else if (file?.cleanup?.status !== 'deleted') {
            const detail = file?.cleanup?.detail ? safeSmokeText(file.cleanup.detail) : '';
            alert.reason = [
                'infra',
                'device pool cleanup unconfirmed',
                'failed checkpoint: unavailable',
                `last checkpoint: ${run.lastCheckpoint ?? 'unavailable'}`,
                'assertion: unavailable',
                detail,
            ]
                .filter(Boolean)
                .join(' — ');
            alert.failureClass = 'infra';
        }
        return alert;
    });

const escapeMarkdown = (value: string): string =>
    value.replace(/[\\|`*_[\]<>@]/g, character => `\\${character}`);

const escapeCell = (value: string): string => escapeMarkdown(safeSmokeText(value));

export const renderSmokeSummary = (
    files: SmokeResultFile[],
    missingPlatforms: SmokePlatform[] = EXPECTED_PLATFORMS.filter(
        platform => !files.some(file => file.platform === platform)
    ),
    evidenceUrls: Partial<Record<SmokePlatform, string>> = {},
    platformAlerts: SmokePlatformAlert[] = smokePlatformAlerts(
        files,
        missingPlatforms,
        evidenceUrls
    )
): string => {
    const runs = files.flatMap(file => file.runs);
    const lines = [
        '## Native smoke — AWS Device Farm',
        '',
        '| Platform | Device | Run | Result | Last checkpoint | Failed checkpoint | Failure class | Duration | Device Farm |',
        '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ];

    const sorted = [...runs].sort((left, right) => {
        if (left.platform !== right.platform) return left.platform.localeCompare(right.platform);
        return left.run - right.run;
    });

    if (sorted.length === 0) {
        lines.push('| — | — | — | — | — | — | — | — | — |');
    }

    for (const run of sorted) {
        const duration = run.durationSeconds === null ? 'n/a' : `${run.durationSeconds}s`;
        const evidence = evidenceUrls[run.platform];
        const link =
            [
                run.sessionUrl ? `[run](${run.sessionUrl})` : '',
                evidence ? `[${evidenceLabel(run)}](${evidence})` : '',
            ]
                .filter(Boolean)
                .join(' · ') || 'n/a';
        const failed = run.status !== 'passed';
        const result = failed ? `${run.status} (${failureDetail(run)})` : run.status;
        const device = run.os ? `${run.device}, OS ${run.os}` : run.device;
        const failureClass = failed ? failureClassFor(run) : '—';
        const failedCheckpoint = failed ? (run.failedCheckpoint ?? 'unavailable') : '—';
        lines.push(
            `| ${escapeCell(run.platform)} | ${escapeCell(device)} | ${run.run} | ${escapeCell(result)} | ${run.lastCheckpoint ?? 'unavailable'} | ${failedCheckpoint} | ${failureClass} | ${duration} | ${link} |`
        );
    }

    for (const run of sorted) {
        const captureNote = run.screenshotCapture
            ? {
                  suppressed_auth: 'Screenshot suppressed during sign-in',
                  saved: 'Screenshot saved on device',
                  capture_failed: 'Screenshot capture failed',
              }[run.screenshotCapture]
            : undefined;
        const notes = [
            run.videoStatus,
            captureNote,
            run.screenshotStatus,
            ...(run.evidenceWarnings ?? []),
        ].flatMap(note => (note ? [escapeCell(note)] : []));
        if (run.failedTest) notes.unshift(escapeMarkdown(safeSmokeTestName(run.failedTest)));
        if (notes.length) lines.push('', `- ${run.platform} run ${run.run}: ${notes.join(' · ')}`);
    }

    const failureAlerts = platformAlerts.filter(alert => alert.reason);
    if (failureAlerts.length) lines.push('', '### First failure evidence', '');
    for (const alert of failureAlerts) {
        const device = alert.device ? ` (${escapeCell(alert.device)})` : '';
        const videoUrl = githubArtifactUrl(alert.videoUrl);
        const screenshotUrl = githubArtifactUrl(alert.screenshotUrl);
        const video = videoUrl ? `[Video](${videoUrl})` : 'Video unavailable';
        const screenshot = screenshotUrl
            ? `[Failure screenshot](${screenshotUrl})`
            : 'Failure screenshot unavailable';
        lines.push(`- ${alert.platform}${device} · ${video} · ${screenshot}`);
    }

    lines.push('');
    const platformsToReport = EXPECTED_PLATFORMS.filter(
        platform =>
            files.some(file => file.platform === platform) || missingPlatforms.includes(platform)
    );
    for (const platform of platformsToReport) {
        const platformRuns = runs.filter(run => run.platform === platform);
        if (platformRuns.length === 0) {
            lines.push(
                `${platform}: no result. Infrastructure stopped the job before Device Farm reported a result. Last checkpoint: unavailable. Failed checkpoint: unavailable. Assertion: unavailable.`
            );
            continue;
        }
        const passed = platformRuns.filter(run => run.status === 'passed').length;
        lines.push(`${platform}: ${passed}/${platformRuns.length} passed.`);
    }

    lines.push('', '### Temporary device-pool cleanup', '');
    for (const platform of platformsToReport) {
        const cleanup = files.find(file => file.platform === platform)?.cleanup;
        if (cleanup?.status === 'deleted') {
            lines.push(`- ${platform}: deletion confirmed for \`${cleanup.poolArn}\`.`);
        } else if (cleanup?.status === 'failed') {
            lines.push(
                `- ${platform}: deletion unconfirmed for \`${cleanup.poolArn}\` (infra). ${escapeCell(cleanup.detail)}`
            );
        } else {
            lines.push(`- ${platform}: no cleanup evidence.`);
        }
    }

    if (missingPlatforms.length > 0) {
        lines.push('');
        lines.push(`Missing platform results: ${missingPlatforms.join(', ')}.`);
    }

    return lines.join('\n');
};

export const smokeReportFailed = (
    files: SmokeResultFile[],
    missingPlatforms: SmokePlatform[] = EXPECTED_PLATFORMS.filter(
        platform => !files.some(file => file.platform === platform)
    )
): boolean =>
    missingPlatforms.length > 0 ||
    files.some(
        file =>
            file.cleanup?.status !== 'deleted' ||
            file.runs.length === 0 ||
            file.runs.some(run => run.status !== 'passed')
    );
