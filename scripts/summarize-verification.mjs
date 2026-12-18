import { mkdir, readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyVerificationBuildFailure } from './verification-build-failure.mjs';

// Deliberately do not copy errors, observations, paths, URLs, actor metadata or raw reports.
const [directory, outputDirectory] = process.argv.slice(2);
if (!directory || !outputDirectory)
    throw new Error('Usage: node scripts/summarize-verification.mjs STACK_DIR OUTPUT_DIR');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const map = await readFile(
    join(root, '.agents/skills/verify-learncard/features/README.md'),
    'utf8'
);
const catalog = new Map(
    [...map.matchAll(/^\| `([^`]+)`\s*\|[^\n]+$/gm)].map(row => [
        row[1],
        [...(row[0].split('|')[4] ?? '').matchAll(/`([^`]+)`/g)].map(entry => entry[1]),
    ])
);
const statuses = ['passed', 'failed', 'interrupted', 'running'];
const outcome = value =>
    ['success', 'failure', 'cancelled', 'skipped'].includes(value) ? value : 'unknown';
const phases = [
    'command-total',
    'preflight',
    'build',
    'prepare',
    'compose',
    'readiness',
    'startup',
    'stack-reuse-check',
    'session-reuse-check',
    'bootstrap',
    'bootstrap-browser-launch',
    'bootstrap-harness-setup',
    'bootstrap-learner-sign-in',
    'bootstrap-learner-reload',
    'bootstrap-learner-evidence',
    'bootstrap-recipient-sign-in',
    'bootstrap-recipient-reload',
    'bootstrap-recipient-evidence',
    'bootstrap-evidence-close',
    'bootstrap-browser-close',
    'post-bootstrap-doctor',
    'catalog-stack-check',
    'catalog-browser-launch',
    'catalog',
    'script-stack-check',
    'script-load',
    'script-browser-launch',
    'script-harness-setup',
    'script-execution',
    'script-evidence-close',
    'command-cleanup',
    'teardown',
];
const duration = value =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 86_400_000
        ? Math.round(value)
        : null;
const featureDuration = result => {
    if (result?.durationMs !== undefined) return duration(result.durationMs);
    // Older reports already have timestamps. Only their numeric difference can leave the runner.
    const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    if (!iso.test(result?.startedAt) || !iso.test(result?.finishedAt)) return null;
    return duration(Date.parse(result.finishedAt) - Date.parse(result.startedAt));
};
const messageNavigationSteps = new Set([
    'message-listing-setup',
    'message-partner-app-ready',
    'message-partner-seed',
    'message-sign-in',
    'message-check-installation',
    'message-open-preview',
    'message-open-debug-panel',
    'message-debug-panel-visible',
    'message-debug-toggle-click',
    'message-select-debug-messages',
    'message-expand-debug-preview',
    'message-preview-action',
    'message-install-and-open',
    'message-back-skips-listing',
    'message-installed-launch-after-reload',
    'unknown-message-route-returns-home',
    'unknown-message-goto',
    'unknown-message-redirect',
    'unknown-message-dialog-count',
    'unknown-message-route-home',
    'unknown-message-route-login',
    'unknown-message-route-message',
    'unknown-message-route-other',
    'unknown-message-dialog-none',
    'unknown-message-dialog-matched',
    'unknown-message-dialog-excluded',
    'tour-navigates-and-highlights',
    'tour-preview',
    'tour-first-heading',
    'tour-next-click',
    'tour-launchpad-url',
    'tour-second-heading',
    'tour-opens-final-control',
]);
const failedOperation = error =>
    typeof error === 'string'
        ? (['page.goto', 'page.reload', 'page.goBack', 'locator.click', 'locator.fill'].find(
              operation =>
                  error.startsWith(`TimeoutError: ${operation}:`) ||
                  error.startsWith(`Error: ${operation}:`)
          ) ?? 'other')
        : 'other';
