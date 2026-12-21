import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { recordAutomaticRecognitionApproval } from '@accesslayer/recognition-approval-audit';
import cache from '@cache';
import { getClaimLinkCacheKey, getClaimLinkOutcomeKey } from '@cache/claim-links';
import type { BoostInstance } from '@models';
import { BoostStatus, type BoostClaimLinkCacheValueType } from 'types/boost';
import type { ProfileType } from 'types/profile';
import { getRecognitionApprovalKey } from './keys';

import {
    getScheduleApprovalWeek,
    type ScheduleApprovalPolicySnapshot,
} from './scheduleApprovalPolicy';

const CHALLENGE_PREFIX = 'recognition-v1.';
const LINK_TTL_SECONDS = 24 * 60 * 60;
// Match the claim-link outcome retention so recovery can still authenticate the recipient.
const APPROVAL_TTL_SECONDS = LINK_TTL_SECONDS + 30 * 24 * 60 * 60;
const MAX_CHALLENGE_ATTEMPTS = 3;

const identifier = z.string().min(1);
const IdentityBindingValidator = z.object({
    issuerDid: z.string().startsWith('did:'),
    recipientDid: z.string().startsWith('did:'),
});
// Handle-only records from earlier pilots remain readable as receipts, but cannot be claimed.
const RecognitionApprovalValidator = z
    .object({
        draftId: identifier,
        boostUri: identifier,
        issuerProfileId: identifier,
        approverProfileId: identifier,
        assessmentSource: z.literal('ai-session-design').optional(),
        automaticApproval: z
            .object({
                policyId: identifier,
                policyVersion: z.uuid(),
                batchId: identifier,
                source: z.literal('session').optional(),
                effectiveAt: z.iso.datetime(),
                weeklyLimit: z.number().int().positive(),
                approvedAt: z.iso.datetime(),
            })
            .optional(),
        recipientProfileId: identifier,
        grantId: identifier,
        templateDigest: identifier,
        reviewDigest: identifier,
        evidenceRefs: z.array(identifier),
        signingAuthority: z.object({ endpoint: identifier, name: identifier, did: identifier }),
        challenge: z.string().startsWith(CHALLENGE_PREFIX),
        requestId: identifier,
        expiresAt: z.iso.datetime(),
    })
    .extend(IdentityBindingValidator.partial().shape);

export type RecognitionApproval = z.infer<typeof RecognitionApprovalValidator>;

export type BoundRecognitionApproval = RecognitionApproval &
    z.infer<typeof IdentityBindingValidator>;

type RecognitionApprovalInput = Omit<
    BoundRecognitionApproval,
    'challenge' | 'requestId' | 'expiresAt' | 'automaticApproval'
>;

export const isIdentityBoundRecognitionApproval = (
    approval: RecognitionApproval
): approval is BoundRecognitionApproval =>
    approval.issuerDid !== undefined && approval.recipientDid !== undefined;

export const isApprovedRecognitionRecipient = (
    approval: BoundRecognitionApproval,
    profile: Pick<ProfileType, 'profileId' | 'did'> | null
): boolean =>
    profile?.profileId === approval.recipientProfileId && profile.did === approval.recipientDid;

export const PUBLISHED_RECOGNITION_TEMPLATE_STATUSES = [
    BoostStatus.enum.LIVE,
    BoostStatus.enum.PROVISIONAL,
] as const;

export const isPublishedRecognitionTemplate = (
    status: BoostInstance['status']
): status is (typeof PUBLISHED_RECOGNITION_TEMPLATE_STATUSES)[number] =>
    PUBLISHED_RECOGNITION_TEMPLATE_STATUSES.some(published => published === status);

export const getRecognitionTemplateDigest = (template: string): string =>
    createHash('sha256').update(template).digest('hex');

export const matchesApprovedRecognitionTemplate = (
    approval: RecognitionApproval,
    boost: Pick<BoostInstance, 'status' | 'boost'>
): boolean =>
    isPublishedRecognitionTemplate(boost.status) &&
    getRecognitionTemplateDigest(boost.boost) === approval.templateDigest;

