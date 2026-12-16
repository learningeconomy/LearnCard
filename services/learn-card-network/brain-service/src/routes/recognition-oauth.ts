import { createHash, createHmac, randomUUID } from 'node:crypto';

import {
    RecognitionPersonalEmailBadgeEnvelopeValidator,
    RecognitionPersonalEmailBadgeProposalValidator,
    RecognitionPersonalProfileIdValidator,
    RecognitionPersonalWalletDidValidator,
} from '@learncard/types';
import { TRPCError } from '@trpc/server';
import { compactDecrypt } from 'jose';
import { z } from 'zod';

import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getBoostById, getBoostsByIds, getOwnedBoostIds } from '@accesslayer/boost/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getManagedServiceProfiles } from '@accesslayer/profile/relationships/read';
import { getPrimarySigningAuthorityForUser } from '@accesslayer/signing-authority/relationships/read';
import { getRecognitionOAuthRuntimeEnvironment } from '@environment';
import { getDidWeb } from '@helpers/did.helpers';
import { createPersonalEmailInboxBinding } from '@helpers/inbox.helpers';
import {
    issueKeyedInboxCredential,
    type PersonalEmailInboxBinding,
} from '@helpers/inbox-queue.helpers';
import { enforceRateLimitOnce, enforceRateLimits } from '@helpers/rateLimit.helpers';
import { profileRouteWithoutInputCapture, t } from '@routes';
import { getClaimableRecognitionTemplate } from '@routes/recognition';
import { makeBadgeTemplate } from './recognition-authoring';
import { isRecognitionControllerDid } from '../recognition/approvalPolicy';
import { PUBLISHED_RECOGNITION_TEMPLATE_STATUSES } from '../recognition/approvals';
import {
    getRecognitionDraftTemplateIds,
    RECOGNITION_DRAFT_GRANT_PREFIX,
} from '../recognition/grants';
import {
    createRecognitionConnection,
    findConsentOrganization,
    isRecognitionConsentOrganization,
    revokeRecognitionConnection,
} from '../recognition/oauth/bindings';
import {
    getRecognitionOAuthKv,
    getRecognitionOAuthServer,
    isPersonalChatPilot,
    readRecognitionBrokerKey,
} from '../recognition/oauth/runtime';
import {
    createPersonalSendGrant,
    revokePersonalSendGrant,
} from '../recognition/oauth/personalSendGrant';
import { RecognitionConsentRestartError } from '../recognition/oauth/server';
import { getConfiguredSessionRecognitionGrantId } from '../recognition/scheduleApprovalPolicy';
import {
    getConfiguredSessionDesignGrantId,
    readSessionDesignGrant,
} from '../recognition/sessionDesignPolicy';
import type { ProfileType } from 'types/profile';

const request = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const organizationId = z.string().min(1).max(120);
const organizationSelection = z.object({ organizationId, boostId: z.uuid() });
const organizationOutput = z.object({ profileId: z.string(), displayName: z.string() });
const badgeOutput = z.object({ boostId: z.string(), name: z.string() });
const sessionAwardEnrollmentId = z.string().regex(/^[a-f0-9]{64}$/u);
const sessionAwardOutput = z.object({
    enrollmentId: sessionAwardEnrollmentId,
    organizationName: z.string(),
    badgeName: z.string(),
});
const sessionDesignOutput = z.object({
    enrollmentId: sessionAwardEnrollmentId,
    organizationName: z.string(),
    weeklyLimit: z.number().int().min(1).max(5),
});
const nextCursor = z.string().optional();
const PAGE_SIZE = 30;
const CANDIDATE_PAGE_SIZE = 50;
const MAX_CANDIDATE_PAGES = 4;
const PERSONAL_EMAIL_PROPOSAL_PURPOSE = 'learncard:recognition-personal-email:v1';
const PERSONAL_EMAIL_PROPOSAL_TYPE = 'learncard-recognition-email+jwe';