const readMessageNavigation = async path => {
    let actions;
    try {
        actions = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
        throw error;
    }
    if (!Array.isArray(actions)) return [];
    return actions.flatMap(action =>
        messageNavigationSteps.has(action?.label)
            ? [
                  {
                      step: action.label,
                      status: statuses.includes(action.status) ? action.status : 'unknown',
                      durationMs: featureDuration(action),
                      ...(action.status === 'failed'
                          ? { failedOperation: failedOperation(action.error) }
                          : {}),
                  },
              ]
            : []
    );
};
const readTimings = async path => {
    let records;
    try {
        records = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
        throw error;
    }
    if (!Array.isArray(records)) return [];
    return phases.flatMap(phase => {
        const record = records.find(value => value?.phase === phase);
        return record
            ? [
                  {
                      phase,
                      status: statuses.includes(record.status) ? record.status : 'unknown',
                      durationMs: duration(record.durationMs),
                  },
              ]
            : [];
    });
};
// startup-failure.json carries raw errors and log paths. Only fixed service names and Docker states leave the runner.
const services = [
    'brain',
    'cloud',
    'api',
    'neo4j',
    'mongodb',
    'redis',
    'redis2',
    'redis3',
    'elasticmq',
];
const containerStatuses = [
    'created',
    'running',
    'paused',
    'restarting',
    'removing',
    'exited',
    'dead',
];
const healthStatuses = ['starting', 'healthy', 'unhealthy'];

// Readiness reports also contain authentication tokens, paths, URLs and arbitrary
// error text. Never publish those fields or dynamically supplied probe names.
const readinessProbeNames = [
    ...services,
    'brainDid',
    'cloudDid',
    'apiDid',
    'brainHostGatewayDid',
    'cloudHostGatewayDid',
    'apiHostGatewayDid',
    'notificationQueue',
    'frontend',
];
const probeStatus = (value, field) => {
    if (value === undefined) return 'missing';
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'unknown';
    if (!Object.hasOwn(value, field)) return 'missing';
    return typeof value[field] === 'boolean' ? value[field] : 'unknown';
};
const readReadinessProbes = async path => {
    let report;
    try {
        report = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
        throw error;
    }
    if (
        !report ||
        typeof report !== 'object' ||
        Array.isArray(report) ||
        !report.services ||
        typeof report.services !== 'object' ||
        Array.isArray(report.services)
    )
        return null;
    const containerCountMatches = !Object.hasOwn(report, 'containers')
        ? 'missing'
        : Array.isArray(report.containers)
          ? report.containers.length === services.length
          : 'unknown';
    return [
        { probe: 'overall', status: probeStatus(report, 'ok') },
        { probe: 'containerCountMatches', status: containerCountMatches },
        { probe: 'frontendProcess', status: probeStatus(report, 'frontend') },
        ...readinessProbeNames.map(probe => ({
            probe,
            status: probeStatus(report.services[probe], 'ok'),
        })),
        { probe: 'frontend.fatal', status: probeStatus(report.services.frontend, 'fatal') },
        ...['brain', 'cloud', 'api', 'neo4j', 'mongodb'].map(service => ({
            probe: `${service}.portOwned`,
            status: probeStatus(report.services[service], 'portOwned'),
        })),
        ...['brain', 'cloud', 'api'].map(service => ({
            probe: `${service}.imageOwned`,
            status: probeStatus(report.services[service], 'imageOwned'),
        })),
    ];
};