const bindingKey = (challenge: string): string => `recognitionApproval:v1:challenge|${challenge}`;

export const isRecognitionClaimChallenge = (challenge: string): boolean =>
    challenge.startsWith(CHALLENGE_PREFIX);

const parseApproval = (value: string): RecognitionApproval => {
    try {
        return RecognitionApprovalValidator.parse(JSON.parse(value));
    } catch {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
    }
};

const readApproval = async (key: string): Promise<RecognitionApproval | null> => {
    let value: string | null;
    try {
        value = await (cache.redis ?? cache.node).get(key);
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    return value === null ? null : parseApproval(value);
};

// Redis chooses the winning approval and spends quota atomically. Persist that decision
// before publishing the link or its status. A retry can finish the same audit write without
// spending another slot or creating a new link.
const persistApprovalAudit = async (approval: RecognitionApproval): Promise<void> => {
    if (!approval.automaticApproval || !isIdentityBoundRecognitionApproval(approval)) return;
    const { batchId, policyId, policyVersion, source, approvedAt } = approval.automaticApproval;
    try {
        await recordAutomaticRecognitionApproval({
            draftId: approval.draftId,
            issuerProfileId: approval.issuerProfileId,
            // Only the organization controller can save the automatic approval policy.
            policySavedByDid: approval.issuerDid,
            batchId,
            policyId,
            policyVersion,
            ...(source && { source }),
            approvedAt,
        });
    } catch {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'The Recognition approval audit is not saved yet.',
        });
    }
};

/** Keep the binding after link expiry or consumption to authenticate claim recovery. */
export const getApprovedRecognitionClaim = async (
    boostUri: string,
    challenge: string
): Promise<BoundRecognitionApproval | null> => {
    if (!isRecognitionClaimChallenge(challenge)) return null;

    const approval = await readApproval(bindingKey(challenge));
    if (
        !approval ||
        !isIdentityBoundRecognitionApproval(approval) ||
        approval.challenge !== challenge ||
        getClaimLinkCacheKey(approval.boostUri, challenge) !==
            getClaimLinkCacheKey(boostUri, challenge)
    ) {
        return null;
    }
    await persistApprovalAudit(approval);
    return approval;
};

export const getRecognitionApproval = async (
    draftId: string
): Promise<RecognitionApproval | null> => {
    const approval = await readApproval(getRecognitionApprovalKey(draftId));
    if (approval) await persistApprovalAudit(approval);
    return approval;
};

// Record the receipt, recipient binding, live link and expiry evidence together.
// A prior receipt takes precedence over collisions on a freshly generated challenge.
const SAVE_APPROVAL = `
local prior = redis.call('GET', KEYS[1])
if prior then return prior end
local automatic = #KEYS == 5
local count = 0
if automatic then
  if redis.call('HGET', KEYS[5], 'record') ~= ARGV[6] then return -1 end
  local storedWeek = redis.call('HGET', KEYS[5], 'quotaWeek')
  local storedCount = redis.call('HGET', KEYS[5], 'quotaUsed')
  local week = tonumber(ARGV[8])
  if storedWeek or storedCount then
    local previous = tonumber(storedWeek)
    local used = tonumber(storedCount)
    if not previous or not used or used < 0 or used % 1 ~= 0 or week < previous then
      return -1
    end
    if week == previous then count = used end
  end
  if count >= tonumber(ARGV[7]) then return -1 end
end
if redis.call('EXISTS', KEYS[2], KEYS[3], KEYS[4]) ~= 0 then return 0 end
if automatic then
  redis.call('HSET', KEYS[5], 'quotaWeek', ARGV[8], 'quotaUsed', count + 1)
end
redis.call('MSET', KEYS[1], ARGV[1], KEYS[2], ARGV[1], KEYS[3], ARGV[2], KEYS[4], ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[5])
redis.call('EXPIRE', KEYS[2], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[4])
redis.call('EXPIRE', KEYS[4], ARGV[5])
return ARGV[1]
`;

