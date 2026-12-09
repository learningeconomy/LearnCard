import { TRPCError } from '@trpc/server';
import { z } from 'zod';

import { getBoostById, getBoostsByIds, getBoostsForProfile } from '@accesslayer/boost/read';
import { getDidWeb } from '@helpers/did.helpers';
import { enforceRateLimits } from '@helpers/rateLimit.helpers';
import { profileRoute, t } from '@routes';
import { getRecognitionTemplate } from '@routes/recognition';
import {
    createRecognitionConnection,
    findConsentOrganization,
    listConsentOrganizations,
} from '../recognition/oauth/bindings';
import { getRecognitionOAuthServer } from '../recognition/oauth/runtime';
import type { ProfileType } from 'types/profile';

const request = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const organizationId = z.string().min(1).max(120);
const selection = z.object({ organizationId, boostId: z.uuid() });
const organizationOutput = z.object({ profileId: z.string(), displayName: z.string() });
const badgeOutput = z.object({ boostId: z.string(), name: z.string() });

const recognitionConsentRoute = profileRoute
    .meta({ requiredScope: 'authGrants:write' })
    .use(({ ctx, next }) => {
        if (
            !ctx.user.isHolderVerified ||
            ctx.user.isAuthGrant ||
            ctx.user.delegate ||
            ctx.user.onBehalfOf ||
            ctx.actAs
        ) {
            throw new TRPCError({ code: 'FORBIDDEN', message: 'Sign in to authorize Recognition' });
        }

        const oauth = getRecognitionOAuthServer();
        if (!oauth) throw new TRPCError({ code: 'NOT_FOUND' });
        return next({ ctx: { oauth } });
    });

const unavailableRequest = (): TRPCError =>
    new TRPCError({
        code: 'NOT_FOUND',
        message: 'This Recognition request is no longer available',
    });

const requireOrganization = async (actor: ProfileType, id: string): Promise<ProfileType> => {
    const organization = await findConsentOrganization(actor, id);
    if (!organization) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'You cannot connect this organization' });
    }
    return organization;
};

export const recognitionOAuthRouter = t.router({
    getConsent: recognitionConsentRoute
        .input(z.object({ request }))
        .output(z.object({ clientName: z.string(), organizations: z.array(organizationOutput) }))
        .query(async ({ input, ctx }) => {
            const pending = await ctx.oauth.getPendingRequest(input.request);
            if (!pending) throw unavailableRequest();
            const organizations = await listConsentOrganizations(ctx.user.profile);
            return {
                clientName: pending.clientName,
                organizations: organizations.map(({ profileId, displayName }) => ({
                    profileId,
                    displayName,
                })),
            };
        }),

    listBadges: recognitionConsentRoute
        .input(z.object({ request, organizationId }))
        .output(z.object({ badges: z.array(badgeOutput) }))
        .query(async ({ input, ctx }) => {
            if (!(await ctx.oauth.getPendingRequest(input.request))) throw unavailableRequest();
            const organization = await requireOrganization(ctx.user.profile, input.organizationId);
            const candidates = await getBoostsForProfile(organization, {
                limit: 100,
                query: { status: 'LIVE' },
            });
            const boosts = candidates.length
                ? await getBoostsByIds(candidates.map(candidate => candidate.id))
                : [];
            const badges = await Promise.all(
                boosts.map(boost => getRecognitionTemplate(boost, organization.profileId))
            );
            return {
                badges: badges.flatMap(badge =>
                    badge?.name ? [{ boostId: badge.boostId, name: badge.name }] : []
                ),
            };
        }),

    decide: recognitionConsentRoute
        .input(z.object({ request, selection: selection.optional() }))
        .output(z.object({ redirectUrl: z.string().url() }))
        .mutation(async ({ input, ctx }) => {
            const actor = ctx.user.profile;
            await enforceRateLimits([
                {
                    key: `recognitionOAuthConsent|${actor.profileId}`,
                    limit: 30,
                    windowSeconds: 60 * 60,
                    description: 'Recognition consent requests for this account',
                },
            ]);
            const selected = input.selection;
            const result = await ctx.oauth.completeConsent(input.request, async pending => {
                if (!selected) return null;
                const org = await requireOrganization(actor, selected.organizationId);
                const boost = await getBoostById(selected.boostId);
                if (!boost || !(await getRecognitionTemplate(boost, org.profileId))?.name) {
                    throw new TRPCError({
                        code: 'FORBIDDEN',
                        message: 'This badge is unavailable',
                    });
                }
                const subject = getDidWeb(ctx.domain, actor.profileId);
                const grantId = await createRecognitionConnection(
                    {
                        actorId: actor.profileId,
                        organizationId: org.profileId,
                        subject,
                        clientId: pending.clientId,
                        boostId: selected.boostId,
                    },
                    pending.clientName
                );
                return { subject, grantId };
            });
            if (!result) throw unavailableRequest();
            return result;
        }),
});

export type RecognitionOAuthRouter = typeof recognitionOAuthRouter;
