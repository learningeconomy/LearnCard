import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@environment', () => ({ environment: { LAMBDA_STAGE: 'staging' } }));

import { logSendDenial } from './send-denial-diagnostics';

afterEach(() => vi.restoreAllMocks());

describe('send denial diagnostics', () => {
    it('records the allowed reason and correlation fields without arbitrary input', () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        logSendDenial({
            reason: 'missing_scope',
            status: 401,
            requestId: 'gateway-id_123=',
            profileId: 'ministryoffood',
            token: 'secret',
            recipient: 'recipient@example.test',
        } as Parameters<typeof logSendDenial>[0]);
        expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({
            event: 'send_denied',
            operation: 'boost.send',
            reason: 'missing_scope',
            status: 401,
            requestId: 'gateway-id_123=',
            profileId: 'ministryoffood',
        });
        const event = JSON.parse(info.mock.calls[0]![0] as string);
        expect(event.Denials).toBe(1);
        expect(event._aws.CloudWatchMetrics[0].Dimensions).toEqual([
            ['stage', 'operation', 'reason'],
            ['stage', 'operation'],
        ]);
        expect(event.stage).toBe('staging');
        expect(JSON.stringify(info.mock.calls)).not.toContain('secret');
        expect(JSON.stringify(info.mock.calls)).not.toContain('recipient@example.test');
    });

    it('drops malformed identifiers rather than recording untrusted input', () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
        logSendDenial({
            reason: 'invalid_presentation',
            status: 401,
            requestId: 'bad\nsecret',
            profileId: 'a@b.test',
        });
        expect(JSON.parse(info.mock.calls[0]![0] as string)).toMatchObject({
            event: 'send_denied',
            operation: 'boost.send',
            reason: 'invalid_presentation',
            status: 401,
        });
    });
});
