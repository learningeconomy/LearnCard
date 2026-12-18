import { createHash } from 'node:crypto';
import { neogma } from '@instance';
import type {
    ClrEndorsementShare,
    RegisterClrEndorsementShareInput,
    SetClrEndorsementVisibilityInput,
    VisibleClrEndorsementCounts,
} from '@learncard/types';

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
const grantKey = (share: ClrEndorsementShare, capability: string): string =>
    hash(
        JSON.stringify([
            share.kind,
            share.id,
            share.kind === 'managed' ? share.contentVersion : null,
            hash(capability),
            ...(share.kind === 'managed' && share.envelopeIv ? [share.envelopeIv] : []),
        ])
    );

export const registerClrEndorsementShare = async (
    owner: string,
    input: RegisterClrEndorsementShareInput
): Promise<boolean> => {
    const key = grantKey(input.share, input.capability);
    // Serialize cleanup, quota checks and eviction with other registrations for this owner.
    // Uncommitted preparations get a day to commit; a matching expired share is already dead.
    // The current envelope may retry unchanged grants; another envelope may only prepare the next version.
    const result = await neogma.queryRunner.run(
        `
        MATCH (p:Profile {profileId:$owner})
        SET p.clrEndorsementLock = coalesce(p.clrEndorsementLock, 0) + 1
        WITH p
        OPTIONAL MATCH (s:ShareLink {id:$shareId}) WHERE $kind = 'managed'
        WITH p, s
        WHERE $kind = 'legacy' OR ($envelopeIv IS NOT NULL AND
            (s IS NULL OR (s.ownerProfileId = $owner AND s.status <> 'stopped' AND
                ($contentVersion = s.contentVersion + 1 OR
                 ($contentVersion = s.contentVersion AND
                   (s.status = 'pending' OR s.activeEnvelopeIv = $envelopeIv))))))
        CALL {
            WITH p
            MATCH (g:ClrEndorsementGrant {owner:$owner, kind:'managed'})
            OPTIONAL MATCH (s:ShareLink {id:g.shareId})
            WITH g, s
            WHERE (g.createdAt < timestamp() - 86400000 AND
                (s IS NULL OR s.ownerProfileId <> $owner OR s.contentVersion <> g.contentVersion OR
                 coalesce(s.activeEnvelopeIv, '') <> coalesce(g.envelopeIv, '') OR s.status = 'stopped'))
                OR (s.ownerProfileId = $owner AND s.contentVersion = g.contentVersion
                    AND coalesce(s.activeEnvelopeIv, '') = coalesce(g.envelopeIv, '')
                    AND s.expiresAt IS NOT NULL AND s.expiresAt <= $now)
            WITH g LIMIT 50
            DELETE g
            RETURN count(*) AS cleaned
        }
        WITH p
        OPTIONAL MATCH (existing:ClrEndorsementGrant {owner:$owner})
        WITH p, count(existing) AS grantCount
        OPTIONAL MATCH (current:ClrEndorsementGrant {key:$key})
        WITH grantCount, current
        WHERE current IS NULL OR (current.owner = $owner AND
            ($kind = 'legacy' OR current.targetIds = $targetIds))
        OPTIONAL MATCH (legacy:ClrEndorsementGrant {owner:$owner, kind:'legacy'})
        WHERE current IS NULL AND grantCount = 1000
        WITH grantCount, current, legacy
        ORDER BY legacy.createdAt, legacy.key
        WITH grantCount, current, head(collect(legacy)) AS oldestLegacy
        WHERE current IS NOT NULL OR grantCount < 1000 OR oldestLegacy IS NOT NULL
        MERGE (g:ClrEndorsementGrant {key:$key})
        ON CREATE SET g.owner = $owner, g.createdAt = timestamp(), g.kind = $kind,
            g.shareId = $shareId, g.contentVersion = $contentVersion, g.envelopeIv = $envelopeIv,
            g.targetIds = $targetIds
        WITH g, oldestLegacy WHERE g.owner = $owner
        FOREACH (_ IN CASE WHEN oldestLegacy IS NULL THEN [] ELSE [1] END | DELETE oldestLegacy)
        FOREACH (_ IN CASE WHEN $kind = 'legacy' THEN [1] ELSE [] END | SET g.targetIds = $targetIds)
        RETURN g.key AS key`,
        {
            owner,
            key,
            targetIds: input.targetIds,
            now: new Date().toISOString(),
            kind: input.share.kind,
            shareId: input.share.id,
            contentVersion: input.share.kind === 'managed' ? input.share.contentVersion : null,
            envelopeIv: input.share.kind === 'managed' ? (input.share.envelopeIv ?? null) : null,
        }
    );
    return result.records.length > 0;
};

