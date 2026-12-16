import { TRPCError } from '@trpc/server';
import { previewRecognitionTemplate } from '@learncard/helpers';
import {
    RecognitionAutonomousBadgeInputValidator,
    RecognitionAutonomousBadgeReceiptValidator,
} from '@learncard/types';
import { z } from 'zod';

import { getBoostById } from '@accesslayer/boost/read';
import { createSessionDesignBoost } from '@accesslayer/boost/recognition-session';
import {
    getPrimarySigningAuthorityForUser,
    getSigningAuthorityForUserByName,
} from '@accesslayer/signing-authority/relationships/read';
import { getBoostUri, isBoostViewableByClaimLink } from '@helpers/boost.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { recognitionSessionDesignRoute } from '@routes';
import {
    saveRecognitionApproval,
    getRecognitionApproval,
    matchesApprovedRecognitionTemplate,
    type RecognitionApproval,
} from 'src/recognition/approvals';
import {
    readSessionDesignGrant,
    type RecognitionSessionDesignGrant,
} from 'src/recognition/sessionDesignPolicy';
import {
    reserveSessionDesign,
    SESSION_DESIGN_WINDOW_MS,
    type SessionDesignReservation,
} from 'src/recognition/sessionDesignReservation';

import { makeBadgeTemplate } from './recognition-authoring';

const requireSessionGrant = async (
    id: string,
    providerProfileId: string,
    learnerDid: string | undefined,
    missingGrantCode: 'FORBIDDEN' | 'UNAUTHORIZED' = 'FORBIDDEN'
) => {
    const grant = await readSessionDesignGrant(id, learnerDid);
    if (grant?.provider.profileId !== providerProfileId) {
        throw new TRPCError({
            code: missingGrantCode,
            message: 'Session badge design is unavailable.',
        });
    }
    return grant;
};

const getReceipt = (
    approval: RecognitionApproval,
    grant: RecognitionSessionDesignGrant,
    reservation: SessionDesignReservation,
    boostUri: string,
    badgeName: string
) => {
    if (
        approval.draftId !== reservation.draftId ||
        approval.grantId !== grant.id ||
        approval.issuerProfileId !== grant.provider.profileId ||
        approval.issuerDid !== grant.provider.did ||
        approval.recipientProfileId !== grant.recipient.profileId ||
        approval.recipientDid !== grant.recipient.did ||
        approval.boostUri !== boostUri ||
        approval.reviewDigest !== reservation.requestDigest ||
        approval.assessmentSource !== 'ai-session-design' ||
        Date.parse(approval.expiresAt) <= Date.now()
    ) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'The session badge offer is unavailable.',
        });
    }
    return { draftId: approval.draftId, badgeName, expiresAt: approval.expiresAt };
};

export const recognitionSessionDesignProcedures = {
    getSessionDesignGrantBinding: recognitionSessionDesignRoute
        .output(z.strictObject({ grantId: z.uuid(), subject: z.string().min(1) }))
        .query(async ({ ctx }) => {
            const { id, profileId, learnerDid } = ctx.recognitionSessionDesignGrant;
            const grant = await requireSessionGrant(id, profileId, learnerDid, 'UNAUTHORIZED');
            return { grantId: id, subject: grant.recipient.did };
        }),

    createAndOfferSessionBadge: recognitionSessionDesignRoute
        .input(RecognitionAutonomousBadgeInputValidator)
        .output(RecognitionAutonomousBadgeReceiptValidator)
        .mutation(async ({ ctx, input }) => {
            const { id, profileId, learnerDid } = ctx.recognitionSessionDesignGrant;
            const grant = await requireSessionGrant(id, profileId, learnerDid);
            const result = previewRecognitionTemplate(input.template);
            if (!result.valid) {
                throw new TRPCError({ code: 'BAD_REQUEST', message: 'Check the badge design.' });
            }
            const { name } = result.preview;
            const providerSigner = await getPrimarySigningAuthorityForUser(grant.provider);
            const reservation = await reserveSessionDesign(
                grant,
                input.assessmentId,
                // The strict autonomous input accepts only these template fields.
                // If it expands, include the new fields in the reservation digest.
                [
                    name,
                    result.preview.description,
                    result.preview.criteria.narrative,
                    input.assessmentEvidence,
                ],
                Boolean(providerSigner)
            );
            const noPrimarySigner = () =>
                new TRPCError({
                    code: 'NOT_FOUND',
                    message: 'The provider signing authority is unavailable.',
                });
            if (!reservation) throw noPrimarySigner();
            const boostUri = getBoostUri(reservation.boostId, ctx.domain);
            const existing = await getRecognitionApproval(reservation.draftId);
            if (existing) {
                const receipt = getReceipt(existing, grant, reservation, boostUri, name);
                const { endpoint, name: authorityName, did } = existing.signingAuthority;
                const [boost, signer] = await Promise.all([
                    getBoostById(reservation.boostId),
                    getSigningAuthorityForUserByName(grant.provider, endpoint, authorityName),
                ]);
                if (
                    signer?.relationship.did !== did ||
                    !boost ||
                    !matchesApprovedRecognitionTemplate(existing, boost) ||
                    !(await isBoostViewableByClaimLink(boost))
                ) {
                    throw new TRPCError({
                        code: 'CONFLICT',
                        message: 'The session badge offer is unavailable.',
                    });
                }
                return receipt;
            }
            if (!providerSigner) throw noPrimarySigner();
            if (Date.parse(reservation.reservedAt) + SESSION_DESIGN_WINDOW_MS <= Date.now()) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'This session badge attempt expired.',
                });
            }
            const badgeTemplate = makeBadgeTemplate(
                {
                    ...result.preview,
                    description: `${result.preview.description}\n\nAssessed by an AI agent during a learning session.`,
                },
                getDidWeb(ctx.domain, grant.provider.profileId)
            );
            const badge = await createSessionDesignBoost(
                grant,
                reservation,
                ctx.domain,
                badgeTemplate,
                name
            );

            const { endpoint } = providerSigner.signingAuthority;
            const { name: authorityName, did } = providerSigner.relationship;
            const [currentGrant, currentSigner] = await Promise.all([
                requireSessionGrant(id, profileId, learnerDid),
                getSigningAuthorityForUserByName(grant.provider, endpoint, authorityName),
            ]);
            if (
                currentGrant.provider.did !== grant.provider.did ||
                currentGrant.recipient.did !== grant.recipient.did ||
                currentGrant.recipient.profileId !== grant.recipient.profileId ||
                currentGrant.scope !== grant.scope ||
                currentSigner?.relationship.did !== did
            ) {
                throw new TRPCError({
                    code: 'CONFLICT',
                    message: 'The provider authorization changed.',
                });
            }
            const approval = await saveRecognitionApproval({
                draftId: reservation.draftId,
                grantId: id,
                boostUri,
                issuerProfileId: grant.provider.profileId,
                issuerDid: grant.provider.did,
                approverProfileId: grant.provider.profileId,
                recipientProfileId: grant.recipient.profileId,
                recipientDid: grant.recipient.did,
                templateDigest: badge.digest,
                reviewDigest: reservation.requestDigest,
                evidenceRefs: [input.assessmentEvidence],
                signingAuthority: { endpoint, name: authorityName, did },
                assessmentSource: 'ai-session-design',
            });
            return getReceipt(approval, grant, reservation, boostUri, badge.name);
        }),
};
