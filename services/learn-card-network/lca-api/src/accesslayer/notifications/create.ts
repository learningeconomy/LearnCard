import {
    ConsentFlowContractNotificationDataValidator,
    isReferralUpdateNotification,
    type ConsentFlowContractNotificationData,
    type LCNNotification,
} from '@learncard/types';
import { createHash } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { Notifications, ensureManagedCredentialRefreshNotificationIndex } from '.';

export type NotificationCreationResult = {
    created: boolean;
};

const getConnectionPromptId = (notification: LCNNotification): string | undefined => {
    return notification.data?.metadata?.connectionPrompt?.promptId;
};

const getActionableNotificationId = (notification: LCNNotification, promptId: string): string => {
    const recipientDid = notification.to.did;
    const digest = createHash('sha256')
        .update(JSON.stringify([recipientDid, notification.type, promptId]))
        .digest('hex');

    return `connection-prompt:${digest}`;
};

const getCredentialRefreshDeliveryKey = (notification: LCNNotification): string | undefined => {
    const deliveryKey = (notification.data?.metadata as { deliveryKey?: unknown } | undefined)
        ?.deliveryKey;

    return typeof deliveryKey === 'string' && deliveryKey.length > 0 ? deliveryKey : undefined;
};

/** Only managed refresh events opt into delivery-key collapsing. */
export const isManagedCredentialRefreshNotification = (notification: LCNNotification): boolean => {
    if (notification.type === 'CREDENTIAL_REFRESHED') return true;

    const metadata = notification.data?.metadata;

    return (
        notification.type === 'CREDENTIAL_RECEIVED' &&
        metadata?.managedCredentialRefreshInitial === true &&
        typeof metadata.deliveryKey === 'string' &&
        metadata.deliveryKey.length > 0
    );
};

const getCredentialRefreshNotificationId = (
    notification: LCNNotification,
    deliveryKey: string
): string => {
    const recipientDid = notification.to.did;
    const digest = createHash('sha256')
        .update(JSON.stringify([recipientDid, notification.type, deliveryKey]))
        .digest('hex');

    return `credential-refresh:${digest}`;
};

const getContractUpdateNotificationData = (
    notification: LCNNotification
): ConsentFlowContractNotificationData | undefined => {
    const parsed = ConsentFlowContractNotificationDataValidator.safeParse(notification.data);
    return parsed.success ? parsed.data : undefined;
};

const getContractUpdateNotificationId = (
    notification: LCNNotification,
    update: ConsentFlowContractNotificationData
): string => {
    const digest = createHash('sha256')
        .update(JSON.stringify([notification.to.did, update.contractUri, update.toVersion]))
        .digest('hex');

    return `consent-flow-contract-update:${digest}`;
};

/** Persist each revision once so queue retries cannot duplicate its push. */
export const upsertConsentFlowContractUpdateNotification = async (
    notification: LCNNotification
): Promise<NotificationCreationResult | false> => {
    const update = getContractUpdateNotificationData(notification);
    if (!update) return false;

    const notificationId = getContractUpdateNotificationId(notification, update);

    try {
        const result = await Notifications.updateOne(
            { _id: notificationId },
            {
                $setOnInsert: {
                    _id: notificationId,
                    read: update.kind !== 'requires_consent',
                    archived: false,
                    sent: new Date().toISOString(),
                    ...notification,
                },
            },
            { upsert: true }
        );

        return { created: result.upsertedCount === 1 };
    } catch (e) {
        if (
            typeof e === 'object' &&
            e !== null &&
            'code' in e &&
            (e as { code?: unknown }).code === 11000
        ) {
            return { created: false };
        }

        if (isAmbiguousMongoWriteError(e)) throw e;

        console.error(e);
        return false;
    }
};

const isAmbiguousMongoWriteError = (error: unknown): boolean => {
    if (typeof error !== 'object' || error === null) return false;

    const { name, errorLabels } = error as { name?: unknown; errorLabels?: unknown };

    if (
        typeof name === 'string' &&
        (name.startsWith('MongoNetwork') ||
            name === 'MongoOperationTimeoutError' ||
            name === 'MongoWriteConcernError')
    ) {
        return true;
    }

    return (
        Array.isArray(errorLabels) &&
        errorLabels.some(
            label => label === 'RetryableWriteError' || label === 'UnknownTransactionCommitResult'
        )
    );
};

export const isRecognitionNotification = (notification: LCNNotification): boolean =>
    notification.type === 'RECOGNITION_REVIEW_PENDING' ||
    notification.type === 'RECOGNITION_AUTOMATIC_APPROVALS' ||
    notification.type === 'RECOGNITION_CLAIM_READY';

