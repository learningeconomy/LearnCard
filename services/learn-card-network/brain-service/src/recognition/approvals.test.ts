import { randomUUID } from 'node:crypto';
import Redis from 'ioredis-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@accesslayer/recognition-approval-audit', () => ({
    recordAutomaticRecognitionApproval: vi.fn(),
}));
vi.mock('@cache', () => ({ default: { node: undefined } }));
vi.mock('node:crypto', async importOriginal => {
    const crypto = await importOriginal<typeof import('node:crypto')>();
    return { ...crypto, randomUUID: vi.fn(crypto.randomUUID) };
});

import { recordAutomaticRecognitionApproval } from '@accesslayer/recognition-approval-audit';
import cache from '@cache';
import {
    getClaimLinkAvailability,
    getClaimLinkCacheKey,
    getClaimLinkGeneration,
    getClaimLinkGeneratorProfileId,
    getClaimLinkOptionsInfoForBoost,
    getClaimLinkOutcomeKey,
    getClaimLinkSAInfoForBoost,
    useClaimLinkForBoost,
} from '@cache/claim-links';
import {
    getApprovedRecognitionClaim,
    getRecognitionApproval,
    getRecognitionTemplateDigest,
    isRecognitionClaimChallenge,
    matchesApprovedRecognitionTemplate,
    saveRecognitionApproval,
    saveAutomaticRecognitionApproval,
} from './approvals';
import { readScheduleApprovalPolicy, saveScheduleApprovalPolicy } from './scheduleApprovalPolicy';

const input = {
    draftId: 'recognition-draft',
    boostUri: 'lc:network:localhost%3A3100/trpc:boost:engineering-l4',
    issuerProfileId: 'issuer',
    issuerDid: 'did:key:issuer',
    approverProfileId: 'reviewer',
    recipientProfileId: 'recipient',
    recipientDid: 'did:key:recipient',
    grantId: 'agent-grant',
    templateDigest: 'template-digest',
    reviewDigest: 'review-digest',
    evidenceRefs: ['example/evidence'],
    signingAuthority: {
        endpoint: 'https://signer.example.test',
        name: 'school',
        did: 'did:web:signer.example.test',
    },
};

cache.node = new Redis();
const redis = cache.node;

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T15:00:00.000Z'));
    await redis.flushall();
    vi.mocked(recordAutomaticRecognitionApproval).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.mocked(randomUUID).mockClear();
    vi.useRealTimers();
});

