import { createHash, randomUUID } from 'node:crypto';

import { TRPCError } from '@trpc/server';
import { z } from 'zod';
import {
    RecognitionPersonalProfileIdValidator,
    RecognitionPersonalWalletDidValidator,
} from '@learncard/types';

import { getAuthGrantById, isAuthGrantAssociatedWithProfile } from '@accesslayer/auth-grant/read';
import { getBoostById, getBoostsByIds, getOwnedBoostIds } from '@accesslayer/boost/read';
import { getProfileByProfileId } from '@accesslayer/profile/read';
import { getManagedServiceProfiles } from '@accesslayer/profile/relationships/read';
import { getRecognitionOAuthRuntimeEnvironment } from '@environment';
import { getDidWeb } from '@helpers/did.helpers';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import { profileRouteWithoutInputCapture, t } from '@routes';
import { getClaimableRecognitionTemplate } from '@routes/recognition';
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
import { getRecognitionOAuthServer } from '../recognition/oauth/runtime';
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

export const recognitionOAuthRouter = t.router({
    getConsent: recognitionConsentRoute
        .input(z.object({ request, cursor: organizationId.optional() }))
        .output(
            z.object({
                clientName: z.string(),
                actorProfileId: z.string(),
                personalSendAvailable: z.literal(true).optional(),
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
                    sessionAward: sessionAwardEnrollmentId.optional(),
                    sessionDesign: sessionAwardEnrollmentId.optional(),
                })
                .refine(
                    input =>
                        [
                            input.selection,
                            input.personalSend,
                            input.sessionAward,
                            input.sessionDesign,
                        ].filter(Boolean).length <= 1,
                    {
                        message: 'Choose one Recognition authorization',
                    }
                )
        )
        .output(z.object({ redirectUrl: z.string().url() }))
        .mutation(async ({ input, ctx }) => {
            const actor = ctx.user.profile;
            if (input.personalSend && !canConnectPersonalSend(actor, ctx.user.did)) {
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
