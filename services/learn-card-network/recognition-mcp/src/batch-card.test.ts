import { Script } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import type { RecognitionBatchStatus } from '@learncard/types';

import { RECOGNITION_DRAFT_SCOPE } from './auth';
import { createRecognitionBatchTools, recognitionBatchCardResource } from './batch-card';

const draftId = 'ae3a153f-c001-412f-abf8-cb42d560e0b3';
const batchId = 'a'.repeat(64);
const siteOrigin = 'https://learncard.example.test';
const binding = { grantId: 'draft-grant', clientId: 'client' };
const context = {
    authInfo: {
        token: 'unused-by-batch-tool',
        clientId: binding.clientId,
        scopes: [RECOGNITION_DRAFT_SCOPE],
        extra: binding,
    },
};
const batch: RecognitionBatchStatus = {
    batchId,
    expiresAt: '2026-12-04T17:00:00.000Z',
    draftCount: 1,
    nominations: [{ draftId, recipientProfileId: 'engineer', status: 'pending' }],
};

describe('Recognition batch card', () => {
    it('exposes assembly and status through the draft boundary and strips private response fields', async () => {
        const assembleBatch = vi.fn().mockResolvedValue({
            ...batch,
            challenge: 'never-disclose-this-challenge',
        });
        const getBatchStatus = vi.fn().mockResolvedValue(batch);
        const [prepare, status] = createRecognitionBatchTools(
            { assembleBatch, getBatchStatus },
            siteOrigin
        );

        expect(prepare?.name).toBe('prepare_recognition_batch');
        expect(prepare?.uiResourceUri).toBe(recognitionBatchCardResource.uri);
        expect(status?.name).toBe('get_recognition_batch_status');
        const approvedStatus = await status!.handler({ batchId }, context);
        const response = await prepare!.handler({ draftIds: [draftId] }, context);
        expect(assembleBatch).toHaveBeenCalledWith(binding, { draftIds: [draftId] }, undefined);
        expect(getBatchStatus).toHaveBeenCalledWith(binding, { batchId }, undefined);
        expect(response.structuredContent).toEqual({
            ...batch,
            reviewUrl: siteOrigin + '/recognition/review/' + batchId,
        });
        expect(approvedStatus.structuredContent).toEqual(response.structuredContent);
        expect(JSON.stringify(response)).not.toContain('never-disclose-this-challenge');

        await expect(prepare!.handler({ draftIds: [draftId] }, {})).rejects.toMatchObject({
            code: 'unauthorized',
        });
        expect(assembleBatch).toHaveBeenCalledTimes(1);
    });

    it('bundles a valid status-only card with a first-party review handoff', () => {
        const html = recognitionBatchCardResource.html;
        const script = /<script type="module">([\s\S]*?)<\/script>/u.exec(html)?.[1];
        expect(script).toBeDefined();
        expect(() => new Script(script!)).not.toThrow();
        expect(html).toContain('Review in LearnCard');
        expect(html).toContain("callTool('get_recognition_batch_status'");
        expect(html).not.toMatch(/approveBatch|claimBoostWithLink|innerHTML/u);
    });
});
