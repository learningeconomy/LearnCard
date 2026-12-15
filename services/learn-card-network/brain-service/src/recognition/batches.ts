import { createHash } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { RecognitionBatchIdValidator, RECOGNITION_BATCH_LIMIT } from '@learncard/types';

import cache from '@cache';
import { RecognitionDraftValidator, type RecognitionDraftScope } from 'types/recognition';

import { getRecognitionDraft } from './drafts';

// Once assembled, the batch keeps its nomination snapshots reviewable for its own window.
const BATCH_TTL_SECONDS = 24 * 60 * 60;
const draftInBatch = RecognitionDraftValidator.extend({ draftId: z.uuid() });
const batchValidator = RecognitionBatchIdValidator.extend({
    issuerProfileId: z.string().min(1),
    grantId: z.string().min(1),
    automaticPolicyVersion: z.uuid().optional(),
    expiresAt: z.iso.datetime(),
    drafts: z.array(draftInBatch).min(1).max(RECOGNITION_BATCH_LIMIT),
});

export type RecognitionBatch = z.infer<typeof batchValidator>;

const batchKey = (id: string) => `recognitionBatch|${id}`;

export const readRecognitionBatch = async (batchId: string): Promise<RecognitionBatch | null> => {
    let raw: string | null;
    try {
        raw = await (cache.redis ?? cache.node).get(batchKey(batchId));
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (raw === null) return null;

    let batch: RecognitionBatch;
    try {
        batch = batchValidator.parse(JSON.parse(raw));
    } catch {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
    }
    return batch.batchId === batchId && Date.parse(batch.expiresAt) > Date.now() ? batch : null;
};

export const assembleRecognitionBatch = async (
    scope: RecognitionDraftScope,
    allowedTemplateIds: ReadonlySet<string>,
    draftIds: string[],
    automaticPolicyVersion?: string
): Promise<RecognitionBatch> => {
    const ids = [...new Set(draftIds)].sort();
    const batchId = createHash('sha256')
        .update(JSON.stringify([scope.issuerProfileId, scope.grantId, ids]))
        .digest('hex');
    const denied = new TRPCError({ code: 'NOT_FOUND', message: 'Batch drafts are unavailable.' });
    const existing = await readRecognitionBatch(batchId);
    if (existing) {
        if (existing.drafts.some(draft => !allowedTemplateIds.has(draft.boostId))) throw denied;

        return existing;
    }

    const drafts = await Promise.all(
        ids.map(async draftId => {
            const draft = await getRecognitionDraft(scope, draftId);
            if (!draft || !allowedTemplateIds.has(draft.boostId)) throw denied;

            return { ...draft, draftId };
        })
    );
    const batch = batchValidator.parse({
        batchId,
        ...scope,
        automaticPolicyVersion,
        expiresAt: new Date(Date.now() + BATCH_TTL_SECONDS * 1000).toISOString(),
        drafts,
    });

    let saved: string | null;
    try {
        saved = await (cache.redis ?? cache.node).set(
            batchKey(batchId),
            JSON.stringify(batch),
            'EX',
            BATCH_TTL_SECONDS,
            'NX'
        );
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (saved) return batch;

    const concurrent = await readRecognitionBatch(batchId);
    if (!concurrent) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });

    return concurrent;
};
