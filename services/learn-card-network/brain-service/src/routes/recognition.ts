import { TRPCError } from '@trpc/server';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { isDisplayOnlyAnchorTemplate } from '@learncard/helpers';
import {
    RecognitionDraftInputValidator,
    RecognitionDraftReceiptValidator,
    RecognitionTemplateListInputValidator,
    RecognitionTemplateListValidator,
    type RecognitionTemplate,
} from '@learncard/types';

import { getBoostById, getBoostsByIds } from '@accesslayer/boost/read';
import { canProfileIssueBoost, getBoostOwner } from '@accesslayer/boost/relationships/read';
import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getSigningAuthorityForUserByName } from '@accesslayer/signing-authority/relationships/read';
import { getBoostUri, isBoostViewableByClaimLink } from '@helpers/boost.helpers';
import { environment } from '@environment';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import type { BoostInstance } from '@models';
import { profileRouteWithoutInputCapture, recognitionDraftRoute, t } from '@routes';
import { getRecognitionApproval, saveRecognitionApproval } from 'src/recognition/approvals';
import { createRecognitionDraft, getRecognitionDraft } from 'src/recognition/drafts';
import {
    getRecognitionDraftTemplateIds,
    RECOGNITION_DRAFT_GRANT_PREFIX,
} from 'src/recognition/grants';
import { BoostStatus } from 'types/boost';

const reviewInput = z.strictObject({
    issuerProfileId: z.string().min(1).max(200),
    grantId: z.uuid(),
    draftId: z.uuid(),
    signingAuthority: z.strictObject({
        endpoint: z.url({ protocol: /^https?$/ }),
        name: z.string().trim().min(1).max(200),
    }),
});

const approvalInput = reviewInput.extend({
    reviewDigest: z.string().regex(/^[0-9a-f]{64}$/),
});

const reviewOutput = z.object({
    draftId: z.uuid(),
    badgeName: z.string().optional(),
    recipientProfileId: z.string(),
    evidenceRefs: z.array(z.string()),
    signerDid: z.string(),
    reviewDigest: z.string(),
});

const approvalOutput = z.object({
    boostUri: z.string(),
    challenge: z.string(),
    expiresAt: z.iso.datetime(),
});

const checkApprover = (
    issuerProfileId: string,
    user: {
        profile: { profileId: string };
        isHolderVerified?: boolean;
        isAuthGrant?: boolean;
        onBehalfOf?: string;
    }
): void => {
    const denied = new TRPCError({
        code: 'FORBIDDEN',
        message: 'A signed-in Recognition approver is required.',
    });
    if (!user.isHolderVerified || user.isAuthGrant || user.onBehalfOf) throw denied;

    const approver = user.profile.profileId;
    if (approver === issuerProfileId) return;

    try {
        const delegates = z
            .record(z.string(), z.string())
            .parse(JSON.parse(environment.RECOGNITION_APPROVAL_DELEGATES ?? '{}'));
        if (Object.hasOwn(delegates, issuerProfileId) && delegates[issuerProfileId] === approver) {
            return;
        }
    } catch {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Recognition approval is unavailable.',
        });
    }
    throw denied;
};

const getRecognitionTemplate = async (
    boost: BoostInstance,
    issuerProfileId: string
): Promise<RecognitionTemplate | undefined> => {
    const { id: boostId, name, status } = boost;
    // Recognition requires explicit publication, including for older Boosts without a status.
    if (status !== BoostStatus.enum.LIVE && status !== BoostStatus.enum.PROVISIONAL) return;

    let template: unknown;
    try {
        template = JSON.parse(boost.boost);
    } catch {
        return;
    }
    if (isDisplayOnlyAnchorTemplate(template)) return;

    const owner = await getBoostOwner(boost);
    if (
        owner?.type === 'profile' &&
        owner.profile.profileId === issuerProfileId &&
        (await canProfileIssueBoost(owner.profile, boost))
    ) {
        return { boostId, name, status };
    }

    return undefined;
};

