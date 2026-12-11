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
import {
    getRecognitionApprovalDelegate,
    isRecognitionControllerDid,
} from 'src/recognition/approvalPolicy';
import {
    getRecognitionApproval,
    getRecognitionTemplateDigest,
    isApprovedRecognitionRecipient,
    isIdentityBoundRecognitionApproval,
    isPublishedRecognitionTemplate,
    saveRecognitionApproval,
    type RecognitionApproval,
} from 'src/recognition/approvals';
import { createRecognitionDraft, getRecognitionDraft } from 'src/recognition/drafts';
import {
    assembleRecognitionBatch,
    readRecognitionBatch,
    type RecognitionBatch,
} from 'src/recognition/batches';
import {
    queueRecognitionClaimReady,
    queueRecognitionReviewPending,
} from 'src/recognition/notifications';
import type { RecognitionDraft } from 'types/recognition';
import {
    getRecognitionDraftTemplateIds,
    RECOGNITION_DRAFT_GRANT_PREFIX,
} from 'src/recognition/grants';
import { canReviewRecognitionOAuthDraft } from 'src/recognition/oauth/bindings';
import type { ProfileType } from 'types/profile';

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

export const getRecognitionTemplate = async (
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

export const getClaimableRecognitionTemplate = async (
    boost: BoostInstance,
    issuer: Pick<ProfileType, 'profileId' | 'did'>
): Promise<RecognitionTemplate | undefined> => {
    const template = await getRecognitionTemplate(boost, issuer.profileId, issuer.did);
    return template && (await isBoostViewableByClaimLink(boost)) ? template : undefined;
};

const readReview = async (
    input: z.infer<typeof reviewInput>,
    domain: string,
    owner: ProfileType,
    snapshot?: RecognitionDraft
) => {
    const { issuerProfileId, grantId, draftId } = input;
    const draft = snapshot ?? (await getRecognitionDraft({ issuerProfileId, grantId }, draftId));
    if (!draft)
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Badge draft is unavailable.',
        });

    const [grant, boost, recipient] = await Promise.all([
        getAuthGrantById(grantId),
        getBoostById(draft.boostId),
        getProfileByProfileId(draft.recipientProfileId),
    ]);
    if (
        !grant ||
        grant.status !== 'active' ||
        grant.actAs ||
        (grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.now())) ||
        !getRecognitionDraftTemplateIds(grant.scope)?.has(draft.boostId) ||
        !(grant.challenge.startsWith(RECOGNITION_DRAFT_GRANT_PREFIX)
            ? await isAuthGrantAssociatedWithProfile(grantId, issuerProfileId)
            : await canReviewRecognitionOAuthDraft(grant, domain, issuerProfileId, draft.boostId))
    ) {
        throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'The draft authorization has expired or changed.',
        });
    }

    if (!recipient || !isRecognitionControllerDid(recipient.did)) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'The badge recipient is unavailable.',
        });
    }

    const template = boost && (await getClaimableRecognitionTemplate(boost, owner));
    if (!boost || !template) {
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

const changedReview = () =>
    new TRPCError({
        code: 'CONFLICT',
        message: 'The badge draft changed. Review it again before approval.',
    });

const checkApprovalIdentity = async (approval: RecognitionApproval, issuerDid: string) => {
    if (!isIdentityBoundRecognitionApproval(approval)) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'This approval requires a new badge nomination.',
        });
    }
    if (approval.issuerDid !== issuerDid) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Badge draft is unavailable.',
        });
    }
    const recipient = await getProfileByProfileId(approval.recipientProfileId);
    if (!isApprovedRecognitionRecipient(approval, recipient)) throw changedReview();
};