const recognitionConsentRoute = profileRouteWithoutInputCapture
    .meta({ requiredScope: 'authGrants:write' })
    .use(({ ctx, next }) => {
        if (
            !ctx.user.isHolderVerified ||
            ctx.user.isAuthGrant ||
            ctx.user.delegate ||
            ctx.user.onBehalfOf ||
            ctx.actAs ||
            !isRecognitionControllerDid(ctx.user.profile.did)
        ) {
            throw new TRPCError({ code: 'FORBIDDEN', message: 'Sign in to authorize Recognition' });
        }

        const oauth = getRecognitionOAuthServer();
        if (!oauth) throw new TRPCError({ code: 'NOT_FOUND' });
        return next({ ctx: { oauth } });
    });

const unavailableRequest = (cause?: RecognitionConsentRestartError): TRPCError =>
    new TRPCError({
        code: 'NOT_FOUND',
        message: 'This Recognition request is no longer available',
        cause,
    });

const requireOrganization = async (actor: ProfileType, id: string): Promise<ProfileType> => {
    const organization = await findConsentOrganization(actor, id);
    if (!organization) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'You cannot connect this organization' });
    }
    return organization;
};

type SessionAwardConsent = z.infer<typeof sessionAwardOutput> & { grantId: string };

const readSessionDesignConsent = async (actor: ProfileType, clientId: string) => {
    const {
        RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID: organizationId,
        RECOGNITION_PILOT_CLIENT_ID: enrolledClientId,
    } = getRecognitionOAuthRuntimeEnvironment();
    const grantId = getConfiguredSessionDesignGrantId();
    if (!grantId || !organizationId || clientId !== enrolledClientId) return;
    const grant =
        (await readSessionDesignGrant(grantId, actor.did)) ??
        (await readSessionDesignGrant(grantId));
    if (
        !grant ||
        grant.provider.profileId !== organizationId ||
        grant.recipient.profileId !== actor.profileId ||
        grant.recipient.did !== actor.did ||
        !isRecognitionConsentOrganization(grant.provider)
    )
        return;

    const enrollmentId = createHash('sha256')
        .update(
            JSON.stringify([
                'session-design',
                clientId,
                grant.id,
                grant.provider.profileId,
                grant.provider.did,
                grant.provider.displayName,
                grant.recipient.profileId,
                grant.recipient.did,
                grant.weeklyLimit,
                ...(grant.mode === 'staging-opt-in' ? [grant.mode, grant.providerWeeklyLimit] : []),
            ])
        )
        .digest('hex');
    return {
        grantId: grant.id,
        enrollmentId,
        organizationName: grant.provider.displayName?.trim() || `@${grant.provider.profileId}`,
        weeklyLimit: grant.weeklyLimit,
        ...(grant.mode === 'staging-opt-in' && { sessionDesignOptIn: true as const }),
    };
};

const readSessionAwardConsent = async (
    actor: ProfileType,
    clientId: string
): Promise<SessionAwardConsent | undefined> => {
    const {
        RECOGNITION_PILOT_SESSION_ORGANIZATION_PROFILE_ID: organizationId,
        RECOGNITION_PILOT_SESSION_RECIPIENT_PROFILE_ID: recipientProfileId,
        RECOGNITION_PILOT_SESSION_RECIPIENT_DID: recipientDid,
        RECOGNITION_PILOT_CLIENT_ID: enrolledClientId,
        RECOGNITION_PILOT_BOOST_ID: boostId,
    } = getRecognitionOAuthRuntimeEnvironment();
    const grantId = getConfiguredSessionRecognitionGrantId();
    if (
        !grantId ||
        !organizationId ||
        !boostId ||
        actor.profileId !== recipientProfileId ||
        actor.did !== recipientDid ||
        clientId !== enrolledClientId
    ) {
        return;
    }

    const [grant, associated, organization, boost] = await Promise.all([
        getAuthGrantById(grantId),
        isAuthGrantAssociatedWithProfile(grantId, organizationId),
        getProfileByProfileId(organizationId),
        getBoostById(boostId),
    ]);
    if (
        !associated ||
        !organization ||
        !isRecognitionConsentOrganization(organization) ||
        !isRecognitionControllerDid(organization.did) ||
        !boost ||
        grant?.status !== 'active' ||
        !grant.challenge.startsWith(RECOGNITION_DRAFT_GRANT_PREFIX) ||
        grant.actAs ||
        (grant.expiresAt && !(Date.parse(grant.expiresAt) > Date.now()))
    ) {
        return;
    }
    const templateIds = getRecognitionDraftTemplateIds(grant.scope);
    if (templateIds?.size !== 1 || !templateIds.has(boostId)) return;

    const badge = await getClaimableRecognitionTemplate(boost, organization);
    if (!badge?.name) return;
    const enrollmentId = createHash('sha256')
        .update(
            JSON.stringify([
                clientId,
                actor.profileId,
                actor.did,
                organization.profileId,
                organization.did,
                grantId,
                boostId,
                organization.displayName,
                badge.name,
            ])
        )
        .digest('hex');
    return {
        grantId,
        enrollmentId,
        organizationName: organization.displayName,
        badgeName: badge.name,
    };
};

