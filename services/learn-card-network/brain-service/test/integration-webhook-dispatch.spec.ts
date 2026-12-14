import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { neogma } from '@instance';
import { Integration, Profile } from '@models';
import * as notificationTransport from '@helpers/notification-webhook-fetch.helpers';
import * as webhookAccess from '@accesslayer/integration/webhook';
import {
    createIntegrationOnlyEvent,
    dispatchIntegrationWebhooks,
    fanOutIntegrationEvents,
    recordIntegrationWebhookOutcomes,
    toIntegrationEvent,
} from '@helpers/integration-events.helpers';
import { signIntegrationWebhookBody } from '@helpers/integration-webhook-signature.helpers';

import { getUser } from './helpers/getClient';

let userA: Awaited<ReturnType<typeof getUser>>;

const WEBHOOK_URL = 'https://hooks.example.com/learncard';

const run = (query: string, params: Record<string, unknown> = {}) =>
    neogma.queryRunner.run(query, params);

const answer = (status: number) => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => '',
});

const stored = async (eventId: string): Promise<Record<string, unknown>> => {
    const result = await run('MATCH (record:IntegrationEvent {eventId: $eventId}) RETURN record', {
        eventId,
    });

    return result.records[0]?.get('record').properties ?? {};
};

/** Makes a pending record due now (a failed attempt schedules the next one in the future). */
const makeDue = async (eventId: string): Promise<void> => {
    await run(
        `MATCH (record:IntegrationEvent {eventId: $eventId})
         SET record.nextAttemptAt = '2020-01-01T00:00:00.000Z'`,
        { eventId }
    );
};

// The first hook also boots the wallet and the database connection, which can be slow.
vi.setConfig({ hookTimeout: 30_000 });

