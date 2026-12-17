import { beforeEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ breadcrumb: vi.fn(), warn: vi.fn() }));
vi.mock('learn-card-base/logging/logger', () => ({ getLogger: () => logger }));

import { AnalyticsEvents } from '../analytics/events';
import {
    MAX_REPORTED_COUNT,
    TRANSCRIPT_EVENT_SCHEMA,
    bucketDuration,
    bucketSince,
    emitTranscriptEvent,
    getTranscriptRequestRef,
    resetTranscriptTelemetryState,
    sanitizeTranscriptEventPayload,
    toClrFallbackErrorKind,
    toVerificationProblem,
} from './transcriptTelemetry';
import { expectPayloadMatchesSchema } from './transcriptTelemetry.testUtils';

describe('transcript telemetry', () => {
    beforeEach(() => {
        resetTranscriptTelemetryState();
        logger.breadcrumb.mockClear();
        logger.warn.mockClear();
    });

    it('declares a schema for every transcript event, using only safe field kinds', () => {
        expect(Object.keys(TRANSCRIPT_EVENT_SCHEMA).sort()).toEqual(
            [
                AnalyticsEvents.TRANSCRIPT_CANDIDATE_EVALUATED,
                AnalyticsEvents.TRANSCRIPT_LINKED_OUTCOME,
                AnalyticsEvents.TRANSCRIPT_FALLBACK_SCAN,
                AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED,
                AnalyticsEvents.TRANSCRIPT_POLL_EXHAUSTED,
                AnalyticsEvents.TRANSCRIPT_INVALID_RECORD_SHOWN,
                AnalyticsEvents.CLR_VIEWER_FALLBACK_RENDERED,
            ].sort()
        );
        for (const fields of Object.values(TRANSCRIPT_EVENT_SCHEMA)) {
            for (const spec of Object.values(fields)) {
                expect(['enum', 'count', 'boolean', 'ref']).toContain(spec.kind);
                // No free-form strings: every enum is a short, closed list of snake_case codes.
                if (spec.kind === 'enum') {
                    for (const value of spec.values) expect(value).toMatch(/^[a-z0-9_]+$/);
                }
            }
        }
    });

    it('drops identifying values and unknown properties before anything is sent', () => {
        const safe = sanitizeTranscriptEventPayload(AnalyticsEvents.TRANSCRIPT_LINKED_OUTCOME, {
            request_ref: 'req-1',
            outcome: 'did:web:network.example:users:student',
            reason: 'verified',
            since_request: 'lt_1m',
            credential_uri: 'lc:network:network.example/trpc:credential:abc',
            name: 'Student Name',
        });
        expect(safe).toEqual({ reason: 'verified', since_request: 'lt_1m' });
        expect(logger.warn).toHaveBeenCalledWith('transcript-telemetry.property.dropped', {
            event: AnalyticsEvents.TRANSCRIPT_LINKED_OUTCOME,
            property: 'credential_uri',
        });
        // The drop log names the property, never its value.
        expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/did:|lc:network|Student/);
    });

    it('caps counts and rejects non-integer or negative ones', () => {
        expect(
            sanitizeTranscriptEventPayload(AnalyticsEvents.TRANSCRIPT_FALLBACK_SCAN, {
                evaluated_count: 9_999,
                skipped_count: -3,
            })
        ).toEqual({ evaluated_count: MAX_REPORTED_COUNT, skipped_count: 0 });
        expect(
            sanitizeTranscriptEventPayload(AnalyticsEvents.TRANSCRIPT_FALLBACK_SCAN, {
                evaluated_count: '3',
            })
        ).toEqual({});
    });

    it('sends the sanitized payload to analytics and as a Sentry breadcrumb', () => {
        const track = vi.fn().mockResolvedValue(undefined);
        const requestRef = getTranscriptRequestRef('req-1');
        emitTranscriptEvent(track, AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, {
            request_ref: requestRef,
            outcome: 'failed',
            attempt: 2,
            requestId: 'req-1',
        });
        const expected = { request_ref: requestRef, outcome: 'failed', attempt: 2 };
        expect(track).toHaveBeenCalledWith(AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, expected);
        expect(logger.breadcrumb).toHaveBeenCalledWith({
            category: 'transcript',
            message: AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED,
            data: expected,
            level: 'info',
        });
        expectPayloadMatchesSchema(AnalyticsEvents.TRANSCRIPT_MARK_RECEIVED, expected);
    });

    it('never throws, even when analytics throws or rejects or is unavailable', () => {
        const throwing = vi.fn(() => {
            throw new Error('analytics down');
        });
        const rejecting = vi.fn().mockRejectedValue(new Error('analytics down'));
        for (const track of [throwing, rejecting, undefined]) {
            expect(() =>
                emitTranscriptEvent(track, AnalyticsEvents.CLR_VIEWER_FALLBACK_RENDERED, {
                    error_kind: 'other',
                })
            ).not.toThrow();
        }
    });

    it('creates a random ref per request that does not contain or encode the request', () => {
        const ref = getTranscriptRequestRef('9f8e7d6c-request');
        expect(ref).toMatch(/^tr_[0-9a-f]{12}$/);
        expect(ref).not.toContain('9f8e7d6c');
        expect(getTranscriptRequestRef('9f8e7d6c-request')).toBe(ref);
        resetTranscriptTelemetryState();
        expect(getTranscriptRequestRef('9f8e7d6c-request')).not.toBe(ref);
    });

    it('buckets durations coarsely', () => {
        expect(bucketDuration(0)).toBe('lt_5s');
        expect(bucketDuration(29_999)).toBe('lt_30s');
        expect(bucketDuration(45 * 60_000)).toBe('lt_1h');
        expect(bucketDuration(30 * 24 * 60 * 60_000)).toBe('gte_1w');
        expect(bucketDuration(-1)).toBe('unknown');
        expect(bucketDuration(Number.NaN)).toBe('unknown');
        expect(bucketSince(undefined)).toBe('unknown');
        expect(bucketSince('not a date')).toBe('unknown');
        expect(bucketSince('2024-01-01T00:00:00.000Z', Date.parse('2024-01-01T00:02:00Z'))).toBe(
            'lt_5m'
        );
    });

    it('maps verification problems and render errors to closed enums', () => {
        expect(toVerificationProblem('invalid-proof')).toBe('invalid_proof');
        expect(toVerificationProblem('revoked')).toBe('revoked');
        expect(toVerificationProblem('something else')).toBeUndefined();
        expect(toClrFallbackErrorKind(new TypeError('x of undefined'))).toBe('type_error');
        expect(toClrFallbackErrorKind(new RangeError('bad date'))).toBe('range_error');
        expect(toClrFallbackErrorKind('a string')).toBe('other');
    });
});