describe('Recognition approval storage', () => {
    it('stores a receipt and a native one-use link for the intended recipient and issuer', async () => {
        const approval = await saveRecognitionApproval(input);
        expect(approval).toMatchObject({ ...input, expiresAt: '2026-12-04T15:00:00.000Z' });
        expect(isRecognitionClaimChallenge(approval.challenge)).toBe(true);
        expect(recordAutomaticRecognitionApproval).not.toHaveBeenCalled();
        expect(approval.requestId).not.toBe(approval.challenge);
        expect(await getRecognitionApproval(input.draftId)).toEqual(approval);
        expect(await getApprovedRecognitionClaim(input.boostUri, approval.challenge)).toEqual(
            approval
        );
        const unescapedBoostUri = 'lc:network:localhost:3100/trpc:boost:engineering-l4';
        expect(await getApprovedRecognitionClaim(unescapedBoostUri, approval.challenge)).toEqual(
            approval
        );
        expect(
            await getApprovedRecognitionClaim(`${input.boostUri}-other`, approval.challenge)
        ).toBeNull();
        expect(await getApprovedRecognitionClaim(input.boostUri, 'ordinary-link')).toBeNull();

        const { boostUri, challenge } = approval;
        expect(await getClaimLinkGeneration(boostUri, challenge)).toBeTruthy();
        expect(await getClaimLinkGeneratorProfileId(boostUri, challenge)).toBe(
            input.issuerProfileId
        );
        expect(await getClaimLinkSAInfoForBoost(boostUri, challenge)).toEqual({
            endpoint: input.signingAuthority.endpoint,
            name: input.signingAuthority.name,
        });
        expect(await getClaimLinkOptionsInfoForBoost(boostUri, challenge)).toEqual({
            ttlSeconds: 86_400,
            totalUses: 1,
        });
        expect(await redis.ttl(getClaimLinkCacheKey(boostUri, challenge))).toBe(86_400);
        expect(await redis.ttl(getClaimLinkOutcomeKey(boostUri, challenge))).toBe(31 * 86_400);
    });

    it('returns one receipt for concurrent approvals and never recreates a consumed link', async () => {
        const [approval, duplicate] = await Promise.all([
            saveRecognitionApproval(input),
            saveRecognitionApproval({ ...input, approverProfileId: 'other-reviewer' }),
        ]);
        expect(duplicate).toEqual(approval);
        expect(await redis.keys('claimLink:v2:live|*')).toHaveLength(1);

        const { boostUri, challenge } = approval;
        await useClaimLinkForBoost(boostUri, challenge);
        expect(await getClaimLinkAvailability(boostUri, challenge)).toBe('exhausted');
        expect(await getApprovedRecognitionClaim(boostUri, challenge)).toEqual(approval);
        expect(await saveRecognitionApproval(input)).toEqual(approval);
        expect(await redis.keys('claimLink:v2:live|*')).toEqual([]);
    });

    it('keeps handle-only receipts from being claimed or creating a second link on retry', async () => {
        const approval = await saveRecognitionApproval(input);
        const legacy = { ...approval, issuerDid: undefined, recipientDid: undefined };
        await redis.mset(
            `recognitionApproval:v1:draft|${input.draftId}`,
            JSON.stringify(legacy),
            `recognitionApproval:v1:challenge|${approval.challenge}`,
            JSON.stringify(legacy)
        );

        expect(await getRecognitionApproval(input.draftId)).toEqual(legacy);
        expect(await getApprovedRecognitionClaim(input.boostUri, approval.challenge)).toBeNull();
        await expect(saveRecognitionApproval(input)).rejects.toMatchObject({ code: 'CONFLICT' });
        expect(await redis.keys('claimLink:v2:live|*')).toHaveLength(1);
    });

    it('checks the approved revision for editable published and locked templates', async () => {
        const template = '{"name":"Reviewed badge"}';
        const approval = await saveRecognitionApproval({
            ...input,
            templateDigest: getRecognitionTemplateDigest(template),
        });

        for (const status of ['LIVE', 'PROVISIONAL'] as const) {
            expect(matchesApprovedRecognitionTemplate(approval, { status, boost: template })).toBe(
                true
            );
            expect(matchesApprovedRecognitionTemplate(approval, { status, boost: '{}' })).toBe(
                false
            );
        }
        expect(
            matchesApprovedRecognitionTemplate(approval, { status: 'DRAFT', boost: template })
        ).toBe(false);
    });

    it('keeps recovery available after expiry and does not extend the retention window on retry', async () => {
        const approval = await saveRecognitionApproval(input);
        const { boostUri, challenge } = approval;

        vi.setSystemTime(new Date('2026-12-04T15:01:00.000Z'));
        expect(await getClaimLinkAvailability(boostUri, challenge)).toBe('expired');
        expect(await saveRecognitionApproval(input)).toEqual(approval);
        expect(await getApprovedRecognitionClaim(boostUri, challenge)).toEqual(approval);

        vi.setSystemTime(new Date('2027-01-03T15:01:00.000Z'));
        expect(await getRecognitionApproval(input.draftId)).toBeNull();
        expect(await getApprovedRecognitionClaim(boostUri, challenge)).toBeNull();
    });

    it.each([getClaimLinkCacheKey, getClaimLinkOutcomeKey])(
        'picks a new challenge without overwriting existing claim state',
        async getKey => {
            const uuid = '00000000-0000-4000-8000-000000000001';
            const challenge = `recognition-v1.${uuid}`;
            const key = getKey(input.boostUri, challenge);
            await redis.set(key, 'existing claim state');
            vi.mocked(randomUUID).mockReturnValueOnce(uuid);

            const approval = await saveRecognitionApproval(input);
            expect(approval.challenge).not.toBe(challenge);
            expect(await redis.get(key)).toBe('existing claim state');
            expect(await getApprovedRecognitionClaim(input.boostUri, challenge)).toBeNull();
            expect(await getRecognitionApproval(input.draftId)).toEqual(approval);
        }
    );

    it('does not reveal Redis command arguments when an approval write fails', async () => {
        vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error(input.evidenceRefs[0]));
        await expect(saveRecognitionApproval(input)).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            message: 'SERVICE_UNAVAILABLE',
            cause: undefined,
        });
        expect(await getRecognitionApproval(input.draftId)).toBeNull();
        expect(await redis.keys('claimLink:v2:live|*')).toEqual([]);
    });
});

