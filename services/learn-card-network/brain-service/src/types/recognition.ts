import { z } from 'zod';
import { RecognitionDraftInputValidator } from '@learncard/types';

// Persist only fields needed to read the draft. Future request-only fields stay out of Redis.
export const RecognitionDraftValidator = RecognitionDraftInputValidator.pick({
    boostId: true,
    recipientProfileId: true,
    evidenceRefs: true,
})
    .extend({
        issuerProfileId: z.string().min(1),
        grantId: z.string().min(1),
        expiresAt: z.iso.datetime(),
        automaticPolicyVersion: z.uuid().optional(),
        createdAt: z.iso.datetime().optional(),
    })
    .strip();

export type RecognitionDraft = z.infer<typeof RecognitionDraftValidator>;
export type RecognitionDraftScope = Pick<RecognitionDraft, 'issuerProfileId' | 'grantId'>;