export const createNotification = async (
    notification: LCNNotification
): Promise<NotificationCreationResult | false> => {
    try {
        if (isRecognitionNotification(notification)) {
            const metadata = notification.data?.metadata;
            const eventId =
                notification.type === 'RECOGNITION_CLAIM_READY'
                    ? metadata?.recognitionDraftId
                    : metadata?.recognitionBatchId;
            if (
                !eventId ||
                !metadata ||
                Object.keys(metadata).length !== 1 ||
                Object.keys(notification.data ?? {}).length !== 1
            ) {
                console.warn('recognition.notification.rejected', {
                    type: notification.type,
                    reason: 'invalid_routing_metadata',
                });
                return false;
            }

            // SQS and the originating operation can both retry. The inbox entry and
            // its read state survive re-delivery, and only the first insert pushes.
            const digest = createHash('sha256')
                .update(JSON.stringify([notification.type, notification.to.did, eventId]))
                .digest('hex');
            const notificationId = `recognition:${digest}`;
            const result = await Notifications.updateOne(
                { _id: notificationId },
                {
                    $setOnInsert: {
                        ...notification,
                        _id: notificationId,
                        read: false,
                        archived: false,
                        sent: new Date().toISOString(),
                    },
                },
                { upsert: true }
            );
            return { created: result.upsertedCount === 1 };
        }

        if (notification.type === 'ANNOUNCEMENT') {
            const metadata = notification.data?.metadata;
            if (!metadata?.campaignId || !metadata.campaignCreatedAt) return false;
            // The Mongo _id index arbitrates concurrent deliveries. A dispatch/retry
            // never changes this identity; explicit test sends get their own identity.
            const digest = createHash('sha256')
                .update(
                    JSON.stringify([
                        notification.from,
                        notification.to.did,
                        metadata.campaignId,
                        metadata.campaignCreatedAt,
                        metadata.campaignTestId ?? null,
                    ])
                )
                .digest('hex');
            const result = await Notifications.updateOne(
                { _id: `campaign:${digest}` },
                {
                    $setOnInsert: {
                        ...notification,
                        _id: `campaign:${digest}`,
                        read: false,
                        archived: false,
                        sent: new Date().toISOString(),
                    },
                },
                { upsert: true }
            );
            return { created: result.upsertedCount === 1 };
        }
        if (isReferralUpdateNotification(notification)) {
            const deliveryKey = notification.data?.metadata?.deliveryKey;
            if (typeof deliveryKey !== 'string' || !deliveryKey) return false;
            const digest = createHash('sha256')
                .update(JSON.stringify([notification.to.did, deliveryKey]))
                .digest('hex');
            const notificationId = `contract-referral:${digest}`;
            const result = await Notifications.updateOne(
                { _id: notificationId },
                {
                    $setOnInsert: {
                        ...notification,
                        _id: notificationId,
                        read: false,
                        archived: false,
                    },
                },
                { upsert: true }
            );
            return { created: result.upsertedCount === 1 };
        }
        const promptId = getConnectionPromptId(notification);

        if (!promptId) {
            await Notifications.insertOne({
                _id: uuidv4(),
                read: false,
                archived: false,
                sent: new Date().toISOString(),
                ...notification,
            });

            return { created: true };
        }

        const recipientDid = notification.to.did;
        const result = await Notifications.updateOne(
            {
                'to.did': recipientDid,
                type: notification.type,
                'data.metadata.connectionPrompt.promptId': promptId,
            },
            {
                $setOnInsert: {
                    _id: getActionableNotificationId(notification, promptId),
                    read: false,
                    archived: false,
                    sent: new Date().toISOString(),
                    ...notification,
                },
            },
            { upsert: true }
        );

        return { created: result.upsertedCount === 1 };
    } catch (e) {
        if (
            typeof e === 'object' &&
            e !== null &&
            'code' in e &&
            (e as { code?: unknown }).code === 11000
        ) {
            return { created: false };
        }

        if (isAmbiguousMongoWriteError(e)) throw e;

        console.error(e);
        return false;
    }
};

/**
 * Atomically collapses managed credential refresh deliveries (LC-2117/LC-2136).
 *
 * One record per (recipient DID, type, opaque delivery-window key). Refresh-version
 * events update the window record with the latest opaque metadata and mark it unread;
 * managed initial deliveries are one-shot and never mutate after insertion. A
 * deterministic `_id` plus an internal, partial unique index keeps concurrent first
 * deliveries to one record without constraining unrelated metadata.deliveryKey fields.
 * Only generic translated copy and opaque metadata are stored — never credential
 * subject data. Notifications without a delivery key use the legacy insertion path.
 */
export const upsertCredentialRefreshNotification = async (
    notification: LCNNotification
): Promise<NotificationCreationResult | false> => {
    await ensureManagedCredentialRefreshNotificationIndex();

    const deliveryKey = getCredentialRefreshDeliveryKey(notification);

    if (!deliveryKey) return createNotification(notification);

    try {
        const notificationId = getCredentialRefreshNotificationId(notification, deliveryKey);
        const managedInitial =
            notification.type === 'CREDENTIAL_RECEIVED' &&
            notification.data?.metadata?.managedCredentialRefreshInitial === true;
        const sent = new Date().toISOString();
        const update = managedInitial
            ? {
                  $setOnInsert: {
                      _id: notificationId,
                      read: false,
                      archived: false,
                      sent,
                      ...notification,
                      managedCredentialRefreshDeliveryKey: notificationId,
                  },
              }
            : {
                  $set: {
                      read: false,
                      sent,
                      managedCredentialRefreshDeliveryKey: notificationId,
                      ...(notification.message && { message: notification.message }),
                      ...(notification.data && { data: notification.data }),
                  },
                  $setOnInsert: {
                      _id: notificationId,
                      archived: false,
                      to: notification.to,
                      from: notification.from,
                      type: notification.type,
                  },
              };
        const result = await Notifications.updateOne(
            {
                'to.did': notification.to.did,
                type: notification.type,
                'data.metadata.deliveryKey': deliveryKey,
            },
            update,
            { upsert: true }
        );

        return { created: result.upsertedCount === 1 };
    } catch (e) {
        if (
            typeof e === 'object' &&
            e !== null &&
            'code' in e &&
            (e as { code?: unknown }).code === 11000
        ) {
            return { created: false };
        }

        if (isAmbiguousMongoWriteError(e)) throw e;

        console.error(e);
        return false;
    }
};
