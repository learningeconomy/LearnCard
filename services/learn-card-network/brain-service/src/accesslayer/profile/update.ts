import { QueryBuilder, BindParam } from 'neogma';
import { flattenObject } from '@helpers/objects.helpers';
import { Profile } from '@models';
import { neogma } from '@instance';
import { TRPCError } from '@trpc/server';
import { ProfileType } from 'types/profile';
import { syncProfileDisplayNameLower } from './search-fields';

export const updateProfile = async (profile: ProfileType, updates: Partial<ProfileType>) => {
    const currentDisplay = profile.display;
    const newDisplay = { ...(currentDisplay || {}), ...(updates.display || {}) };

    const newUpdates = flattenObject<Partial<ProfileType>>({
        ...updates,
        ...((currentDisplay || newDisplay) && { display: newDisplay }),
    });

    const query = new QueryBuilder(new BindParam({ params: newUpdates }))
        .match({ model: Profile, where: { profileId: profile.profileId }, identifier: 'profile' })
        .set(
            // Keep the lowercased search copy in sync whenever displayName changes
            'displayName' in newUpdates
                ? `profile += $params, ${syncProfileDisplayNameLower('profile')}`
                : 'profile += $params'
        );

    const result = await query.run();

    return result.summary.updateStatistics.containsUpdates();
};

/**
 * Reserve an answer revision on the authenticated learner's profile. Neo4j
 * acquires the node write lock for the dependent property increment, so
 * separate devices share one clock-independent order. Reservations may be
 * skipped (e.g. if consent is cancelled); never recycle them.
 */
export const reserveProfileFieldRevision = async (profileId: string): Promise<number> => {
    const result = await neogma.queryRunner.run(
        `MATCH (profile:Profile {profileId: $profileId})
         SET profile._profileFieldRevision = coalesce(profile._profileFieldRevision, 0) + 1
         RETURN toString(profile._profileFieldRevision) AS revision`,
        { profileId }
    );
    const revision = Number(result.records[0]?.get('revision'));
    if (!Number.isSafeInteger(revision) || revision < 1) {
        throw new TRPCError({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Could not reserve profile field revision',
        });
    }
    return revision;
};
