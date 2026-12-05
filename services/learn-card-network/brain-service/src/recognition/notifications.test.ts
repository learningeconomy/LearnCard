import Redis from 'ioredis-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { enqueue, environment } = vi.hoisted(() => ({
    enqueue: vi.fn(),
    environment: {
        RECOGNITION_NOTIFICATION_GRANT_ID: undefined as string | undefined,
        RECOGNITION_NOTIFICATION_LEARNER_PROFILE_ID: undefined as string | undefined,
        RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID: undefined as string | undefined,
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
    environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = undefined;
    environment.RECOGNITION_APPROVAL_DELEGATES = JSON.stringify({ [issuerProfileId]: 'reviewer' });
});

describe('Tutor Recognition pilot notifications', () => {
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
            await expect(queueRecognitionReviewPending(batch, domain)).resolves.toBe(true);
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

const fridayGrantId = 'd35cbdd9-5dc4-46a0-b217-8d5cf389a6e4';
const secondDraftId = '2174cb2a-ddeb-4f90-b64c-c780a0f98495';
const fridayBatch: RecognitionBatch = {
    ...batch,
    batchId: 'b'.repeat(64),
    grantId: fridayGrantId,
    drafts: [
        { ...draft, grantId: fridayGrantId },
        {
            ...draft,
            grantId: fridayGrantId,
            draftId: secondDraftId,
            recipientProfileId: 'colleague',
        },
    ],
};

describe('Friday Recognition notifications', () => {
    it('requires the exact configured Friday grant', async () => {
        const fridayApproval = { ...approval, grantId: fridayGrantId };
        await queueRecognitionReviewPending(fridayBatch, domain);
        await queueRecognitionClaimReady(fridayBatch, fridayApproval, domain);

        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = 'another-grant';
        await queueRecognitionReviewPending(fridayBatch, domain);
        await queueRecognitionClaimReady(fridayBatch, fridayApproval, domain);

        expect(enqueue).not.toHaveBeenCalled();
    });

    it('keeps tutor enrollment required if the configurations use the same grant', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = grantId;
        const nonEnrolled = { ...draft, recipientProfileId: 'colleague' };
        await queueRecognitionReviewPending({ ...batch, drafts: [nonEnrolled] }, domain);
        await queueRecognitionClaimReady(
            { ...batch, drafts: [nonEnrolled] },
            { ...approval, recipientProfileId: 'colleague' },
            domain
        );
        await queueRecognitionReviewPending(
            { ...batch, drafts: [draft, { ...nonEnrolled, draftId: secondDraftId }] },
            domain
        );

        expect(enqueue).not.toHaveBeenCalled();
    });

    it('notifies the authorized reviewers once for a multi-recipient batch', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = fridayGrantId;
        await Promise.all([
            queueRecognitionReviewPending(fridayBatch, domain),
            queueRecognitionReviewPending(fridayBatch, domain),
        ]);
        await queueRecognitionReviewPending(fridayBatch, domain);

        const notifications = enqueue.mock.calls.map(([item]) => item);
        expect(notifications.map(item => item.to.profileId).sort()).toEqual([
            'provider',
            'reviewer',
        ]);
        for (const item of notifications) {
            expect(item.type).toBe('RECOGNITION_REVIEW_PENDING');
            expect(item.data).toEqual({ metadata: { recognitionBatchId: fridayBatch.batchId } });
        }
    });

    it('reports a failed reviewer enqueue so the saved Friday batch can be retried', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = fridayGrantId;
        const log = vi.spyOn(console, 'warn').mockImplementation(() => {});
        enqueue.mockResolvedValueOnce(false);

        try {
            await expect(queueRecognitionReviewPending(fridayBatch, domain)).resolves.toBe(false);
            await expect(queueRecognitionReviewPending(fridayBatch, domain)).resolves.toBe(true);
            await expect(queueRecognitionReviewPending(fridayBatch, domain)).resolves.toBe(true);
            expect(enqueue).toHaveBeenCalledTimes(3);
        } finally {
            log.mockRestore();
        }
    });

    it('distinguishes an in-progress Friday enqueue from an acknowledged one', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = fridayGrantId;
        let finish: (() => void) | undefined;
        const pending = new Promise<void>(resolve => {
            finish = resolve;
        });
        // The local E2E notification sentinel does not return a value on success.
        enqueue.mockResolvedValue(undefined).mockImplementationOnce(() => pending);

        const first = queueRecognitionReviewPending(fridayBatch, domain);
        try {
            await vi.waitFor(() => expect(enqueue).toHaveBeenCalledTimes(2));
            await expect(queueRecognitionReviewPending(fridayBatch, domain)).resolves.toBe(false);
        } finally {
            finish?.();
        }
        await expect(first).resolves.toBe(true);
        await expect(queueRecognitionReviewPending(fridayBatch, domain)).resolves.toBe(true);
        expect(enqueue).toHaveBeenCalledTimes(2);
    });

    it('notifies only the approved batch members without including private evidence', async () => {
        environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID = fridayGrantId;
        const fridayApproval = { ...approval, grantId: fridayGrantId };
        const secondApproval = {
            ...fridayApproval,
            draftId: secondDraftId,
            recipientProfileId: 'colleague',
        };
        await queueRecognitionClaimReady(fridayBatch, approval, domain);
        await queueRecognitionClaimReady(
            fridayBatch,
            { ...secondApproval, issuerProfileId: 'another-provider' },
            domain
        );
        await queueRecognitionClaimReady(
            fridayBatch,
            { ...fridayApproval, recipientProfileId: 'colleague' },
            domain
        );
        await queueRecognitionClaimReady(fridayBatch, secondApproval, domain);
        await queueRecognitionClaimReady(fridayBatch, secondApproval, domain);

        expect(enqueue).toHaveBeenCalledOnce();
        expect(enqueue.mock.calls[0]?.[0]).toMatchObject({
            type: 'RECOGNITION_CLAIM_READY',
            to: { profileId: 'colleague' },
            data: { metadata: { recognitionDraftId: secondDraftId } },
        });

        await queueRecognitionClaimReady(fridayBatch, fridayApproval, domain);
        await queueRecognitionClaimReady(fridayBatch, fridayApproval, domain);
        expect(enqueue).toHaveBeenCalledTimes(2);
        const firstNotice = enqueue.mock.calls[1]?.[0];
        expect(firstNotice).toMatchObject({
            type: 'RECOGNITION_CLAIM_READY',
            to: { profileId: 'learner' },
        });
        expect(firstNotice.data).toEqual({ metadata: { recognitionDraftId: draftId } });
        expect(JSON.stringify(enqueue.mock.calls)).not.toContain(approval.challenge);
        expect(JSON.stringify(enqueue.mock.calls)).not.toContain(draft.evidenceRefs[0]);
    });
});
