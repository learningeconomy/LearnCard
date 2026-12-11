import { z } from 'zod/v4';
import { TRPCError } from '@trpc/server';
import {
    ClrChildEndorsementTargetIdValidator,
    RegisterClrEndorsementShareInputValidator,
    SetClrEndorsementVisibilityInputValidator,
} from '@learncard/types';
import { profileRouteWithoutInputCapture, t } from '@routes';
import {
    getOwnedClrEndorsementVisibility,
    registerClrEndorsementShare,
    setClrEndorsementVisibility,
} from '@accesslayer/clr-child-endorsements';
import { ensureClrChildEndorsementSchema } from '@models';
import { getProductionDependencies } from '@routes/public-share-links';

const requireClrEndorsementSchema = async (): Promise<void> => {
    try {
        await ensureClrChildEndorsementSchema();
    } catch (cause) {
        throw new TRPCError({
            code: 'SERVICE_UNAVAILABLE',
            message: 'CLR endorsement storage is unavailable',
            cause,
        });
    }
};

export const clrChildEndorsementsRouter = t.router({
    getOwnedVisibility: profileRouteWithoutInputCapture
        .meta({
            openapi: {
                method: 'POST',
                path: '/clr-child-endorsements/owned-visibility',
                summary: 'Get owned endorsement visibility',
                tags: ['CLR Endorsements'],
                protect: true,
            },
        })
        .input(z.object({ targetId: ClrChildEndorsementTargetIdValidator }).strict())
        .output(z.array(z.string()))
        .mutation(({ ctx, input }) =>
            getOwnedClrEndorsementVisibility(ctx.user.profile.profileId, input.targetId)
        ),
    register: profileRouteWithoutInputCapture
        .meta({
            openapi: {
                method: 'POST',
                path: '/clr-child-endorsements/register',
                summary: 'Register endorsement share grant',
                tags: ['CLR Endorsements'],
                protect: true,
            },
        })
        .input(RegisterClrEndorsementShareInputValidator)
        .output(z.object({ ok: z.literal(true) }))
        .mutation(async ({ ctx, input }) => {
            const owner = ctx.user.profile.profileId;
            if (input.share.kind === 'managed') {
                const dependencies = await getProductionDependencies();
                if (!dependencies) throw new TRPCError({ code: 'NOT_FOUND' });
                const record = await dependencies.repository.getShareLink({
                    shareId: input.share.id,
                    namespace: dependencies.namespace,
                });
                if (record && record.ownerProfileId !== owner)
                    throw new TRPCError({ code: 'NOT_FOUND' });
            }
            await requireClrEndorsementSchema();
            if (!(await registerClrEndorsementShare(owner, input)))
                throw new TRPCError({ code: 'CONFLICT' });
            return { ok: true as const };
        }),
    setVisibility: profileRouteWithoutInputCapture
        .meta({
            openapi: {
                method: 'POST',
                path: '/clr-child-endorsements/visibility',
                summary: 'Set endorsement visibility',
                tags: ['CLR Endorsements'],
                protect: true,
            },
        })
        .input(SetClrEndorsementVisibilityInputValidator)
        .output(z.object({ ok: z.literal(true) }))
        .mutation(async ({ ctx, input }) => {
            await requireClrEndorsementSchema();
            await setClrEndorsementVisibility(ctx.user.profile.profileId, input);
            return { ok: true as const };
        }),
});
export type ClrChildEndorsementsRouter = typeof clrChildEndorsementsRouter;
