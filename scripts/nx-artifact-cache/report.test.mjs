import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheReport, formatSummary } from './report.mjs';

const defaults = {
    selectionOutcome: 'success',
    selectionStatus: 'selected',
    downloadOutcome: 'success',
    testOutcome: 'success',
};
const observed = tasks => ({
    mode: 'consume',
    cacheState: 'verified',
    observationValidated: true,
    liveConsumed: true,
    tasks,
});

test('validated eligible builds distinguish hits, fresh builds, and zero scheduled builds', () => {
    const report = cacheReport({
        ...defaults,
        pilot: observed([
            { id: 'types:build', status: 'remote-cache' },
            { id: 'core:build', status: 'success' },
            { id: 'other:test', status: 'success' },
        ]),
    });
    assert.equal(report.availability, 'artifact-downloaded');
    assert.equal(report.eligibleBuilds, 2);
    assert.equal(report.buildHits, 1);
    assert.equal(report.freshBuilds, 1);
    assert.equal(report.liveConsumed, true);
    assert.equal(cacheReport({ ...defaults, pilot: observed([]) }).eligibleBuilds, 0);
});

test('fallback and invalid observations do not claim zero hits or misses', () => {
    for (const status of ['no-eligible-producer', 'lookup-error', 'ineligible-event']) {
        const report = cacheReport({
            ...defaults,
            selectionStatus: status,
            downloadOutcome: 'skipped',
        });
        assert.equal(report.availability, status);
        assert.equal(report.eligibleBuilds, null);
        assert.equal(report.buildHits, null);
        assert.match(formatSummary(report), /unknown/);
    }
    const invalid = cacheReport({
        ...defaults,
        pilot: {
            ...observed([{ id: 'core:build', status: 'remote-cache' }]),
            observationValidated: false,
        },
    });
    assert.equal(invalid.buildHits, null);
    assert.equal(invalid.eligibleBuilds, null);
    assert.equal(invalid.liveConsumed, null);
});

test('summary identifies a failed test step when observations are unavailable', () => {
    const report = cacheReport({ ...defaults, testOutcome: 'failure' });
    const summary = formatSummary(report);
    assert.match(summary, /Availability: \*\*artifact-downloaded\*\*/);
    assert.match(summary, /test step failed; task observations were not validated/);
    assert.match(summary, /unknown, not cache misses/);
});

test('disabled selection and download failures are reported independently', () => {
    assert.equal(
        cacheReport({ selectionOutcome: 'skipped' }).availability,
        'not-enabled-or-ineligible'
    );
    assert.equal(
        cacheReport({ ...defaults, downloadOutcome: 'failure' }).availability,
        'download-unavailable'
    );
    assert.equal(
        cacheReport({ selectionOutcome: 'failure' }).availability,
        'selection-unavailable'
    );
    assert.equal(cacheReport({ ...defaults, producerRunId: '12\nunsafe' }).producerRunId, null);
});