export const setClrEndorsementVisibility = async (
    owner: string,
    input: SetClrEndorsementVisibilityInput
): Promise<void> => {
    const key = hash(JSON.stringify([owner, input.targetId, input.endorsementId]));
    if (input.ciphertext === null) {
        await neogma.queryRunner.run(
            'MATCH (e:ClrEndorsementEntry {key:$key, owner:$owner}) DELETE e',
            { key, owner }
        );
        return;
    }
    const result = await neogma.queryRunner.run(
        `
        MATCH (p:Profile {profileId:$owner})
        SET p.clrEndorsementLock = coalesce(p.clrEndorsementLock, 0) + 1
        WITH p
        OPTIONAL MATCH (existing:ClrEndorsementEntry {owner:$owner, targetId:$targetId})
        WITH p, count(existing) AS entryCount
        OPTIONAL MATCH (current:ClrEndorsementEntry {key:$key})
        WITH entryCount, current
        WHERE current IS NOT NULL OR entryCount < 200
        MERGE (e:ClrEndorsementEntry {key:$key})
        SET e.owner = $owner, e.targetId = $targetId, e.endorsementId = $endorsementId, e.ciphertext = $ciphertext
        RETURN e.key AS key`,
        {
            key,
            owner,
            targetId: input.targetId,
            endorsementId: input.endorsementId,
            ciphertext: input.ciphertext,
        }
    );
    if (!result.records.length) throw new Error('CLR endorsement limit reached');
};

export const getOwnedClrEndorsementVisibility = async (
    owner: string,
    targetId: string
): Promise<string[]> => {
    const result = await neogma.queryRunner.run(
        'MATCH (e:ClrEndorsementEntry {owner:$owner, targetId:$targetId}) RETURN e.endorsementId AS id ORDER BY e.key',
        { owner, targetId }
    );
    return result.records.map(row => row.get('id') as string);
};

export const getVisibleClrEndorsements = async (
    share: ClrEndorsementShare,
    capability: string,
    targetId: string,
    owner?: string
): Promise<string[]> => {
    const result = await neogma.queryRunner.run(
        `
        MATCH (g:ClrEndorsementGrant {key:$key})
        WHERE $targetId IN g.targetIds AND ($owner IS NULL OR g.owner = $owner)
        MATCH (e:ClrEndorsementEntry {owner:g.owner, targetId:$targetId})
        RETURN e.ciphertext AS ciphertext ORDER BY e.key LIMIT 200`,
        { key: grantKey(share, capability), targetId, owner: owner ?? null }
    );
    return result.records.map(row => row.get('ciphertext') as string);
};

/** Only count published entries for the requested intersection of this grant's targets. */
export const getVisibleClrEndorsementCounts = async (
    share: ClrEndorsementShare,
    capability: string,
    targetIds: string[],
    owner?: string
): Promise<VisibleClrEndorsementCounts> => {
    const result = await neogma.queryRunner.run(
        `
        MATCH (g:ClrEndorsementGrant {key:$key})
        WHERE $owner IS NULL OR g.owner = $owner
        UNWIND $targetIds AS targetId
        WITH g, targetId WHERE targetId IN g.targetIds
        MATCH (e:ClrEndorsementEntry {owner:g.owner, targetId:targetId})
        RETURN targetId, count(e) AS count`,
        { key: grantKey(share, capability), targetIds, owner: owner ?? null }
    );
    return result.records.map(row => ({
        targetId: row.get('targetId'),
        count: row.get('count').toNumber(),
    }));
};
