import { randomUUID } from 'node:crypto';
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

/** Store a scoped intent without issuing a badge or modifying the credential graph. */
export const createRecognitionDraft = async (
    scope: RecognitionDraftScope,
    input: RecognitionDraftInput
): Promise<RecognitionDraftReceipt> => {
    const draftId = randomUUID();
    const expiresAt = new Date(Date.now() + DRAFT_TTL_SECONDS * 1000).toISOString();
    const draft = RecognitionDraftValidator.parse({ ...input, ...scope, expiresAt });

    try {
        const redis = cache.redis ?? cache.node;
        await redis.setex(draftKey(draftId), DRAFT_TTL_SECONDS, JSON.stringify(draft));
    } catch {
        // Redis errors can include command arguments containing the private draft.
        console.error('Recognition draft storage write failed');
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }

    return { draftId, expiresAt };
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
