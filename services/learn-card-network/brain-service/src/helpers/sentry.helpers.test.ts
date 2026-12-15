import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TRPCError } from '@trpc/server';

const sentry = vi.hoisted(() => ({
    captureException: vi.fn(),
    setHttpStatus: vi.fn(),
}));

vi.mock('@sentry/serverless', () => ({
    captureException: sentry.captureException,
    getActiveTransaction: () => ({ setHttpStatus: sentry.setHttpStatus }),
}));
vi.mock('@environment', () => ({ environment: { SENTRY_ENV: 'test' } }));

import { handleTrpcError, sentryBeforeSend, shouldReportError } from './sentry.helpers';

const event: Parameters<typeof sentryBeforeSend>[0] = { event_id: 'event', type: undefined };

describe('sentry helpers', () => {
    beforeEach(() => {
        sentry.captureException.mockClear();
        sentry.setHttpStatus.mockClear();
    });

    it('does not capture a repeated contract consent conflict', () => {
        const error = new TRPCError({
            code: 'CONFLICT',
            message: "You've already consented to this contract!",
        });

        handleTrpcError({ error, ctx: {}, path: 'contracts.consentToContract' });

        expect(sentry.captureException).not.toHaveBeenCalled();
        expect(sentry.setHttpStatus).toHaveBeenCalledWith(409);
        expect(sentryBeforeSend(event, { originalException: error })).toBeNull();
    });

    it.each(['BAD_REQUEST', 'NOT_FOUND', 'FORBIDDEN', 'CONFLICT'])(
        'treats %s as an expected client error',
        code => {
            expect(shouldReportError(code)).toBe(false);
        }
    );

    it('logs a server error with its route, cause, stack and calling profile, never the input', () => {
        const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const cause = new Error('Neo4j connection acquisition timed out');
        const error = new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'boom', cause });

        handleTrpcError({
            error,
            ctx: { user: { profile: { profileId: 'issuer-profile' } }, secret: 'token-123' },
            path: 'boost.send',
        });

        expect(errorLog).toHaveBeenCalledTimes(1);
        const [label, json] = errorLog.mock.calls[0] as [string, string];
        expect(label).toBe('api.request.error');
        const entry = JSON.parse(json);
        expect(entry).toMatchObject({
            path: 'boost.send',
            code: 'INTERNAL_SERVER_ERROR',
            status: 500,
            message: 'boom',
            profileId: 'issuer-profile',
            causeMessage: 'Neo4j connection acquisition timed out',
        });
        expect(entry.stack).toContain('Neo4j connection acquisition timed out');
        expect(json).not.toContain('token-123');
        errorLog.mockRestore();
    });

    it('logs a client error as one warning line without a stack', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const error = new TRPCError({ code: 'NOT_FOUND', message: 'Profile not found' });

        handleTrpcError({ error, ctx: {}, path: 'boost.send' });

        const entry = JSON.parse((warn.mock.calls[0] as [string, string])[1]);
        expect(entry).toMatchObject({ path: 'boost.send', code: 'NOT_FOUND', status: 404 });
        expect(entry).not.toHaveProperty('stack');
        warn.mockRestore();
    });

    it('still captures unexpected server errors', () => {
        const error = new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'boom' });

        handleTrpcError({ error, ctx: {}, path: 'contracts.consentToContract' });

        expect(sentry.captureException).toHaveBeenCalledWith(
            error,
            expect.objectContaining({ level: 'error' })
        );
        expect(sentryBeforeSend(event, { originalException: error })).toBe(event);
    });
});
