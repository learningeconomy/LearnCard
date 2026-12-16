import { BindParam, QueryBuilder } from 'neogma';

import { Boost, Profile } from '@models';
import { BoostStatus, type BoostType } from 'types/boost';
import type { ProfileType } from 'types/profile';

export const PERSONAL_RECOGNITION_TEMPLATE_TYPE = 'RecognitionPersonalTemplate';
export const PERSONAL_RECOGNITION_TEMPLATE_PROPOSAL_ID = 'personalRecognitionTemplateProposalId';

type TemplateBoost = Pick<BoostType, 'id' | 'boost'>;

export const listOwnedPersonalRecognitionTemplateBoosts = async (
    owner: Pick<ProfileType, 'profileId' | 'did'>,
    options: { templateId?: string; query?: string; proposalId?: string; limit: number }
): Promise<TemplateBoost[]> => {
    const { templateId, query, proposalId, limit } = options;
    const result = await new QueryBuilder(
        new BindParam({
            profileId: owner.profileId,
            ownerDid: owner.did,
            type: PERSONAL_RECOGNITION_TEMPLATE_TYPE,
            status: BoostStatus.enum.LIVE,
            templateId: templateId ?? null,
            query: query?.toLowerCase() ?? null,
            proposalId: proposalId ?? null,
        })
    )
        .match({
            related: [
                { identifier: 'boost', model: Boost },
                { ...Boost.getRelationshipByAlias('createdBy'), identifier: 'createdBy' },
                { identifier: 'owner', model: Profile },
            ],
        })
        .where(
            `owner.profileId = $profileId AND owner.did = $ownerDid
            AND boost.type = $type AND boost.status = $status
            AND ($templateId IS NULL OR boost.id = $templateId)
            AND ($query IS NULL OR toLower(boost.name) CONTAINS $query)
            AND ($proposalId IS NULL OR boost.\`meta.${PERSONAL_RECOGNITION_TEMPLATE_PROPOSAL_ID}\` = $proposalId)`
        )
        .return('boost.id AS id, boost.boost AS boost, createdBy.date AS created')
        .orderBy('created DESC, id ASC')
        .limit(limit)
        .run();

    return result.records.map(record => ({ id: record.get('id'), boost: record.get('boost') }));
};
