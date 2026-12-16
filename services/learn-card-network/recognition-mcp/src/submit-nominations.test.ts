import { RECOGNITION_BATCH_LIMIT, type RecognitionBatchStatus } from '@learncard/types';
import { describe, expect, it, vi } from 'vitest';

import { submitRecognitionNominations } from './submit-nominations';

const binding = { grantId: 'recognition-grant', clientId: 'recognition-client' };
const nominations = [
    {
        boostId: '75e8b745-a04c-4f2f-998d-1a776d93e78a',
        recipientProfileId: 'learner-one',
        evidenceRefs: ['https://example.test/evidence/one'],
        idempotencyKey: 'a'.repeat(64),
    },
    {
        boostId: 'a528a610-b608-4fa0-a293-fe807ac5aabf',
        recipientProfileId: 'learner-two',
        evidenceRefs: ['https://example.test/evidence/two'],
        idempotencyKey: 'b'.repeat(64),
    },
];
const firstDraftId = 'fe492c7d-55a5-4523-9894-0fd41f532b29';
const secondDraftId = 'd2332e62-af3c-4265-b1e3-b77bc1d26c48';
const expiresAt = '2027-01-01T13:00:00.000Z';
const batch: RecognitionBatchStatus = {
    batchId: 'c'.repeat(64),
    draftCount: 2,
    expiresAt,
    nominations: [
        { draftId: firstDraftId, recipientProfileId: 'learner-one', status: 'pending' },
        { draftId: secondDraftId, recipientProfileId: 'learner-two', status: 'pending' },
    ],
};
const createBrain = () => ({
    draftRecognition: vi
        .fn<Parameters<typeof submitRecognitionNominations>[0]['draftRecognition']>()
        .mockResolvedValueOnce({ draftId: firstDraftId, expiresAt })
        .mockResolvedValueOnce({ draftId: secondDraftId, expiresAt }),
    assembleBatch: vi
        .fn<Parameters<typeof submitRecognitionNominations>[0]['assembleBatch']>()
        .mockResolvedValue(batch),
});

describe('submitRecognitionNominations', () => {
    it('drafts the selected nominations and returns the batch for review', async () => {
        const brain = createBrain();
        const { signal } = new AbortController();

        await expect(
            submitRecognitionNominations(brain, binding, nominations, signal)
        ).resolves.toEqual(batch);

        expect(brain.draftRecognition).toHaveBeenNthCalledWith(1, binding, nominations[0], signal);
        expect(brain.draftRecognition).toHaveBeenNthCalledWith(2, binding, nominations[1], signal);
        expect(brain.assembleBatch).toHaveBeenCalledExactlyOnceWith(
            binding,
            { draftIds: [firstDraftId, secondDraftId] },
            signal
        );
    });

    it.each([
        { rejected: [] },
        {
            rejected: [
                nominations[0],
                { ...nominations[1], idempotencyKey: nominations[0].idempotencyKey },
            ],
        },
        { rejected: [nominations[0], { ...nominations[1], idempotencyKey: undefined }] },
        {
            rejected: Array.from({ length: RECOGNITION_BATCH_LIMIT + 1 }, (_, index) => ({
                ...nominations[0],
                idempotencyKey: index.toString(16).padStart(64, '0'),
            })),
        },
    ])('rejects invalid batches before writing any drafts', async ({ rejected }) => {
        const brain = createBrain();
        await expect(
            submitRecognitionNominations(brain, binding, rejected as typeof nominations)
        ).rejects.toThrow();
        expect(brain.draftRecognition).not.toHaveBeenCalled();
        expect(brain.assembleBatch).not.toHaveBeenCalled();
    });

    it('rejects a duplicate recipient and badge before drafting even with distinct keys', async () => {
        const brain = createBrain();
        const duplicate = {
            ...nominations[1],
            recipientProfileId: nominations[0].recipientProfileId,
            boostId: nominations[0].boostId,
        };

        await expect(
            submitRecognitionNominations(brain, binding, [nominations[0], duplicate])
        ).rejects.toThrow('A recipient can be nominated for the same badge only once per batch.');
        expect(brain.draftRecognition).not.toHaveBeenCalled();
        expect(brain.assembleBatch).not.toHaveBeenCalled();
    });

    it.each([
        {
            field: 'recipientProfileId',
            shared: { recipientProfileId: nominations[0].recipientProfileId },
        },
        { field: 'boostId', shared: { boostId: nominations[0].boostId } },
    ])('allows distinct pairs with the same $field', async ({ shared }) => {
        const brain = createBrain();
        const second = { ...nominations[1], ...shared };

        await expect(
            submitRecognitionNominations(brain, binding, [nominations[0], second])
        ).resolves.toEqual(batch);
        expect(brain.draftRecognition).toHaveBeenCalledTimes(2);
    });

    it('stops after cancellation without submitting a partial batch', async () => {
        const brain = createBrain();
        const controller = new AbortController();
        brain.draftRecognition.mockReset().mockImplementationOnce(async () => {
            controller.abort();
            return { draftId: firstDraftId, expiresAt };
        });

        await expect(
            submitRecognitionNominations(brain, binding, nominations, controller.signal)
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(brain.draftRecognition).toHaveBeenCalledTimes(1);
        expect(brain.assembleBatch).not.toHaveBeenCalled();
    });
});
