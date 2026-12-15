import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import cache from '@cache';
import { getScheduleApprovalWeek } from './scheduleApprovalPolicy';
import type { RecognitionSessionDesignGrant } from './sessionDesignPolicy';

// A retry keeps its original allocation through the claim and receipt retention window.
const RESERVATION_TTL_SECONDS = 33 * 24 * 60 * 60;
const QUOTA_TTL_SECONDS = 14 * 24 * 60 * 60;
export const SESSION_DESIGN_WINDOW_MS = 60 * 60 * 1000;

const reservationValidator = z.object({
    draftId: z.uuid(),
    boostId: z.uuid(),
    requestDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    reservedAt: z.iso.datetime(),
});

export type SessionDesignReservation = z.infer<typeof reservationValidator>;

const digest = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Check a retry before charging the provider. New attempts and their quota use are recorded
// together, so a failed graph write can be safely retried with the same identifiers.
const RESERVE = `
local prior = redis.call('GET', KEYS[1])
if prior then return prior end
if ARGV[5] == '0' then return 0 end
local function readCount(key)
    local count = tonumber(redis.call('GET', key) or '0')
    if not count or count < 0 or count % 1 ~= 0 then return nil end
    return count
end
local learnerCount = readCount(KEYS[2])
if not learnerCount then return -2 end
if learnerCount >= tonumber(ARGV[1]) then return -1 end
if KEYS[3] then
    local providerCount = readCount(KEYS[3])
    if not providerCount then return -2 end
    if providerCount >= tonumber(ARGV[6]) then return -3 end
    redis.call('SET', KEYS[3], providerCount + 1, 'EX', ARGV[2])
end
redis.call('SET', KEYS[2], learnerCount + 1, 'EX', ARGV[2])
redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
return ARGV[3]
`;

export const reserveSessionDesign = async (
    grant: RecognitionSessionDesignGrant,
    assessmentId: string,
    request: unknown,
    allowNewReservation: boolean
): Promise<SessionDesignReservation | null> => {
    const redis = cache.redis;
    if (!redis) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    const now = new Date();
    const identities = [grant.provider.did, grant.recipient.did] as const;
    const reservation = {
        draftId: randomUUID(),
        boostId: randomUUID(),
        requestDigest: digest([identities, request]),
        reservedAt: now.toISOString(),
    };
    // Fixed pilots retain their original reservation key. A staging opt-in grant is shared,
    // so its retry key also needs the signed-in learner's stable DID.
    const assessment =
        grant.mode === 'staging-opt-in'
            ? [grant.id, grant.recipient.did, assessmentId]
            : [grant.id, assessmentId];
    const week = getScheduleApprovalWeek(now);
    const reservationKey = `recognitionSessionDesign:v1:reservation${digest(assessment)}`;
    // The open pilot has its own disclosed limit. Keep it across grant rotations, without
    // inheriting the learner's usage from the named pilot.
    const learnerQuota = grant.mode === 'staging-opt-in' ? 'optInLearnerQuota' : 'quota';
    const quotaKey = `recognitionSessionDesign:v1:${learnerQuota}${digest([identities, week])}`;
    const keys = [reservationKey, quotaKey];
    if (grant.mode === 'staging-opt-in') {
        keys.push(`recognitionSessionDesign:v1:providerQuota${digest([grant.provider.did, week])}`);
    }
    let result: unknown;
    try {
        result = await redis.eval(
            RESERVE,
            keys.length,
            ...keys,
            grant.weeklyLimit,
            QUOTA_TTL_SECONDS,
            JSON.stringify(reservation),
            RESERVATION_TTL_SECONDS,
            allowNewReservation ? 1 : 0,
            ...(grant.mode === 'staging-opt-in' ? [grant.providerWeeklyLimit] : [])
        );
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (result === -1 || result === -3) {
        throw new TRPCError({
            code: 'TOO_MANY_REQUESTS',
            message:
                result === -1 && grant.mode === 'staging-opt-in'
                    ? 'This account has reached its weekly session badge limit.'
                    : 'This provider has reached its weekly session badge limit.',
        });
    }
    if (result === 0) return null;
    if (typeof result !== 'string') throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    let saved: SessionDesignReservation;
    try {
        saved = reservationValidator.parse(JSON.parse(result));
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (saved.requestDigest !== reservation.requestDigest) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'This assessment already has a different badge or evidence.',
        });
    }
    return saved;
};
