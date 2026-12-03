import { z } from 'zod';

export const RecognitionDraftValidator = z.object({
    issuerProfileId: z.string().min(1),
    grantId: z.string().min(1),
    boostId: z.string().min(1),
    recipientProfileId: z.string().min(1),
    evidenceRefs: z.array(z.string().min(1)),
    expiresAt: z.iso.datetime(),
});

export type RecognitionDraft = z.infer<typeof RecognitionDraftValidator>;
export type RecognitionDraftScope = Pick<RecognitionDraft, 'issuerProfileId' | 'grantId'>;
export type RecognitionDraftInput = Pick<
    RecognitionDraft,
    'boostId' | 'recipientProfileId' | 'evidenceRefs'
>;
