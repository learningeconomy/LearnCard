import { createHash } from 'node:crypto';
import { TRPCError } from '@trpc/server';
import { RecognitionAuthorizeCardApprovalInputValidator } from '@learncard/types';
import { z } from 'zod';

import cache from '@cache';

const CARD_APPROVAL_TTL_MS = 5 * 60 * 1000;
const controllerDid = z.string().startsWith('did:');
const authorizationValidator = RecognitionAuthorizeCardApprovalInputValidator.omit({
    challenge: true,
}).extend({
    issuerProfileId: z.string().min(1),
    issuerDid: controllerDid,
    grantId: z.string().min(1),
    reviewerProfileId: z.string().min(1),
    reviewerDid: controllerDid,
    expiresAt: z.iso.datetime(),
});

export type RecognitionCardAuthorization = z.infer<typeof authorizationValidator>;
type CardAuthorizationRequest = Omit<RecognitionCardAuthorization, 'expiresAt'>;

export const hashRecognitionCardVerifier = (verifier: string): string =>
    createHash('sha256').update(verifier).digest('hex');

// v1 confirmations only identify the issuer and reviewer by their mutable profile handles.
const keyFor = (domain: string, challenge: string): string =>
    `recognitionCardApproval:v2:${createHash('sha256')
        .update(JSON.stringify([domain, challenge]))
        .digest('hex')}`;

export const readRecognitionCardAuthorization = async (
    domain: string,
    challenge: string
): Promise<RecognitionCardAuthorization | null> => {
    let raw: string | null;
    try {
        raw = await (cache.redis ?? cache.node).get(keyFor(domain, challenge));
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (raw === null) return null;

    try {
        return authorizationValidator.parse(JSON.parse(raw));
    } catch {
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR' });
    }
};

export const checkRecognitionCardAuthorization = (
    authorization: RecognitionCardAuthorization,
    request: CardAuthorizationRequest
): RecognitionCardAuthorization => {
    if (
        authorization.batchId !== request.batchId ||
        authorization.grantId !== request.grantId ||
        authorization.issuerProfileId !== request.issuerProfileId ||
        authorization.issuerDid !== request.issuerDid ||
        authorization.reviewerProfileId !== request.reviewerProfileId ||
        authorization.reviewerDid !== request.reviewerDid ||
        authorization.selected.length !== request.selected.length ||
        !authorization.selected.every(
            (item, index) =>
                item.draftId === request.selected[index]?.draftId &&
                item.reviewDigest === request.selected[index]?.reviewDigest
        ) ||
        Date.parse(authorization.expiresAt) <= Date.now()
    ) {
        throw new TRPCError({
            code: 'CONFLICT',
            message: 'Start a new confirmation in the Recognition card.',
        });
    }
    return authorization;
};

/** Keep the binding until the batch expires, even after the shorter approval window closes. */
export const saveRecognitionCardAuthorization = async (
    domain: string,
    challenge: string,
    request: CardAuthorizationRequest,
    batchExpiresAt: string
): Promise<RecognitionCardAuthorization> => {
    const now = Date.now();
    const remainingMs = Date.parse(batchExpiresAt) - now;
    if (remainingMs <= 0) throw new TRPCError({ code: 'NOT_FOUND' });

    const authorization = authorizationValidator.parse({
        ...request,
        expiresAt: new Date(now + Math.min(CARD_APPROVAL_TTL_MS, remainingMs)).toISOString(),
    });

    let saved: string | null;
    try {
        saved = await (cache.redis ?? cache.node).set(
            keyFor(domain, challenge),
            JSON.stringify(authorization),
            'PX',
            remainingMs,
            'NX'
        );
    } catch {
        throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    }
    if (saved) return authorization;

    const concurrent = await readRecognitionCardAuthorization(domain, challenge);
    if (!concurrent) throw new TRPCError({ code: 'SERVICE_UNAVAILABLE' });
    return checkRecognitionCardAuthorization(concurrent, request);
};
