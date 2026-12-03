import Redis from 'ioredis-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueue, environment } = vi.hoisted(() => ({
    enqueue: vi.fn(),
    environment: {
        RECOGNITION_NOTIFICATION_GRANT_ID: undefined as string | undefined,
        RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID: undefined as string | undefined,
        RECOGNITION_APPROVAL_DELEGATES: undefined as string | undefined,
    },
}));

vi.mock('@cache', () => ({ default: { node: undefined } }));
vi.mock('@environment', () => ({ environment }));
vi.mock('@helpers/notifications.helpers', () => ({ addNotificationToQueue: enqueue }));

import cache from '@cache';
import type { RecognitionApproval } from './approvals';
import type { RecognitionBatch } from './batches';
import { queueRecognitionClaimReady, queueRecognitionReviewPending } from './notifications';

const domain = 'network.example.test';
const grantId = '6761d90d-b0fb-4b7c-a0dc-a4087defa740';
const draftId = '46314cee-7e72-4ea0-97fb-ea8c6000ff69';
const issuerProfileId = 'provider';
const recipientProfileId = 'learner';
const expiresAt = new Date(Date.now() + 300_000).toISOString();
const draft = {
    draftId,
    grantId,
    issuerProfileId,
    recipientProfileId,
    boostId: '5d6beb1f-d8c8-4026-9cb5-6e0b74c16b25',
    expiresAt,
    evidenceRefs: ['Private synthetic criterion'],
};
const batch: RecognitionBatch = {
    batchId: 'a'.repeat(64),
    grantId,
    issuerProfileId,
    expiresAt,
    drafts: [draft],
};
const approval: RecognitionApproval = {
    draftId,
    grantId,
    issuerProfileId,
    recipientProfileId,
    approverProfileId: issuerProfileId,
    boostUri: 'lc:network:synthetic',
    templateDigest: 'template',
    reviewDigest: 'review',
    evidenceRefs: draft.evidenceRefs,
    signingAuthority: {
        endpoint: 'https://signer.example.test',
        name: 'pilot',
        did: 'did:key:synthetic',
    },
    challenge: 'recognition-v1.private-challenge',
    requestId: 'private-request',
    expiresAt,
};

cache.node = new Redis();

beforeEach(async () => {
    await cache.node.flushall();
    enqueue.mockReset().mockResolvedValue(true);
    environment.RECOGNITION_NOTIFICATION_GRANT_ID = grantId;
    environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID = recipientProfileId;
    environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({ [issuerProfileId]: 'reviewer' });
});

describe('Recognition pilot notifications', () => {
    it('keeps other grants and multi-draft batches out of Notifications', async () => {
        environment.RECOGNITION_NOTIFICATION_GRANT_ID = undefined;
        await queueRecognitionReviewPending(batch, domain);
        await queueRecognitionClaimReady(batch, approval, domain);
        environment.RECOGNITION_NOTIFICATION_GRANT_ID = 'other-grant';
        await queueRecognitionReviewPending(batch, domain);
        await queueRecognitionClaimReady(batch, approval, domain);
        environment.RECOGNITION_NOTIFICATION_GRANT_ID = grantId;
        const multiDraft = { ...batch, drafts: [draft, { ...draft, draftId: 'second' }] };
        await queueRecognitionReviewPending(multiDraft, domain);
        await queueRecognitionClaimReady(multiDraft, approval, domain);

        expect(enqueue).not.toHaveBeenCalled();
    });

    it('silences missing and mismatched learner enrollment even when the grant matches', async () => {
        environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID = undefined;
        await queueRecognitionReviewPending(batch, domain);
        await queueRecognitionClaimReady(batch, approval, domain);

        environment.RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID = 'another-learner';
        await queueRecognitionReviewPending(batch, domain);
        await queueRecognitionClaimReady(batch, approval, domain);

        expect(enqueue).not.toHaveBeenCalled();
    });

    it('notifies only the owner and configured delegate once per persisted batch', async () => {
        await Promise.all([
            queueRecognitionReviewPending(batch, domain),
            queueRecognitionReviewPending(batch, domain),
        ]);
        await queueRecognitionReviewPending(batch, domain);

        expect(enqueue).toHaveBeenCalledTimes(2);
        expect(enqueue.mock.calls.map(([item]) => item.to.profileId).sort()).toEqual([
            'provider',
            'reviewer',
        ]);
        for (const [item] of enqueue.mock.calls) {
            expect(item).toMatchObject({
                type: 'RECOGNITION_REVIEW_PENDING',
                from: { profileId: 'provider' },
            });
            expect(item.data).toEqual({ metadata: { recognitionBatchId: batch.batchId } });
        }
    });

    it('binds the claim-ready notice to the approved recipient and exposes only its draft ID', async () => {
        await queueRecognitionClaimReady(
            batch,
            { ...approval, recipientProfileId: 'other' },
            domain
        );
        await queueRecognitionClaimReady(batch, approval, domain);
        await queueRecognitionClaimReady(batch, approval, domain);

        expect(enqueue).toHaveBeenCalledOnce();
        const item = enqueue.mock.calls[0]?.[0];
        expect(item).toMatchObject({
            type: 'RECOGNITION_CLAIM_READY',
            to: { profileId: 'learner' },
            from: { profileId: 'provider' },
        });
        expect(item.data).toEqual({ metadata: { recognitionDraftId: draftId } });
        expect(JSON.stringify(item)).not.toContain(approval.challenge);
        expect(JSON.stringify(item)).not.toContain(draft.evidenceRefs[0]);
    });

    it('retries a failed enqueue without duplicating a successful destination', async () => {
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        enqueue.mockImplementationOnce(async () => {
            throw new Error('queue connection failed');
        });

        try {
            await queueRecognitionReviewPending(batch, domain);
            await queueRecognitionReviewPending(batch, domain);
            await queueRecognitionReviewPending(batch, domain);
            expect(enqueue).toHaveBeenCalledTimes(3);
            const destinations = enqueue.mock.calls.map(([item]) => item.to.profileId);
            expect(new Set(destinations)).toEqual(new Set(['provider', 'reviewer']));
            expect(log).toHaveBeenCalledTimes(1);
        } finally {
            log.mockRestore();
        }
    });
});
