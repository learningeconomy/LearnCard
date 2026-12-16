import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { previewRecognitionTemplate } from '@learncard/helpers';
import {
    RecognitionAuthorTemplateInputValidator,
    RecognitionAuthorTemplateReceiptValidator,
    RecognitionPublishTemplateInputValidator,
    UnsignedAchievementCredentialValidator,
    type RecognitionAuthorTemplateReceipt,
    type RecognitionTemplatePreviewResult,
} from '@learncard/types';

import { createBoost } from '@accesslayer/boost/create';
import { getBoostById } from '@accesslayer/boost/read';
import { canProfileEditBoost, getBoostOwner } from '@accesslayer/boost/relationships/read';
import { publishRecognitionBoost, RECOGNITION_TEMPLATE_TYPE } from '@accesslayer/boost/update';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getBoostUri } from '@helpers/boost.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import { recognitionAuthorRoute } from '@routes';
import { BoostStatus } from 'types/boost';

type Preview = Extract<RecognitionTemplatePreviewResult, { valid: true }>['preview'];

export const makeBadgeTemplate = (preview: Preview, issuerDid: string) => {
    const { name, description, criteria, image, alignment, ctid } = preview;
    const artwork = image ? { id: image, type: 'Image' } : undefined;

    return UnsignedAchievementCredentialValidator.parse({
        '@context': [
            'https://www.w3.org/ns/credentials/v2',
            'https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json',
        ],
        id: `urn:uuid:${randomUUID()}`,
        type: ['VerifiableCredential', 'OpenBadgeCredential'],
        issuer: issuerDid,
        validFrom: new Date().toISOString(),
        name,
        description,
        image: artwork,
        credentialSubject: {
            id: 'did:example:123',
            type: ['AchievementSubject'],
            achievement: {
                id: `urn:uuid:${randomUUID()}`,
                type: ['Achievement'],
                name,
                description,
                criteria,
                image: artwork,
                alignment: alignment?.map(entry => ({ ...entry, type: ['Alignment'] })),
                ctid,
            },
        },
    });
};

const receipt = (
    boostId: string,
    domain: string,
    name: string,
    status: RecognitionAuthorTemplateReceipt['status']
): RecognitionAuthorTemplateReceipt => ({
    boostId,
    boostUri: getBoostUri(boostId, domain),
    name,
    status,
});

export const recognitionAuthorProcedures = {
    getAuthorGrantBinding: recognitionAuthorRoute
        .output(z.object({ grantId: z.string().min(1) }))
        .query(({ ctx }) => ({ grantId: ctx.recognitionAuthorGrant.id })),

    draftRecognitionTemplate: recognitionAuthorRoute
        .input(RecognitionAuthorTemplateInputValidator)
        .output(RecognitionAuthorTemplateReceiptValidator)
        .mutation(async ({ ctx, input }) => {
            const result = previewRecognitionTemplate(input.template);
            if (!result.valid) {
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Check the badge template.' });
            }

            const grant = ctx.recognitionAuthorGrant;
            await enforceRateLimits([
                {
                    key: `recognitionAuthorTemplateLimit|${grant.id}`,
                    limit: 100,
                    windowSeconds: 24 * 60 * 60,
                    description: 'daily badge template drafts for this author grant',
                },
            ]);
            const profile = await getProfileByProfileId(grant.profileId);
            if (!profile) throw new TRPCError({ code: 'UNAUTHORIZED' });

            const badge = makeBadgeTemplate(
                result.preview,
                getDidWeb(ctx.domain, profile.profileId)
            );
            const boost = await createBoost(
                badge,
                profile,
                {
                    name: result.preview.name,
                    category: 'Achievement',
                    type: RECOGNITION_TEMPLATE_TYPE,
                    status: BoostStatus.enum.DRAFT,
                },
                ctx.domain
            );
            return receipt(boost.id, ctx.domain, result.preview.name, 'DRAFT');
        }),

    publishRecognitionTemplate: recognitionAuthorRoute
        .input(RecognitionPublishTemplateInputValidator)
        .output(RecognitionAuthorTemplateReceiptValidator)
        .mutation(async ({ ctx, input }) => {
            const unavailable = new TRPCError({
                code: 'NOT_FOUND',
                message: 'Badge template is unavailable.',
            });
            const boost = await getBoostById(input.boostId);
            if (!boost?.name || boost.type !== RECOGNITION_TEMPLATE_TYPE) {
                throw unavailable;
            }

            const owner = await getBoostOwner(boost);
            if (
                owner?.type !== 'profile' ||
                owner.profile.profileId !== ctx.recognitionAuthorGrant.profileId ||
                !(await canProfileEditBoost(owner.profile, boost))
            ) {
                throw unavailable;
            }

            const published = await publishRecognitionBoost(boost.id, input.lock === true);
            if (!published) throw unavailable;
            return receipt(boost.id, ctx.domain, published.name, published.status);
        }),
};
