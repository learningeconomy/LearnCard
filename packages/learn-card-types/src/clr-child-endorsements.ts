import { z } from 'zod/v4';

import { ShareIvValidator } from './share-links';

export const ClrChildEndorsementTargetIdValidator = z
    .string()
    .regex(/^urn:learncard:clr-child:sha256:[0-9a-f]{64}$/);
const Capability = z.string().regex(/^[0-9a-f]{64}$/);
export const ClrEndorsementShareValidator = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('legacy'), id: z.string().min(1).max(4096) }).strict(),
    z
        .object({
            kind: z.literal('managed'),
            id: z.string().min(1).max(256),
            contentVersion: z.number().int().positive().safe(),
            envelopeIv: ShareIvValidator.optional(),
        })
        .strict(),
]);
export const CLR_ENDORSEMENT_GRANT_TARGET_LIMIT = 250;
const ClrEndorsementTargetIds = z
    .array(ClrChildEndorsementTargetIdValidator)
    .max(CLR_ENDORSEMENT_GRANT_TARGET_LIMIT)
    .refine(ids => new Set(ids).size === ids.length);

export const RegisterClrEndorsementShareInputValidator = z
    .object({
        share: ClrEndorsementShareValidator,
        capability: Capability,
        targetIds: ClrEndorsementTargetIds,
    })
    .strict();
export const GetVisibleClrEndorsementsInputValidator = z
    .object({
        share: ClrEndorsementShareValidator,
        capability: Capability,
        targetId: ClrChildEndorsementTargetIdValidator,
        passcode: z.string().max(1024).optional(),
        accessToken: z.string().nonempty().max(2048).optional(),
    })
    .strict();
export const GetVisibleClrEndorsementCountsInputValidator =
    GetVisibleClrEndorsementsInputValidator.omit({ targetId: true }).extend({
        targetIds: ClrEndorsementTargetIds,
    });
export const VisibleClrEndorsementCountsValidator = z.array(
    z.object({
        targetId: ClrChildEndorsementTargetIdValidator,
        count: z.number().int().positive().max(200),
    })
);

export const SetClrEndorsementVisibilityInputValidator = z
    .object({
        targetId: ClrChildEndorsementTargetIdValidator,
        endorsementId: z.string().min(1).max(4096),
        ciphertext: z
            .string()
            .min(38)
            .max(174763)
            .regex(/^[A-Za-z0-9_-]+$/)
            .nullable(),
    })
    .strict();
export type ClrEndorsementShare = z.infer<typeof ClrEndorsementShareValidator>;
export type RegisterClrEndorsementShareInput = z.infer<
    typeof RegisterClrEndorsementShareInputValidator
>;
export type GetVisibleClrEndorsementsInput = z.infer<
    typeof GetVisibleClrEndorsementsInputValidator
>;
export type GetVisibleClrEndorsementCountsInput = z.infer<
    typeof GetVisibleClrEndorsementCountsInputValidator
>;
export type VisibleClrEndorsementCounts = z.infer<typeof VisibleClrEndorsementCountsValidator>;
export type SetClrEndorsementVisibilityInput = z.infer<
    typeof SetClrEndorsementVisibilityInputValidator
>;
