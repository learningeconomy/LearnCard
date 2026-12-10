import Redis from 'ioredis-mock';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveTenantFromRequest } from '@learncard/email-templates';

const mockDraft = vi.hoisted(() => vi.fn());
vi.mock('@cache', () => ({ default: { node: undefined } }));
vi.mock('./drafts', async load => ({
    ...(await load<typeof import('./drafts')>()),
    getRecognitionDraft: mockDraft,
}));

import cache from '@cache';
import { recognitionRouter } from '../routes/recognition';
import { assembleRecognitionBatch, readRecognitionBatch } from './batches';

const scope = { issuerProfileId: 'issuer', grantId: 'grant' };
const firstId = 'f71b664a-50d2-4b52-9149-98cbff557804';
const secondId = 'ae3a153f-c001-412f-abf8-cb42d560e0b3';
const templateId = '3717404a-c1b8-4f03-bb1f-95d0150b44df';
const templateIds = new Set([templateId]);

cache.node = new Redis();

beforeEach(async () => {
    await cache.node.flushall();
    vi.resetAllMocks();
    mockDraft.mockImplementation(async (expected, id) => {
        if (expected.grantId !== scope.grantId) return null;
        return {
            ...scope,
            boostId: templateId,
            recipientProfileId: id === firstId ? 'alice' : 'bob',
            evidenceRefs: ['Example evidence'],
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
        };
    });
});

describe('Recognition review batches', () => {
    it('deduplicates draft IDs and reuses one snapshot for identical concurrent requests', async () => {
        const [first, second] = await Promise.all([
            assembleRecognitionBatch(scope, templateIds, [firstId, secondId, secondId]),
            assembleRecognitionBatch(scope, templateIds, [secondId, firstId]),
        ]);

        expect(second).toEqual(first);
        expect(first.drafts.map(draft => draft.draftId)).toEqual([secondId, firstId]);
        mockDraft.mockResolvedValue(null);
        expect(await readRecognitionBatch(first.batchId)).toEqual(first);
        expect(await assembleRecognitionBatch(scope, templateIds, [firstId, secondId])).toEqual(
            first
        );
    });

    it('refuses unscoped drafts and template scopes even when a batch exists', async () => {
        await assembleRecognitionBatch(scope, templateIds, [firstId]);

        await expect(assembleRecognitionBatch(scope, new Set(), [firstId])).rejects.toMatchObject({
            code: 'NOT_FOUND',
        });
        await expect(
            assembleRecognitionBatch({ ...scope, grantId: 'another-grant' }, templateIds, [firstId])
        ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('does not let a draft-only caller review or approve the batch', async () => {
        const batch = await assembleRecognitionBatch(scope, templateIds, [firstId]);
        const caller = recognitionRouter.createCaller({
            domain: 'localhost',
            tenant: resolveTenantFromRequest({}),
            recognitionDraftGrant: {
                id: scope.grantId,
                profileId: scope.issuerProfileId,
                templateIds,
            },
        });

        await expect(caller.reviewBatch({ batchId: batch.batchId })).rejects.toMatchObject({
            code: 'UNAUTHORIZED',
        });
        await expect(
            caller.approveBatch({
                batchId: batch.batchId,
                selected: [{ draftId: firstId, reviewDigest: 'a'.repeat(64) }],
            })
        ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    });
});
