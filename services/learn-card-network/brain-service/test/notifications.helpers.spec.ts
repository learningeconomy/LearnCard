import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTRACT_REFERRAL_UPDATED_NOTIFICATION, type LCNNotification } from '@learncard/types';
import * as learnCardHelpers from '@helpers/learnCard.helpers';
import * as notificationTransport from '@helpers/notification-webhook-fetch.helpers';

import {
    parseNotificationWebhookResponse,
    PermanentNotificationDeliveryError,
    resolveNotificationWebhookUrl,
    sendNotification,
} from '@helpers/notifications.helpers';

const referralNotification: LCNNotification = {
    type: 'CONSENT_FLOW_TRANSACTION',
    to: {
        did: 'did:key:learner',
        notificationsWebhook: 'https://external.example.test/profile-webhook',
    },
    from: 'did:key:referrer',
    webhookUrl: 'https://external.example.test/explicit-webhook',
    data: { metadata: { type: CONTRACT_REFERRAL_UPDATED_NOTIFICATION } },
};

describe('notification recipient DIDs', () => {
    beforeEach(() => {
        vi.stubEnv('DOMAIN_NAME', 'localhost%3A3000');
        vi.stubEnv('IS_OFFLINE', 'true');
        vi.spyOn(learnCardHelpers, 'getDidWebLearnCard').mockResolvedValue({
            invoke: { getDidAuthVp: async () => 'synthetic-did-auth' },
        } as unknown as Awaited<ReturnType<typeof learnCardHelpers.getDidWebLearnCard>>);
        vi.spyOn(notificationTransport, 'fetchNotificationWebhook').mockResolvedValue(
            new Response('true')
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    const delivered = async (notification: LCNNotification): Promise<LCNNotification> => {
        await expect(sendNotification(notification)).resolves.toBe(true);
        const transport = vi.mocked(notificationTransport.fetchNotificationWebhook);
        expect(transport).toHaveBeenCalledOnce();
        return JSON.parse(String(transport.mock.calls[0]![1].body)) as LCNNotification;
    };

    const makeNotification = (type: LCNNotification['type']): LCNNotification => ({
        type,
        webhookUrl: 'http://localhost:8820/issuer',
        to: { did: 'did:key:issuer' },
        from: { did: 'did:key:learner' },
    });

    describe.each(['ISSUANCE_CLAIMED', 'ISSUANCE_DELIVERED', 'ISSUANCE_ERROR'] as const)(
        '%s',
        type => {
            it.each([undefined, ''])(
                'preserves an explicit DID with profileId %j',
                async profileId => {
                    const notification = makeNotification(type);
                    notification.to = { did: 'did:key:issuer', profileId };
                    const payload = await delivered(notification);
                    expect(payload.to).toMatchObject({ did: 'did:key:issuer' });
                    expect(payload.from).toEqual({ did: 'did:key:learner' });
                }
            );
        }
    );

    it.each(['BOOST_RECEIVED', 'CONSENT_FLOW_TRANSACTION'] as const)(
        'retains profile-based normalization for %s',
        async type => {
            const notification = makeNotification(type);
            notification.to = { did: 'did:key:recipient', profileId: 'recipient' };
            notification.from = { did: 'did:key:sender', profileId: 'sender' };
            const payload = await delivered(notification);
            expect(payload.to).toMatchObject({ did: 'did:web:localhost%3A3000:users:recipient' });
            expect(payload.from).toMatchObject({ did: 'did:web:localhost%3A3000:users:sender' });
        }
    );

    it('preserves DID-only recipients for other notification types', async () => {
        const notification = makeNotification('BOOST_RECEIVED');
        notification.to = { did: 'did:key:recipient' };
        expect((await delivered(notification)).to).toEqual({ did: 'did:key:recipient' });
    });
});

describe('parseNotificationWebhookResponse', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllEnvs();
    });

    it('accepts a boolean success response', () => {
        expect(parseNotificationWebhookResponse(true, true)).toBe(true);
    });

    it('accepts wrapped local success payloads', () => {
        expect(
            parseNotificationWebhookResponse(
                {
                    result: {
                        data: {
                            sent: true,
                        },
                    },
                },
                true
            )
        ).toBe(true);

        expect(
            parseNotificationWebhookResponse(
                {
                    data: {
                        success: true,
                    },
                },
                true
            )
        ).toBe(true);
    });

    it('falls back to HTTP success when the payload is unexpected', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

        expect(parseNotificationWebhookResponse({ status: 'ok' }, true)).toBe(true);
        expect(warnSpy).toHaveBeenCalledOnce();
    });

    it.each([{ sent: false }, { success: false }, { ok: false }])(
        'returns false for explicit negative webhook flags: %j',
        payload => {
            expect(parseNotificationWebhookResponse(payload, true)).toBe(false);
        }
    );

    it('returns false for an unexpected payload when the HTTP response is not ok', () => {
        expect(parseNotificationWebhookResponse({ status: 'ok' }, false)).toBe(false);
    });

    it('sends referral updates only to the configured in-app service', () => {
        vi.stubEnv('IS_OFFLINE', 'false');
        vi.stubEnv('NOTIFICATIONS_SERVICE_WEBHOOK_URL', 'https://api.example.test/notifications');
        expect(resolveNotificationWebhookUrl(referralNotification)).toBe(
            'https://api.example.test/notifications'
        );
    });

    it('treats a missing in-app destination as a permanent delivery failure', async () => {
        vi.stubEnv('IS_OFFLINE', 'false');
        vi.stubEnv('NOTIFICATIONS_SERVICE_WEBHOOK_URL', undefined);
        expect(resolveNotificationWebhookUrl(referralNotification)).toBeUndefined();
        await expect(sendNotification(referralNotification)).resolves.toBe(false);
        await expect(
            sendNotification(referralNotification, { throwOnPermanentFailure: true })
        ).rejects.toBeInstanceOf(PermanentNotificationDeliveryError);
    });

    it('prefers the local notifications service in offline mode when profile webhooks are stale remote URLs', () => {
        const originalIsOffline = process.env.IS_OFFLINE;
        const originalNotificationsServiceWebhookUrl =
            process.env.NOTIFICATIONS_SERVICE_WEBHOOK_URL;

        process.env.IS_OFFLINE = 'true';
        process.env.NOTIFICATIONS_SERVICE_WEBHOOK_URL =
            'https://api.scoutnetwork.org/api/notifications/send';

        expect(
            resolveNotificationWebhookUrl({
                type: 'BOOST_RECEIVED',
                to: {
                    did: 'did:web:localhost%3A4000:users:userb',
                    profileId: 'userb',
                    notificationsWebhook: 'https://api.learncard.app/api/notifications/send',
                },
                from: 'did:web:localhost%3A4000:users:usera',
                message: { title: 'Boost Received', body: 'You have a new boost.' },
                data: { vcUris: ['lc:network:localhost%3A4000/trpc:credential:123'] },
            })
        ).toBe('http://localhost:5100/api/notifications/send');

        process.env.IS_OFFLINE = originalIsOffline;
        process.env.NOTIFICATIONS_SERVICE_WEBHOOK_URL = originalNotificationsServiceWebhookUrl;
    });
});
