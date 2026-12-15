import { createHash, randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { RecognitionScheduleApprovalPolicyValidator } from '@learncard/types';
import { z } from 'zod';

import cache from '@cache';
import { environment } from '@environment';

export const getConfiguredFridayRecognitionGrantId = (): string | undefined => {
    const grantId = environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID;
    return grantId && grantId !== environment.RECOGNITION_NOTIFICATION_GRANT_ID
        ? grantId
        : undefined;
};

export const getConfiguredSessionRecognitionGrantId = (): string | undefined => {
    const grantId = environment.RECOGNITION_SESSION_AWARD_GRANT_ID;
    return grantId &&
        grantId !== environment.RECOGNITION_FRIDAY_NOTIFICATION_GRANT_ID &&
        grantId !== environment.RECOGNITION_NOTIFICATION_GRANT_ID
        ? grantId
        : undefined;
};

type ScheduleScope = { issuerDid: string; grantId: string; source?: 'session' };

const policyRecordValidator = z.strictObject({
    id: z.string().min(1),
    issuerDid: z.string().min(1),
    grantId: z.string().min(1),
    source: z.literal('session').optional(),
    version: z.uuid(),
    effectiveAt: z.iso.datetime(),
    policy: RecognitionScheduleApprovalPolicyValidator,
    recipients: z.record(z.string(), z.string().min(1)),
    templateDigests: z.record(z.string(), z.string().regex(/^[0-9a-f]{64}$/)),
});

type PolicyRecord = z.infer<typeof policyRecordValidator>;
export type ScheduleApprovalPolicySnapshot = { record: PolicyRecord; key: string; raw: string };

type PolicyInput = Pick<PolicyRecord, 'policy' | 'recipients' | 'templateDigests'>;

// Moving a grant between the runner and session enrollment requires new owner consent.
// Keep the original ID and record shape for existing Friday policies.
const policyId = ({ issuerDid, grantId, source }: ScheduleScope): string =>
    createHash('sha256')
        .update(JSON.stringify(source ? [issuerDid, grantId, source] : [issuerDid, grantId]))
        .digest('hex');
const keyFor = (id: string): string => `recognitionScheduleApproval:v1:${id}`;

export const readScheduleApprovalPolicy = async (
    scope: ScheduleScope
): Promise<ScheduleApprovalPolicySnapshot | null> => {
    // A per-process cache cannot safely enforce a shared weekly limit.
    if (!cache.redis) {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Approval settings require a shared Recognition store.',
        });
    }
    const id = policyId(scope);
    const key = keyFor(id);
    let raw: string | null;
    try {
        raw = await cache.redis.hget(key, 'record');
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (raw === null) return null;
    let record: PolicyRecord;
    try {
        record = policyRecordValidator.parse(JSON.parse(raw));
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (
        record.id !== id ||
        record.issuerDid !== scope.issuerDid ||
        record.grantId !== scope.grantId ||
        record.source !== scope.source
    ) {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    return { record, key, raw };
};

// A stale settings write must not undo a more recent opt-out or replacement.
const WRITE_POLICY = `
local current = redis.call('HGET', KEYS[1], 'record') or ''
if current ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[1], 'record', ARGV[2])
return 1
`;

export const saveScheduleApprovalPolicy = async (
    scope: ScheduleScope,
    input: PolicyInput,
    previous: ScheduleApprovalPolicySnapshot | null
): Promise<PolicyRecord> => {
    if (!cache.redis) {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Approval settings require a shared Recognition store.',
        });
    }
    const record = policyRecordValidator.parse({
        ...scope,
        ...input,
        id: policyId(scope),
        version: randomUUID(),
        effectiveAt: new Date().toISOString(),
    });
    let applied: unknown;
    try {
        applied = await cache.redis.eval(
            WRITE_POLICY,
            1,
            keyFor(record.id),
            previous?.raw ?? '',
            JSON.stringify(record)
        );
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (applied !== 1) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Approval settings changed. Refresh and try again.',
        });
    }
    return record;
};

/** Use one Monday-based UTC quota across policy versions for the same schedule. */
export const getScheduleApprovalWeek = (now: Date): number => {
    const start = new Date(now);
    start.setUTCHours(0, 0, 0, 0);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    return start.getTime();
};
