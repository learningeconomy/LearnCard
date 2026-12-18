import {
    RecognitionPersonalTemplateReceiptValidator,
    type RecognitionPersonalTemplateValidator,
} from '@learncard/types';
import { TRPCError } from '@trpc/server';
import { int } from 'neo4j-driver';
import type { z } from 'zod';

import { neogma } from '@instance';
import type { ProfileType } from 'types/profile';

type Template = z.infer<typeof RecognitionPersonalTemplateValidator>;
type TemplateReceipt = z.infer<typeof RecognitionPersonalTemplateReceiptValidator>;
type TemplateOwner = Pick<ProfileType, 'profileId' | 'did'>;
type TemplateRow = {
    templateId: unknown;
    name: unknown;
    description: unknown;
    criteria: unknown;
    image?: unknown;
};

const readReceipt = ({
    templateId,
    name,
    description,
    criteria,
    image,
}: TemplateRow): TemplateReceipt =>
    RecognitionPersonalTemplateReceiptValidator.parse({
        templateId,
        template: { name, description, criteria, image: image ?? undefined },
    });

export const saveOwnedPersonalRecognitionTemplate = async (
    owner: TemplateOwner,
    templateId: string,
    template: Template
): Promise<TemplateReceipt> => {
    const result = await neogma.queryRunner.run(
        `MATCH (owner:Profile {profileId: $profileId, did: $ownerDid})
         MERGE (saved:PersonalRecognitionTemplate {id: $templateId, ownerDid: $ownerDid})
         ON CREATE SET saved += $template, saved.createdAt = datetime()
         MERGE (owner)-[:OWNS_PERSONAL_RECOGNITION_TEMPLATE]->(saved)
         RETURN saved.id AS templateId, saved.name AS name, saved.description AS description,
                saved.criteria AS criteria, saved.image AS image`,
        {
            profileId: owner.profileId,
            ownerDid: owner.did,
            templateId,
            template: { ...template, image: template.image ?? null },
        }
    );
    const row = result.records[0];
    if (!row)
        throw new TRPCError({ code: 'NOT_FOUND', message: 'The badge template owner changed.' });
    return readReceipt(row.toObject() as TemplateRow);
};

export const listOwnedPersonalRecognitionTemplates = async (
    owner: TemplateOwner,
    options: { templateId?: string; query?: string; limit: number }
): Promise<TemplateReceipt[]> => {
    const { templateId, query, limit } = options;
    const result = await neogma.queryRunner.run(
        `MATCH (:Profile {profileId: $profileId, did: $ownerDid})
               -[:OWNS_PERSONAL_RECOGNITION_TEMPLATE]->(saved:PersonalRecognitionTemplate {ownerDid: $ownerDid})
         WHERE ($templateId IS NULL OR saved.id = $templateId)
           AND ($query IS NULL OR toLower(saved.name) CONTAINS $query)
         RETURN saved.id AS templateId, saved.name AS name, saved.description AS description,
                saved.criteria AS criteria, saved.image AS image
         ORDER BY saved.createdAt DESC, templateId ASC
         LIMIT $limit`,
        {
            profileId: owner.profileId,
            ownerDid: owner.did,
            templateId: templateId ?? null,
            query: query?.toLowerCase() ?? null,
            limit: int(limit),
        }
    );
    return result.records.map(record => readReceipt(record.toObject() as TemplateRow));
};
