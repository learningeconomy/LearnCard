import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@environment', () => ({ environment: {} }));

import cache from '@cache';
import { createRecognitionDraft, getRecognitionDraft } from './drafts';
import { getRecognitionApprovalKey } from './keys';

const scope = { issuerProfileId: 'demo-org', grantId: 'scheduled-agent-grant' };
const input = {
    boostId: '5e916240-95e0-418b-a429-a87924caf28a',
    recipientProfileId: 'engineer',
    evidenceRefs: ['pull-request-demo'],
};

afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe('recognition drafts', () => {
    it('stores an opaque one-hour intent and does not extend its expiry on read', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-03T15:00:00Z'));

        const { draftId, expiresAt } = await createRecognitionDraft(scope, input);
        expect(expiresAt).toBe('2026-12-03T16:00:00.000Z');
        expect(await cache.ttl(`recognitionDraft|${draftId}`)).toBe(3600);

        vi.setSystemTime(new Date('2026-12-03T15:30:00Z'));
        await expect(getRecognitionDraft(scope, draftId)).resolves.toEqual({
            ...scope,
            ...input,
            expiresAt,
        });
        expect(await cache.ttl(`recognitionDraft|${draftId}`)).toBe(1800);

        vi.setSystemTime(new Date(expiresAt));
        await expect(getRecognitionDraft(scope, draftId)).resolves.toBeNull();
    });

    it('keeps a past draft manual when the same scheduled request is retried after opt-in', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-04T14:50:00Z'));
        const scheduled = { ...input, idempotencyKey: 'c'.repeat(64) };
        const prior = await createRecognitionDraft(scope, scheduled);
        vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));
        const version = 'b77e5f51-f8c4-487e-b9f0-a89fad93cde4';
        await expect(createRecognitionDraft(scope, scheduled, version)).resolves.toEqual(prior);
        expect(await getRecognitionDraft(scope, prior.draftId)).not.toHaveProperty(
            'automaticPolicyVersion'
        );
        const fresh = await createRecognitionDraft(
            scope,
            { ...scheduled, idempotencyKey: 'd'.repeat(64) },
            version
        );
        expect(await getRecognitionDraft(scope, fresh.draftId)).toMatchObject({
            automaticPolicyVersion: version,
            createdAt: '2026-12-04T15:00:00.000Z',
        });
    });

    it('deduplicates concurrent retries without replacing the draft or extending its expiry', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));
        const scheduled = { ...input, idempotencyKey: 'a'.repeat(64) };
        const [first, concurrent] = await Promise.all([
            createRecognitionDraft(scope, scheduled),
            createRecognitionDraft(scope, scheduled),
        ]);
        expect(concurrent).toEqual(first);

        vi.setSystemTime(new Date('2026-12-04T15:20:00Z'));
        await expect(createRecognitionDraft(scope, scheduled)).resolves.toEqual(first);
        await expect(
            createRecognitionDraft(scope, { ...scheduled, evidenceRefs: ['another-pr'] })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(
            createRecognitionDraft({ ...scope, grantId: 'different-grant' }, scheduled)
        ).resolves.not.toMatchObject({ draftId: first.draftId });
        await expect(getRecognitionDraft(scope, first.draftId)).resolves.toEqual({
            ...scope,
            ...input,
            expiresAt: '2026-12-04T16:00:00.000Z',
        });
    });

    it('keeps a draft key bound after the original intent expires', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));
        const scheduled = { ...input, idempotencyKey: 'c'.repeat(64) };
        const first = await createRecognitionDraft(scope, scheduled);

        vi.setSystemTime(new Date('2026-12-05T14:00:00Z'));
        await expect(getRecognitionDraft(scope, first.draftId)).resolves.toBeNull();
        await expect(createRecognitionDraft(scope, scheduled)).resolves.toEqual(first);
        await expect(
            createRecognitionDraft(scope, { ...scheduled, evidenceRefs: ['updated evidence'] })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(
            createRecognitionDraft(scope, {
                ...scheduled,
                boostId: 'fd978fc6-579e-41ae-98f0-b8fe4db672c7',
            })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(getRecognitionDraft(scope, first.draftId)).resolves.toBeNull();
    });

    it('keeps a live legacy draft readable and refuses to reuse its retained approval', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-04T15:00:00Z'));
        const scheduled = { ...input, idempotencyKey: 'b'.repeat(64) };
        const legacyId = '1de2ad20-5488-8f3d-913d-1dfb432cd47c';
        const expiresAt = '2026-12-04T16:00:00.000Z';
        await cache.node.setex(
            `recognitionDraft|${legacyId}`,
            3600,
            JSON.stringify({ ...scope, ...input, expiresAt })
        );
        await expect(createRecognitionDraft(scope, scheduled)).resolves.toEqual({
            draftId: legacyId,
            expiresAt,
        });

        await cache.node.setex(getRecognitionApprovalKey(legacyId), 31 * 86400, 'approval record');
        vi.setSystemTime(new Date(expiresAt));
        await expect(
            createRecognitionDraft(scope, { ...scheduled, evidenceRefs: ['updated evidence'] })
        ).rejects.toMatchObject({ code: 'CONFLICT' });
        await expect(getRecognitionDraft(scope, legacyId)).resolves.toBeNull();
    });

    it('hides drafts from another organization or grant', async () => {
        const { draftId } = await createRecognitionDraft(scope, input);

        await expect(
            getRecognitionDraft({ ...scope, issuerProfileId: 'other-org' }, draftId)
        ).resolves.toBeNull();
        await expect(
            getRecognitionDraft({ ...scope, grantId: 'other-grant' }, draftId)
        ).resolves.toBeNull();
        await expect(getRecognitionDraft(scope, 'missing')).resolves.toBeNull();
        await expect(getRecognitionDraft(scope, draftId)).resolves.toMatchObject(input);
    });

    it('returns a service error without logging rejected Redis command arguments', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        vi.spyOn(cache.node, 'setex').mockImplementationOnce(async (...args) => {
            throw Object.assign(new Error('Redis reply failure'), {
                command: { name: 'setex', args },
            });
        });

        await expect(createRecognitionDraft(scope, input)).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            cause: undefined,
        });
        expect(log.mock.calls).toEqual([['Recognition draft storage write failed']]);
    });

    it('fails if Redis cannot retrieve an intent', async () => {
        vi.spyOn(cache, 'get').mockResolvedValueOnce(undefined);

        await expect(getRecognitionDraft(scope, 'any-id')).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
        });
    });

    it('fails without exposing malformed cached data', async () => {
        vi.spyOn(cache, 'get').mockResolvedValueOnce('malformed fixture');

        await expect(getRecognitionDraft(scope, 'any-id')).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'INTERNAL_SERVER_ERROR',
        });
    });

    it.each([
        {
            case: 'too many references',
            evidenceRefs: Array.from({ length: 21 }, () => 'reference'),
        },
        { case: 'an oversized reference', evidenceRefs: ['x'.repeat(2049)] },
    ])('rejects $case when storing or returning a draft', async ({ evidenceRefs }) => {
        const draft = { ...input, evidenceRefs };
        const setDraft = vi.spyOn(cache.node, 'setex');
        await expect(createRecognitionDraft(scope, draft)).rejects.toMatchObject({
            name: 'ZodError',
        });
        expect(setDraft).not.toHaveBeenCalled();

        vi.spyOn(cache, 'get').mockResolvedValueOnce(
            JSON.stringify({
                ...scope,
                ...draft,
                expiresAt: new Date(Date.now() + 60000).toISOString(),
            })
        );
        await expect(getRecognitionDraft(scope, 'any-id')).rejects.toMatchObject({
            code: 'INTERNAL_SERVER_ERROR',
        });
    });
});
