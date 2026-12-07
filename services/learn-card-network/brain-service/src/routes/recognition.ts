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
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import type { BoostInstance } from '@models';
import { profileRouteWithoutInputCapture, recognitionDraftRoute, t } from '@routes';
import {
    getRecognitionApprovalDelegate,
    isRecognitionControllerDid,
} from 'src/recognition/approvalPolicy';
import {
    getRecognitionApproval,
    getRecognitionTemplateDigest,
    isIdentityBoundRecognitionApproval,
    isPublishedRecognitionTemplate,
    saveRecognitionApproval,
} from 'src/recognition/approvals';
import { createRecognitionDraft, getRecognitionDraft } from 'src/recognition/drafts';
import {
    getRecognitionDraftTemplateIds,
    RECOGNITION_DRAFT_GRANT_PREFIX,
} from 'src/recognition/grants';
import type { ProfileType } from 'types/profile';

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

const checkApprover = async (
    issuerProfileId: string,
    user: {
        profile: Pick<ProfileType, 'did'>;
        isHolderVerified?: boolean;
        isAuthGrant?: boolean;
        onBehalfOf?: string;
    }
): Promise<ProfileType> => {
    const denied = new TRPCError({
        code: 'FORBIDDEN',
        message: 'A signed-in Recognition approver is required.',
    });
    if (!user.isHolderVerified || user.isAuthGrant || user.onBehalfOf) throw denied;

    const issuer = await getProfileByProfileId(issuerProfileId);
    const approverDid = user.profile.did;
    if (
        !issuer ||
        !isRecognitionControllerDid(issuer.did) ||
        !isRecognitionControllerDid(approverDid)
    ) {
        throw denied;
    }
    if (approverDid === issuer.did || approverDid === getRecognitionApprovalDelegate(issuer.did)) {
        return issuer;
    }
    throw denied;
};

const getRecognitionTemplate = async (
    boost: BoostInstance,
    issuerProfileId: string,
    issuerDid?: string
): Promise<RecognitionTemplate | undefined> => {
    const { id: boostId, name, status } = boost;
    // Recognition requires explicit publication, including for older Boosts without a status.
    if (!isPublishedRecognitionTemplate(status)) return;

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
        (issuerDid === undefined || owner.profile.did === issuerDid) &&
        (await canProfileIssueBoost(owner.profile, boost))
    ) {
        return { boostId, name, status };
    }

    return undefined;
};

const readReview = async (
    input: z.infer<typeof reviewInput>,
    domain: string,
    owner: ProfileType
) => {
    const { issuerProfileId, grantId, draftId } = input;
    const draft = await getRecognitionDraft({ issuerProfileId, grantId }, draftId);
    if (!draft) throw new TRPCError({ code: 'NOT_FOUND', message: 'Badge draft is unavailable.' });

    const [grant, ownedGrant, boost, recipient] = await Promise.all([
        getAuthGrantById(grantId),
        isAuthGrantAssociatedWithProfile(grantId, issuerProfileId),
        getBoostById(draft.boostId),
        getProfileByProfileId(draft.recipientProfileId),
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

    if (!recipient || !isRecognitionControllerDid(recipient.did)) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'The badge recipient is unavailable.' });
    }

    const template = boost && (await getRecognitionTemplate(boost, issuerProfileId, owner.did));
    if (!boost || !template || !(await isBoostViewableByClaimLink(boost))) {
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
        issuerDid: owner.did,
        recipientProfileId: recipient.profileId,
        recipientDid: recipient.did,
        evidenceRefs: draft.evidenceRefs,
        templateDigest: getRecognitionTemplateDigest(boost.boost),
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
            const issuer = await checkApprover(input.issuerProfileId, ctx.user);
            return (await readReview(input, ctx.domain, issuer)).review;
        }),

    approveDraft: profileRouteWithoutInputCapture
        .input(approvalInput)
        .output(approvalOutput)
        .mutation(async ({ ctx, input }) => {
            const issuer = await checkApprover(input.issuerProfileId, ctx.user);
            const existing = await getRecognitionApproval(input.draftId);
            if (existing && existing.issuerProfileId !== input.issuerProfileId) {
                throw new TRPCError({ code: 'NOT_FOUND', message: 'Badge draft is unavailable.' });
            }

            const conflict = new TRPCError({
                code: 'CONFLICT',
                message: 'The badge draft changed. Review it again before approval.',
            });
            if (existing) {
                if (!isIdentityBoundRecognitionApproval(existing)) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'This approval requires a new badge nomination.',
                    });
                }
                if (existing.issuerDid !== issuer.did) {
                    throw new TRPCError({
                        code: 'NOT_FOUND',
                        message: 'Badge draft is unavailable.',
                    });
                }
                const recipient = await getProfileByProfileId(existing.recipientProfileId);
                if (recipient?.did !== existing.recipientDid) throw conflict;
                if (
                    existing.reviewDigest !== input.reviewDigest ||
                    existing.grantId !== input.grantId ||
                    existing.signingAuthority.endpoint !== input.signingAuthority.endpoint ||
                    existing.signingAuthority.name !== input.signingAuthority.name.toLowerCase()
                )
                    throw conflict;
                return approvalOutput.parse(existing);
            }

            const { approval, review } = await readReview(input, ctx.domain, issuer);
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
