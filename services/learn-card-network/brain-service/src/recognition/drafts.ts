import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import type { RecognitionDraftInput, RecognitionDraftReceipt } from '@learncard/types';

import cache from '@cache';
import {
    RecognitionDraftValidator,
    type RecognitionDraft,
    type RecognitionDraftScope,
} from 'types/recognition';

const DRAFT_TTL_SECONDS = 60 * 60;
const draftKey = (draftId: string): string => `recognitionDraft|${draftId}`;

const getIdempotentDraftId = (scope: RecognitionDraftScope, key: string): string => {
    const bytes = createHash('sha256')
        .update(JSON.stringify([scope.issuerProfileId, scope.grantId, key]))
        .digest()
        .subarray(0, 16);
    // UUID version 8 identifies the application-defined digest format.
    bytes[6] = (bytes[6]! & 0x0f) | 0x80;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = bytes.toString('hex');
    return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
    ].join('-');
};

/** Store a scoped intent without issuing a badge or modifying the credential graph. */
export const createRecognitionDraft = async (
    scope: RecognitionDraftScope,
    input: RecognitionDraftInput
): Promise<RecognitionDraftReceipt> => {
    const draftId = input.idempotencyKey
        ? getIdempotentDraftId(scope, input.idempotencyKey)
        : randomUUID();
    const expiresAt = new Date(Date.now() + DRAFT_TTL_SECONDS * 1000).toISOString();
    const draft = RecognitionDraftValidator.parse({ ...input, ...scope, expiresAt });

    let created: 'OK' | null;
    try {
        const redis = cache.redis ?? cache.node;
        const payload = JSON.stringify(draft);
        created = input.idempotencyKey
            ? await redis.set(draftKey(draftId), payload, 'EX', DRAFT_TTL_SECONDS, 'NX')
            : await redis.setex(draftKey(draftId), DRAFT_TTL_SECONDS, payload);
    } catch {
        // Redis errors can include command arguments containing the private draft.
        console.error('Recognition draft storage write failed');
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }

    if (created === 'OK') return { draftId, expiresAt };

    const existing = await getRecognitionDraft(scope, draftId);
    if (!existing) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    if (
        existing.boostId !== input.boostId ||
        existing.recipientProfileId !== input.recipientProfileId ||
        JSON.stringify(existing.evidenceRefs) !== JSON.stringify(input.evidenceRefs)
    ) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'This key has already been used for another Recognition draft.',
        });
    }

    return { draftId, expiresAt: existing.expiresAt };
};

/** Read with the scope of the originating grant, resolved by the caller from trusted context. */
export const getRecognitionDraft = async (
    scope: RecognitionDraftScope,
    draftId: string
): Promise<RecognitionDraft | null> => {
    const value = await cache.get(draftKey(draftId));
    if (value === undefined) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    if (value === null) return null;

    let draft: RecognitionDraft;
    try {
        draft = RecognitionDraftValidator.parse(JSON.parse(value));
    } catch {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
    }

    if (
        draft.issuerProfileId !== scope.issuerProfileId ||
        draft.grantId !== scope.grantId ||
        Date.parse(draft.expiresAt) <= Date.now()
    ) {
        return null;
    }

    return draft;
};
