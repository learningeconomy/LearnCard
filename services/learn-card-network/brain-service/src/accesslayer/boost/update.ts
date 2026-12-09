import { QueryBuilder, BindParam } from 'neogma';
import { flattenObject, inflateObject } from '@helpers/objects.helpers';
import { neogma } from '@instance';
import { Boost, BoostInstance } from '@models';
import { BoostType } from 'types/boost';

export const updateBoost = async (boost: BoostInstance, updates: Partial<BoostType>) => {
    const currentMeta = (inflateObject as any)(boost.getDataValues() as any).meta;
    const newMeta = { ...(currentMeta || {}), ...(updates.meta || {}) };

    const newUpdates = (flattenObject as any)({
        ...updates,
        ...(currentMeta && { meta: newMeta }),
    });

    const result = await new QueryBuilder(new BindParam({ params: newUpdates }))
        .match({ model: Boost, where: { id: boost.id }, identifier: 'boost' })
        .set('boost += $params')
        .run();

    return result.summary.updateStatistics.containsUpdates();
};

export const RECOGNITION_TEMPLATE_TYPE = 'Recognition';

export const publishRecognitionBoost = async (
    boostId: string,
    lock: boolean
): Promise<{ name: string; status: 'PROVISIONAL' | 'LIVE' } | undefined> => {
    // Set and remove a temporary property to acquire the node write lock before WHERE reads status.
    const result = await neogma.queryRunner.run(
        `MATCH (boost:Boost {id: $boostId, type: $type})
         SET boost.recognitionPublishLock = true
         REMOVE boost.recognitionPublishLock
         WITH boost
         WHERE boost.status IN ['DRAFT', 'PROVISIONAL', 'LIVE'] AND boost.name IS NOT NULL
         SET boost.status = CASE
             WHEN boost.status = 'LIVE' OR $lock THEN 'LIVE'
             ELSE 'PROVISIONAL'
         END
         RETURN boost.name AS name, boost.status AS status`,
        { boostId, lock, type: RECOGNITION_TEMPLATE_TYPE }
    );
    const published = result.records[0];
    return published && { name: published.get('name'), status: published.get('status') };
};
