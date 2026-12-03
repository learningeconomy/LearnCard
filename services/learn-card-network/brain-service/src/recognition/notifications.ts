import { createHash, randomUUID } from 'node:crypto';
import { getDidWeb } from '@learncard/helpers';
import type { LCNNotification } from '@learncard/types';

import cache from '@cache';
import { environment } from '@environment';
import { addNotificationToQueue } from '@helpers/notifications.helpers';

import type { RecognitionApproval } from './approvals';
import { getRecognitionApprovalDelegate } from './approvalPolicy';
import type { RecognitionBatch } from './batches';

type RecognitionNotification =
    | { type: 'RECOGNITION_REVIEW_PENDING'; batchId: string }
    | { type: 'RECOGNITION_CLAIM_READY'; draftId: string };

const finishEnqueue = `
    if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
    if tonumber(ARGV[2]) <= 0 then return redis.call('DEL', KEYS[1]) end
    return redis.call('SET', KEYS[1], 'sent', 'EX', ARGV[2])
`;

const deliveryLeaseSeconds = 30;

const queueOnce = async (
    event: RecognitionNotification,
    domain: string,
    issuerProfileId: string,
    recipientProfileId: string,
    expiresAt: string
): Promise<void> => {
    const remainingSeconds = () => Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000);
    const ttl = remainingSeconds();
    if (ttl <= 0) return;

    const isReview = event.type === 'RECOGNITION_REVIEW_PENDING';
    const eventId = isReview ? event.batchId : event.draftId;
    const digest = createHash('sha256')
        .update(JSON.stringify([domain, event.type, eventId, recipientProfileId]))
        .digest('hex');
    const key = `recognitionNotification:v1:${digest}`;
    const lease = randomUUID();
    const redis = cache.redis ?? cache.node;
    const notification: LCNNotification = {
        type: event.type,
        to: { did: getDidWeb(domain, recipientProfileId), profileId: recipientProfileId },
        from: { did: getDidWeb(domain, issuerProfileId), profileId: issuerProfileId },
        message: {
            title: isReview ? 'Badge nomination ready to review' : 'Your badge is ready to claim',
            body: isReview
                ? 'Open LearnCard to review the nomination.'
                : 'Open LearnCard to claim your badge.',
        },
        data: {
            metadata: isReview
                ? { recognitionBatchId: event.batchId }
                : { recognitionDraftId: event.draftId },
        },
    };

    try {
        if (!(await redis.set(key, lease, 'EX', Math.min(ttl, deliveryLeaseSeconds), 'NX'))) return;

        let queued = false;
        try {
            queued = (await addNotificationToQueue(notification)) !== false;
        } finally {
            // A failed attempt releases its lease so a retry of the saved operation may
            // enqueue again. Only the current lease holder may acknowledge or release it.
            await redis.eval(finishEnqueue, 1, key, lease, queued ? remainingSeconds() : 0);
        }

        if (!queued)
            console.warn('Recognition notification queue did not acknowledge delivery', event.type);
    } catch {
        console.warn('Recognition notification enqueue failed', event.type);
    }
};

const isPilotBatch = (batch: RecognitionBatch): boolean => {
    const { RECOGNITION_NOTIFICATION_GRANT_ID, RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID } =
        environment;
    return Boolean(
        RECOGNITION_NOTIFICATION_GRANT_ID &&
        RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID &&
        batch.grantId === RECOGNITION_NOTIFICATION_GRANT_ID &&
        batch.drafts.length === 1 &&
        batch.drafts[0]?.recipientProfileId === RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID
    );
};

export const queueRecognitionReviewPending = async (
    batch: RecognitionBatch,
    domain: string
): Promise<void> => {
    if (!isPilotBatch(batch)) return;

    const recipients = new Set([batch.issuerProfileId]);
    try {
        const delegate = getRecognitionApprovalDelegate(batch.issuerProfileId);
        if (delegate) recipients.add(delegate);
    } catch {
        // An invalid delegate configuration cannot expand the audience.
        console.warn('Recognition approval delegate is unavailable');
    }

    await Promise.all(
        Array.from(recipients, profileId =>
            queueOnce(
                { type: 'RECOGNITION_REVIEW_PENDING', batchId: batch.batchId },
                domain,
                batch.issuerProfileId,
                profileId,
                batch.expiresAt
            )
        )
    );
};

export const queueRecognitionClaimReady = async (
    batch: RecognitionBatch,
    approval: RecognitionApproval,
    domain: string
): Promise<void> => {
    if (
        !isPilotBatch(batch) ||
        batch.issuerProfileId !== approval.issuerProfileId ||
        batch.grantId !== approval.grantId ||
        batch.drafts[0]?.draftId !== approval.draftId ||
        batch.drafts[0]?.recipientProfileId !== approval.recipientProfileId
    ) {
        return;
    }

    await queueOnce(
        { type: 'RECOGNITION_CLAIM_READY', draftId: approval.draftId },
        domain,
        approval.issuerProfileId,
        approval.recipientProfileId,
        approval.expiresAt
    );
};
