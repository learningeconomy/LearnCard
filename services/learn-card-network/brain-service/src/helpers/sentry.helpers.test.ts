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

import { createTrpcErrorHandler, sentryBeforeSend, shouldReportError } from './sentry.helpers';
import { logSendDenial } from './send-denial-diagnostics';

const event: Parameters<typeof sentryBeforeSend>[0] = { event_id: 'event', type: undefined };
const handleTrpcError = createTrpcErrorHandler(['boost.send', 'contracts.consentToContract']);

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

    it('still captures unexpected server errors', () => {
        const error = new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'boom' });

        handleTrpcError({ error, ctx: {}, path: 'contracts.consentToContract' });

        expect(sentry.captureException).toHaveBeenCalledWith(
            error,
            expect.objectContaining({
                level: 'error',
                extra: { path: 'contracts.consentToContract' },
            })
        );
        expect(sentryBeforeSend(event, { originalException: error })).toBe(event);
    });

    it('captures only allowlisted diagnostic fields, never the request context', () => {
        const error = new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: 'boom' });
        const ctx = {
            requestId: 'abc12345-Request_=',
            user: {
                isChallengeValid: true,
                isHolderVerified: true,
                profile: { profileId: 'issuer-123', email: 'private@example.com' },
                did: 'private-did',
                nonce: 'private-challenge',
            },
            headers: { authorization: 'Bearer secret-token' },
            _guardianApprovalToken: 'private-guardian-token',
            input: { recipient: 'private-recipient' },
        };

        handleTrpcError({ error, ctx, path: 'boost.send' });

        expect(sentry.captureException).toHaveBeenCalledWith(error, {
            extra: {
                path: 'boost.send',
                requestId: 'abc12345-Request_=',
                profileId: 'issuer-123',
            },
            level: 'error',
        });
    });

    it.each([
        { isChallengeValid: false, isHolderVerified: true },
        { isChallengeValid: true, isHolderVerified: false },
        { isChallengeValid: true },
    ])('omits unverified profile identities: %s', verification => {
        const error = new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });

        handleTrpcError({
            error,
            ctx: {
                requestId: 'bad id with spaces',
                user: { ...verification, profile: { profileId: 'issuer-123' } },
            },
            path: 'client.suppliedSecret',
        });

        expect(sentry.captureException).toHaveBeenCalledWith(error, {
            extra: {},
            level: 'error',
        });
    });

    it('keeps invalid-challenge unauthorized errors suppressed', () => {
        const error = new TRPCError({ code: 'UNAUTHORIZED' });
        handleTrpcError({ error, ctx: { user: { isChallengeValid: false } }, path: 'boost.send' });
        expect(sentry.captureException).not.toHaveBeenCalled();
        expect(sentry.setHttpStatus).toHaveBeenCalledWith(401);
    });

    it.each([
        ['x', 'issuer-123', true, true],
        ['a'.repeat(128), 'a'.repeat(100), true, true],
        ['a'.repeat(129), 'a'.repeat(101), false, false],
        ['bad.request', 'person@example.com', false, false],
        ['valid_request-id=', 'bad.id', true, false],
        ['bad\nrequest', 'valid_profile-id', false, true],
    ])(
        'uses the same bounded identifiers in denial logs and Sentry',
        (requestId, profileId, keepRequest, keepProfile) => {
            const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
            try {
                logSendDenial({ reason: 'missing_scope', requestId, profileId });
                handleTrpcError({
                    error: new TRPCError({ code: 'INTERNAL_SERVER_ERROR' }),
                    ctx: {
                        requestId,
                        user: {
                            isChallengeValid: true,
                            isHolderVerified: true,
                            profile: { profileId },
                        },
                    },
                    path: 'boost.send',
                });
                const logged = JSON.parse(info.mock.calls[0]![0] as string);
                const extra = sentry.captureException.mock.calls[0]![1].extra;
                expect(logged.requestId).toBe(keepRequest ? requestId : undefined);
                expect(extra.requestId).toBe(logged.requestId);
                expect(logged.profileId).toBe(keepProfile ? profileId : undefined);
                expect(extra.profileId).toBe(logged.profileId);
            } finally {
                info.mockRestore();
            }
        }
    );
});
