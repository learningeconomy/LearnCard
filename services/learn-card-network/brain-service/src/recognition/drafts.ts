import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';

import cache from '@cache';
import {
    RecognitionDraftValidator,
    type RecognitionDraft,
    type RecognitionDraftInput,
    type RecognitionDraftScope,
} from 'types/recognition';

const DRAFT_TTL_SECONDS = 60 * 60;
const draftKey = (draftId: string): string => `recognitionDraft|${draftId}`;

/** Store a scoped intent without issuing a badge or modifying the credential graph. */
export const createRecognitionDraft = async (
    scope: RecognitionDraftScope,
    input: RecognitionDraftInput
): Promise<{ draftId: string; expiresAt: string }> => {
    const draftId = randomUUID();
    const expiresAt = new Date(Date.now() + DRAFT_TTL_SECONDS * 1000).toISOString();
    const draft = RecognitionDraftValidator.parse({ ...input, ...scope, expiresAt });

    const stored = await cache.set(draftKey(draftId), JSON.stringify(draft), DRAFT_TTL_SECONDS);
    if (stored !== 'OK') throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });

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
