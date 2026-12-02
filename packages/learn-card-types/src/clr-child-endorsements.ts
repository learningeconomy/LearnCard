import { z } from 'zod/v4';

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
        })
        .strict(),
]);
export const RegisterClrEndorsementShareInputValidator = z
    .object({
        share: ClrEndorsementShareValidator,
        capability: Capability,
        targetIds: z
            .array(ClrChildEndorsementTargetIdValidator)
            .max(250)
            .refine(ids => new Set(ids).size === ids.length),
    })
    .strict();
export const GetVisibleClrEndorsementsInputValidator = z
    .object({
        share: ClrEndorsementShareValidator,
        capability: Capability,
        targetId: ClrChildEndorsementTargetIdValidator,
        passcode: z.string().max(1024).optional(),
    })
    .strict();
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
export type SetClrEndorsementVisibilityInput = z.infer<
    typeof SetClrEndorsementVisibilityInputValidator
>;
