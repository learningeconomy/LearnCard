import { TRPCError } from '@trpc/server';
import { isDisplayOnlyAnchorTemplate } from '@learncard/helpers';
import { RecognitionDraftInputValidator, RecognitionDraftReceiptValidator } from '@learncard/types';

import { getBoostById } from '@accesslayer/boost/read';
import { canProfileIssueBoost, getBoostOwner } from '@accesslayer/boost/relationships/read';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import { recognitionDraftRoute, t } from '@routes';
import { createRecognitionDraft } from 'src/recognition/drafts';
import { BoostStatus } from 'types/boost';

export const recognitionRouter = t.router({
    draftRecognition: recognitionDraftRoute
        .input(RecognitionDraftInputValidator)
        .output(RecognitionDraftReceiptValidator)
        .mutation(async ({ ctx, input }) => {
            const grant = ctx.recognitionDraftGrant;
            const denied = new TRPCError({
                code: 'FORBIDDEN',
                message: 'This badge template is unavailable for recognition',
            });
            if (!grant.templateIds.has(input.boostId)) throw denied;

            const boost = await getBoostById(input.boostId);
            if (
                !boost ||
                (boost.status !== BoostStatus.enum.LIVE &&
                    boost.status !== BoostStatus.enum.PROVISIONAL)
            ) {
                throw denied;
            }

            let template: unknown;
            try {
                template = JSON.parse(boost.boost);
            } catch {
                throw denied;
            }
            if (isDisplayOnlyAnchorTemplate(template)) throw denied;

            const owner = await getBoostOwner(boost);
            if (
                owner?.type !== 'profile' ||
                owner.profile.profileId !== grant.profileId ||
                !(await canProfileIssueBoost(owner.profile, boost))
            ) {
                throw denied;
            }

            await enforceRateLimits([
                {
                    key: `recognitionDraftLimit|${grant.id}`,
                    limit: 100,
                    windowSeconds: 24 * 60 * 60,
                    description: 'daily recognition drafts for this grant',
                },
            ]);

            return createRecognitionDraft(
                { issuerProfileId: grant.profileId, grantId: grant.id },
                input
            );
        }),
});

export type RecognitionRouter = typeof recognitionRouter;
