/** Selects a request from c (contract), p (target), and current (primary request).
 * Internal callers must separately authorize any action they take on the selected request.
 */
export const visibleRequestCypher = (mode: 'internal' | 'public'): string => {
    const viewerIsTarget = mode === 'public' ? ' AND p.profileId = $viewerProfileId' : '';

    return `
        OPTIONAL MATCH (c)-[previous:PREVIOUS_VISIBLE_REQUEST]->(p)
        OPTIONAL MATCH (c)-[parked:PENDING_EMAIL_REQUEST|CLOSED_DIRECT_REQUEST]->(p)
            WHERE parked.requestId = $requestId${viewerIsTarget}
        WITH c, p, CASE
            WHEN parked IS NOT NULL THEN parked
            WHEN previous.requestId = $requestId${viewerIsTarget} THEN previous
            ${
                mode === 'public'
                    ? `WHEN p.profileId <> $viewerProfileId AND current.addressedByEmail = true
                AND current.status <> 'accepted' THEN previous`
                    : ''
            }
            ELSE current END AS r
    `;
};

/**
 * Preserve the last externally visible request while an email attachment remains private.
 * Keep the snapshot fields in step with requestFields and the public request status and ID reads.
 */
export const preservePreviousRequestCypher = `
    OPTIONAL MATCH (contract)-[previous:PREVIOUS_VISIBLE_REQUEST]->(target)
    MERGE (contract)-[request:REQUESTED_FOR]->(target)
    FOREACH (_ IN CASE WHEN NOT retry AND invite IS NOT NULL AND request.status IS NOT NULL
        AND (NOT coalesce(request.addressedByEmail, false) OR request.status = 'accepted')
        THEN [1] ELSE [] END |
        MERGE (contract)-[snapshot:PREVIOUS_VISIBLE_REQUEST]->(target)
        SET snapshot = request{.status, .requestId, .requestedBy, .externalReferenceId,
            .message, .requestedAt, .readStatus, .addressedByEmail, .expiresAt, .liveReferral, .referralConsentId})
    FOREACH (_ IN CASE WHEN NOT retry AND invite IS NULL AND previous IS NOT NULL
        THEN [1] ELSE [] END | DELETE previous)
`;

/**
 * Park a pending email by request ID under the audience lock. Older decided or expired edges can
 * coexist until invite maintenance folds them back into their invite records.
 */
export const parkEmailRequestCypher = (request: string, target: string, park: string): string => `
    FOREACH (_ IN CASE WHEN ${park} THEN [1] ELSE [] END |
        MERGE (contract)-[parked:PENDING_EMAIL_REQUEST {requestId: ${request}.requestId}]->(${target})
        ON CREATE SET parked = ${request}{.requestId, .status, .requestedBy, .externalReferenceId, .message,
            .requestedAt, .readStatus, .addressedByEmail, .expiresAt, .liveReferral, .referralConsentId})
`;

/** Keep one actionable attached email per contract and learner across both storage locations. */
export const noParkedEmailRequest = `NOT EXISTS {
    MATCH (contract)-[parked:PENDING_EMAIL_REQUEST]->(target)
    WHERE parked.status = 'pending' AND parked.expiresAt > $now
}`;