const readReview = async (input: z.infer<typeof reviewInput>, domain: string) => {
    const { issuerProfileId, grantId, draftId } = input;
    const draft = await getRecognitionDraft({ issuerProfileId, grantId }, draftId);
    if (!draft) throw new TRPCError({ code: 'NOT_FOUND', message: 'Badge draft is unavailable.' });

    const [grant, ownedGrant, boost, owner] = await Promise.all([
        getAuthGrantById(grantId),
        isAuthGrantAssociatedWithProfile(grantId, issuerProfileId),
        getBoostById(draft.boostId),
        getProfileByProfileId(issuerProfileId),
    ]);
    if (
        !grant ||
        grant.status !== 'active' ||
        !grant.challenge.startsWith(RECOGNITION_DRAFT_GRANT_PREFIX) ||
        grant.actAs ||
        (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()) ||
        !getRecognitionDraftTemplateIds(grant.scope)?.has(draft.boostId) ||
        !ownedGrant
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'The draft authorization has expired or changed.',
        });
    }

    const template = boost && (await getRecognitionTemplate(boost, issuerProfileId));
    if (
        !boost ||
        template?.status !== BoostStatus.enum.LIVE ||
        !owner ||
        !(await isBoostViewableByClaimLink(boost))
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'This badge template is unavailable for claiming.',
        });
    }
    const selectedAuthority = {
        ...input.signingAuthority,
        name: input.signingAuthority.name.toLowerCase(),
    };
    const signer = await getSigningAuthorityForUserByName(
        owner,
        selectedAuthority.endpoint,
        selectedAuthority.name
    );
    if (!signer)
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'The organization signing authority is unavailable.',
        });

    const approval = {
        draftId,
        grantId,
        boostUri: getBoostUri(template.boostId, domain),
        issuerProfileId,
        recipientProfileId: draft.recipientProfileId,
        evidenceRefs: draft.evidenceRefs,
        templateDigest: createHash('sha256').update(boost.boost).digest('hex'),
        signingAuthority: { ...selectedAuthority, did: signer.relationship.did },
    };

    return {
        approval,
        review: {
            draftId,
            badgeName: template.name,
            recipientProfileId: approval.recipientProfileId,
            evidenceRefs: approval.evidenceRefs,
            signerDid: approval.signingAuthority.did,
            reviewDigest: createHash('sha256').update(JSON.stringify(approval)).digest('hex'),
        },
    };
};

export const recognitionRouter = t.router({
    reviewDraft: profileRouteWithoutInputCapture
        .input(reviewInput)
        .output(reviewOutput)
        .query(async ({ ctx, input }) => {
            checkApprover(input.issuerProfileId, ctx.user);
            return (await readReview(input, ctx.domain)).review;
        }),

    approveDraft: profileRouteWithoutInputCapture
        .input(approvalInput)
        .output(approvalOutput)
        .mutation(async ({ ctx, input }) => {
            checkApprover(input.issuerProfileId, ctx.user);
            const existing = await getRecognitionApproval(input.draftId);
            if (existing && existing.issuerProfileId !== input.issuerProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Badge draft is unavailable.' });
            }

            const conflict = new TRPCError({
                code: 'CONFLICT',
                message: 'The badge draft changed. Review it again before approval.',
            });
            if (existing) {
                if (
                    existing.reviewDigest !== input.reviewDigest ||
                    existing.grantId !== input.grantId ||
                    existing.signingAuthority.endpoint !== input.signingAuthority.endpoint ||
                    existing.signingAuthority.name !== input.signingAuthority.name.toLowerCase()
                )
                    throw conflict;
                return approvalOutput.parse(existing);
            }

            const { approval, review } = await readReview(input, ctx.domain);
            if (review.reviewDigest !== input.reviewDigest) throw conflict;
            const result = await saveRecognitionApproval({
                ...approval,
                reviewDigest: review.reviewDigest,
                approverProfileId: ctx.user.profile.profileId,
            });
            if (result.reviewDigest !== review.reviewDigest) throw conflict;
            return approvalOutput.parse(result);
        }),

    getDraftGrantBinding: recognitionDraftRoute
        .output(z.object({ grantId: z.string().min(1) }))
        .query(({ ctx }) => ({ grantId: ctx.recognitionDraftGrant.id })),

    listRecognitionTemplates: recognitionDraftRoute
        .input(RecognitionTemplateListInputValidator)
        .output(RecognitionTemplateListValidator)
        .query(async ({ ctx, input: { cursor = 0, limit } }) => {
            const { profileId, templateIds } = ctx.recognitionDraftGrant;
            // Bound the live owner and issuance permission reads to one page of the
            // grant's immutable IDs. A filtered page can still have a next cursor.
            const ids = [...templateIds].sort().slice(cursor, cursor + limit);
            if (!ids.length) return { records: [] };

            const boosts = new Map((await getBoostsByIds(ids)).map(boost => [boost.id, boost]));
            const candidates = await Promise.all(
                ids.map(id => {
                    const boost = boosts.get(id);
                    return boost ? getRecognitionTemplate(boost, profileId) : undefined;
                })
            );
            const nextCursor = cursor + ids.length;
            return {
                records: candidates.filter(template => template !== undefined),
                ...(nextCursor < templateIds.size && { nextCursor }),
            };
        }),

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
            if (!boost || !(await getRecognitionTemplate(boost, grant.profileId))) throw denied;

            // Each authorized draft workflow has its own grant budget.
            await enforceRateLimits([
                {
                    key: `recognitionDraftLimit|${grant.id}`,
                    limit: 100,
                    windowSeconds: 24 * 60 * 60,
                    description: 'daily recognition drafts for this grant',
                },
            ]);

            // Store the proposed recipient. The claim flow verifies the signed-in
            // recipient profile before issuing a badge.
            return createRecognitionDraft(
                { issuerProfileId: grant.profileId, grantId: grant.id },
                input
            );
        }),
});

export type RecognitionRouter = typeof recognitionRouter;
