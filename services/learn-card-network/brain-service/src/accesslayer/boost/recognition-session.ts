import type { UnsignedVC } from '@learncard/types';
import { TRPCError } from '@trpc/server';

import { getCreatorRole } from '@accesslayer/role/read';
import { convertCredentialToBoostTemplateJSON } from '@helpers/boost.helpers';
import { getDidWeb } from '@helpers/did.helpers';
import { neogma } from '@instance';
import { getRecognitionTemplateDigest } from 'src/recognition/approvals';
import type { RecognitionSessionDesignGrant } from 'src/recognition/sessionDesignPolicy';
import type { SessionDesignReservation } from 'src/recognition/sessionDesignReservation';

import { RECOGNITION_TEMPLATE_TYPE } from './update';

// Lock the same grant that governed the reservation before testing for an existing Boost.
// The stored provenance identifies the exact server-created template across retries.
const CREATE_SESSION_BADGE = `
MATCH (issuer:Profile {profileId: $profileId, did: $providerDid})
      -[:AUTHORIZES_AUTH_GRANT]->(grant:AuthGrant {id: $grantId})
SET grant.sessionDesignWriteLock = true
REMOVE grant.sessionDesignWriteLock
WITH issuer, grant
WHERE grant.status = 'active' AND grant.scope = $scope AND grant.actAs IS NULL
  AND (grant.expiresAt IS NULL OR datetime(grant.expiresAt) > datetime())
OPTIONAL MATCH (existing:Boost {id: $boostId})
WITH issuer, count(existing) AS existingCount
FOREACH (_ IN CASE WHEN existingCount = 0 THEN [1] ELSE [] END |
    CREATE (badge:Boost)
    SET badge = $properties
    CREATE (badge)-[:CREATED_BY {date: $reservedAt}]->(issuer)
    CREATE (issuer)-[:HAS_ROLE {roleId: $roleId}]->(badge)
)
WITH issuer
MATCH (badge:Boost {id: $boostId})-[:CREATED_BY]->(issuer)
WHERE badge.recognitionSessionDraftId = $draftId
  AND badge.recognitionSessionGrantId = $grantId
  AND badge.recognitionSessionRequestDigest = $requestDigest
  AND badge.status = 'LIVE' AND badge.type = $type
RETURN badge.boost AS template, badge.recognitionSessionTemplateDigest AS digest, badge.name AS name
`;

export const createSessionDesignBoost = async (
    grant: RecognitionSessionDesignGrant,
    reservation: SessionDesignReservation,
    domain: string,
    credential: UnsignedVC,
    badgeName: string
): Promise<{ digest: string; name: string }> => {
    const role = await getCreatorRole();
    const providerDid = getDidWeb(domain, grant.provider.profileId);
    const boost = convertCredentialToBoostTemplateJSON(credential, providerDid);
    const result = await neogma.queryRunner.run(CREATE_SESSION_BADGE, {
        ...reservation,
        profileId: grant.provider.profileId,
        providerDid: grant.provider.did,
        grantId: grant.id,
        scope: grant.scope,
        roleId: role.id,
        type: RECOGNITION_TEMPLATE_TYPE,
        properties: {
            id: reservation.boostId,
            name: badgeName,
            category: 'Achievement',
            type: RECOGNITION_TEMPLATE_TYPE,
            status: 'LIVE',
            boost,
            recognitionSessionDraftId: reservation.draftId,
            recognitionSessionGrantId: grant.id,
            recognitionSessionRequestDigest: reservation.requestDigest,
            recognitionSessionTemplateDigest: getRecognitionTemplateDigest(boost),
        },
    });
    const record = result.records[0];
    const template = record?.get('template');
    const digest = record?.get('digest');
    const name = record?.get('name');
    if (
        typeof template !== 'string' ||
        typeof digest !== 'string' ||
        getRecognitionTemplateDigest(template) !== digest ||
        name !== badgeName
    ) {
        throw new TRPCError({ code: 'CONFLICT', message: 'The session badge is unavailable.' });
    }
    return { digest, name };
};
