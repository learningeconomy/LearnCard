import { randomUUID } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import { previewRecognitionTemplate } from '@learncard/helpers';
import {
    RecognitionAuthorTemplateIdValidator,
    RecognitionAuthorTemplateInputValidator,
    RecognitionAuthorTemplateReceiptValidator,
    UnsignedAchievementCredentialValidator,
    type RecognitionAuthorTemplateReceipt,
    type RecognitionTemplatePreviewResult,
} from '@learncard/types';

import { createBoost } from '@accesslayer/boost/create';
import { getBoostById } from '@accesslayer/boost/read';
import { canProfileEditBoost, getBoostOwner } from '@accesslayer/boost/relationships/read';
import { updateBoost } from '@accesslayer/boost/update';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getBoostUri } from '@helpers/boost.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { recognitionAuthorRoute } from '@routes';
import { BoostStatus } from 'types/boost';

type Preview = Extract<RecognitionTemplatePreviewResult, { valid: true }>['preview'];
const RECOGNITION_TEMPLATE_TYPE = 'Recognition';

const makeBadgeTemplate = (preview: Preview, issuerDid: string) => {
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

            const profile = await getProfileByProfileId(ctx.recognitionAuthorGrant.profileId);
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
        .input(RecognitionAuthorTemplateIdValidator)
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

            if (boost.status === BoostStatus.enum.LIVE) {
                return receipt(boost.id, ctx.domain, boost.name, 'LIVE');
            }
            if (boost.status !== BoostStatus.enum.DRAFT) throw unavailable;

            await updateBoost(boost, { status: BoostStatus.enum.LIVE });
            return receipt(boost.id, ctx.domain, boost.name, 'LIVE');
        }),
};
