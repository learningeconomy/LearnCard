import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
    RecognitionPersonalBadgeProposalValidator,
    RecognitionPersonalEmailRecipientValidator,
} from '@learncard/types';
import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { createBoost } from '@accesslayer/boost/create';
import { getProfileByVerifiedContactMethod } from '@accesslayer/contact-method/relationships/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getProfilesThatManageAProfile } from '@accesslayer/profile/relationships/read';
import { getPrimarySigningAuthorityForUser } from '@accesslayer/signing-authority/relationships/read';
import { sendBoost } from '@helpers/boost.helpers';
import { isRelationshipBlocked } from '@helpers/connection.helpers';
import { setCredentialSubjectIds } from '@helpers/credentialSubject.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { issueKeyedInboxCredential } from '@helpers/inbox-queue.helpers';
import { enforceRateLimitOnce, enforceRateLimits } from '@helpers/rateLimit.helpers';
import { issueCredentialWithSigningAuthority } from '@helpers/signingAuthority.helpers';
import { openRouteWithoutInputCapture, t, type Context } from '@routes';
import { BoostStatus } from 'types/boost';
import type { ProfileType } from 'types/profile';

import { readPersonalSendGrant } from '../recognition/oauth/personalSendGrant';
import { getRecognitionOAuthKv, isPersonalChatPilot } from '../recognition/oauth/runtime';
import { makeBadgeTemplate } from './recognition-authoring';

const PROPOSAL_TTL_SECONDS = 10 * 60;
const RECEIPT_TTL_SECONDS = 24 * 60 * 60;
const fields = RecognitionPersonalBadgeProposalValidator.shape;
const recipientHandle = fields.recipientProfileId;
const recipientEmail = RecognitionPersonalEmailRecipientValidator.transform(value =>
    value.toLowerCase()
);
const previewDetails = { name: fields.name, description: fields.description };
const previewInput = z.union([
    z.strictObject({ ...previewDetails, recipientProfileId: recipientHandle }),
    z.strictObject({ ...previewDetails, recipientEmail }),
]);
const confirmationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const confirmInput = z.strictObject({ proposalId: z.uuid(), confirmationToken });
const previewOutput = z.object({
    proposalId: z.uuid(),
    confirmationToken,
    senderProfileId: recipientHandle,
    recipientProfileId: recipientHandle.optional(),
    recipientDisplayName: z.string().optional(),
    recipientEmail: recipientEmail.optional(),
    recipientAddressedByEmail: z.literal(true).optional(),
    ...previewDetails,
});
const receipt = z.object({
    status: z.enum(['sent', 'emailPending']),
    receiptId: z.uuid(),
});
const proposalRecord = z.object({
    grantId: z.uuid(),
    senderProfileId: recipientHandle,
    domain: z.string(),
    tokenDigest: z.string().regex(/^[0-9a-f]{64}$/u),
    recipient: z.union([
        z.object({ handle: recipientHandle, did: z.string() }),
        z.object({ email: recipientEmail, did: z.string().nullable() }),
    ]),
    ...previewDetails,
});
const receiptRecord = proposalRecord
    .pick({ grantId: true, senderProfileId: true, domain: true, tokenDigest: true })
    .extend({ receipt });

const digest = (value: string): string => createHash('sha256').update(value).digest('hex');
const proposalKey = (id: string): string => `personal-send:proposal:${id}`;
const attemptKey = (id: string): string => `personal-send:attempt:${id}`;
const receiptKey = (id: string): string => `personal-send:receipt:${id}`;
const readRecord = <T>(value: string | null, schema: z.ZodType<T>): T | undefined =>
    value === null ? undefined : schema.parse(JSON.parse(value));

const cannotSend = () =>
    new TRPCError({ code: 'FORBIDDEN', message: 'This recipient is unavailable.' });
const unavailable = () =>
    new TRPCError({ code: 'NOT_FOUND', message: 'This badge confirmation is unavailable.' });
const unknownResult = () =>
    new TRPCError({
        code: 'CONFLICT',
        message: 'Check your LearnCard send history before trying again.',
    });

const isPersonalProfile = (profile: ProfileType): boolean =>
    !profile.isServiceProfile && (profile.type === undefined || profile.type === 'person');

const requireEligibleRecipient = async (
    sender: ProfileType,
    recipient: ProfileType
): Promise<void> => {
    if (
        !isPersonalProfile(recipient) ||
        sender.did === recipient.did ||
        (await getProfilesThatManageAProfile(recipient.profileId)).length > 0 ||
        (await isRelationshipBlocked(sender, recipient))
    ) {
        throw cannotSend();
    }
};

type ProposalRecipient = z.infer<typeof proposalRecord>['recipient'];

