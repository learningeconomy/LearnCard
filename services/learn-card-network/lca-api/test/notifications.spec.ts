import { vi } from 'vitest';

import { getUser } from './helpers/getClient';
import { Notifications } from '@accesslayer/notifications';
import * as PushNotifications from '@helpers/pushNotifications.helpers';
import cache from '@cache';
import {
    LCNProfile,
    LCNNotification,
    LCNNotificationTypeEnumValidator,
    LCNNotificationTypeEnum,
} from '@learncard/types';
import { NotificationActionStatusEnumValidator } from '@models';
import { getTestNotification, addMinutesToDate } from './helpers/notifications';
import { NotificationMetaType, NotificationsSortEnumValidator } from 'types/notifications';

import { client } from '@mongo';

let userA: Awaited<ReturnType<typeof getUser>>;
let userB: Awaited<ReturnType<typeof getUser>>;

beforeAll(async () => {
    try {
        await client.connect();
    } catch (error) {
        console.error(error);
    }
});

afterAll(async () => {
    try {
        await client.close();
    } catch (error) {
        console.error(error);
    }
});

describe('Notifications', () => {
    beforeAll(async () => {
        userA = await getUser();
        userB = await getUser('b'.repeat(64));
    });

    beforeEach(async () => {
        await Notifications.deleteMany({});
    });

    describe('Send Notification', () => {
        it('deduplicates concurrent campaign delivery and retries after a lost storage response', async () => {
            const notification: LCNNotification = {
                type: 'ANNOUNCEMENT',
                to: { did: userA.learnCard.id.did() },
                from: userB.learnCard.id.did(),
                message: { title: 'Explore', body: 'Find your next step' },
                data: {
                    metadata: {
                        campaignId: 'pilot-clr',
                        campaignCreatedAt: '2026-01-01T00:00:00Z',
                    },
                },
            };
            const push = vi
                .spyOn(PushNotifications, 'sendPushNotification')
                .mockResolvedValue({ successCount: 1, failureCount: 0, failedTokens: [] });
            try {
                const send = () =>
                    userA.clients.authorizedDidAuth.notifications.sendNotification(notification);
                const results = await Promise.all(Array.from({ length: 10 }, send));
                expect(results.every(Boolean)).toBe(true);
                expect(await Notifications.countDocuments({ type: 'ANNOUNCEMENT' })).toBe(1);
                expect(push).toHaveBeenCalledTimes(1);
                await Notifications.updateOne(
                    { type: 'ANNOUNCEMENT' },
                    { $set: { read: true, archived: true } }
                );
                // A retry after storage succeeded but its HTTP response was lost.
                await expect(send()).resolves.toBe(true);
                expect(push).toHaveBeenCalledTimes(1);
                expect(await Notifications.findOne({ type: 'ANNOUNCEMENT' })).toMatchObject({
                    read: true,
                    archived: true,
                });
                await userA.clients.authorizedDidAuth.notifications.sendNotification({
                    ...notification,
                    data: {
                        metadata: {
                            ...notification.data!.metadata!,
                            campaignTestId: 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',
                        },
                    },
                });
                expect(await Notifications.countDocuments({ type: 'ANNOUNCEMENT' })).toBe(2);
                expect(push).toHaveBeenCalledTimes(2);
            } finally {
                push.mockRestore();
            }
        });

        it('should allow an authorized service to send a notification to a user', async () => {
            await expect(
                userA.clients.authorizedDidAuth.notifications.sendNotification(
                    getTestNotification(userA.learnCard.id.did(), userB.learnCard.id.did())
                )
            ).resolves.not.toThrow();

            await expect(
                userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).resolves.toMatchObject({
                hasMore: false,
                notifications: [
                    getTestNotification(userA.learnCard.id.did(), userB.learnCard.id.did()),
                ],
            });
        });
        it.each([
            ['relaxed', true, false],
            ['expanded_optional', true, false],
            ['requires_consent', false, true],
        ] as const)(
            'stores %s contract updates with the right feed and push policy',
            async (kind, read, shouldPush) => {
                const pushSpy = vi
                    .spyOn(PushNotifications, 'sendPushNotification')
                    .mockResolvedValue({ failureCount: 0, successCount: 0, failedTokens: [] });
                const notification = getTestNotification(
                    userA.learnCard.id.did(),
                    userB.learnCard.id.did(),
                    LCNNotificationTypeEnumValidator.enum.CONSENT_FLOW_CONTRACT_UPDATED,
                    undefined,
                    {
                        contractUri: 'lc:network:contract:policy-test',
                        fromVersion: 1,
                        toVersion: 2,
                        kind,
                        diff: { added: [], removed: [], changed: [] },
                        reviewUrl:
                            'https://learncard.app/consent-flow/review?uri=lc%3Anetwork%3Acontract%3Apolicy-test',
                    }
                );

                try {
                    await expect(
                        userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                    ).resolves.toBe(true);
                    await expect(
                        userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                    ).resolves.toBe(true);

                    expect(
                        await Notifications.findOne({
                            type: LCNNotificationTypeEnumValidator.enum
                                .CONSENT_FLOW_CONTRACT_UPDATED,
                        })
                    ).toMatchObject({ read });
                    await expect(
                        Notifications.countDocuments({
                            type: LCNNotificationTypeEnumValidator.enum
                                .CONSENT_FLOW_CONTRACT_UPDATED,
                        })
                    ).resolves.toBe(1);
                    expect(pushSpy).toHaveBeenCalledTimes(shouldPush ? 1 : 0);
                } finally {
                    pushSpy.mockRestore();
                }
            }
        );
        it('should prevent an unauthorized service to send a notification to a user', async () => {
            await expect(
                userA.clients.fullAuth.notifications.sendNotification(
                    getTestNotification(userA.learnCard.id.did(), userB.learnCard.id.did())
                )
            ).rejects.toThrow();
        });

        it('logs only the notice type and reason when Recognition authorization is rejected', async () => {
            const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            try {
                await expect(
                    userA.clients.authorizedDidAuth.notifications.sendNotification({
                        type: 'RECOGNITION_CLAIM_READY',
                        from: { did: 'did:web:network.example:users:issuer', profileId: 'issuer' },
                        to: {
                            did: 'did:web:network.example:users:recipient',
                            profileId: 'recipient',
                        },
                        message: { body: 'Synthetic private message' },
                        data: {
                            metadata: {
                                recognitionDraftId: '0803e27a-656e-49cf-910d-cd2dbca74fe3',
                            },
                        },
                    })
                ).rejects.toMatchObject({ code: 'FORBIDDEN' });
                expect(warning.mock.calls).toEqual([
                    [
                        'recognition.notification.rejected',
                        { type: 'RECOGNITION_CLAIM_READY', reason: 'invalid_authorization' },
                    ],
                ]);
                await expect(Notifications.countDocuments({})).resolves.toBe(0);
            } finally {
                warning.mockRestore();
            }
        });

        it('reports a definitive failure when durable notification storage fails', async () => {
            const notification = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                undefined,
                {
                    metadata: {
                        connectionPrompt: {
                            promptId: '11111111-1111-4111-8111-111111111111',
                            counterpartProfileId: 'userb',
                        },
                    },
                }
            );
            const insertSpy = vi
                .spyOn(Notifications, 'insertOne')
                .mockRejectedValue(new Error('injected insert failure'));
            const updateSpy = vi
                .spyOn(Notifications, 'updateOne')
                .mockRejectedValue(new Error('injected upsert failure'));
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

            try {
                await expect(
                    userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                ).resolves.toBe(false);
                await expect(Notifications.countDocuments({})).resolves.toBe(0);
            } finally {
                consoleErrorSpy.mockRestore();
                updateSpy.mockRestore();
                insertSpy.mockRestore();
            }
        });

        it('does not definitively reject after an ambiguous Mongo write failure', async () => {
            const notification = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                undefined,
                {
                    metadata: {
                        connectionPrompt: {
                            promptId: '44444444-4444-4444-8444-444444444444',
                            counterpartProfileId: 'userb',
                        },
                    },
                }
            );
            const ambiguousWriteError = Object.assign(
                new Error('connection timed out after sending the write'),
                { name: 'MongoNetworkTimeoutError' }
            );
            const updateSpy = vi
                .spyOn(Notifications, 'updateOne')
                .mockRejectedValue(ambiguousWriteError);
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

            try {
                await expect(
                    userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                ).rejects.toThrow('connection timed out after sending the write');
                await expect(Notifications.countDocuments({})).resolves.toBe(0);
            } finally {
                consoleErrorSpy.mockRestore();
                updateSpy.mockRestore();
            }
        });

        it('accepts durable storage when push fails and retries without another insert or push', async () => {
            const notification = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                undefined,
                {
                    metadata: {
                        connectionPrompt: {
                            promptId: '22222222-2222-4222-8222-222222222222',
                            counterpartProfileId: 'userb',
                        },
                    },
                }
            );
            const pushSpy = vi
                .spyOn(PushNotifications, 'sendPushNotification')
                .mockRejectedValue(new Error('injected push failure'));
            const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

            try {
                await expect(
                    userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                ).resolves.toBe(true);
                await expect(
                    userA.clients.authorizedDidAuth.notifications.sendNotification(notification)
                ).resolves.toBe(true);

                await expect(
                    Notifications.countDocuments({
                        'to.did': userA.learnCard.id.did(),
                        'data.metadata.connectionPrompt.promptId':
                            '22222222-2222-4222-8222-222222222222',
                    })
                ).resolves.toBe(1);
                expect(pushSpy).toHaveBeenCalledTimes(1);
            } finally {
                consoleErrorSpy.mockRestore();
                pushSpy.mockRestore();
            }
        });

        it('deduplicates actionable prompts by recipient and prompt id without changing legacy behavior', async () => {
            const actionable = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                undefined,
                {
                    metadata: {
                        connectionPrompt: {
                            promptId: '33333333-3333-4333-8333-333333333333',
                            counterpartProfileId: 'userb',
                        },
                    },
                }
            );
            const legacy = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED
            );

            await Promise.all([
                userA.clients.authorizedDidAuth.notifications.sendNotification(actionable),
                userA.clients.authorizedDidAuth.notifications.sendNotification(actionable),
            ]);
            await userA.clients.authorizedDidAuth.notifications.sendNotification(legacy);
            await userA.clients.authorizedDidAuth.notifications.sendNotification(legacy);

            await expect(
                Notifications.countDocuments({
                    'data.metadata.connectionPrompt.promptId':
                        '33333333-3333-4333-8333-333333333333',
                })
            ).resolves.toBe(1);
            await expect(
                Notifications.countDocuments({
                    'data.metadata.connectionPrompt.promptId': { $exists: false },
                })
            ).resolves.toBe(2);
        });
    });

    describe('Credential Refresh Notification Collapse', () => {
        const EMPTY_PUSH_RESPONSE = { failureCount: 0, successCount: 0, failedTokens: [] };

        const getRefreshNotification = (
            to: string,
            from: string,
            deliveryKey: string,
            version: number
        ): LCNNotification =>
            getTestNotification(
                to,
                from,
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
                undefined,
                {
                    metadata: {
                        refreshId: 'opaque-refresh-id',
                        version,
                        routeKey: 'opaque-route-key',
                        deliveryKey,
                    },
                }
            );

        const sendRefresh = (deliveryKey: string, version: number) =>
            userA.clients.authorizedDidAuth.notifications.sendNotification(
                getRefreshNotification(
                    userA.learnCard.id.did(),
                    userB.learnCard.id.did(),
                    deliveryKey,
                    version
                )
            );

        let pushSpy: ReturnType<typeof vi.spyOn>;

        beforeEach(() => {
            pushSpy = vi
                .spyOn(PushNotifications, 'sendPushNotification')
                .mockResolvedValue(EMPTY_PUSH_RESPONSE);
        });

        afterEach(() => {
            pushSpy.mockRestore();
        });

        it('creates the notification and pushes on the first delivery in a window', async () => {
            await expect(sendRefresh('window-1', 1)).resolves.toBe(true);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
                })
            ).resolves.toBe(1);
            expect(pushSpy).toHaveBeenCalledTimes(1);

            const stored = await Notifications.findOne({
                type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
            });
            expect(stored?.read).toBe(false);
            expect(stored?.data?.metadata).toMatchObject({ version: 1 });
        });

        it('collapses repeat deliveries in the same window into one unread notification without pushing again', async () => {
            await expect(sendRefresh('window-1', 1)).resolves.toBe(true);

            const first = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications[0];
            expect(first?.read).toBe(false);

            if (first?._id) {
                await userA.clients.fullAuth.notifications.updateNotificationMeta({
                    _id: first._id,
                    meta: { read: true },
                });
            } else {
                expect(first?._id).toBeDefined();
            }

            await expect(sendRefresh('window-1', 2)).resolves.toBe(true);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
                })
            ).resolves.toBe(1);
            expect(pushSpy).toHaveBeenCalledTimes(1);

            const stored = await Notifications.findOne({
                type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
            });
            expect(stored?.read).toBe(false);
            expect(stored?.data?.metadata).toMatchObject({ version: 2 });
        });

        it('creates a new notification and pushes again for a new delivery window', async () => {
            await expect(sendRefresh('window-1', 1)).resolves.toBe(true);
            await expect(sendRefresh('window-2', 2)).resolves.toBe(true);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
                })
            ).resolves.toBe(2);
            expect(pushSpy).toHaveBeenCalledTimes(2);
        });

        it('keeps one record and one push for two concurrent first deliveries', async () => {
            await Promise.all([sendRefresh('window-1', 1), sendRefresh('window-1', 1)]);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED,
                })
            ).resolves.toBe(1);
            expect(pushSpy).toHaveBeenCalledTimes(1);
        });

        it('deduplicates managed initial credential deliveries without changing generic received notifications', async () => {
            const managedInitial = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                undefined,
                {
                    vcUris: ['lc:network:credential:root'],
                    metadata: {
                        managedCredentialRefreshInitial: true,
                        routeKey: 'opaque-route-key',
                        deliveryKey: 'opaque-initial-delivery-key',
                    },
                }
            );
            const genericReceived = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                undefined,
                { vcUris: ['lc:network:credential:legacy'] }
            );

            await Promise.all([
                userA.clients.authorizedDidAuth.notifications.sendNotification(managedInitial),
                userA.clients.authorizedDidAuth.notifications.sendNotification(managedInitial),
            ]);
            await userA.clients.authorizedDidAuth.notifications.sendNotification(genericReceived);
            await userA.clients.authorizedDidAuth.notifications.sendNotification(genericReceived);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                    'data.metadata.managedCredentialRefreshInitial': true,
                })
            ).resolves.toBe(1);
            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                    'data.metadata.managedCredentialRefreshInitial': { $exists: false },
                })
            ).resolves.toBe(2);
            expect(pushSpy).toHaveBeenCalledTimes(3);
        });

        it('records exactly one E2E push attempt per delivery window', async () => {
            vi.stubEnv('IS_E2E_TEST', 'true');
            // Earlier notification cases also write E2E attempts into this cache.
            // Isolate this window-count assertion just as we clean up afterward.
            const previousKeys = await cache.keys('e2e:push-attempt:*');
            if (previousKeys?.length) await cache.delete(previousKeys);

            try {
                await expect(sendRefresh('window-1', 1)).resolves.toBe(true);
                await expect(sendRefresh('window-1', 2)).resolves.toBe(true);

                // Two collapsed deliveries in one window = exactly one push attempt.
                const firstWindowKeys = await cache.keys('e2e:push-attempt:*');
                expect(firstWindowKeys).toHaveLength(1);

                const attempt = JSON.parse((await cache.get(firstWindowKeys![0]!)) as string);
                expect(attempt.type).toBe(
                    LCNNotificationTypeEnumValidator.enum.CREDENTIAL_REFRESHED
                );
                expect(attempt.toDid).toBe(userA.learnCard.id.did());
                expect(attempt.refreshId).toBe('opaque-refresh-id');
                expect(attempt.routeKey).toBe('opaque-route-key');
                expect(attempt.deliveryKey).toBe('window-1');
                expect(attempt.version).toBe(1);
                expect(typeof attempt.at).toBe('string');

                // A new delivery window produces a new push attempt.
                await expect(sendRefresh('window-2', 3)).resolves.toBe(true);

                expect(await cache.keys('e2e:push-attempt:*')).toHaveLength(2);
            } finally {
                vi.unstubAllEnvs();

                const keys = await cache.keys('e2e:push-attempt:*');
                if (keys && keys.length > 0) await cache.delete(keys);
            }
        });

        it('leaves non-refresh notification semantics unchanged', async () => {
            const legacy = getTestNotification(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED
            );

            await expect(
                userA.clients.authorizedDidAuth.notifications.sendNotification(legacy)
            ).resolves.toBe(true);
            await expect(
                userA.clients.authorizedDidAuth.notifications.sendNotification(legacy)
            ).resolves.toBe(true);

            await expect(
                Notifications.countDocuments({
                    type: LCNNotificationTypeEnumValidator.enum.BOOST_ACCEPTED,
                })
            ).resolves.toBe(2);
            expect(pushSpy).toHaveBeenCalledTimes(2);
        });
    });

    describe('Update Notification Meta', () => {
        it('should allow you to mark a notification as read', async () => {
            // Send 2 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            const notification = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications[0];

            if (notification?._id) {
                expect(notification.read).toBe(false);
                await userA.clients.fullAuth.notifications.updateNotificationMeta({
                    _id: notification._id,
                    meta: { read: true },
                });
                expect(
                    (
                        await userA.clients.fullAuth.notifications.notifications({
                            options: { limit: 5 },
                        })
                    ).notifications[0]?.read
                ).toBe(true);
            } else {
                expect(notification?._id).toBeDefined();
            }
        });

        it('should allow you to mark a notification as archived', async () => {
            // Send 2 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            const notification = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications[0];
            if (notification?._id) {
                expect(notification.archived).toBe(false);
                await userA.clients.fullAuth.notifications.updateNotificationMeta({
                    _id: notification._id,
                    meta: { archived: true },
                });
                expect(
                    (
                        await userA.clients.fullAuth.notifications.notifications({
                            options: { limit: 5 },
                        })
                    ).notifications[0]?.archived
                ).toBe(true);
            } else {
                expect(notification?._id).toBeDefined();
            }
        });

        it('should allow you to update the actionStatus of a notification', async () => {
            // Send 2 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            const notification = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications[0];
            if (notification?._id) {
                expect(notification.actionStatus).toBeUndefined();
                await userA.clients.fullAuth.notifications.updateNotificationMeta({
                    _id: notification._id,
                    meta: { actionStatus: NotificationActionStatusEnumValidator.enum.COMPLETED },
                });
                expect(
                    (
                        await userA.clients.fullAuth.notifications.notifications({
                            options: { limit: 5 },
                        })
                    ).notifications[0]?.actionStatus
                ).toBe(NotificationActionStatusEnumValidator.enum.COMPLETED);
            } else {
                expect(notification?._id).toBeDefined();
            }
        });
    });

    describe('Mark all notifications read', () => {
        it('should allow you to mark all notifications for a user as read', async () => {
            // Send 2 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            const notifications = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications;

            // check if notification is not read initially
            notifications.forEach(notification => {
                expect(notification.read).toBe(false);
            });

            //Mark all notifications as read
            await userA.clients.fullAuth.notifications.markAllNotificationsRead();

            const readNotifications = (
                await userA.clients.fullAuth.notifications.notifications({ options: { limit: 5 } })
            ).notifications;

            // check if notification are read
            readNotifications.forEach(notification => {
                expect(notification.read).toBe(true);
            });
        });
    });

    describe('Get Notifications', () => {
        it('should allow you to get a list of your notifications', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);
            // Mark 1 as read & archived
            await updateSomeNotifications(userA, { read: true, archived: true }, 1);
            // Send 1 Notification to userB from userA
            await sendTestNotifications(userB.learnCard.id.did(), userA.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                    })
                ).notifications
            ).toHaveLength(4);

            expect(
                (
                    await userB.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                    })
                ).notifications
            ).toHaveLength(1);
        });

        it('should support retrieving notifications sent to a DID in the "to.did" field', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(
                { displayName: 'usera', profileId: 'usera', did: userA.learnCard.id.did() },
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                ]
            );

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                    })
                ).notifications
            ).toHaveLength(4);
        });

        it('should allow you to sort notifications CHRONOLOGICAL', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                ],
                true
            );

            const notifications = (
                await userA.clients.fullAuth.notifications.notifications({
                    options: { limit: 5, sort: NotificationsSortEnumValidator.enum.CHRONOLOGICAL },
                })
            ).notifications;

            if (
                notifications[0]?.sent &&
                notifications[1]?.sent &&
                notifications[2]?.sent &&
                notifications[3]?.sent
            ) {
                expect(
                    new Date(notifications[0]?.sent).getTime() -
                        new Date(notifications[1]?.sent).getTime()
                ).toBeLessThan(0);

                expect(
                    new Date(notifications[1]?.sent).getTime() -
                        new Date(notifications[2]?.sent).getTime()
                ).toBeLessThan(0);

                expect(
                    new Date(notifications[2]?.sent).getTime() -
                        new Date(notifications[3]?.sent).getTime()
                ).toBeLessThan(0);
            } else {
                notifications.forEach(n => expect(n?.sent).toBeDefined());
            }
        });

        it('should allow you to sort notifications REVERSE_CHRONOLOGICAL', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                ],
                true
            );

            const notifications = (
                await userA.clients.fullAuth.notifications.notifications({
                    options: {
                        limit: 5,
                        sort: NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL,
                    },
                })
            ).notifications;

            if (
                notifications[0]?.sent &&
                notifications[1]?.sent &&
                notifications[2]?.sent &&
                notifications[3]?.sent
            ) {
                expect(
                    new Date(notifications[0]?.sent).getTime() -
                        new Date(notifications[1]?.sent).getTime()
                ).toBeGreaterThan(0);

                expect(
                    new Date(notifications[1]?.sent).getTime() -
                        new Date(notifications[2]?.sent).getTime()
                ).toBeGreaterThan(0);

                expect(
                    new Date(notifications[2]?.sent).getTime() -
                        new Date(notifications[3]?.sent).getTime()
                ).toBeGreaterThan(0);
            } else {
                notifications.forEach(n => expect(n?.sent).toBeDefined());
            }
        });

        it('should allow you to paginate notifications, REVERSE_CHRONOLOGICAL', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_REQUEST,
                ],
                true
            );

            const paginatedResults = await userA.clients.fullAuth.notifications.notifications({
                options: {
                    limit: 3,
                    sort: NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL,
                },
            });

            expect(paginatedResults.notifications).toHaveLength(3);
            expect(paginatedResults.hasMore).toBe(true);
            expect(paginatedResults.cursor).toBeDefined();

            const secondPaginationResults =
                await userA.clients.fullAuth.notifications.notifications({
                    options: {
                        limit: 3,
                        sort: NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL,
                        cursor: paginatedResults.cursor,
                    },
                });

            expect(secondPaginationResults.notifications).toHaveLength(3);
            expect(secondPaginationResults.hasMore).toBe(true);
            expect(secondPaginationResults.cursor).toBeDefined();

            const thirdPaginationResults = await userA.clients.fullAuth.notifications.notifications(
                {
                    options: {
                        limit: 3,
                        sort: NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL,
                        cursor: secondPaginationResults.cursor,
                    },
                }
            );

            expect(thirdPaginationResults.notifications).toHaveLength(2);
            expect(thirdPaginationResults.hasMore).toBe(false);
            expect(thirdPaginationResults.cursor).toBeDefined();
        });

        it('should allow you to paginate notifications, CHRONOLOGICAL', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                    LCNNotificationTypeEnumValidator.enum.PRESENTATION_REQUEST,
                ],
                true
            );

            const paginatedResults = await userA.clients.fullAuth.notifications.notifications({
                options: {
                    limit: 3,
                    sort: NotificationsSortEnumValidator.enum.CHRONOLOGICAL,
                },
            });

            expect(paginatedResults.notifications).toHaveLength(3);
            expect(paginatedResults.hasMore).toBe(true);
            expect(paginatedResults.cursor).toBeDefined();

            const secondPaginationResults =
                await userA.clients.fullAuth.notifications.notifications({
                    options: {
                        limit: 3,
                        sort: NotificationsSortEnumValidator.enum.CHRONOLOGICAL,
                        cursor: paginatedResults.cursor,
                    },
                });

            expect(secondPaginationResults.notifications).toHaveLength(3);
            expect(secondPaginationResults.hasMore).toBe(true);
            expect(secondPaginationResults.cursor).toBeDefined();

            const thirdPaginationResults = await userA.clients.fullAuth.notifications.notifications(
                {
                    options: {
                        limit: 3,
                        sort: NotificationsSortEnumValidator.enum.CHRONOLOGICAL,
                        cursor: secondPaginationResults.cursor,
                    },
                }
            );

            expect(thirdPaginationResults.notifications).toHaveLength(2);
            expect(thirdPaginationResults.hasMore).toBe(false);
            expect(thirdPaginationResults.cursor).toBeDefined();
        });

        it('should allow you to filter your notifications by type', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);
            // Mark 1 as read & archived
            await updateSomeNotifications(userA, { read: true, archived: true }, 1);
            // Send 1 Notification to userB from userA
            await sendTestNotifications(userB.learnCard.id.did(), userA.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST },
                    })
                ).notifications
            ).toHaveLength(2);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { type: LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED },
                    })
                ).notifications
            ).toHaveLength(1);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: {
                            type: LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                        },
                    })
                ).notifications
            ).toHaveLength(1);
        });

        it('should allow you to filter your notifications by read', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);
            // Mark 1 as read & archived
            await updateSomeNotifications(userA, { read: true, archived: true }, 1);
            // Send 1 Notification to userB from userA
            await sendTestNotifications(userB.learnCard.id.did(), userA.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { read: false },
                    })
                ).notifications
            ).toHaveLength(3);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { read: true },
                    })
                ).notifications
            ).toHaveLength(1);
        });

        it('should allow you to filter your notifications by archived', async () => {
            // Send 4 Notifications to userA from userB
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);
            // Mark 1 as read & archived
            await updateSomeNotifications(userA, { read: true, archived: true }, 1);
            // Send 1 Notification to userB from userA
            await sendTestNotifications(userB.learnCard.id.did(), userA.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { archived: false },
                    })
                ).notifications
            ).toHaveLength(3);

            expect(
                (
                    await userA.clients.fullAuth.notifications.notifications({
                        options: { limit: 5 },
                        filters: { archived: true },
                    })
                ).notifications
            ).toHaveLength(1);
        });
    });

    describe('Query Notifications', () => {
        it('should allow querying notifications by type', async () => {
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            ]);

            const connectionRequests =
                await userA.clients.fullAuth.notifications.queryNotifications({
                    query: { type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST },
                });
            expect(connectionRequests.notifications).toHaveLength(2);

            const boostReceived = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { type: LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED },
            });
            expect(boostReceived.notifications).toHaveLength(1);

            const credentialReceived =
                await userA.clients.fullAuth.notifications.queryNotifications({
                    query: { type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED },
                });
            expect(credentialReceived.notifications).toHaveLength(1);
        });

        it('should allow querying notifications by data.vcUris', async () => {
            const vcUri1 = 'urn:lc:vc:test-credential-1';
            const vcUri2 = 'urn:lc:vc:test-credential-2';

            // Send notifications with vcUris in data
            await sendTestNotificationWithData(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                { vcUris: [vcUri1] }
            );
            await sendTestNotificationWithData(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                { vcUris: [vcUri2] }
            );
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            // Query by specific vcUri
            const result1 = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'data.vcUris': vcUri1 },
            });
            expect(result1.notifications).toHaveLength(1);
            expect(result1.notifications[0]?.type).toBe(
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED
            );

            const result2 = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'data.vcUris': vcUri2 },
            });
            expect(result2.notifications).toHaveLength(1);
            expect(result2.notifications[0]?.type).toBe(
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED
            );

            // Query with non-existent vcUri should return empty
            const noResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'data.vcUris': 'urn:lc:vc:non-existent' },
            });
            expect(noResults.notifications).toHaveLength(0);
        });

        it('should allow querying notifications by from.did', async () => {
            // Send notifications from different users
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            // Query by from.did
            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'from.did': userB.learnCard.id.did() },
            });
            expect(result.notifications).toHaveLength(2);
            result.notifications.forEach(n => {
                expect(n.from.did).toBe(userB.learnCard.id.did());
            });
        });

        it('should allow querying notifications by from.profileId', async () => {
            const fromProfile = {
                displayName: 'Test User B',
                profileId: 'test-profile-b',
                did: userB.learnCard.id.did(),
            };

            await sendTestNotifications(userA.learnCard.id.did(), fromProfile, [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'from.profileId': 'test-profile-b' },
            });
            expect(result.notifications).toHaveLength(2);
        });

        it('should allow querying notifications by read status', async () => {
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            ]);

            // Mark one as read
            await updateSomeNotifications(userA, { read: true }, 1);

            const unreadResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { read: false },
            });
            expect(unreadResults.notifications).toHaveLength(2);

            const readResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { read: true },
            });
            expect(readResults.notifications).toHaveLength(1);
        });

        it('should allow querying notifications by archived status', async () => {
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            ]);

            // Archive one
            await updateSomeNotifications(userA, { archived: true }, 1);

            const unarchivedResults = await userA.clients.fullAuth.notifications.queryNotifications(
                {
                    query: { archived: false },
                }
            );
            expect(unarchivedResults.notifications).toHaveLength(2);

            const archivedResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { archived: true },
            });
            expect(archivedResults.notifications).toHaveLength(1);
        });

        it('should allow querying notifications by actionStatus', async () => {
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            ]);

            // Mark one as completed
            await updateSomeNotifications(
                userA,
                { actionStatus: NotificationActionStatusEnumValidator.enum.COMPLETED },
                1
            );

            const completedResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { actionStatus: NotificationActionStatusEnumValidator.enum.COMPLETED },
            });
            expect(completedResults.notifications).toHaveLength(1);
        });

        it('should allow combining multiple query filters', async () => {
            const vcUri = 'urn:lc:vc:combined-test';

            await sendTestNotificationWithData(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                { vcUris: [vcUri] }
            );
            await sendTestNotificationWithData(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
                { vcUris: [vcUri] }
            );
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
            ]);

            // Query with multiple filters
            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: {
                    type: LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                    'data.vcUris': vcUri,
                },
            });
            expect(result.notifications).toHaveLength(1);
            expect(result.notifications[0]?.type).toBe(
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED
            );
        });

        it('should support pagination', async () => {
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                ],
                true
            );

            // First page
            const page1 = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST },
                options: { limit: 2 },
            });
            expect(page1.notifications).toHaveLength(2);
            expect(page1.hasMore).toBe(true);
            expect(page1.cursor).toBeDefined();

            // Second page
            const page2 = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST },
                options: { limit: 2, cursor: page1.cursor },
            });
            expect(page2.notifications).toHaveLength(2);
            expect(page2.hasMore).toBe(true);

            // Third page
            const page3 = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { type: LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST },
                options: { limit: 2, cursor: page2.cursor },
            });
            expect(page3.notifications).toHaveLength(1);
            expect(page3.hasMore).toBe(false);
        });

        it('should support sorting CHRONOLOGICAL', async () => {
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                ],
                true
            );

            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: {},
                options: { limit: 10, sort: NotificationsSortEnumValidator.enum.CHRONOLOGICAL },
            });

            expect(result.notifications).toHaveLength(3);
            if (result.notifications[0]?.sent && result.notifications[2]?.sent) {
                expect(new Date(result.notifications[0].sent).getTime()).toBeLessThan(
                    new Date(result.notifications[2].sent).getTime()
                );
            }
        });

        it('should support sorting REVERSE_CHRONOLOGICAL', async () => {
            await sendTestNotifications(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                [
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                    LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                ],
                true
            );

            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: {},
                options: {
                    limit: 10,
                    sort: NotificationsSortEnumValidator.enum.REVERSE_CHRONOLOGICAL,
                },
            });

            expect(result.notifications).toHaveLength(3);
            if (result.notifications[0]?.sent && result.notifications[2]?.sent) {
                expect(new Date(result.notifications[0].sent).getTime()).toBeGreaterThan(
                    new Date(result.notifications[2].sent).getTime()
                );
            }
        });

        it('should only return notifications for the authenticated user (security)', async () => {
            // Send notifications to both users
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);
            await sendTestNotifications(userB.learnCard.id.did(), userA.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.PRESENTATION_RECEIVED,
                LCNNotificationTypeEnumValidator.enum.CONNECTION_ACCEPTED,
            ]);

            // UserA should only see their own notifications
            const userAResults = await userA.clients.fullAuth.notifications.queryNotifications({
                query: {},
            });
            expect(userAResults.notifications).toHaveLength(2);
            userAResults.notifications.forEach(n => {
                expect(n.to.did).toBe(userA.learnCard.id.did());
            });

            // UserB should only see their own notifications
            const userBResults = await userB.clients.fullAuth.notifications.queryNotifications({
                query: {},
            });
            expect(userBResults.notifications).toHaveLength(3);
            userBResults.notifications.forEach(n => {
                expect(n.to.did).toBe(userB.learnCard.id.did());
            });
        });

        it('should not allow querying other users notifications even with explicit to.did filter', async () => {
            // Send notifications to userA
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
                LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED,
            ]);

            // UserB tries to query userA's notifications - should return empty
            // The server should enforce to.did = authenticated user regardless of query
            const result = await userB.clients.fullAuth.notifications.queryNotifications({
                query: {},
            });

            // Should return 0 because userB has no notifications
            expect(result.notifications).toHaveLength(0);
        });

        it('should return empty array for queries with no matches', async () => {
            await sendTestNotifications(userA.learnCard.id.did(), userB.learnCard.id.did(), [
                LCNNotificationTypeEnumValidator.enum.CONNECTION_REQUEST,
            ]);

            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { type: LCNNotificationTypeEnumValidator.enum.BOOST_RECEIVED },
            });
            expect(result.notifications).toHaveLength(0);
            expect(result.hasMore).toBe(false);
        });

        it('should allow querying with limit of 1 for single result lookup', async () => {
            const vcUri = 'urn:lc:vc:single-lookup';

            await sendTestNotificationWithData(
                userA.learnCard.id.did(),
                userB.learnCard.id.did(),
                LCNNotificationTypeEnumValidator.enum.CREDENTIAL_RECEIVED,
                { vcUris: [vcUri] }
            );

            const result = await userA.clients.fullAuth.notifications.queryNotifications({
                query: { 'data.vcUris': vcUri },
                options: { limit: 1 },
            });

            expect(result.notifications).toHaveLength(1);
            expect(result.notifications[0]?.data?.vcUris).toContain(vcUri);
        });
    });
});

