import { z } from 'zod';
import { RecognitionDraftInputValidator } from '@learncard/types';

export const RecognitionDraftValidator = RecognitionDraftInputValidator.pick({
    boostId: true,
    recipientProfileId: true,
    evidenceRefs: true,
})
    .extend({
        issuerProfileId: z.string().min(1),
        grantId: z.string().min(1),
        expiresAt: z.iso.datetime(),
    })
    .strip();

export type RecognitionDraft = z.infer<typeof RecognitionDraftValidator>;
export type RecognitionDraftScope = Pick<RecognitionDraft, 'issuerProfileId' | 'grantId'>;
