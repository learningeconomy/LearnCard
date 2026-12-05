import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import cache from '@cache';
import { getClaimLinkCacheKey, getClaimLinkOutcomeKey } from '@cache/claim-links';
import type { BoostClaimLinkCacheValueType } from 'types/boost';

const CHALLENGE_PREFIX = 'recognition-v1.';
const LINK_TTL_SECONDS = 24 * 60 * 60;
// Match the claim-link outcome retention so recovery can still authenticate the recipient.
const APPROVAL_TTL_SECONDS = LINK_TTL_SECONDS + 30 * 24 * 60 * 60;
const MAX_CHALLENGE_ATTEMPTS = 3;

const identifier = z.string().min(1);
const RecognitionApprovalValidator = z.object({
    draftId: identifier,
    boostUri: identifier,
    issuerProfileId: identifier,
    approverProfileId: identifier,
    recipientProfileId: identifier,
    grantId: identifier,
    templateDigest: identifier,
    reviewDigest: identifier,
    evidenceRefs: z.array(identifier),
    signingAuthority: z.object({ endpoint: identifier, name: identifier, did: identifier }),
    challenge: z.string().startsWith(CHALLENGE_PREFIX),
    requestId: identifier,
    expiresAt: z.iso.datetime(),
});

export type RecognitionApproval = z.infer<typeof RecognitionApprovalValidator>;

type RecognitionApprovalInput = Omit<RecognitionApproval, 'challenge' | 'requestId' | 'expiresAt'>;

const draftKey = (draftId: string): string => `recognitionApproval:v1:draft|${draftId}`;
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

/** Keep the binding after link expiry or consumption to authenticate claim recovery. */
export const getApprovedRecognitionClaim = async (
    boostUri: string,
    challenge: string
): Promise<RecognitionApproval | null> => {
    if (!isRecognitionClaimChallenge(challenge)) return null;

    const approval = await readApproval(bindingKey(challenge));
    if (
        !approval ||
        approval.challenge !== challenge ||
        getClaimLinkCacheKey(approval.boostUri, challenge) !==
            getClaimLinkCacheKey(boostUri, challenge)
    ) {
        return null;
    }
    return approval;
};

export const getRecognitionApproval = async (
    draftId: string
): Promise<RecognitionApproval | null> => readApproval(draftKey(draftId));

// Record the receipt, recipient binding, live link and expiry evidence together.
// A prior receipt takes precedence over collisions on a freshly generated challenge.
const SAVE_APPROVAL = `
local prior = redis.call('GET', KEYS[1])
if prior then return prior end
if redis.call('EXISTS', KEYS[2], KEYS[3], KEYS[4]) ~= 0 then return 0 end
redis.call('MSET', KEYS[1], ARGV[1], KEYS[2], ARGV[1], KEYS[3], ARGV[2], KEYS[4], ARGV[3])
redis.call('EXPIRE', KEYS[1], ARGV[5])
redis.call('EXPIRE', KEYS[2], ARGV[5])
redis.call('EXPIRE', KEYS[3], ARGV[4])
redis.call('EXPIRE', KEYS[4], ARGV[5])
return ARGV[1]
`;

/** Save a one-use claim link and return the same receipt when the draft is approved again. */
export const saveRecognitionApproval = async (
    input: RecognitionApprovalInput
): Promise<RecognitionApproval> => {
    const redis = cache.redis ?? cache.node;

    for (let attempt = 0; attempt < MAX_CHALLENGE_ATTEMPTS; attempt++) {
        const challenge = `${CHALLENGE_PREFIX}${randomUUID()}`;
        const expiresAt = Date.now() + LINK_TTL_SECONDS * 1000;
        const approval = RecognitionApprovalValidator.parse({
            ...input,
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
                4,
                draftKey(approval.draftId),
                bindingKey(challenge),
                getClaimLinkCacheKey(approval.boostUri, challenge),
                getClaimLinkOutcomeKey(approval.boostUri, challenge),
                JSON.stringify(approval),
                JSON.stringify(link),
                JSON.stringify({ expiresAt }),
                LINK_TTL_SECONDS,
                APPROVAL_TTL_SECONDS
            );
        } catch {
            // Redis may include the private approval or challenge in a failed command's arguments.
            throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
        }
        if (typeof result === 'string') return parseApproval(result);
        if (result !== 0) break;
    }

    throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
};
