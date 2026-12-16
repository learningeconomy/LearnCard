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
import { getConfiguredSessionRecognitionGrantId } from './scheduleApprovalPolicy';

type RecognitionNotification =
    | { type: 'RECOGNITION_REVIEW_PENDING'; batchId: string }
    | { type: 'RECOGNITION_AUTOMATIC_APPROVALS'; batchId: string }
    | { type: 'RECOGNITION_CLAIM_READY'; draftId: string };

const notificationMessages = {
    RECOGNITION_REVIEW_PENDING: {
        title: 'Badge nomination ready to review',
        body: 'Open LearnCard to review the nomination.',
    },
    RECOGNITION_AUTOMATIC_APPROVALS: {
        title: 'Friday badge nominations approved automatically',
        body: 'Open LearnCard to view the approved nominations.',
    },
    RECOGNITION_CLAIM_READY: {
        title: 'Your badge is ready to claim',
        body: 'Open LearnCard to claim your badge.',
    },
};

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

    const eventId = 'batchId' in event ? event.batchId : event.draftId;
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
        message: notificationMessages[event.type],
        data: {
            metadata:
                'batchId' in event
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

const getNotificationPolicy = (
    batch: RecognitionBatch
): 'tutor' | 'friday' | 'session' | undefined => {
    const {
        RECOGNITION_NOTIFICATION_GRANT_ID: tutorGrantId,
        RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID: tutorLearnerProfileId,
        RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID: fridayGrantId,
    } = environment;

    // A colliding Friday configuration must never bypass the tutor enrollment restriction.
    if (tutorGrantId && batch.grantId === tutorGrantId) {
        const draft = batch.drafts[0];
        if (
            tutorLearnerProfileId &&
            batch.drafts.length === 1 &&
            draft &&
            transformProfileId(draft.recipientProfileId) ===
                transformProfileId(tutorLearnerProfileId)
        ) {
            return 'tutor';
        }
        return undefined;
    }

    // Only the dedicated grant identifies scheduled batches at the authenticated assembly boundary.
    if (fridayGrantId && batch.grantId === fridayGrantId) return 'friday';
    if (batch.grantId === getConfiguredSessionRecognitionGrantId() && batch.drafts.length === 1) {
        return 'session';
    }
    return undefined;
};

/** Returns false when a configured batch still needs its required reviewer notifications. */
export const queueRecognitionReviewPending = async (
    batch: RecognitionBatch,
    domain: string
): Promise<boolean> => {
    const policy = getNotificationPolicy(batch);
    if (!policy) return true;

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
        let delegateAvailable = true;
        try {
            const delegateDid = getRecognitionApprovalDelegate(issuer.did);
            if (delegateDid) {
                const delegate = await getProfileByDid(delegateDid);
                if (delegate?.did === delegateDid) recipients.add(delegate.profileId);
                else delegateAvailable = false;
            }
        } catch {
            delegateAvailable = false;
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
        // Tutor review can proceed once any authorized reviewer has been notified.
        return policy === 'tutor'
            ? queued.some(Boolean)
            : delegateAvailable && queued.every(Boolean);
    } catch {
        console.warn('Recognition review notification identity lookup failed');
        return false;
    }
};

/** The batch ID leads to the signed-in approval list without exposing nominees in push. */
export const queueRecognitionAutomaticApprovalNotice = async (
    batch: RecognitionBatch,
    approvals: readonly RecognitionApproval[],
    domain: string
): Promise<boolean> => {
    if (getNotificationPolicy(batch) !== 'friday' || !approvals.length) return true;

    try {
        const issuer = await getProfileByProfileId(batch.issuerProfileId);
        if (
            !issuer ||
            !isRecognitionControllerDid(issuer.did) ||
            !(await isAuthGrantAssociatedWithProfile(batch.grantId, issuer.profileId))
        ) {
            return false;
        }

        const recipients = new Map(
            batch.drafts.map(draft => [draft.draftId, transformProfileId(draft.recipientProfileId)])
        );
        const hasAutomaticApproval = approvals.some(
            approval =>
                isIdentityBoundRecognitionApproval(approval) &&
                approval.issuerProfileId === issuer.profileId &&
                approval.issuerDid === issuer.did &&
                approval.grantId === batch.grantId &&
                approval.automaticApproval?.batchId === batch.batchId &&
                recipients.get(approval.draftId) === approval.recipientProfileId
        );
        if (!hasAutomaticApproval) return false;

        return await queueOnce(
            { type: 'RECOGNITION_AUTOMATIC_APPROVALS', batchId: batch.batchId },
            domain,
            issuer.profileId,
            issuer.profileId,
            batch.expiresAt
        );
    } catch {
        console.warn('Recognition automatic approval notification identity lookup failed');
        return false;
    }
};

export const queueRecognitionClaimReady = async (
    batch: RecognitionBatch,
    approval: RecognitionApproval,
    domain: string
): Promise<boolean> => {
    if (
        !getNotificationPolicy(batch) ||
        !isIdentityBoundRecognitionApproval(approval) ||
        batch.issuerProfileId !== approval.issuerProfileId ||
        batch.grantId !== approval.grantId ||
        !batch.drafts.some(
            draft =>
                draft.draftId === approval.draftId &&
                transformProfileId(draft.recipientProfileId) === approval.recipientProfileId
        )
    ) {
        return true;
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
            return false;
        }

        return await queueOnce(
            { type: 'RECOGNITION_CLAIM_READY', draftId: approval.draftId },
            domain,
            approval.issuerProfileId,
            approval.recipientProfileId,
            approval.expiresAt
        );
    } catch {
        console.warn('Recognition claim notification identity lookup failed');
        return false;
    }
};
