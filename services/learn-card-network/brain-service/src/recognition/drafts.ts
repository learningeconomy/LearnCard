import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import {
    RecognitionDraftReceiptValidator,
    type RecognitionDraftInput,
    type RecognitionDraftReceipt,
} from '@learncard/types';
import { z } from 'zod';

import cache from '@cache';
import {
    RecognitionDraftValidator,
    type RecognitionDraft,
    type RecognitionDraftScope,
} from 'types/recognition';

import {
    getRecognitionApprovalKey,
    getRecognitionDraftKey,
    getRecognitionDraftReceiptKey,
} from './keys';

const DRAFT_TTL_SECONDS = 60 * 60;
// Cover the draft lifetime, 24-hour batch review, and 31-day approval recovery period.
const RECEIPT_TTL_SECONDS = 33 * 24 * 60 * 60;
const storedReceiptValidator = RecognitionDraftReceiptValidator.extend({
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/),
});

const getLegacyDraftId = (scope: RecognitionDraftScope, key: string): string => {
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

const getRequestDigest = ({
    boostId,
    recipientProfileId,
    evidenceRefs,
}: RecognitionDraftInput): string =>
    createHash('sha256')
        .update(JSON.stringify([boostId, recipientProfileId, evidenceRefs]))
        .digest('hex');

const conflictingDraft = (): TRPCError =>
    new TRPCError({
        code: 'CONFLICT',
        message: 'This key has already been used for a Recognition draft.',
    });

const parseStored = <T>(raw: string, schema: z.ZodType<T>): T => {
    try {
        return schema.parse(JSON.parse(raw));
    } catch {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
    }
};

// Store only a payload digest and the original receipt beyond the one-hour intent.
// Fresh drafts have distinct IDs, so persisted legacy batches keep their identities.
const SAVE_IDEMPOTENT_DRAFT = `
local receipt = redis.call('GET', KEYS[1])
if receipt then return { 'receipt', receipt } end
local legacy = redis.call('GET', KEYS[2])
if legacy then return { 'legacy', legacy } end
if redis.call('EXISTS', KEYS[3]) ~= 0 then return { 'approved' } end
redis.call('MSET', KEYS[1], ARGV[1], KEYS[4], ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
redis.call('EXPIRE', KEYS[4], ARGV[4])
return { 'receipt', ARGV[1] }
`;

/** Store a scoped intent without issuing a badge or modifying the credential graph. */
export const createRecognitionDraft = async (
    scope: RecognitionDraftScope,
    input: RecognitionDraftInput,
    automaticPolicyVersion?: string
): Promise<RecognitionDraftReceipt> => {
    const draftId = randomUUID();
    const now = Date.now();
    const expiresAt = new Date(now + DRAFT_TTL_SECONDS * 1000).toISOString();
    const draft = RecognitionDraftValidator.parse({
        ...input,
        ...scope,
        expiresAt,
        ...(automaticPolicyVersion && {
            automaticPolicyVersion,
            createdAt: new Date(now).toISOString(),
        }),
    });
    const redis = cache.redis ?? cache.node;
    const payload = JSON.stringify(draft);
    const receipt = { draftId, expiresAt };

    if (!input.idempotencyKey) {
        try {
            await redis.setex(getRecognitionDraftKey(draftId), DRAFT_TTL_SECONDS, payload);
        } catch {
            console.error('Recognition draft storage write failed');
            throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
        }
        return receipt;
    }

    const legacyId = getLegacyDraftId(scope, input.idempotencyKey);
    const requestDigest = getRequestDigest(input);
    let result: unknown;
    try {
        result = await redis.eval(
            SAVE_IDEMPOTENT_DRAFT,
            4,
            getRecognitionDraftReceiptKey(legacyId),
            getRecognitionDraftKey(legacyId),
            getRecognitionApprovalKey(legacyId),
            getRecognitionDraftKey(draftId),
            JSON.stringify({ ...receipt, requestDigest }),
            payload,
            RECEIPT_TTL_SECONDS,
            DRAFT_TTL_SECONDS
        );
    } catch {
        // Redis errors can include command arguments containing the private draft.
        console.error('Recognition draft storage write failed');
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }

    if (!Array.isArray(result)) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    const [kind, raw] = result;
    if (kind === 'approved') throw conflictingDraft();
    if (typeof raw !== 'string') throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    if (kind === 'legacy') {
        const existing = parseStored(raw, RecognitionDraftValidator);
        if (
            existing.issuerProfileId !== scope.issuerProfileId ||
            existing.grantId !== scope.grantId ||
            getRequestDigest(existing) !== requestDigest
        ) {
            throw conflictingDraft();
        }
        return { draftId: legacyId, expiresAt: existing.expiresAt };
    }
    if (kind !== 'receipt') throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    const saved = parseStored(raw, storedReceiptValidator);
    if (saved.requestDigest !== requestDigest) throw conflictingDraft();
    return { draftId: saved.draftId, expiresAt: saved.expiresAt };
};

/** Read with the scope of the originating grant, resolved by the caller from trusted context. */
export const getRecognitionDraft = async (
    scope: RecognitionDraftScope,
    draftId: string
): Promise<RecognitionDraft | null> => {
    const value = await cache.get(getRecognitionDraftKey(draftId));
    if (value === undefined) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    if (value === null) return null;

    const draft = parseStored(value, RecognitionDraftValidator);

    if (
        draft.issuerProfileId !== scope.issuerProfileId ||
        draft.grantId !== scope.grantId ||
        Date.parse(draft.expiresAt) <= Date.now()
    ) {
        return null;
    }

    return draft;
};
