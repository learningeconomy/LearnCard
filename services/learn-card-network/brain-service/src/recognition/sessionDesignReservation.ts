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
local count = tonumber(redis.call('GET', KEYS[2]) or '0')
if not count or count < 0 or count % 1 ~= 0 then return -2 end
if count >= tonumber(ARGV[1]) then return -1 end
redis.call('SET', KEYS[2], count + 1, 'EX', ARGV[2])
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
    const reservationKey = `recognitionSessionDesign:v1:reservation${digest([grant.id, assessmentId])}`;
    const quotaKey = `recognitionSessionDesign:v1:quota${digest([identities, getScheduleApprovalWeek(now)])}`;
    let result: unknown;
    try {
        result = await redis.eval(
            RESERVE,
            2,
            reservationKey,
            quotaKey,
            grant.weeklyLimit,
            QUOTA_TTL_SECONDS,
            JSON.stringify(reservation),
            RESERVATION_TTL_SECONDS,
            allowNewReservation ? 1 : 0
        );
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (result === -1) {
        throw new TRPCError({
            code: 'TOO_MANY_REQUESTS',
            message: 'This provider has reached its weekly session badge limit.',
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