describe('automatic Recognition approval quota', () => {
    const boostId = '5e916240-95e0-418b-a429-a87924caf28a';
    const batchId = 'd'.repeat(64);
    const candidate = {
        ...input,
        boostUri: `lc:network:localhost%3A3100/trpc:boost:${boostId}`,
        templateDigest: 'a'.repeat(64),
        approverProfileId: input.issuerProfileId,
    };
    const scope = { issuerDid: candidate.issuerDid, grantId: candidate.grantId };
    const enabled = {
        policy: {
            mode: 'automatic' as const,
            templateUris: [candidate.boostUri],
            recipientProfileIds: [candidate.recipientProfileId],
            weeklyLimit: 1,
        },
        templateDigests: { [boostId]: candidate.templateDigest },
        recipients: { [candidate.recipientProfileId]: candidate.recipientDid },
    };
    const disabled = { policy: { mode: 'manual' as const }, templateDigests: {}, recipients: {} };

    beforeEach(() => {
        cache.redis = redis;
    });
    afterEach(() => {
        delete cache.redis;
    });

    const snapshot = async () => {
        const result = await readScheduleApprovalPolicy(scope);
        if (!result) throw new Error('Expected saved approval settings');
        return result;
    };

    const approve = async (draftId: string) =>
        saveAutomaticRecognitionApproval(
            { ...candidate, draftId },
            { snapshot: await snapshot(), batchId, boostId }
        );

    it('reserves one slot across concurrent distinct approvals and keeps successful retries idempotent', async () => {
        await saveScheduleApprovalPolicy(scope, enabled, null);
        const policy = await snapshot();
        const approvals = await Promise.all([approve('first'), approve('second')]);
        const receipts = approvals.filter(receipt => receipt !== null);
        expect(receipts).toHaveLength(1);
        const [receipt] = receipts;
        expect(receipt?.automaticApproval).toMatchObject({
            policyId: policy.record.id,
            policyVersion: policy.record.version,
            batchId,
            effectiveAt: policy.record.effectiveAt,
            weeklyLimit: 1,
        });
        expect(await approve(receipt!.draftId)).toEqual(receipt);
        expect(Number(await redis.hget(policy.key, 'quotaUsed'))).toBe(1);
        expect(await redis.keys('claimLink:v2:live|*')).toHaveLength(1);
    });

    it('holds approval and claim reads until the durable audit succeeds on retry', async () => {
        await saveScheduleApprovalPolicy(scope, enabled, null);
        const policy = await snapshot();
        vi.mocked(recordAutomaticRecognitionApproval).mockRejectedValue(new Error('graph down'));

        await expect(approve(candidate.draftId)).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
            message: 'The Recognition approval audit is not saved yet.',
        });
        const draftKey = `recognitionApproval:v1:draft|${candidate.draftId}`;
        const saved = JSON.parse((await redis.get(draftKey))!);
        await expect(getRecognitionApproval(candidate.draftId)).rejects.toMatchObject({
            code: 'SERVICE_UNAVAILABLE',
        });
        await expect(
            getApprovedRecognitionClaim(candidate.boostUri, saved.challenge)
        ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

        await saveScheduleApprovalPolicy(scope, disabled, policy);
        vi.mocked(recordAutomaticRecognitionApproval).mockResolvedValue(undefined);
        await expect(getRecognitionApproval(candidate.draftId)).resolves.toEqual(saved);
        expect(recordAutomaticRecognitionApproval).toHaveBeenLastCalledWith({
            draftId: candidate.draftId,
            issuerProfileId: candidate.issuerProfileId,
            policySavedByDid: candidate.issuerDid,
            batchId,
            policyId: policy.record.id,
            policyVersion: policy.record.version,
            approvedAt: saved.automaticApproval.approvedAt,
        });
        await expect(
            getApprovedRecognitionClaim(candidate.boostUri, saved.challenge)
        ).resolves.toEqual(saved);
        expect(Number(await redis.hget(policy.key, 'quotaUsed'))).toBe(1);
        expect(await redis.keys('claimLink:v2:live|*')).toHaveLength(1);
    });

    it('denies an outdated policy snapshot and keeps the same quota across off/on changes', async () => {
        await saveScheduleApprovalPolicy(scope, enabled, null);
        const prior = await snapshot();
        await expect(approve('first')).resolves.not.toBeNull();
        await saveScheduleApprovalPolicy(scope, disabled, prior);
        await expect(saveScheduleApprovalPolicy(scope, enabled, prior)).rejects.toMatchObject({
            code: 'CONFLICT',
        });
        await expect(
            saveAutomaticRecognitionApproval(
                { ...candidate, draftId: 'second' },
                { snapshot: prior, batchId, boostId }
            )
        ).resolves.toBeNull();
        await saveScheduleApprovalPolicy(scope, enabled, await snapshot());
        await expect(approve('second')).resolves.toBeNull();
        expect(Number(await redis.hget(prior.key, 'quotaUsed'))).toBe(1);
    });

    it('opens a new UTC week once and never rewinds the stored week', async () => {
        await saveScheduleApprovalPolicy(scope, enabled, null);
        await expect(approve('first')).resolves.not.toBeNull();
        vi.setSystemTime(new Date('2026-12-07T00:00:00Z'));
        await expect(approve('new-week')).resolves.not.toBeNull();
        const week = await redis.hget((await snapshot()).key, 'quotaWeek');
        expect(week).toBe(String(Date.parse('2026-12-07T00:00:00Z')));
        vi.setSystemTime(new Date('2026-12-06T23:59:59Z'));
        await expect(approve('stale-clock')).resolves.toBeNull();
        expect(await redis.hget((await snapshot()).key, 'quotaWeek')).toBe(week);
    });

    it.each([
        { recipientDid: 'did:key:new-controller' },
        { templateDigest: 'b'.repeat(64) },
        { approverProfileId: 'delegate' },
        { grantId: 'another-grant' },
    ])('requires the enrolled scope and exact approved revision ($#)', async changes => {
        await saveScheduleApprovalPolicy(scope, enabled, null);
        const current = await snapshot();
        await expect(
            saveAutomaticRecognitionApproval(
                { ...candidate, ...changes },
                { snapshot: current, batchId, boostId }
            )
        ).resolves.toBeNull();
        expect(await redis.hget(current.key, 'quotaUsed')).toBeNull();
        expect(await getRecognitionApproval(candidate.draftId)).toBeNull();
    });
});
