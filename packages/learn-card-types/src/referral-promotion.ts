import { z } from 'zod';
import { ConsentFlowContractValidator } from './lcn';
import {
    isDirectReferralProgram,
    OrgProfileIdValidator,
    ReferralProgramValidator,
    type DirectReferralProgram,
} from './referral-org-spec';

export const REFERRAL_STAGING_NETWORK = 'https://staging.network.learncard.com/trpc';
export const REFERRAL_PRODUCTION_NETWORK = 'https://network.learncard.com/trpc';
export const ReferralPromotionReceiptValidator = z.string().regex(/^[a-f0-9]{64}$/);

/** Receiver addresses are configured in their own environment and never travel with a draft. */
export const portableReferralProgram = (program: DirectReferralProgram): DirectReferralProgram => {
    const { delivery, ...terms } = program;
    return {
        ...terms,
        delivery: {
            ...(delivery?.readable && { readable: true }),
            webhookEnv: 'REFERRAL_WEBHOOK_URL',
        },
    };
};

export const ReferralPromotionTargetValidator = z.object({
    tenantId: z.enum(['learncard', 'vetpass']),
    program: ReferralProgramValidator.refine(isDirectReferralProgram).refine(program =>
        Boolean(program.delivery?.webhook || program.delivery?.webhookEnv)
    ),
    contract: ConsentFlowContractValidator,
});
export type ReferralPromotionTarget = z.infer<typeof ReferralPromotionTargetValidator>;

export const ReferralPromotionEvidenceValidator = z.object({
    contractUri: z.string().max(2048),
    contractVersion: z.number().int().positive(),
    audienceVersion: z.number().int().nonnegative(),
    requestId: z.string().min(1).max(200),
    termsUri: z.string().max(2048),
    outcomeUri: z.string().max(2048),
    deliveries: z
        .array(
            z.object({
                referrerProfileId: OrgProfileIdValidator,
                integrationId: z.string().min(1).max(200),
                eventId: z.string().min(1).max(1024),
                deliveryKey: z.string().min(1).max(1280),
                sharedOutcomeUri: z.string().max(2048),
            })
        )
        .min(1)
        .max(50),
});
export type ReferralPromotionEvidence = z.infer<typeof ReferralPromotionEvidenceValidator>;

export const IssueReferralPromotionValidator = z.object({
    target: ReferralPromotionTargetValidator,
    evidence: ReferralPromotionEvidenceValidator,
});
export type IssueReferralPromotion = z.infer<typeof IssueReferralPromotionValidator>;

export const VerifyReferralPromotionValidator = z.object({
    target: ReferralPromotionTargetValidator,
    receipt: ReferralPromotionReceiptValidator,
});
export type VerifyReferralPromotion = z.infer<typeof VerifyReferralPromotionValidator>;