const approveReviewedDraft = async (
    input: z.infer<typeof approvalInput>,
    domain: string,
    issuer: ProfileType,
    approverProfileId: string,
    snapshot?: RecognitionDraft
) => {
    const existing = await getRecognitionApproval(input.draftId);
    if (existing && existing.issuerProfileId !== input.issuerProfileId) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Badge draft is unavailable.',
        });
    }

    if (existing) {
        await checkApprovalIdentity(existing, issuer.did);
        if (
            existing.reviewDigest !== input.reviewDigest ||
            existing.grantId !== input.grantId ||
            existing.signingAuthority.endpoint !== input.signingAuthority.endpoint ||
            existing.signingAuthority.name !== input.signingAuthority.name.toLowerCase()
        )
            throw changedReview();
        return existing;
    }

    const { approval, review } = await readReview(input, domain, issuer, snapshot);
    if (review.reviewDigest !== input.reviewDigest) throw changedReview();
    const result = await saveRecognitionApproval({
        ...approval,
        reviewDigest: review.reviewDigest,
        approverProfileId,
    });
    if (result.reviewDigest !== review.reviewDigest) throw changedReview();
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
    z.object({
        status: z.literal('approved'),
        draftId: z.uuid(),
        claim: approvalOutput,
    }),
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
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Recognition batch is unavailable.',
        });
    const issuer = await checkApprover(batch.issuerProfileId, user);
    // A revoked grant still identifies the organization that owns approved batch history.
    if (!(await isAuthGrantAssociatedWithProfile(batch.grantId, issuer.profileId))) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Recognition batch is unavailable.' });
    }
    return { batch, issuer };
};

const getBatchSigningAuthority = async (issuer: ProfileType) => {
    const signer = await getPrimarySigningAuthorityForUser(issuer);
    if (!signer) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'The organization signing authority is unavailable.',
        });
    }
    return {
        signingAuthority: {
            endpoint: signer.signingAuthority.endpoint,
            name: signer.relationship.name,
        },
    };
};

const getScopedApproval = async (batch: RecognitionBatch, draftId: string, issuerDid: string) => {
    const approved = await getRecognitionApproval(draftId);
    if (
        !approved ||
        approved.issuerProfileId !== batch.issuerProfileId ||
        approved.grantId !== batch.grantId
    ) {
        return null;
    }

    await checkApprovalIdentity(approved, issuerDid);
    return approved;
};

const canReportUnavailableDraft = (error: unknown): boolean =>
    error instanceof TRPCError && ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT'].includes(error.code);

const getBatchBadgeNames = async (
    boostIds: string[],
    issuer: Pick<ProfileType, 'profileId' | 'did'>
): Promise<Map<string, string | undefined>> => {
    if (!boostIds.length) return new Map();
    const boosts = await getBoostsByIds([...new Set(boostIds)]);
    return new Map(
        await Promise.all(
            boosts.map(
                async boost =>
                    [
                        boost.id,
                        (await getRecognitionTemplate(boost, issuer.profileId, issuer.did))?.name,
                    ] as const
            )
        )
    );
};

