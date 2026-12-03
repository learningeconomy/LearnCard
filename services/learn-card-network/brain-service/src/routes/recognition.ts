import { TRPCError } from '@trpc/server';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { isDisplayOnlyAnchorTemplate } from '@learncard/helpers';
import {
    RECOGNITION_BATCH_LIMIT,
    RecognitionBatchIdValidator,
    RecognitionBatchInputValidator,
    RecognitionBatchStatusValidator,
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
import {
    getPrimarySigningAuthorityForUser,
    getSigningAuthorityForUserByName,
} from '@accesslayer/signing-authority/relationships/read';
import {
    getBoostUri,
    isBoostViewableByClaimLink,
    isDirectRecognitionClaimHolder,
} from '@helpers/boost.helpers';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import type { BoostInstance } from '@models';
import { profileRouteWithoutInputCapture, recognitionDraftRoute, t } from '@routes';
import { getRecognitionApproval, saveRecognitionApproval } from 'src/recognition/approvals';
import { createRecognitionDraft, getRecognitionDraft } from 'src/recognition/drafts';
import {
    assembleRecognitionBatch,
    readRecognitionBatch,
    type RecognitionBatch,
} from 'src/recognition/batches';
import { getRecognitionApprovalDelegate } from 'src/recognition/approvalPolicy';
import {
    queueRecognitionClaimReady,
    queueRecognitionReviewPending,
} from 'src/recognition/notifications';
import type { RecognitionDraft } from 'types/recognition';
import {
    getRecognitionDraftTemplateIds,
    RECOGNITION_DRAFT_GRANT_PREFIX,
} from 'src/recognition/grants';
import { BoostStatus } from 'types/boost';
import { recognitionAuthorProcedures } from './recognition-authoring';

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

    if (getRecognitionApprovalDelegate(issuerProfileId) !== approver) throw denied;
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

const readReview = async (
    input: z.infer<typeof reviewInput>,
    domain: string,
    snapshot?: RecognitionDraft
) => {
    const { issuerProfileId, grantId, draftId } = input;
    const draft = snapshot ?? (await getRecognitionDraft({ issuerProfileId, grantId }, draftId));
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

const approveReviewedDraft = async (
    input: z.infer<typeof approvalInput>,
    domain: string,
    approverProfileId: string,
    snapshot?: RecognitionDraft
) => {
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
        return existing;
    }

    const { approval, review } = await readReview(input, domain, snapshot);
    if (review.reviewDigest !== input.reviewDigest) throw conflict;
    const result = await saveRecognitionApproval({
        ...approval,
        reviewDigest: review.reviewDigest,
        approverProfileId,
    });
    if (result.reviewDigest !== review.reviewDigest) throw conflict;
    return result;
};

const batchReviewResult = z.discriminatedUnion('status', [
    reviewOutput.extend({ status: z.literal('pending') }),
    z.object({
        status: z.literal('approved'),
        draftId: z.uuid(),
        recipientProfileId: z.string(),
        badgeName: z.string().optional(),
        claim: approvalOutput,
    }),
    z.object({ status: z.literal('unavailable'), draftId: z.uuid() }),
]);

const batchApprovalResult = z.discriminatedUnion('status', [
    z.object({ status: z.literal('approved'), draftId: z.uuid(), claim: approvalOutput }),
    z.object({ status: z.literal('unavailable'), draftId: z.uuid() }),
]);

const batchSelection = z
    .array(approvalInput.pick({ draftId: true, reviewDigest: true }))
    .min(1)
    .max(RECOGNITION_BATCH_LIMIT)
    .refine(selected => new Set(selected.map(item => item.draftId)).size === selected.length);

const getBatchForApprover = async (batchId: string, user: Parameters<typeof checkApprover>[1]) => {
    const batch = await readRecognitionBatch(batchId);
    if (!batch)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Recognition batch is unavailable.' });
    checkApprover(batch.issuerProfileId, user);
    return batch;
};

const getBatchSigningAuthority = async (issuerProfileId: string) => {
    const owner = await getProfileByProfileId(issuerProfileId);
    const signer = owner && (await getPrimarySigningAuthorityForUser(owner));
    if (!signer) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'The organization signing authority is unavailable.',
        });
    }
    return {
        issuerName: owner.displayName,
        signingAuthority: {
            endpoint: signer.signingAuthority.endpoint,
            name: signer.relationship.name,
        },
    };
};

const getScopedApproval = async (batch: RecognitionBatch, draftId: string) => {
    const approved = await getRecognitionApproval(draftId);
    return approved &&
        approved.issuerProfileId === batch.issuerProfileId &&
        approved.grantId === batch.grantId
        ? approved
        : null;
};

const getBatchStatus = async (batch: RecognitionBatch) => {
    const boostIds = [...new Set(batch.drafts.map(draft => draft.boostId))];
    const boosts = await getBoostsByIds(boostIds);
    const badgeNames = new Map(
        await Promise.all(
            boosts.map(
                async boost =>
                    [
                        boost.id,
                        (await getRecognitionTemplate(boost, batch.issuerProfileId))?.name,
                    ] as const
            )
        )
    );
    const nominations = await Promise.all(
        batch.drafts.map(async draft => ({
            draftId: draft.draftId,
            recipientProfileId: draft.recipientProfileId,
            badgeName: badgeNames.get(draft.boostId),
            status: (await getScopedApproval(batch, draft.draftId))
                ? ('approved' as const)
                : ('pending' as const),
        }))
    );
    return {
        batchId: batch.batchId,
        expiresAt: batch.expiresAt,
        draftCount: nominations.length,
        nominations,
    };
};

