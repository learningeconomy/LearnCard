import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { queryRun, decryptAndMaybeReencrypt } = vi.hoisted(() => ({
    queryRun: vi.fn(),
    decryptAndMaybeReencrypt: vi.fn(),
}));

vi.mock('@instance', () => ({
    neogma: {
        queryRunner: {
            run: queryRun,
        },
    },
}));

vi.mock('@helpers/integration-webhook-secret.helpers', () => ({
    decryptAndMaybeReencryptWebhookSecret: decryptAndMaybeReencrypt,
    encryptWebhookSecret: vi.fn(),
    generateWebhookSecret: vi.fn(),
}));

import { getIntegrationWebhookDeliverySnapshot } from './webhook';

const makeRecord = (values: Record<string, unknown>) => ({
    get: (key: string) => values[key],
});

describe('webhook secret CAS lazy re-encryption (N-B2)', () => {
    beforeEach(() => {
        queryRun.mockReset();
        decryptAndMaybeReencrypt.mockReset();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    it('updates the stored ciphertext and snapshot fingerprint when Neo4j CAS succeeds', async () => {
        const state = {
            webhookUrl: 'https://partner.example/hook',
            secretEnc: 'lc-whsec-jwe:v1:{"old":true}',
            previousEnc: null,
            previousExpiresAt: null,
            contractEventsEnabledAt: '2026-01-01T00:00:00.000Z',
        };

        queryRun
            .mockResolvedValueOnce({ records: [makeRecord(state)] })
            .mockResolvedValueOnce({ records: [makeRecord({ updated: 1 })] });
        decryptAndMaybeReencrypt.mockResolvedValueOnce({
            secret: 'whsec_abc',
            reencrypted: 'lc-whsec-jwe:v1:{"xwing":true}',
        });

        const snapshot = await getIntegrationWebhookDeliverySnapshot('int-1');

        expect(snapshot.config).toEqual({
            webhookUrl: 'https://partner.example/hook',
            secrets: ['whsec_abc'],
            contractEventsEnabledAt: '2026-01-01T00:00:00.000Z',
        });
        expect(queryRun).toHaveBeenCalledTimes(2);
        expect(queryRun.mock.calls[1]?.[0]).toContain(
            'WHERE integration.webhookSecretEnc = $expectedOldEnc'
        );
        expect(queryRun.mock.calls[1]?.[1]).toEqual({
            id: 'int-1',
            expectedOldEnc: 'lc-whsec-jwe:v1:{"old":true}',
            nextEnc: 'lc-whsec-jwe:v1:{"xwing":true}',
        });
    });

    it('keeps reading cleanly and preserves concurrent writer state when CAS loses (updated = 0)', async () => {
        const state = {
            webhookUrl: 'https://partner.example/hook',
            secretEnc: 'lc-whsec-jwe:v1:{"old":true}',
            previousEnc: null,
            previousExpiresAt: null,
            contractEventsEnabledAt: '2026-01-01T00:00:00.000Z',
        };

        // First read returns legacy ciphertext; concurrent rotation changed it before CAS -> updated: 0
        queryRun
            .mockResolvedValueOnce({ records: [makeRecord(state)] })
            .mockResolvedValueOnce({ records: [makeRecord({ updated: 0 })] })
            .mockResolvedValueOnce({ records: [makeRecord(state)] });
        decryptAndMaybeReencrypt
            .mockResolvedValueOnce({
                secret: 'whsec_abc',
                reencrypted: 'lc-whsec-jwe:v1:{"xwing":true}',
            })
            .mockResolvedValueOnce({ secret: 'whsec_abc' });

        const lostCasSnapshot = await getIntegrationWebhookDeliverySnapshot('int-1');
        const unchangedSnapshot = await getIntegrationWebhookDeliverySnapshot('int-1');

        expect(lostCasSnapshot.config?.secrets).toEqual(['whsec_abc']);
        // Because CAS lost, state.secretEnc was NOT mutated so fingerprint matches original state
        expect(lostCasSnapshot.fingerprint).toBe(unchangedSnapshot.fingerprint);
    });
});