type AutomaticApproval = {
    snapshot: ScheduleApprovalPolicySnapshot;
    batchId: string;
    boostId: string;
};

const saveApproval = async (
    input: RecognitionApprovalInput,
    automatic?: AutomaticApproval
): Promise<BoundRecognitionApproval | null> => {
    const redis = automatic ? cache.redis : (cache.redis ?? cache.node);
    if (!redis) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    const schedule = automatic?.snapshot.record;
    const policy = schedule?.policy.mode === 'automatic' ? schedule.policy : undefined;
    if (
        automatic &&
        (!schedule ||
            !policy ||
            schedule.issuerDid !== input.issuerDid ||
            schedule.grantId !== input.grantId ||
            input.approverProfileId !== input.issuerProfileId ||
            !policy.templateUris.includes(input.boostUri) ||
            schedule.templateDigests[automatic.boostId] !== input.templateDigest ||
            schedule.recipients[input.recipientProfileId] !== input.recipientDid)
    )
        return null;

    for (let attempt = 0; attempt < MAX_CHALLENGE_ATTEMPTS; attempt++) {
        const challenge = `${CHALLENGE_PREFIX}${randomUUID()}`;
        const now = new Date();
        const expiresAt = now.getTime() + LINK_TTL_SECONDS * 1000;

        const approval = RecognitionApprovalValidator.parse({
            ...input,
            ...(automatic &&
                schedule &&
                policy && {
                    automaticApproval: {
                        policyId: schedule.id,
                        policyVersion: schedule.version,
                        batchId: automatic.batchId,
                        ...(schedule.source && { source: schedule.source }),
                        effectiveAt: schedule.effectiveAt,
                        weeklyLimit: policy.weeklyLimit,
                        approvedAt: now.toISOString(),
                    },
                }),
            challenge,
            requestId: randomUUID(),
            expiresAt: new Date(expiresAt).toISOString(),
        });
        const link: BoostClaimLinkCacheValueType = {
            claimLinkSA: {
                endpoint: approval.signingAuthority.endpoint,
                name: approval.signingAuthority.name,
            },
            options: { ttlSeconds: LINK_TTL_SECONDS, totalUses: 1 },
            generatorProfileId: approval.issuerProfileId,
            generation: randomUUID(),
            expiresAt,
        };

        let result: unknown;
        try {
            result = await redis.eval(
                SAVE_APPROVAL,
                automatic ? 5 : 4,
                getRecognitionApprovalKey(approval.draftId),
                bindingKey(challenge),
                getClaimLinkCacheKey(approval.boostUri, challenge),
                getClaimLinkOutcomeKey(approval.boostUri, challenge),
                ...(automatic ? [automatic.snapshot.key] : []),
                JSON.stringify(approval),
                JSON.stringify(link),
                JSON.stringify({ expiresAt }),
                LINK_TTL_SECONDS,
                APPROVAL_TTL_SECONDS,
                ...(automatic && policy
                    ? [automatic.snapshot.raw, policy.weeklyLimit, getScheduleApprovalWeek(now)]
                    : [])
            );
        } catch {
            // Redis may include the private approval or challenge in a failed command's arguments.
            throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
        }
        if (typeof result === 'string') {
            const saved = parseApproval(result);
            if (!isIdentityBoundRecognitionApproval(saved)) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'This approval requires a new badge nomination.',
                });
            }
            await persistApprovalAudit(saved);
            return saved;
        }
        if (result === -1) return null;
        if (result !== 0) break;
    }

    throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
};

/** Save a one-use claim link and return the same receipt on an identical retry. */
export const saveRecognitionApproval = async (
    input: RecognitionApprovalInput
): Promise<BoundRecognitionApproval> => {
    const approval = await saveApproval(input);
    if (!approval) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    return approval;
};

/** Recheck the current policy and spend a weekly slot with the claim-link write. */
export const saveAutomaticRecognitionApproval = (
    input: RecognitionApprovalInput,
    automatic: AutomaticApproval
): Promise<BoundRecognitionApproval | null> => saveApproval(input, automatic);