type ConsentCandidate<T> = { cursor: string; value?: T };

/** Keep scanning past ineligible rows, with a continuation when this request hits its scan limit. */
const readEligibleConsentPage = async <T>(
    startAfter: string | undefined,
    read: (cursor?: string) => Promise<ConsentCandidate<T>[]>,
    first?: { cursor: string; value: T }
): Promise<{ records: T[]; nextCursor?: string }> => {
    const eligible = first && !startAfter ? [first] : [];
    let cursor = startAfter;
    for (
        let scanned = 0;
        scanned < MAX_CANDIDATE_PAGES && eligible.length <= PAGE_SIZE;
        scanned++
    ) {
        const candidates = await read(cursor);
        for (const candidate of candidates) {
            if (candidate.value !== undefined)
                eligible.push({ cursor: candidate.cursor, value: candidate.value });
        }
        if (candidates.length < CANDIDATE_PAGE_SIZE) {
            cursor = undefined;
            break;
        }
        cursor = candidates.at(-1)?.cursor;
    }
    return {
        records: eligible.slice(0, PAGE_SIZE).map(({ value }) => value),
        nextCursor: eligible.length > PAGE_SIZE ? eligible[PAGE_SIZE - 1]?.cursor : cursor,
    };
};

const organizationOption = ({ profileId, displayName }: ProfileType) => ({
    profileId,
    displayName,
});

const canConnectPersonalSend = (actor: ProfileType, authenticatedDid: string): boolean =>
    actor.did === authenticatedDid &&
    RecognitionPersonalWalletDidValidator.safeParse(actor.did).success &&
    !actor.isServiceProfile &&
    (actor.type === undefined || actor.type === 'person') &&
    RecognitionPersonalProfileIdValidator.safeParse(actor.profileId).success;

const emailEnvelopeInput = z.strictObject({
    envelope: z
        .string()
        .max(8192)
        .regex(/^[A-Za-z0-9_-]+\.\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u),
});

const readPersonalEmailProposal = async (
    envelope: string,
    actor: ProfileType,
    authenticatedDid: string
) => {
    if (!canConnectPersonalSend(actor, authenticatedDid)) throw unavailableRequest();
    const brokerKey = readRecognitionBrokerKey();
    if (!brokerKey) throw unavailableRequest();
    const key = createHmac('sha256', brokerKey)
        .update(PERSONAL_EMAIL_PROPOSAL_PURPOSE, 'utf8')
        .digest();

    let payload: unknown;
    try {
        const { plaintext, protectedHeader } = await compactDecrypt(envelope, key, {
            keyManagementAlgorithms: ['dir'],
            contentEncryptionAlgorithms: ['A256GCM'],
        });
        if (protectedHeader.typ === PERSONAL_EMAIL_PROPOSAL_TYPE) {
            payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
        }
    } catch {
        throw unavailableRequest();
    }

    const proposal = RecognitionPersonalEmailBadgeEnvelopeValidator.safeParse(payload);
    if (
        !proposal.success ||
        proposal.data.senderDid !== authenticatedDid ||
        proposal.data.senderProfileId !== actor.profileId ||
        proposal.data.expiresAt <= Math.floor(Date.now() / 1000)
    ) {
        throw unavailableRequest();
    }
    const { senderDid: _, recipientEmail, ...review } = proposal.data;
    return { ...review, recipientEmail: recipientEmail.toLowerCase() };
};

const emailConfirmationRecord = z.strictObject({
    proposalDigest: z.string().regex(/^[a-f0-9]{64}$/u),
    recipient: z.discriminatedUnion('type', [
        z.object({ type: z.literal('verifiedWallet'), did: z.string() }),
        z.object({ type: z.literal('claimEmail') }),
    ]),
});

