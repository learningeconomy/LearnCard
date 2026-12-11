import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { getDidWeb } from '@learncard/helpers';
import type { LCNNotification } from '@learncard/types';

import { isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getProfileByDid, getProfileByProfileId } from '@accesslayer/profile/read';
import cache from '@cache';
import { environment } from '@environment';
import { addNotificationToQueue } from '@helpers/notifications.helpers';
import { transformProfileId } from '@helpers/profile.helpers';

import {
    isApprovedRecognitionRecipient,
    isIdentityBoundRecognitionApproval,
    type RecognitionApproval,
} from './approvals';
import { getRecognitionApprovalDelegate, isRecognitionControllerDid } from './approvalPolicy';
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
const enqueueWaitMs = 2_000;
const enqueuePollMs = 200;

const queueOnce = async (
    event: RecognitionNotification,
    domain: string,
    issuerProfileId: string,
    recipientProfileId: string,
    expiresAt: string
): Promise<boolean> => {
    const expiresAtMs = Date.parse(expiresAt);
    const remainingSeconds = () => Math.ceil((expiresAtMs - Date.now()) / 1000);
    const ttl = remainingSeconds();
    if (ttl <= 0) return false;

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
        if (!(await redis.set(key, lease, 'EX', Math.min(ttl, deliveryLeaseSeconds), 'NX'))) {
            // A different request may still be queuing the same notice. Only its
            // acknowledgement counts as success, so wait briefly within this request.
            const deadline = Math.min(Date.now() + enqueueWaitMs, expiresAtMs);
            let state = await redis.get(key);
            let waitMs = deadline - Date.now();
            while (state && state !== 'sent' && waitMs > 0) {
                await delay(Math.min(enqueuePollMs, waitMs));
                state = await redis.get(key);
                waitMs = deadline - Date.now();
            }
            return state === 'sent';
        }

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
        return queued;
    } catch {
        console.warn('Recognition notification enqueue failed', event.type);
        return false;
    }
};

const isPilotBatch = (batch: RecognitionBatch): boolean => {
    const { RECOGNITION_NOTIFICATION_GRANT_ID, RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID } =
        environment;
    const draft = batch.drafts[0];
    return Boolean(
        RECOGNITION_NOTIFICATION_GRANT_ID &&
        RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID &&
        batch.grantId === RECOGNITION_NOTIFICATION_GRANT_ID &&
        batch.drafts.length === 1 &&
        draft &&
        transformProfileId(draft.recipientProfileId) ===
            transformProfileId(RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID)
    );
};

export const queueRecognitionReviewPending = async (
    batch: RecognitionBatch,
    domain: string
): Promise<boolean> => {
    if (!isPilotBatch(batch)) return true;

    try {
        const issuer = await getProfileByProfileId(batch.issuerProfileId);
        if (
            !issuer ||
            !isRecognitionControllerDid(issuer.did) ||
            !(await isAuthGrantAssociatedWithProfile(batch.grantId, issuer.profileId))
        ) {
            return false;
        }

        const recipients = new Set([issuer.profileId]);
        try {
            const delegateDid = getRecognitionApprovalDelegate(issuer.did);
            if (delegateDid) {
                const delegate = await getProfileByDid(delegateDid);
                if (delegate?.did === delegateDid) recipients.add(delegate.profileId);
            }
        } catch {
            // An invalid delegate configuration cannot expand the audience.
            console.warn('Recognition approval delegate is unavailable');
        }

        const queued = await Promise.all(
            Array.from(recipients, profileId =>
                queueOnce(
                    { type: 'RECOGNITION_REVIEW_PENDING', batchId: batch.batchId },
                    domain,
                    issuer.profileId,
                    profileId,
                    batch.expiresAt
                )
            )
        );
        // A tutor review can proceed once any authorized reviewer has been notified.
        return queued.some(Boolean);
    } catch {
        console.warn('Recognition review notification identity lookup failed');
        return false;
    }
};

export const queueRecognitionClaimReady = async (
    batch: RecognitionBatch,
    approval: RecognitionApproval,
    domain: string
): Promise<void> => {
    const draft = batch.drafts[0];
    if (
        !isPilotBatch(batch) ||
        !isIdentityBoundRecognitionApproval(approval) ||
        batch.issuerProfileId !== approval.issuerProfileId ||
        batch.grantId !== approval.grantId ||
        draft?.draftId !== approval.draftId ||
        transformProfileId(draft.recipientProfileId) !== approval.recipientProfileId
    ) {
        return;
    }

    try {
        const [issuer, recipient] = await Promise.all([
            getProfileByProfileId(approval.issuerProfileId),
            getProfileByProfileId(approval.recipientProfileId),
        ]);
        if (
            issuer?.did !== approval.issuerDid ||
            !isApprovedRecognitionRecipient(approval, recipient)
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
    } catch {
        console.warn('Recognition claim notification identity lookup failed');
    }
};