export const updateSomeNotifications = async (
    user: Awaited<ReturnType<typeof getUser>>,
    meta: NotificationMetaType,
    count: number
) => {
    for (let x = 0; x < count; x++) {
        const notification = (
            await user.clients.fullAuth.notifications.notifications({ options: { limit: 100 } })
        ).notifications[x];
        if (notification?._id) {
            await user.clients.fullAuth.notifications.updateNotificationMeta({
                _id: notification._id,
                meta,
            });
        }
    }
};

export const sendTestNotifications = async (
    to: string | LCNProfile,
    from: string | LCNProfile,
    types: LCNNotificationTypeEnum[],
    addMinuteSeparatedTimestamps: boolean = false
) => {
    // Send 4 Notifications to userA from userB
    await Promise.all(
        types.map(async (t, index) => {
            const sent = addMinuteSeparatedTimestamps
                ? addMinutesToDate(new Date(), index).toISOString()
                : undefined;
            return await userA.clients.authorizedDidAuth.notifications.sendNotification(
                getTestNotification(to, from, t, sent)
            );
        })
    );
};

export const sendTestNotificationWithData = async (
    to: string | LCNProfile,
    from: string | LCNProfile,
    type: LCNNotificationTypeEnum,
    data: { vcUris?: string[]; vpUris?: string[]; metadata?: Record<string, unknown> }
) => {
    return await userA.clients.authorizedDidAuth.notifications.sendNotification(
        getTestNotification(to, from, type, undefined, data)
    );
};