const resolveHandleRecipient = async (
    handle: string,
    expectedDid?: string
): Promise<ProfileType> => {
    const target = await getProfileByProfileId(handle);
    if (!target || target.profileId !== handle || (expectedDid && target.did !== expectedDid)) {
        throw cannotSend();
    }
    return target;
};

const requirePersonalSend = async (ctx: Context) => {
    const assertion = ctx.recognitionPersonalSend;
    if (
        !assertion ||
        ctx.user ||
        ctx.actAs ||
        assertion.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Reconnect your personal badges.' });
    }
    const kv = getRecognitionOAuthKv();
    const grant = await readPersonalSendGrant(kv, assertion.grantId);
    if (
        !grant ||
        grant.clientId !== assertion.clientId ||
        grant.subject !== assertion.subject ||
        !isPersonalChatPilot(grant.clientId, grant.profileId)
    ) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Reconnect your personal badges.' });
    }
    const sender = await getProfileByProfileId(grant.profileId);
    if (
        !sender ||
        sender.did !== grant.subject ||
        sender.profileId !== grant.profileId ||
        !isPersonalProfile(sender)
    ) {
        throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Reconnect your personal badges.' });
    }
    return { kv, grantId: assertion.grantId, sender };
};

const requireSigner = async (sender: ProfileType) => {
    const signer = await getPrimarySigningAuthorityForUser(sender);
    if (!signer) {
        throw new TRPCError({
            code: 'PRECONDITION_FAILED',
            message: 'Set up a LearnCard signing authority before sending badges in chat.',
        });
    }
    return signer;
};

const isConfirmationFor = (
    record: z.infer<typeof proposalRecord> | z.infer<typeof receiptRecord>,
    grantId: string,
    sender: ProfileType,
    domain: string,
    token: string
): boolean =>
    record.grantId === grantId &&
    record.senderProfileId === sender.profileId &&
    record.domain === domain &&
    timingSafeEqual(Buffer.from(record.tokenDigest, 'hex'), Buffer.from(digest(token), 'hex'));

