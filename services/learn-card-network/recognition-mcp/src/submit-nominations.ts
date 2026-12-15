import {
    RECOGNITION_BATCH_LIMIT,
    RecognitionDraftInputValidator,
    type RecognitionBatchStatus,
} from '@learncard/types';
import { z } from 'zod';

import type { RecognitionBatchBrain, RecognitionBinding, RecognitionBrain } from './brain';

const nomination = RecognitionDraftInputValidator.required({ idempotencyKey: true });
type RecognitionNomination = z.infer<typeof nomination>;

export const RecognitionNominationBatchValidator = z
    .array(nomination)
    .min(1)
    .max(RECOGNITION_BATCH_LIMIT)
    .refine(drafts => new Set(drafts.map(draft => draft.idempotencyKey)).size === drafts.length, {
        message: 'Each nomination in the batch needs a distinct idempotency key.',
    })
    .refine(
        drafts =>
            new Set(
                drafts.map(({ recipientProfileId, boostId }) =>
                    JSON.stringify([recipientProfileId, boostId])
                )
            ).size === drafts.length,
        { message: 'A recipient can be nominated for the same badge only once per batch.' }
    );

type RecognitionSubmissionBrain = Pick<RecognitionBrain, 'draftRecognition'> &
    Pick<RecognitionBatchBrain, 'assembleBatch'>;

/** Submit nominations selected by a caller. Retry with the same nominations and keys. */
export const submitRecognitionNominations = async (
    brain: RecognitionSubmissionBrain,
    binding: RecognitionBinding,
    nominations: readonly RecognitionNomination[],
    signal?: AbortSignal
): Promise<RecognitionBatchStatus> => {
    const drafts = RecognitionNominationBatchValidator.parse(nominations);
    const draftIds: string[] = [];
    for (const draft of drafts) {
        signal?.throwIfAborted();
        const receipt = await brain.draftRecognition(binding, draft, signal);
        draftIds.push(receipt.draftId);
    }

    signal?.throwIfAborted();
    return brain.assembleBatch(binding, { draftIds }, signal);
};
