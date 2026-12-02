import { stripVTControlCharacters } from 'node:util';

export type SmokePlatform = 'android' | 'ios';

export type SmokeRunStatus = 'passed' | 'failed' | 'error' | 'timed_out';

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
    artifactLookupAttempted?: boolean;
    os?: string;
    failedTest?: string;
    assertion?: string;
    videoStatus?: string;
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

export const automationFailureLines = (log: string): string[] => {
    const failures = new Set<string>();
    for (const line of log.split(/\r?\n/)) {
        const match = line.match(
            /\b(XCTAssert\w* failed\b.*|(?:Assertion(?:Failed)?Error|IllegalStateException|NoMatchingViewException):\s*.+)/
        );
        if (match) failures.add(safeSmokeText(match[1]!));
        if (failures.size === 5) break;
    }
    return [...failures];
};

export const smokeFailureReason = (files: SmokeResultFile[]): string => {
    const run = files.flatMap(file => file.runs).find(sample => sample.status !== 'passed');
    if (run) {
        return [
            safeSmokeText(run.platform),
            run.failedTest ? safeSmokeTestName(run.failedTest) : '',
            safeSmokeText(run.assertion || run.detail || run.status),
        ]
            .filter(Boolean)
            .join(' — ')
            .slice(0, 320);
    }
    const cleanup = files.find(file => file.cleanup?.status === 'failed');
    return cleanup ? `${cleanup.platform} — device pool cleanup unconfirmed` : '';
};

const escapeMarkdown = (value: string): string =>
    value.replace(/[\\|`*_[\]<>@]/g, character => `\\${character}`);

const escapeCell = (value: string): string => escapeMarkdown(safeSmokeText(value));

export const renderSmokeSummary = (
    files: SmokeResultFile[],
    missingPlatforms: SmokePlatform[] = EXPECTED_PLATFORMS.filter(
        platform => !files.some(file => file.platform === platform)
    ),
    evidenceUrls: Partial<Record<SmokePlatform, string>> = {}
): string => {
    const runs = files.flatMap(file => file.runs);
    const lines = [
        '## Native smoke — AWS Device Farm',
        '',
        '| Platform | Device | Run | Result | Duration | Device Farm |',
        '| --- | --- | --- | --- | --- | --- |',
    ];

    const sorted = [...runs].sort((left, right) => {
        if (left.platform !== right.platform) return left.platform.localeCompare(right.platform);
        return left.run - right.run;
    });

    if (sorted.length === 0) {
        lines.push('| — | — | — | — | — | — |');
    }

    for (const run of sorted) {
        const duration = run.durationSeconds === null ? 'n/a' : `${run.durationSeconds}s`;
        const evidence = evidenceUrls[run.platform];
        const link =
            [
                run.sessionUrl ? `[run](${run.sessionUrl})` : '',
                evidence ? `[GitHub evidence](${evidence})` : '',
            ]
                .filter(Boolean)
                .join(' · ') || 'n/a';
        const detail = run.assertion || run.detail;
        const result = detail && run.status !== 'passed' ? `${run.status} (${detail})` : run.status;
        const device = run.os ? `${run.device}, OS ${run.os}` : run.device;
        lines.push(
            `| ${escapeCell(run.platform)} | ${escapeCell(device)} | ${run.run} | ${escapeCell(result)} | ${duration} | ${link} |`
        );
    }

    for (const run of sorted) {
        const notes = [run.videoStatus, ...(run.evidenceWarnings ?? [])].flatMap(note =>
            note ? [escapeCell(note)] : []
        );
        if (run.failedTest) notes.unshift(escapeMarkdown(safeSmokeTestName(run.failedTest)));
        if (notes.length) lines.push('', `- ${run.platform} run ${run.run}: ${notes.join(' · ')}`);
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
                `${platform}: no result. The job failed before Device Farm reported a result.`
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
                `- ${platform}: deletion unconfirmed for \`${cleanup.poolArn}\`. ${escapeCell(cleanup.detail)}`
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