const getBatchStatus = async (batch: RecognitionBatch) => {
    const issuer = await getProfileByProfileId(batch.issuerProfileId);
    if (!issuer || !isRecognitionControllerDid(issuer.did)) {
        throw new TRPCError({
            code: 'NOT_FOUND',
            message: 'Recognition batch is unavailable.',
        });
    }
    const badgeNames = await getBatchBadgeNames(
        batch.drafts.map(draft => draft.boostId),
        issuer
    );
    const nominations = await Promise.all(
        batch.drafts.map(async draft => {
            const approval = await getScopedApproval(batch, draft.draftId, issuer.did).catch(
                (error: unknown) => {
                    if (!canReportUnavailableDraft(error)) throw error;
                    return null;
                }
            );
            return {
                draftId: draft.draftId,
                recipientProfileId: draft.recipientProfileId,
                badgeName: badgeNames.get(draft.boostId),
                status: approval ? ('approved' as const) : ('pending' as const),
            };
        })
    );
    return {
        batchId: batch.batchId,
        expiresAt: batch.expiresAt,
        draftCount: nominations.length,
        nominations,
    };
};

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
                !isIdentityBoundRecognitionApproval(approval) ||
                !isApprovedRecognitionRecipient(approval, ctx.user.profile) ||
                Date.parse(approval.expiresAt) <= Date.now()
            ) {
                return null;
            }

            const issuer = await getProfileByProfileId(approval.issuerProfileId);
            return issuer?.did === approval.issuerDid ? approvalOutput.parse(approval) : null;
        }),

    reviewDraft: profileRouteWithoutInputCapture
        .input(reviewInput)
        .output(reviewOutput)
        .query(async ({ ctx, input }) => {
            const issuer = await checkApprover(input.issuerProfileId, ctx.user);
            return (await readReview(input, ctx.domain, issuer)).review;
        }),

    // Tutor nominations use approveBatch, which queues the alert for the saved batch.
    approveDraft: profileRouteWithoutInputCapture
        .input(approvalInput)
        .output(approvalOutput)
        .mutation(async ({ ctx, input }) => {
            const issuer = await checkApprover(input.issuerProfileId, ctx.user);
            return approvalOutput.parse(
                await approveReviewedDraft(input, ctx.domain, issuer, ctx.user.profile.profileId)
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
            if (
                status.nominations.some(nomination => nomination.status === 'pending') &&
                !(await queueRecognitionReviewPending(batch, ctx.domain))
            ) {
                throw new TRPCError({
                    code: 'SERVICE_UNAVAILABLE',
                    message: 'Recognition review notifications are not queued yet.',
                });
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
            const { batch, issuer } = await getBatchForApprover(input.batchId, ctx.user);
            const { issuerProfileId, grantId } = batch;
            let signer: ReturnType<typeof getBatchSigningAuthority> | undefined;
            const nominations = await Promise.all(
                batch.drafts.map(async draft => {
                    const { draftId } = draft;
                    try {
                        const approved = await getScopedApproval(batch, draftId, issuer.did);
                        if (approved) {
                            return {
                                status: 'approved' as const,
                                draftId,
                                boostId: draft.boostId,
                                recipientProfileId: approved.recipientProfileId,
                                claim: approvalOutput.parse(approved),
                            };
                        }
                        const { signingAuthority } = await (signer ??=
                            getBatchSigningAuthority(issuer));
                        const { review } = await readReview(
                            { issuerProfileId, grantId, draftId, signingAuthority },
                            ctx.domain,
                            issuer,
                            draft
                        );
                        return { status: 'pending' as const, ...review };
                    } catch (error) {
                        if (!canReportUnavailableDraft(error)) throw error;
                        return { status: 'unavailable' as const, draftId };
                    }
                })
            );
            const badgeNames = await getBatchBadgeNames(
                nominations.flatMap(item => (item.status === 'approved' ? [item.boostId] : [])),
                issuer
            );
            return {
                batchId: batch.batchId,
                expiresAt: batch.expiresAt,
                issuerName: issuer.displayName,
                nominations: nominations.map(item => {
                    if (item.status !== 'approved') return item;
                    const { boostId, ...nomination } = item;
                    return { ...nomination, badgeName: badgeNames.get(boostId) };
                }),
            };
        }),

    approveBatch: profileRouteWithoutInputCapture
        .input(RecognitionBatchIdValidator.extend({ selected: batchSelection }))
        .output(z.object({ results: z.array(batchApprovalResult) }))
        .mutation(async ({ ctx, input }) => {
            const { batch, issuer } = await getBatchForApprover(input.batchId, ctx.user);
            const { issuerProfileId, grantId } = batch;
            const drafts = new Map(batch.drafts.map(draft => [draft.draftId, draft]));
            if (input.selected.some(item => !drafts.has(item.draftId))) {
                throw new TRPCError({
                    code: 'BAD_REQUEST',
                    message: 'Selection does not belong to this batch.',
                });
            }

            const { signingAuthority } = await getBatchSigningAuthority(issuer);
            const results: z.infer<typeof batchApprovalResult>[] = [];
            for (const selection of input.selected) {
                try {
                    const approval = await approveReviewedDraft(
                        { issuerProfileId, grantId, signingAuthority, ...selection },
                        ctx.domain,
                        issuer,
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
        .output(z.object({ grantId: z.string().min(1), subject: z.string().optional() }))
        .query(({ ctx }) => ({
            grantId: ctx.recognitionDraftGrant.id,
            subject: ctx.recognitionDraftGrant.subject,
        })),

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