export const recognitionPersonalSendRouter = t.router({
    prepare: openRouteWithoutInputCapture
        .input(previewInput)
        .output(previewOutput)
        .mutation(async ({ ctx, input }) => {
            const { kv, grantId, sender } = await requirePersonalSend(ctx);
            await enforceRateLimits([
                {
                    key: `recognitionPersonalPreview|${sender.profileId}`,
                    limit: 30,
                    windowSeconds: 60 * 60,
                    description: 'badge previews for this account',
                },
            ]);
            await requireSigner(sender);
            let recipient: ProposalRecipient;
            let target: ProfileType | null;
            const { name, description } = input;
            if ('recipientEmail' in input) {
                const email = input.recipientEmail;
                if ([name, description].some(text => text.toLowerCase().includes(email))) {
                    throw new TRPCError({
                        code: 'BAD_REQUEST',
                        message:
                            'Leave the recipient’s email address out of the badge title and description.',
                    });
                }
                target = await getProfileByVerifiedContactMethod('email', email);
                recipient = { email, did: target?.did ?? null };
            } else {
                target = await resolveHandleRecipient(input.recipientProfileId);
                recipient = { handle: target.profileId, did: target.did };
            }
            if (target) await requireEligibleRecipient(sender, target);
            const proposalId = randomUUID();
            const token = randomBytes(32).toString('base64url');
            const proposal = {
                grantId,
                senderProfileId: sender.profileId,
                domain: ctx.domain,
                tokenDigest: digest(token),
                recipient,
                name,
                description,
            };
            if (
                !(await kv.setIfAbsent(
                    proposalKey(proposalId),
                    JSON.stringify(proposal),
                    PROPOSAL_TTL_SECONDS
                ))
            ) {
                throw new TRPCError({ code: 'CONFLICT', message: 'Open a new badge preview.' });
            }
            return {
                proposalId,
                confirmationToken: token,
                senderProfileId: sender.profileId,
                name,
                description,
                ...('email' in recipient
                    ? {
                          recipientAddressedByEmail: true as const,
                          recipientEmail: recipient.email,
                      }
                    : {
                          recipientProfileId: recipient.handle,
                          recipientDisplayName: target?.displayName,
                      }),
            };
        }),
    confirm: openRouteWithoutInputCapture
        .input(confirmInput)
        .output(receipt)
        .mutation(async ({ ctx, input }) => {
            const { kv, grantId, sender } = await requirePersonalSend(ctx);
            const { proposalId, confirmationToken: token } = input;
            const matches = (
                record: z.infer<typeof proposalRecord> | z.infer<typeof receiptRecord>
            ) => isConfirmationFor(record, grantId, sender, ctx.domain, token);
            const previous = readRecord(await kv.get(receiptKey(proposalId)), receiptRecord);
            if (previous) {
                if (!matches(previous)) throw unavailable();
                return previous.receipt;
            }
            const proposal = readRecord(await kv.get(proposalKey(proposalId)), proposalRecord);
            if (!proposal || !matches(proposal)) throw unavailable();

            const { recipient, name, description } = proposal;
            const target =
                'email' in recipient
                    ? await getProfileByVerifiedContactMethod('email', recipient.email)
                    : await resolveHandleRecipient(recipient.handle, recipient.did);
            if (recipient.did !== null && target?.did !== recipient.did) throw cannotSend();
            if (target) await requireEligibleRecipient(sender, target);
            const signer = await requireSigner(sender);
            // Only the request that owns the attempt can consume the send quota.
            if (!(await kv.setIfAbsent(attemptKey(proposalId), 'started', RECEIPT_TTL_SECONDS))) {
                const completed = readRecord(await kv.get(receiptKey(proposalId)), receiptRecord);
                if (completed && matches(completed)) return completed.receipt;
                throw unknownResult();
            }
            let deliveryStarted = false;
            let status: z.infer<typeof receipt>['status'] = 'sent';
            try {
                if (!(await kv.get(proposalKey(proposalId)))) throw unavailable();
                await enforceRateLimitOnce(
                    {
                        key: `recognitionPersonalSend|${sender.profileId}`,
                        limit: 10,
                        windowSeconds: 24 * 60 * 60,
                        description: 'personal badge sends for this account',
                    },
                    proposalId,
                    RECEIPT_TTL_SECONDS
                );
                const issuer = getDidWeb(ctx.domain, sender.profileId);
                const badge = makeBadgeTemplate(
                    { name, description, criteria: { narrative: description } },
                    issuer
                );
                const { credentialSubject } = badge;
                if (!Array.isArray(credentialSubject) && credentialSubject.achievement) {
                    credentialSubject.achievement.achievementType = 'Badge';
                }
                if ('email' in recipient) {
                    const { sender: currentSender } = await requirePersonalSend(ctx);
                    if (
                        currentSender.did !== sender.did ||
                        currentSender.profileId !== sender.profileId
                    )
                        throw unavailable();
                    deliveryStarted = true;
                    const inbox = await issueKeyedInboxCredential(
                        currentSender,
                        {
                            recipient: { type: 'email', value: recipient.email },
                            credential: badge,
                            idempotencyKey: `recognition-personal:${proposalId}`,
                        },
                        ctx,
                        {
                            senderDid: sender.did,
                            recipientEmail: recipient.email,
                            recipient: recipient.did
                                ? { type: 'verifiedWallet', did: recipient.did }
                                : { type: 'claimEmail' },
                        }
                    );
                    if (inbox.status === 'PENDING' || inbox.status === 'DELIVERED') {
                        status = 'emailPending';
                    } else if (inbox.status !== 'ISSUED' && inbox.status !== 'CLAIMED') {
                        throw unknownResult();
                    }
                } else {
                    // The reviewed handle is mutable. Bind the encrypted badge to the resolved wallet.
                    const recipientBadge = structuredClone(badge);
                    setCredentialSubjectIds(recipientBadge, recipient.did);
                    const credential = await issueCredentialWithSigningAuthority(
                        { type: 'profile', profile: sender },
                        recipientBadge,
                        signer,
                        ctx.domain
                    );
                    const boost = await createBoost(
                        badge,
                        sender,
                        {
                            name,
                            category: 'Social Badge',
                            type: 'Badge',
                            status: BoostStatus.enum.LIVE,
                        },
                        ctx.domain
                    );
                    const currentTarget = await resolveHandleRecipient(
                        recipient.handle,
                        recipient.did
                    );
                    await requireEligibleRecipient(sender, currentTarget);
                    // Signing may take time. Recheck the live personal grant and pilot at delivery.
                    const { sender: currentSender } = await requirePersonalSend(ctx);
                    if (
                        currentSender.did !== sender.did ||
                        currentSender.profileId !== sender.profileId
                    )
                        throw unavailable();
                    deliveryStarted = true;
                    await sendBoost({
                        from: { type: 'profile', profile: currentSender },
                        to: currentTarget,
                        boost,
                        credential,
                        domain: ctx.domain,
                    });
                }
            } catch (error) {
                // The quota admission is recorded separately. A fresh attempt can
                // retry preparation without another charge. Once delivery starts,
                // retain the attempt through any uncertain result.
                if (!deliveryStarted) await kv.delete(attemptKey(proposalId));
                throw error;
            }

            const result = { status, receiptId: proposalId };
            await kv.set(
                receiptKey(proposalId),
                JSON.stringify({
                    grantId,
                    senderProfileId: sender.profileId,
                    domain: ctx.domain,
                    tokenDigest: proposal.tokenDigest,
                    receipt: result,
                }),
                RECEIPT_TTL_SECONDS
            );
            await kv.delete(proposalKey(proposalId));
            return result;
        }),
});

export type RecognitionPersonalSendRouter = typeof recognitionPersonalSendRouter;