const requireEmailConfirmationBinding = async (
    sender: ProfileType,
    proposal: Awaited<ReturnType<typeof readPersonalEmailProposal>>
): Promise<PersonalEmailInboxBinding> => {
    const kv = getRecognitionOAuthKv();
    const key =
        'personal-email-confirmed:' +
        createHash('sha256')
            .update(JSON.stringify([sender.did, proposal.proposalId]))
            .digest('hex');
    const proposalDigest = createHash('sha256').update(JSON.stringify(proposal)).digest('hex');
    let saved = await kv.get(key);
    if (!saved) {
        const binding = await createPersonalEmailInboxBinding(sender, proposal.recipientEmail);
        const remaining = proposal.expiresAt - Math.floor(Date.now() / 1000);
        if (remaining <= 0) throw unavailableRequest();
        if (
            await kv.setIfAbsent(
                key,
                JSON.stringify({ proposalDigest, recipient: binding.recipient }),
                remaining
            )
        ) {
            return binding;
        }
        saved = await kv.get(key);
    }
    if (!saved) throw unavailableRequest();
    const record = emailConfirmationRecord.safeParse(JSON.parse(saved));
    if (!record.success || record.data.proposalDigest !== proposalDigest) {
        throw unavailableRequest();
    }
    return {
        senderDid: sender.did,
        recipientEmail: proposal.recipientEmail,
        recipient: record.data.recipient,
    };
};