const canReportUnavailableDraft = (error: unknown): boolean =>
    error instanceof TRPCError && ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT'].includes(error.code);

export const recognitionRouter = t.router({
    ...recognitionAuthorProcedures,
    getMyRecognitionClaim: profileRouteWithoutInputCapture
        .input(z.strictObject({ draftId: z.uuid() }))
        .output(approvalOutput.nullable())
        .query(async ({ ctx, input }) => {
            if (!isDirectRecognitionClaimHolder(ctx.user)) {
                throw new TRPCError({ code: 'FORBIDDEN' });
            }

            const approval = await getRecognitionApproval(input.draftId);
            if (
                !approval ||
                approval.draftId !== input.draftId ||
                approval.recipientProfileId !== ctx.user.profile.profileId ||
                Date.parse(approval.expiresAt) <= Date.now()
            ) {
                return null;
            }

            return approvalOutput.parse(approval);
        }),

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
            return approvalOutput.parse(
                await approveReviewedDraft(input, ctx.domain, ctx.user.profile.profileId)
            );
        }),

    assembleBatch: recognitionDraftRoute
        .input(RecognitionBatchInputValidator)
        .output(RecognitionBatchStatusValidator)
        .mutation(async ({ ctx, input }) => {
            const grant = ctx.recognitionDraftGrant;
            await enforceRateLimits([
                {
                    key: `recognitionBatchLimit|${grant.id}`,
                    limit: 100,
                    windowSeconds: 24 * 60 * 60,
                    description: 'daily recognition batch requests for this grant',
                },
            ]);
            const batch = await assembleRecognitionBatch(
                { issuerProfileId: grant.profileId, grantId: grant.id },
                grant.templateIds,
                input.draftIds
            );
            const status = await getBatchStatus(batch);
            if (status.nominations.some(nomination => nomination.status === 'pending')) {
                await queueRecognitionReviewPending(batch, ctx.domain);
            }
            return status;
        }),

    getBatchStatus: recognitionDraftRoute
        .input(RecognitionBatchIdValidator)
        .output(RecognitionBatchStatusValidator)
        .query(async ({ ctx, input }) => {
            const grant = ctx.recognitionDraftGrant;
            const batch = await readRecognitionBatch(input.batchId);
            if (
                !batch ||
                batch.grantId !== grant.id ||
                batch.issuerProfileId !== grant.profileId ||
                batch.drafts.some(draft => !grant.templateIds.has(draft.boostId))
            ) {
                throw new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'Recognition batch is unavailable.',
                });
            }
            return getBatchStatus(batch);
        }),

    reviewBatch: profileRouteWithoutInputCapture
        .input(RecognitionBatchIdValidator)
        .output(
            z.object({
                batchId: RecognitionBatchIdValidator.shape.batchId,
                expiresAt: z.iso.datetime(),
                issuerName: z.string().optional(),
                nominations: z.array(batchReviewResult),
            })
        )
        .query(async ({ ctx, input }) => {
            const batch = await getBatchForApprover(input.batchId, ctx.user);
            const { issuerProfileId, grantId } = batch;
            const { issuerName, signingAuthority } =
                await getBatchSigningAuthority(issuerProfileId);
            const nominations = await Promise.all(
                batch.drafts.map(async draft => {
                    const { draftId } = draft;
                    const approved = await getScopedApproval(batch, draftId);
                    if (approved) {
                        const boost = await getBoostById(draft.boostId);
                        return {
                            status: 'approved' as const,
                            draftId,
                            recipientProfileId: draft.recipientProfileId,
                            badgeName: boost
                                ? (await getRecognitionTemplate(boost, issuerProfileId))?.name
                                : undefined,
                            claim: approvalOutput.parse(approved),
                        };
                    }
                    try {
                        const { review } = await readReview(
                            { issuerProfileId, grantId, draftId, signingAuthority },
                            ctx.domain,
                            draft
                        );
                        return { status: 'pending' as const, ...review };
                    } catch (error) {
                        if (!canReportUnavailableDraft(error)) throw error;
                        return { status: 'unavailable' as const, draftId };
                    }
                })
            );
            return { batchId: batch.batchId, expiresAt: batch.expiresAt, issuerName, nominations };
        }),

    approveBatch: profileRouteWithoutInputCapture
        .input(RecognitionBatchIdValidator.extend({ selected: batchSelection }))
        .output(z.object({ results: z.array(batchApprovalResult) }))
        .mutation(async ({ ctx, input }) => {
            const batch = await getBatchForApprover(input.batchId, ctx.user);
            const { issuerProfileId, grantId } = batch;
            const drafts = new Map(batch.drafts.map(draft => [draft.draftId, draft]));
            if (input.selected.some(item => !drafts.has(item.draftId))) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Selection does not belong to this batch.',
                });
            }

            const { signingAuthority } = await getBatchSigningAuthority(issuerProfileId);
            const results: z.infer<typeof batchApprovalResult>[] = [];
            for (const selection of input.selected) {
                try {
                    const approval = await approveReviewedDraft(
                        { issuerProfileId, grantId, signingAuthority, ...selection },
                        ctx.domain,
                        ctx.user.profile.profileId,
                        drafts.get(selection.draftId)
                    );
                    await queueRecognitionClaimReady(batch, approval, ctx.domain);
                    results.push({
                        status: 'approved',
                        draftId: selection.draftId,
                        claim: approvalOutput.parse(approval),
                    });
                } catch (error) {
                    if (!canReportUnavailableDraft(error)) throw error;
                    results.push({ status: 'unavailable', draftId: selection.draftId });
                }
            }
            return { results };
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