// The frontend writes partial timing records while warmup is still running, so
// the last started stage remains visible even if CI kills it at the deadline.
const warmupPhases = [
    'warmup-seed',
    'warmup-seed-idle',
    'warmup-prime',
    'warmup-prime-idle',
    'warmup-http-crawl',
    'warmup-final-idle',
    'warmup-total',
];
const readWarmupTimings = async path => {
    let records;
    try {
        records = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
        throw error;
    }
    if (!Array.isArray(records)) return [];
    return warmupPhases.flatMap(phase => {
        const record = records.find(value => value?.phase === phase);
        return record
            ? [
                  {
                      phase,
                      status: statuses.includes(record.status) ? record.status : 'unknown',
                      durationMs: duration(record.durationMs),
                  },
              ]
            : [];
    });
};
const readStartupFailure = async path => {
    let report;
    try {
        report = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
        throw error;
    }
    const failures = Array.isArray(report?.failures) ? report.failures : [];
    return services.flatMap(service => {
        const failure = failures.find(value => value?.service === service);
        if (!failure) return [];
        const state = failure.state;
        return [
            {
                service,
                status:
                    state === 'missing'
                        ? 'missing'
                        : containerStatuses.includes(state?.Status)
                          ? state.Status
                          : 'unknown',
                health: healthStatuses.includes(state?.Health?.Status)
                    ? state.Health.Status
                    : 'none',
            },
        ];
    });
};
const formatDuration = value => {
    if (value === null) return '—';
    const tenths = Math.round(value / 100);
    return `${Math.floor(tenths / 600)}m ${((tenths % 600) / 10).toFixed(1)}s`;
};
// Directory names and script names are private. Only ordinal command groups leave the runner.
const commandTimings = async folder => {
    let entries;
    try {
        entries = await readdir(join(directory, folder), { withFileTypes: true });
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
    const commands = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory()) continue;
        const timings = await readTimings(join(directory, folder, entry.name, 'timings.json'));
        const messageNavigation =
            folder === 'scripts'
                ? await readMessageNavigation(join(directory, folder, entry.name, 'actions.json'))
                : [];
        if (timings.length || messageNavigation.length)
            commands.push({
                timings,
                ...(messageNavigation.length ? { messageNavigation } : {}),
            });
    }
    return commands;
};
const commandOutcomes = {
    startup: outcome(process.env.STARTUP_OUTCOME),
    script: outcome(process.env.SCRIPT_OUTCOME),
    catalog: outcome(process.env.VERIFICATION_OUTCOME),
};
// Older callers provide only VERIFICATION_OUTCOME. New CI callers include all three commands.
const suppliedOutcomes = [
    process.env.STARTUP_OUTCOME,
    process.env.SCRIPT_OUTCOME,
    process.env.VERIFICATION_OUTCOME,
]
    .filter(value => value !== undefined)
    .map(outcome);
const sequenceOutcome =
    ['failure', 'cancelled', 'unknown', 'skipped', 'success'].find(value =>
        suppliedOutcomes.includes(value)
    ) ?? 'unknown';
const startupTimings = await readTimings(join(directory, 'startup-timings.json'));
const buildFailure = startupTimings.some(
    timing => timing.phase === 'build' && timing.status === 'failed'
)
    ? {
          buildLog: await classifyVerificationBuildFailure(join(directory, 'build.log')),
          startupLog: process.env.PRIVATE_LOG_DIR
              ? await classifyVerificationBuildFailure(
                    join(process.env.PRIVATE_LOG_DIR, 'startup.log')
                )
              : { status: 'unavailable', categories: [] },
      }
    : null;
const summary = {
    run: sequenceOutcome,
    commandOutcomes,
    teardown: outcome(process.env.TEARDOWN_OUTCOME),
    startupTimings,
    buildFailure,
    startupFailure: await readStartupFailure(join(directory, 'startup-failure.json')),
    readinessProbes: await readReadinessProbes(join(directory, 'readiness.json')),
    warmupTimings: await readWarmupTimings(join(directory, 'warmup-timings.json')),
    startupCommands: await commandTimings('startup'),
    scriptCommands: await commandTimings('scripts'),
    reports: [],
};
let directories = [];
try {
    directories = await readdir(join(directory, 'runs'), { withFileTypes: true });
} catch (error) {
    if (error.code !== 'ENOENT') throw error;
}
for (const entry of directories.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    let report;
    try {
        report = JSON.parse(
            await readFile(join(directory, 'runs', entry.name, 'report.json'), 'utf8')
        );
    } catch {
        summary.reports.push({
            status: 'unreadable',
            timings: await readTimings(join(directory, 'runs', entry.name, 'timings.json')),
            features: [],
        });
        continue;
    }
    const results = Array.isArray(report.results) ? report.results : [];
    summary.reports.push({
        status: statuses.includes(report.status) ? report.status : 'unknown',
        timings: await readTimings(join(directory, 'runs', entry.name, 'timings.json')),
        features: [...catalog].map(([feature, required]) => {
            const result = results.find(value => value?.feature === feature);
            return {
                feature,
                status: result && statuses.includes(result.status) ? result.status : 'not-run',
                completedEntries: new Set(
                    Array.isArray(result?.entries)
                        ? result.entries.filter(value => required.includes(value))
                        : []
                ).size,
                requiredEntries: required.length,
                durationMs: featureDuration(result),
            };
        }),
    });
}
const lines = [
    '# LearnCard verification',
    '',
    `Verification command sequence: **${summary.run}**. Teardown step: **${summary.teardown}**.`,
    '',
    'Only allowlisted step/operation names, statuses, coverage counts and numeric durations are retained; raw authentication evidence is not uploaded.',
    '',
    'Command totals and bootstrap totals include their nested subphases; do not add them together. GitHub step durations also include CLI loading. Dependency installation and preliminary checks are outside these command timings; use the full workflow duration as the overall baseline.',
    '',
];
if (!summary.reports.length)
    lines.push('No catalog report was produced. Check the prerequisite step outcomes.');
