/** Shared by delivery and keyed admission, after acquiring the contract audience lock. */
export const contractWriteAllowed = `
    coalesce(contract.status, 'active') <> 'retired'
    AND contract.currentVersion = $expectedVersion
    AND terms.consentedVersion = $expectedVersion
    AND (terms.status = 'live' OR
      ($allowConsumedOneTime AND terms.status = 'consumed' AND terms.oneTime = true))
    AND (terms.expiresAt IS NULL OR trim(terms.expiresAt) = '' OR datetime(terms.expiresAt) > datetime.realtime())
    AND (contract.expiresAt IS NULL OR trim(contract.expiresAt) = '' OR datetime(contract.expiresAt) > datetime.realtime())
    AND NOT $writerProfileId IN coalesce(terms['terms.deniedWriters'], [])
    AND EXISTS { MATCH (contract)-[:CREATED_BY|CAN_WRITE]->(:Profile {profileId:$writerProfileId}) }
    AND EXISTS { MATCH (:Profile {profileId:$recipientId})-[:CREATED_BY]->(terms) }
`;

export const contractExternalGrantMatches = `
    ($expectedExternalRevision IS NULL OR coalesce(
        terms['terms.externalGrant.revision'] = $expectedExternalRevision
        AND terms['terms.externalGrant.hash'] = $expectedExternalHash,
        false))
`;