export const recognitionOAuthRouter = t.router({
    openPersonalEmailProposal: recognitionConsentRoute
        .input(emailEnvelopeInput)
        .output(RecognitionPersonalEmailBadgeProposalValidator)
        .mutation(({ ctx, input }) =>
            readPersonalEmailProposal(input.envelope, ctx.user.profile, ctx.user.did)
        ),

    confirmPersonalEmailProposal: recognitionConsentRoute
        .input(emailEnvelopeInput)
        .output(z.object({ status: z.enum(['sent', 'emailPending']) }))
        .mutation(async ({ ctx, input }) => {
            const sender = ctx.user.profile;
            const proposal = await readPersonalEmailProposal(input.envelope, sender, ctx.user.did);
            const binding = await requireEmailConfirmationBinding(sender, proposal);
            const issuer = getDidWeb(ctx.domain, sender.profileId);
            const badge = makeBadgeTemplate(
                {
                    name: proposal.name,
                    description: proposal.description,
                    criteria: { narrative: proposal.description },
                },
                issuer
            );
            const subject = badge.credentialSubject;
            if (Array.isArray(subject) || !subject.achievement) throw unavailableRequest();

            // The proposal fixes the issuance body so another confirmation replays the same send.
            const result = await issueKeyedInboxCredential(
                sender,
                {
                    recipient: { type: 'email', value: binding.recipientEmail },
                    idempotencyKey: `recognition-personal-email:${proposal.proposalId}`,
                    credential: {
                        ...badge,
                        id: `urn:uuid:${proposal.proposalId}`,
                        validFrom: new Date((proposal.expiresAt - 10 * 60) * 1000).toISOString(),
                        credentialSubject: {
                            ...subject,
                            achievement: {
                                ...subject.achievement,
                                id: `urn:learncard:achievement:${proposal.proposalId}`,
                                achievementType: 'Badge',
                            },
                        },
                    },
                },
                ctx,
                binding,
                async () => {
                    const remaining = proposal.expiresAt - Math.floor(Date.now() / 1000);
                    if (remaining <= 0) throw unavailableRequest();
                    await enforceRateLimitOnce(
                        {
                            key: `recognitionPersonalEmailSend|${sender.profileId}`,
                            limit: 10,
                            windowSeconds: 24 * 60 * 60,
                            description: 'personal badge emails for this account',
                        },
                        proposal.proposalId,
                        remaining
                    );
                }
            );
            if (result.status === 'ISSUED' || result.status === 'CLAIMED')
                return { status: 'sent' };
            if (result.status === 'PENDING' || result.status === 'DELIVERED')
                return { status: 'emailPending' };
            throw unavailableRequest();
        }),

    getConsent: recognitionConsentRoute
        .input(z.object({ request, cursor: organizationId.optional() }))
        .output(
            z.object({
                clientName: z.string(),
                actorProfileId: z.string(),
                personalSendAvailable: z.literal(true).optional(),
                personalSendInChatAvailable: z.literal(true).optional(),
                organizations: z.array(organizationOutput),
                nextCursor,
                sessionAward: sessionAwardOutput.optional(),
                sessionDesign: sessionDesignOutput.optional(),
            })
        )
        .query(async ({ input, ctx }) => {
            const pending = await ctx.oauth.getPendingRequest(input.request);
            if (!pending) throw unavailableRequest();
            const actor = ctx.user.profile;
            const [sessionAward, sessionDesign, page] = await Promise.all([
                readSessionAwardConsent(actor, pending.clientId),
                readSessionDesignConsent(actor, pending.clientId),
                readEligibleConsentPage(
                    input.cursor,
                    async cursor => {
                        const candidates = await getManagedServiceProfiles(actor.profileId, {
                            limit: CANDIDATE_PAGE_SIZE,
                            cursor,
                        });
                        return candidates.map(candidate => ({
                            cursor: candidate.profileId,
                            value:
                                candidate.profileId !== actor.profileId &&
                                isRecognitionConsentOrganization(candidate)
                                    ? organizationOption(candidate)
                                    : undefined,
                        }));
                    },
                    isRecognitionConsentOrganization(actor)
                        ? { cursor: actor.profileId, value: organizationOption(actor) }
                        : undefined
                ),
            ]);
            return {
                clientName: pending.clientName,
                actorProfileId: actor.profileId,
                ...(canConnectPersonalSend(actor, ctx.user.did) && {
                    personalSendAvailable: true as const,
                    ...(isPersonalChatPilot(pending.clientId, actor.profileId) && {
                        personalSendInChatAvailable: true as const,
                    }),
                }),
                organizations: page.records,
                nextCursor: page.nextCursor,
                ...(sessionAward && {
                    sessionAward: {
                        enrollmentId: sessionAward.enrollmentId,
                        organizationName: sessionAward.organizationName,
                        badgeName: sessionAward.badgeName,
                    },
                }),
                ...(sessionDesign && { sessionDesign: sessionDesignOutput.parse(sessionDesign) }),
            };
        }),

    listBadges: recognitionConsentRoute
        .input(z.object({ request, organizationId, cursor: z.uuid().optional() }))
        .output(z.object({ badges: z.array(badgeOutput), nextCursor }))
        .query(async ({ input, ctx }) => {
            if (!(await ctx.oauth.getPendingRequest(input.request))) throw unavailableRequest();
            const organization = await requireOrganization(ctx.user.profile, input.organizationId);
            const page = await readEligibleConsentPage(input.cursor, async cursor => {
                const ids = await getOwnedBoostIds(organization.profileId, {
                    limit: CANDIDATE_PAGE_SIZE,
                    cursor,
                    statuses: PUBLISHED_RECOGNITION_TEMPLATE_STATUSES,
                });
                const boosts = ids.length ? await getBoostsByIds(ids) : [];
                const byId = new Map(boosts.map(boost => [boost.id, boost]));
                return Promise.all(
                    ids.map(async boostId => {
                        const boost = byId.get(boostId);
                        const badge =
                            boost && (await getClaimableRecognitionTemplate(boost, organization));
                        return {
                            cursor: boostId,
                            value: badge?.name ? { boostId, name: badge.name } : undefined,
                        };
                    })
                );
            });
            return { badges: page.records, nextCursor: page.nextCursor };
        }),

    decide: recognitionConsentRoute
        .input(
            z
                .object({
                    request,
                    selection: organizationSelection.optional(),
                    personalSend: z.literal(true).optional(),
                    personalSendInChat: z.literal(true).optional(),
                    personalTemplates: z.literal(true).optional(),
                    sessionAward: sessionAwardEnrollmentId.optional(),
                    sessionDesign: sessionAwardEnrollmentId.optional(),
                })
                .refine(
                    input =>
                        [
                            input.selection,
                            input.personalSend,
                            input.personalSendInChat,
                            input.sessionAward,
                            input.sessionDesign,
                        ].filter(Boolean).length <= 1 &&
                        (!input.personalTemplates || input.personalSendInChat === true),
                    {
                        message: 'Choose one Recognition authorization',
                    }
                )
        )
        .output(z.object({ redirectUrl: z.string().url() }))
        .mutation(async ({ input, ctx }) => {
            const actor = ctx.user.profile;
            if (
                (input.personalSend || input.personalSendInChat) &&
                !canConnectPersonalSend(actor, ctx.user.did)
            ) {
                throw new TRPCError({
                    code: 'FORBIDDEN',
                    message: 'Sign in to your personal LearnCard account to send badges',
                });
            }
            await enforceRateLimits([
                {
                    key: `recognitionOAuthConsent|${actor.profileId}`,
                    limit: 30,
                    windowSeconds: 60 * 60,
                    description: 'Recognition consent requests for this account',
                },
            ]);
            const selected = input.selection;
            const subject = getDidWeb(ctx.domain, actor.profileId);
            const result = await ctx.oauth
                .completeConsent(input.request, async pending => {
                    if (input.personalSendInChat) {
                        if (!isPersonalChatPilot(pending.clientId, actor.profileId)) {
                            throw new TRPCError({
                                code: 'FORBIDDEN',
                                message:
                                    'Personal badge sending is unavailable for this connection',
                            });
                        }
                        if (!(await getPrimarySigningAuthorityForUser(actor))) {
                            throw new TRPCError({
                                code: 'PRECONDITION_FAILED',
                                message: 'Connect a LearnCard signing authority first',
                            });
                        }
                        const kv = getRecognitionOAuthKv();
                        return {
                            approve: async () => ({
                                subject: actor.did,
                                grantId: await createPersonalSendGrant(kv, {
                                    clientId: pending.clientId,
                                    subject: actor.did,
                                    profileId: actor.profileId,
                                    templatesEnabled: input.personalTemplates,
                                }),
                                personalProfileId: actor.profileId,
                                personalSendInChat: true as const,
                            }),
                            revoke: grantId => revokePersonalSendGrant(kv, grantId),
                        };
                    }
                    if (input.personalSend) {
                        return {
                            // This token can preview a personal send. A UUID without a stored grant
                            // keeps it outside the organization draft broker.
                            approve: async () => ({
                                subject: actor.did,
                                grantId: randomUUID(),
                                personalProfileId: actor.profileId,
                            }),
                            revoke: async () => {},
                        };
                    }
                    const enrollmentId = input.sessionDesign ?? input.sessionAward;
                    if (enrollmentId) {
                        const enrollment = input.sessionDesign
                            ? await readSessionDesignConsent(actor, pending.clientId)
                            : await readSessionAwardConsent(actor, pending.clientId);
                        if (!enrollment || enrollment.enrollmentId !== enrollmentId) {
                            throw new TRPCError({
                                code: 'FORBIDDEN',
                                message: 'This session badge is unavailable',
                            });
                        }
                        return {
                            approve: async () => ({
                                subject: input.sessionDesign
                                    ? actor.did
                                    : getDidWeb(ctx.domain, actor.profileId),
                                grantId: enrollment.grantId,
                                ...(input.sessionDesign &&
                                    'sessionDesignOptIn' in enrollment && {
                                        sessionDesignOptIn: enrollment.sessionDesignOptIn,
                                    }),
                            }),
                        };
                    }
                    if (!selected) return null;
                    const org = await requireOrganization(actor, selected.organizationId);
                    const boost = await getBoostById(selected.boostId);
                    if (!boost || !(await getClaimableRecognitionTemplate(boost, org))?.name) {
                        throw new TRPCError({
                            code: 'FORBIDDEN',
                            message: 'This badge is unavailable',
                        });
                    }
                    return {
                        approve: async () => {
                            const grantId = await createRecognitionConnection(
                                {
                                    actorId: actor.profileId,
                                    actorDid: actor.did,
                                    organizationId: org.profileId,
                                    subject,
                                    clientId: pending.clientId,
                                    boostId: selected.boostId,
                                },
                                pending.clientName
                            );
                            return { subject, grantId };
                        },
                        revoke: revokeRecognitionConnection,
                    };
                })
                .catch(error => {
                    if (error instanceof RecognitionConsentRestartError)
                        throw unavailableRequest(error);
                    throw error;
                });
            if (!result) throw unavailableRequest();
            return result;
        }),
});

export type RecognitionOAuthRouter = typeof recognitionOAuthRouter;