describe('dispatchIntegrationWebhooks', () => {
    let integrationId: string;
    let secret: string;
    /** The first secret, returned once when the webhook URL was registered. */
    let registrationSecret: string | undefined;
    let fetchSpy: ReturnType<
        typeof vi.spyOn<typeof notificationTransport, 'fetchNotificationWebhook'>
    >;

    const seedEvent = async (id: string): Promise<void> => {
        await createIntegrationOnlyEvent({
            id,
            kind: 'contract_retired',
            contractId: 'dispatch-contract',
        });
        await fanOutIntegrationEvents({ limit: 500 });
    };

    beforeAll(async () => {
        userA = await getUser('a'.repeat(64));
    });

    beforeEach(async () => {
        await run(
            `MATCH (n) WHERE n:IntegrationEvent OR n:ConsentFlowEvent OR n:ConsentFlowContract
             DETACH DELETE n`
        );
        await Integration.delete({ detach: true, where: {} });
        await Profile.delete({ detach: true, where: {} });

        await userA.clients.fullAuth.profile.createProfile({ profileId: 'dispatch-usera' });
        integrationId = await userA.clients.fullAuth.integrations.addIntegration({
            name: 'Dispatch',
            whitelistedDomains: [],
        });
        registrationSecret = (
            await userA.clients.fullAuth.integrations.setIntegrationWebhook({
                id: integrationId,
                webhookUrl: WEBHOOK_URL,
            })
        ).secret;
        secret = (
            await userA.clients.fullAuth.integrations.rotateIntegrationWebhookSecret({
                id: integrationId,
            })
        ).secret;
        await run(
            `MATCH (owner:Profile {profileId: 'dispatch-usera'})
             CREATE (:ConsentFlowContract {id: 'dispatch-contract'})-[:CREATED_BY]->(owner)`
        );

        fetchSpy = vi
            .spyOn(notificationTransport, 'fetchNotificationWebhook')
            .mockResolvedValue(answer(200));
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => vi.restoreAllMocks());

    it('reports only the requested delivery to an authorized integration profile', async () => {
        const { integrations } = userA.clients.fullAuth;
        const input = { id: integrationId, eventId: 'dispatch-status' };
        await expect(integrations.getIntegrationEventDelivery(input)).resolves.toBeNull();

        await seedEvent(input.eventId);
        await expect(integrations.getIntegrationEventDelivery(input)).resolves.toMatchObject({
            deliveryKey: `${input.eventId}:${integrationId}`,
            state: 'pending',
            type: 'contract_retired',
        });

        await dispatchIntegrationWebhooks();
        await expect(integrations.getIntegrationEventDelivery(input)).resolves.toMatchObject({
            state: 'delivered',
        });

        const unassociated = await getUser('b'.repeat(64));
        await unassociated.clients.fullAuth.profile.createProfile({ profileId: 'dispatch-userb' });
        await expect(
            unassociated.clients.fullAuth.integrations.getIntegrationEventDelivery(input)
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });

    it('does not overwrite a webhook configured after the handoff preview', async () => {
        const { integrations } = userA.clients.fullAuth;
        const id = await integrations.addIntegration({
            name: 'Unconfigured',
            whitelistedDomains: [],
        });
        const expected = { webhookUrl: null, secretVersion: 0 };
        const firstUrl = 'https://first.example.com/webhook';
        const secondUrl = 'https://second.example.com/webhook';
        const attempts = await Promise.allSettled(
            [firstUrl, secondUrl].map(webhookUrl =>
                integrations.setIntegrationWebhook({ id, webhookUrl, expected })
            )
        );
        const successful = attempts.filter(result => result.status === 'fulfilled');
        const rejected = attempts.filter(result => result.status === 'rejected');
        expect(successful).toHaveLength(1);
        expect(successful[0]!.value.secret).toBeDefined();
        expect(rejected).toHaveLength(1);
        expect(rejected[0]!.reason).toMatchObject({ code: 'CONFLICT' });
        await expect(integrations.getIntegrationWebhook({ id })).resolves.toMatchObject({
            webhookUrl: successful[0]!.value.webhookUrl,
            secretVersion: 1,
        });
    });

    it('requires the reviewed URL and secret version before rotation or replacement', async () => {
        const { integrations } = userA.clients.fullAuth;
        const id = integrationId;
        const { secretVersion } = await integrations.getIntegrationWebhook({ id });
        const newUrl = 'https://changed.example.com/webhook';
        await integrations.setIntegrationWebhook({ id, webhookUrl: newUrl });
        await expect(
            integrations.rotateIntegrationWebhookSecret({
                id,
                expected: { webhookUrl: WEBHOOK_URL, secretVersion },
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(integrations.getIntegrationWebhook({ id })).resolves.toMatchObject({
            webhookUrl: newUrl,
            secretVersion,
        });

        const expected = { webhookUrl: newUrl, secretVersion };
        const rotations = await Promise.allSettled([
            integrations.rotateIntegrationWebhookSecret({ id, expected }),
            integrations.rotateIntegrationWebhookSecret({ id, expected }),
        ]);
        const successful = rotations.filter(result => result.status === 'fulfilled');
        const rejected = rotations.filter(result => result.status === 'rejected');
        expect(successful).toHaveLength(1);
        expect(successful[0]!.value.secret).toBeDefined();
        expect(rejected).toHaveLength(1);
        expect(rejected[0]!.reason).toMatchObject({ code: 'CONFLICT' });
        await expect(
            integrations.setIntegrationWebhook({
                id,
                webhookUrl: WEBHOOK_URL,
                expected,
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(integrations.getIntegrationWebhook({ id })).resolves.toMatchObject({
            webhookUrl: newUrl,
            secretVersion: secretVersion + 1,
        });
    });

    it('delivers a pending record with a signature the receiver can verify', async () => {
        await seedEvent('dispatch-1');

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 1,
            pending: 0,
            rejected: 0,
            failed: 0,
        });
        expect(fetchSpy).toHaveBeenCalledOnce();

        const [destination, request] = fetchSpy.mock.calls[0]!;
        const record = await stored('dispatch-1');

        expect(destination).toBe(WEBHOOK_URL);
        // The body is exactly the feed record.
        expect(JSON.parse(request.body)).toEqual(toIntegrationEvent(record));
        expect(request.headers['X-LearnCard-Event-Id']).toBe('dispatch-1');
        expect(request.headers['X-LearnCard-Delivery']).toBe(`dispatch-1:${integrationId}`);

        // Current secret first; the secret created with the URL is still valid as the previous one.
        const parts = String(request.headers['X-LearnCard-Signature']).split(',');
        const timestamp = Number(parts[0]!.slice(2));

        expect(parts).toHaveLength(3);
        expect(parts[1]).toBe(
            `v1=${signIntegrationWebhookBody({ secret, timestamp, body: request.body })}`
        );
        expect(registrationSecret).toBeDefined();
        expect(parts[2]).toBe(
            `v1=${signIntegrationWebhookBody({
                secret: String(registrationSecret),
                timestamp,
                body: request.body,
            })}`
        );

        expect(record.deliveryState).toBe('delivered');
        expect(Number(record.attempts)).toBe(1);
        expect(Number(record.lastStatus)).toBe(200);
        expect(record.lease).toBeUndefined();
        expect(record.nextAttemptAt).toBeUndefined();

        // Nothing is sent twice.
        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 0 });
        expect(fetchSpy).toHaveBeenCalledOnce();
    });

    it('retries a 500 later with backoff and keeps the record in the feed', async () => {
        await seedEvent('dispatch-2');
        fetchSpy.mockResolvedValue(answer(500));

        const before = Date.now();

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 0,
            pending: 1,
            rejected: 0,
            failed: 0,
        });

        const afterFirst = await stored('dispatch-2');

        expect(afterFirst.deliveryState).toBe('pending');
        expect(afterFirst.failureReason).toBe('http_500');
        expect(Number(afterFirst.lastStatus)).toBe(500);
        expect(Number(afterFirst.attempts)).toBe(1);

        const delayMs = new Date(String(afterFirst.nextAttemptAt)).getTime() - before;
        expect(delayMs).toBeGreaterThanOrEqual(59_000);
        expect(delayMs).toBeLessThanOrEqual(70_000);

        // Not due yet, so a second pass sends nothing.
        await dispatchIntegrationWebhooks();
        expect(fetchSpy).toHaveBeenCalledOnce();

        // Second attempt succeeds.
        await makeDue('dispatch-2');
        fetchSpy.mockResolvedValue(answer(204));

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 1 });

        const afterSecond = await stored('dispatch-2');

        expect(afterSecond.deliveryState).toBe('delivered');
        expect(Number(afterSecond.attempts)).toBe(2);

        const feed = await userA.clients.fullAuth.integrations.getIntegrationEvents({
            id: integrationId,
        });
        expect(feed.records.map(item => item.eventId)).toEqual(['dispatch-2']);
    });

    it('treats a 4xx other than 408, 425 and 429 as final', async () => {
        await seedEvent('dispatch-3');
        fetchSpy.mockResolvedValue(answer(404));

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 0,
            pending: 0,
            rejected: 1,
            failed: 0,
        });

        const record = await stored('dispatch-3');

        expect(record.deliveryState).toBe('rejected');
        expect(record.failureReason).toBe('http_404');
        expect(record.nextAttemptAt).toBeUndefined();

        const feed = await userA.clients.fullAuth.integrations.getIntegrationEvents({
            id: integrationId,
        });
        expect(feed.records).toHaveLength(1);
    });

    it('keeps retrying a 429', async () => {
        await seedEvent('dispatch-4');
        fetchSpy.mockResolvedValue(answer(429));

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ pending: 1 });
        expect((await stored('dispatch-4')).deliveryState).toBe('pending');
    });

    it('gives up after 12 attempts', async () => {
        await seedEvent('dispatch-5');
        fetchSpy.mockResolvedValue(answer(503));
        await run(
            "MATCH (record:IntegrationEvent {eventId: 'dispatch-5'}) SET record.attempts = 11"
        );

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 0,
            pending: 0,
            rejected: 0,
            failed: 1,
        });

        const record = await stored('dispatch-5');

        expect(record.deliveryState).toBe('failed');
        expect(Number(record.attempts)).toBe(12);
        expect(fetchSpy).toHaveBeenCalledOnce();
    });

    it('gives up without sending once the record is older than 24 hours', async () => {
        await seedEvent('dispatch-6');
        await run(
            `MATCH (record:IntegrationEvent {eventId: 'dispatch-6'})
             SET record.createdAt = '2020-01-01T00:00:00.000Z'`
        );

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ failed: 1 });
        expect((await stored('dispatch-6')).failureReason).toBe('retry_expired');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('rejects a record whose integration no longer has a webhook URL', async () => {
        await seedEvent('dispatch-7');
        await userA.clients.fullAuth.integrations.setIntegrationWebhook({
            id: integrationId,
            webhookUrl: null,
        });

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ rejected: 1 });
        expect((await stored('dispatch-7')).failureReason).toBe('no_webhook');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('records webhook health for attempts only, not for records closed without a request', async () => {
        const health = () =>
            userA.clients.fullAuth.integrations.getIntegrationWebhook({ id: integrationId });

        // Closed without a request: older than the retry window.
        await seedEvent('dispatch-health-expired');
        await run(
            `MATCH (record:IntegrationEvent {eventId: 'dispatch-health-expired'})
             SET record.createdAt = '2020-01-01T00:00:00.000Z'`
        );
        await dispatchIntegrationWebhooks();

        expect(fetchSpy).not.toHaveBeenCalled();
        expect(await health()).toMatchObject({ state: 'active' });
        expect(await health()).not.toHaveProperty('lastFailureAt');

        // One pass with a success and then a failure: the failure is the latest outcome.
        await seedEvent('dispatch-health-ok');
        await seedEvent('dispatch-health-bad');
        fetchSpy.mockResolvedValueOnce(answer(200)).mockImplementationOnce(async () => {
            await new Promise(resolve => setTimeout(resolve, 5));

            return answer(500);
        });
        await dispatchIntegrationWebhooks();

        const after = await health();

        expect(after).toMatchObject({
            state: 'failing',
            lastFailureReason: 'http_500',
            pendingDeliveries: 0,
            retryingDeliveries: 1,
        });
        expect(Date.parse(after.lastFailureAt!)).toBeGreaterThan(Date.parse(after.lastSuccessAt!));
    });

    describe('webhook health follows the URL it was measured against', () => {
        const NEW_URL = 'https://new.example.com/learncard';
        const health = () =>
            userA.clients.fullAuth.integrations.getIntegrationWebhook({ id: integrationId });
        const replaceUrl = () =>
            userA.clients.fullAuth.integrations.setIntegrationWebhook({
                id: integrationId,
                webhookUrl: NEW_URL,
            });

        it('does not put a failure of the old URL on a URL replaced during the pass', async () => {
            await seedEvent('health-url-1');
            fetchSpy.mockImplementationOnce(async () => {
                await replaceUrl();

                return answer(500);
            });

            await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ pending: 1 });

            const after = await health();

            expect(after.state).toBe('active');
            expect(after).not.toHaveProperty('lastFailureAt');
            expect(after).not.toHaveProperty('lastSuccessAt');
        });

        it('keeps the outcomes of the old and the new URL apart within one pass', async () => {
            await seedEvent('health-url-2');
            await seedEvent('health-url-3');
            fetchSpy.mockImplementationOnce(async () => {
                await replaceUrl();

                return answer(500);
            });

            await dispatchIntegrationWebhooks();

            expect(fetchSpy.mock.calls.map(([destination]) => destination)).toEqual([
                WEBHOOK_URL,
                NEW_URL,
            ]);

            const after = await health();

            expect(after.state).toBe('active');
            expect(after).toHaveProperty('lastSuccessAt');
            expect(after).not.toHaveProperty('lastFailureAt');
            expect(after).not.toHaveProperty('lastFailureReason');
        });

        it('ignores an outcome remembered for a URL that is no longer the integration URL', async () => {
            const failure = { at: new Date().toISOString(), delivered: false, reason: 'http_500' };

            await replaceUrl();
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });

            const after = await health();

            expect(after.state).toBe('active');
            expect(after).not.toHaveProperty('lastFailureAt');

            await recordIntegrationWebhookOutcomes(integrationId, NEW_URL, { failure });

            expect(await health()).toMatchObject({
                state: 'failing',
                lastFailureReason: 'http_500',
            });
        });
    });

    it('rejects a record sent to a redirecting endpoint and counts it as a failed attempt', async () => {
        await seedEvent('redirect-1');
        fetchSpy.mockRejectedValue(new notificationTransport.NotificationWebhookRedirectError(302));

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({
            rejected: 1,
            pending: 0,
        });

        const record = await stored('redirect-1');
        const after = await userA.clients.fullAuth.integrations.getIntegrationWebhook({
            id: integrationId,
        });

        expect(fetchSpy).toHaveBeenCalledOnce();
        expect(record.deliveryState).toBe('rejected');
        expect(record.failureReason).toBe('redirect');
        expect(Number(record.lastStatus)).toBe(302);
        expect(after).toMatchObject({ state: 'failing', lastFailureReason: 'redirect' });
        expect(after.lastFailureAt).toEqual(expect.any(String));
    });

    it('rejects a record for an unsafe address as invalid_webhook, without a status', async () => {
        await seedEvent('unsafe-1');
        fetchSpy.mockRejectedValue(new notificationTransport.UnsafeNotificationWebhookError());

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ rejected: 1 });

        const record = await stored('unsafe-1');
        const after = await userA.clients.fullAuth.integrations.getIntegrationWebhook({
            id: integrationId,
        });

        expect(record.deliveryState).toBe('rejected');
        expect(record.failureReason).toBe('invalid_webhook');
        expect(record.lastStatus).toBeUndefined();
        expect(after).toMatchObject({ state: 'failing', lastFailureReason: 'invalid_webhook' });
    });

    describe('webhook health when outcomes share a timestamp', () => {
        const health = () =>
            userA.clients.fullAuth.integrations.getIntegrationWebhook({ id: integrationId });
        const at = '2026-11-14T02:00:00.000Z';
        const success = { at, delivered: true };
        const failure = { at, delivered: false, reason: 'http_500' };

        it('reads failing for a success followed by a failure at the same time', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { success });
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });

            expect(await health()).toMatchObject({
                state: 'failing',
                lastFailureReason: 'http_500',
            });
        });

        it('reads active for a failure followed by a success at the same time', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { success });

            expect((await health()).state).toBe('active');
        });

        it('keeps the order of two outcomes written in one call', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, {
                success,
                failure,
                last: 'failure',
            });
            expect((await health()).state).toBe('failing');

            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, {
                success,
                failure,
                last: 'success',
            });
            expect((await health()).state).toBe('active');
        });

        it('does not let an older outcome replace the marker', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, {
                success: { at: '2026-11-14T01:00:00.000Z', delivered: true },
            });

            expect((await health()).state).toBe('failing');
        });

        it('clears the marker when the URL changes', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });
            await userA.clients.fullAuth.integrations.setIntegrationWebhook({
                id: integrationId,
                webhookUrl: 'https://other.example.com/learncard',
            });

            const stored = await run(
                'MATCH (integration:Integration {id: $id}) RETURN integration.webhookLastOutcome AS marker',
                { id: integrationId }
            );

            expect(stored.records[0]?.get('marker')).toBeNull();
            expect((await health()).state).toBe('active');
        });

        it('never returns the marker from a read route', async () => {
            await recordIntegrationWebhookOutcomes(integrationId, WEBHOOK_URL, { failure });

            expect(await health()).not.toHaveProperty('lastOutcome');
            expect(
                await userA.clients.fullAuth.integrations.getIntegration({ id: integrationId })
            ).not.toHaveProperty('webhookLastOutcome');
        });
    });

    it('does not change webhook health when an internal error stops a delivery before any request', async () => {
        await seedEvent('health-internal-1');
        vi.spyOn(webhookAccess, 'getIntegrationWebhookDeliverySnapshot').mockRejectedValue(
            new Error('database hiccup')
        );

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ pending: 1 });

        expect(fetchSpy).not.toHaveBeenCalled();

        const record = await stored('health-internal-1');
        const after = await userA.clients.fullAuth.integrations.getIntegrationWebhook({
            id: integrationId,
        });

        expect(record.deliveryState).toBe('pending');
        expect(record.failureReason).toBe('delivery_error');
        expect(after.state).toBe('active');
        expect(after).not.toHaveProperty('lastFailureAt');
        expect(after).not.toHaveProperty('lastFailureReason');
    });

    it('rejects pending and retrying records once contract events are disabled', async () => {
        await seedEvent('dispatch-disabled-pending');
        await seedEvent('dispatch-disabled-retrying');
        await run(
            `MATCH (record:IntegrationEvent {eventId: 'dispatch-disabled-retrying'})
             SET record.attempts = 3, record.failureReason = 'http_500'`
        );

        await userA.clients.fullAuth.integrations.updateIntegration({
            id: integrationId,
            updates: { contractEventsEnabled: false },
        });

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 0,
            pending: 0,
            rejected: 2,
            failed: 0,
        });
        expect(fetchSpy).not.toHaveBeenCalled();

        for (const eventId of ['dispatch-disabled-pending', 'dispatch-disabled-retrying']) {
            const record = await stored(eventId);

            expect(record.deliveryState).toBe('rejected');
            expect(record.failureReason).toBe('disabled');
            expect(record.nextAttemptAt).toBeUndefined();
        }

        // The records stay in the feed.
        const feed = await userA.clients.fullAuth.integrations.getIntegrationEvents({
            id: integrationId,
        });

        expect(feed.records.map(record => record.eventId).sort()).toEqual([
            'dispatch-disabled-pending',
            'dispatch-disabled-retrying',
        ]);

        // Final: a later pass does not pick them up again.
        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ rejected: 0 });
    });

    it('does not deliver records from before a disable after events are enabled again', async () => {
        await seedEvent('dispatch-before-disable');

        await userA.clients.fullAuth.integrations.updateIntegration({
            id: integrationId,
            updates: { contractEventsEnabled: false },
        });
        await new Promise(resolve => setTimeout(resolve, 5));
        await userA.clients.fullAuth.integrations.updateIntegration({
            id: integrationId,
            updates: { contractEventsEnabled: true },
        });
        await new Promise(resolve => setTimeout(resolve, 5));
        await seedEvent('dispatch-after-enable');

        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 1,
            pending: 0,
            rejected: 1,
            failed: 0,
        });
        expect(fetchSpy).toHaveBeenCalledOnce();
        expect(JSON.parse(fetchSpy.mock.calls[0]![1].body).eventId).toBe('dispatch-after-enable');
        expect((await stored('dispatch-before-disable')).failureReason).toBe('disabled');
    });

    describe('configuration changes during a pass', () => {
        const seedThree = async (): Promise<void> => {
            await seedEvent('midpass-1');
            await seedEvent('midpass-2');
            await seedEvent('midpass-3');
        };

        /** Runs `change` once, right after the first delivery of the pass. */
        const changeAfterFirstSend = (change: () => Promise<unknown>): void => {
            let calls = 0;

            fetchSpy.mockImplementation(async () => {
                calls++;
                if (calls === 1) await change();

                return answer(200);
            });
        };

        it('stops sending once contract events are disabled mid-pass', async () => {
            await seedThree();
            changeAfterFirstSend(() =>
                userA.clients.fullAuth.integrations.updateIntegration({
                    id: integrationId,
                    updates: { contractEventsEnabled: false },
                })
            );

            await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
                delivered: 1,
                pending: 0,
                rejected: 2,
                failed: 0,
            });
            expect(fetchSpy).toHaveBeenCalledOnce();
            expect((await stored('midpass-2')).failureReason).toBe('disabled');
            expect((await stored('midpass-3')).failureReason).toBe('disabled');
        });

        it('sends the rest of the pass to a replaced URL', async () => {
            const newUrl = 'https://new.example.com/learncard';

            await seedThree();
            changeAfterFirstSend(() =>
                userA.clients.fullAuth.integrations.setIntegrationWebhook({
                    id: integrationId,
                    webhookUrl: newUrl,
                })
            );

            await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 3 });
            expect(fetchSpy.mock.calls.map(([destination]) => destination)).toEqual([
                WEBHOOK_URL,
                newUrl,
                newUrl,
            ]);
        });

        it('stops sending once the URL is removed mid-pass', async () => {
            await seedThree();
            changeAfterFirstSend(() =>
                userA.clients.fullAuth.integrations.setIntegrationWebhook({
                    id: integrationId,
                    webhookUrl: null,
                })
            );

            await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({
                delivered: 1,
                rejected: 2,
            });
            expect(fetchSpy).toHaveBeenCalledOnce();
            expect((await stored('midpass-2')).failureReason).toBe('no_webhook');
            expect((await stored('midpass-3')).failureReason).toBe('no_webhook');
        });

        it('signs the rest of the pass with a rotated secret', async () => {
            let rotated: string | undefined;

            await seedThree();
            changeAfterFirstSend(async () => {
                rotated = (
                    await userA.clients.fullAuth.integrations.rotateIntegrationWebhookSecret({
                        id: integrationId,
                    })
                ).secret;
            });

            await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 3 });

            const [, request] = fetchSpy.mock.calls[2]!;
            const parts = String(request.headers['X-LearnCard-Signature']).split(',');
            const timestamp = Number(parts[0]!.slice(2));

            expect(rotated).toBeDefined();
            expect(parts[1]).toBe(
                `v1=${signIntegrationWebhookBody({
                    secret: String(rotated),
                    timestamp,
                    body: request.body,
                })}`
            );
        });
    });

    it('does not send a record that another worker holds a lease on', async () => {
        await seedEvent('dispatch-8');
        await run(
            `MATCH (record:IntegrationEvent {eventId: 'dispatch-8'})
             SET record.lease = 'other-worker', record.leaseUntil = $future`,
            { future: new Date(Date.now() + 60_000).toISOString() }
        );

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 0 });
        expect(fetchSpy).not.toHaveBeenCalled();

        // An abandoned lease is taken over once it has expired.
        await run(
            `MATCH (record:IntegrationEvent {eventId: 'dispatch-8'})
             SET record.leaseUntil = '2020-01-01T00:00:00.000Z'`
        );

        await expect(dispatchIntegrationWebhooks()).resolves.toMatchObject({ delivered: 1 });
    });

    it('never sends records of an integration without a webhook', async () => {
        await userA.clients.fullAuth.integrations.setIntegrationWebhook({
            id: integrationId,
            webhookUrl: null,
        });
        await seedEvent('dispatch-9');

        expect((await stored('dispatch-9')).deliveryState).toBe('none');
        await expect(dispatchIntegrationWebhooks()).resolves.toEqual({
            delivered: 0,
            pending: 0,
            rejected: 0,
            failed: 0,
        });
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('logs only fixed strings', async () => {
        await seedEvent('dispatch-10');
        fetchSpy.mockResolvedValue(answer(500));

        await dispatchIntegrationWebhooks();

        const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);

        expect(logged).toContain('integration_events: delivery_pending');
        expect(logged).not.toContain('hooks.example.com');
        expect(logged).not.toContain('whsec');
        expect(logged).not.toContain('dispatch-usera');
    });

    it('gives every integration a share of a pass and caps what one integration can take', async () => {
        const otherId = await userA.clients.fullAuth.integrations.addIntegration({
            name: 'Other',
            whitelistedDomains: [],
        });

        await userA.clients.fullAuth.integrations.setIntegrationWebhook({
            id: otherId,
            webhookUrl: 'https://other.example.com/learncard',
        });

        // Both integrations belong to the contract owner, so every event reaches both.
        for (let index = 0; index < 20; index++) {
            await createIntegrationOnlyEvent({
                id: `fair-${String(index).padStart(2, '0')}`,
                kind: 'contract_retired',
                contractId: 'dispatch-contract',
            });
        }
        await fanOutIntegrationEvents({ limit: 500 });
        await run(
            `MATCH (record:IntegrationEvent {integrationId: $otherId})
             WHERE record.eventId >= 'fair-02' DETACH DELETE record`,
            { otherId }
        );
        // The slow integration's backlog is older, so a plain oldest-first read would fill the batch.
        await run(
            `MATCH (record:IntegrationEvent {integrationId: $integrationId})
             SET record.nextAttemptAt = '2020-01-01T00:00:00.000Z'`,
            { integrationId }
        );
        await run(
            `MATCH (record:IntegrationEvent {integrationId: $otherId})
             SET record.nextAttemptAt = '2021-01-01T00:00:00.000Z'`,
            { otherId }
        );
        fetchSpy.mockImplementation(async destination => {
            if (destination === WEBHOOK_URL) await new Promise(resolve => setTimeout(resolve, 20));

            return answer(200);
        });

        const summary = await dispatchIntegrationWebhooks({ limit: 6 });
        const order = fetchSpy.mock.calls.map(([destination]) =>
            destination === WEBHOOK_URL ? 'slow' : 'other'
        );

        // Round-robin: each integration gets its first record before any gets its second.
        expect(summary.delivered).toBe(6);
        expect(order.slice(0, 4)).toEqual(['slow', 'other', 'slow', 'other']);
        expect(order.filter(name => name === 'other')).toHaveLength(2);

        fetchSpy.mockClear();

        // With a large limit one integration still gets at most 5 records in a pass.
        await dispatchIntegrationWebhooks({ limit: 100 });
        expect(fetchSpy).toHaveBeenCalledTimes(5);
        expect(fetchSpy.mock.calls.every(([destination]) => destination === WEBHOOK_URL)).toBe(
            true
        );
    });
});