const timingTable = timings => {
    if (!timings.length) return;
    lines.push('| Phase | Status | Duration |', '| --- | --- | --- |');
    for (const timing of timings)
        lines.push(`| ${timing.phase} | ${timing.status} | ${formatDuration(timing.durationMs)} |`);
    lines.push('');
};
if (summary.startupFailure) {
    lines.push('## Startup failure', '');
    if (!summary.startupFailure.length) lines.push('No container was reported unhealthy.', '');
    else {
        lines.push('| Service | Container | Health |', '| --- | --- | --- |');
        for (const value of summary.startupFailure)
            lines.push(`| ${value.service} | ${value.status} | ${value.health} |`);
        lines.push('');
    }
}
if (summary.buildFailure) {
    lines.push(
        '## Build failure clues',
        '',
        'Fixed log signature matches are diagnostic clues, not a determination of the cause.',
        '',
        '| Source | Status | Clues |',
        '| --- | --- | --- |',
        ...[
            ['Build log', summary.buildFailure.buildLog],
            ['Startup log', summary.buildFailure.startupLog],
        ].map(
            ([source, result]) =>
                `| ${source} | ${result.status} | ${result.categories.join(', ') || '—'} |`
        ),
        ''
    );
}
if (summary.startupTimings.length) {
    lines.push('## Service startup breakdown', '');
    timingTable(summary.startupTimings);
}
if (summary.readinessProbes) {
    lines.push('## Last completed readiness probes', '', '| Probe | Result |', '| --- | --- |');
    for (const value of summary.readinessProbes) lines.push(`| ${value.probe} | ${value.status} |`);
    lines.push('');
}
if (summary.warmupTimings.length) {
    lines.push(
        '## Frontend warmup breakdown',
        '',
        'Running durations are the last observed values and may be stale if the frontend stops responding.',
        ''
    );
    timingTable(summary.warmupTimings);
} else if (summary.readinessProbes) {
    lines.push('## Frontend warmup breakdown', '', 'Frontend warmup timings unavailable.', '');
}
for (const [label, commands] of [
    ['Startup command', summary.startupCommands],
    ['Script command', summary.scriptCommands],
]) {
    for (const [index, command] of commands.entries()) {
        lines.push(`## ${label} ${index + 1}`, '');
        timingTable(command.timings);
        if (command.messageNavigation?.length) {
            lines.push(
                '| Message navigation step | Status | Duration | Failed operation |',
                '| --- | --- | --- | --- |'
            );
            for (const step of command.messageNavigation)
                lines.push(
                    `| ${step.step} | ${step.status} | ${formatDuration(step.durationMs)} | ${step.failedOperation ?? '—'} |`
                );
            lines.push('');
        }
    }
}
for (const [index, report] of summary.reports.entries()) {
    lines.push(`## Catalog run ${index + 1}: ${report.status}`, '');
    timingTable(report.timings);
    lines.push('| Feature | Status | Entries | Duration |', '| --- | --- | --- | --- |');
    for (const feature of report.features) {
        lines.push(
            `| ${feature.feature} | ${feature.status} | ${feature.completedEntries}/${feature.requiredEntries} | ${formatDuration(feature.durationMs)} |`
        );
    }
    lines.push('');
}
await mkdir(outputDirectory, { recursive: true });
await writeFile(join(outputDirectory, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
await writeFile(join(outputDirectory, 'summary.md'), `${lines.join('\n')}\n`);
if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
