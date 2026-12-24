/**
 * Neo4j adapter for HcpV1Store.
 *
 * v1 owns every label it writes, all prefixed `HcpV1`, and draws no relationship
 * into the rest of the brain graph. Shedding v1 is: delete `src/hcp/v1`, its mount
 * line in `src/hcp/index.ts`, and `MATCH (n) WHERE any(l IN labels(n) WHERE l
 * STARTS WITH 'HcpV1') DETACH DELETE n`.
 *
 * Nested values (content, assertion, evidence, provenance, access, data) are JSON
 * strings: they are only ever read whole, never queried by member.
 */
import { int, type ManagedTransaction, type Node } from 'neo4j-driver';
import { neogma } from '@instance';
import type { EntryStatus } from '../schemas';

import type {
    EntryHeader,
    EntryRecord,
    EntryVersion,
    HcpV1Store,
    StoredCredentialLink,
    StoredEvent,
    StoredGrant,
    StoredOAuthClient,
    StoredRefreshToken,
} from './port';

export const HCP_V1_LABELS = [
    'HcpV1ContextEntry',
    'HcpV1EntryVersion',
    'HcpV1EntryRef',
    'HcpV1Grant',
    'HcpV1Event',
    'HcpV1CredentialLink',
    'HcpV1OAuthClient',
    'HcpV1RefreshToken',
] as const;

/**
 * The schema the store relies on. refFor's MERGE and the audit log are only safe once
 * these uniqueness constraints exist, so no read or write runs before all of them do.
 */
export const HCP_V1_SCHEMA_QUERIES = [
    'CREATE CONSTRAINT hcp_v1_entry_id IF NOT EXISTS FOR (n:HcpV1ContextEntry) REQUIRE n.id IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_entry_version IF NOT EXISTS FOR (n:HcpV1EntryVersion) REQUIRE (n.entryId, n.version) IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_ref_entry IF NOT EXISTS FOR (n:HcpV1EntryRef) REQUIRE (n.grantId, n.entryId) IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_ref IF NOT EXISTS FOR (n:HcpV1EntryRef) REQUIRE (n.grantId, n.ref) IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_grant_id IF NOT EXISTS FOR (n:HcpV1Grant) REQUIRE n.grantId IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_event_id IF NOT EXISTS FOR (n:HcpV1Event) REQUIRE n.eventId IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_credential_link IF NOT EXISTS FOR (n:HcpV1CredentialLink) REQUIRE (n.subjectDid, n.sourceKey) IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_oauth_client_id IF NOT EXISTS FOR (n:HcpV1OAuthClient) REQUIRE n.clientId IS UNIQUE',
    'CREATE CONSTRAINT hcp_v1_refresh_token_hash IF NOT EXISTS FOR (n:HcpV1RefreshToken) REQUIRE n.tokenHash IS UNIQUE',
    'CREATE INDEX hcp_v1_refresh_family IF NOT EXISTS FOR (n:HcpV1RefreshToken) ON (n.familyId)',
    'CREATE INDEX hcp_v1_refresh_grant IF NOT EXISTS FOR (n:HcpV1RefreshToken) ON (n.grantId)',
    'CREATE INDEX hcp_v1_entry_subject IF NOT EXISTS FOR (n:HcpV1ContextEntry) ON (n.subjectDid, n.updatedAt)',
    'CREATE INDEX hcp_v1_version_subject IF NOT EXISTS FOR (n:HcpV1EntryVersion) ON (n.subjectDid)',
    'CREATE INDEX hcp_v1_grant_subject IF NOT EXISTS FOR (n:HcpV1Grant) ON (n.subjectDid, n.status)',
    'CREATE INDEX hcp_v1_event_subject IF NOT EXISTS FOR (n:HcpV1Event) ON (n.subjectDid, n.timestamp)',
] as const;

const SCHEMA_ATTEMPTS = 5;

let schemaReady: Promise<void> | undefined;

/**
 * Creates the v1 schema, once per process. The Docker entry runs it after the brain's other
 * schema and its migration (so their DDL doesn't race), and every store read and write waits
 * for it, so a Lambda, which has no boot step, creates it on its first request. It rejects
 * if any statement fails and doesn't keep the failure: the next call tries again. A deadlock
 * or other transient error retries the statement, and a peer that created the same rule
 * first counts as done.
 */
export const ensureHcpV1Schema = (): Promise<void> => {
    schemaReady ??= (async (): Promise<void> => {
        const session = neogma.driver.session();
        try {
            for (const query of HCP_V1_SCHEMA_QUERIES) {
                for (let attempt = 1; ; attempt++) {
                    try {
                        await session.executeWrite(tx => tx.run(query));
                        break;
                    } catch (error) {
                        const { code, retriable } = (error ?? {}) as {
                            code?: string;
                            retriable?: boolean;
                        };
                        if (code === 'Neo.ClientError.Schema.EquivalentSchemaRuleAlreadyExists')
                            break;
                        const transient =
                            retriable === true ||
                            code === 'Neo.TransientError.Transaction.DeadlockDetected';
                        if (!transient || attempt === SCHEMA_ATTEMPTS) throw error;
                        await new Promise(resolve => setTimeout(resolve, 100 * attempt));
                    }
                }
            }
        } finally {
            await session.close();
        }
    })().catch((error: unknown) => {
        schemaReady = undefined;
        throw error;
    });
    return schemaReady;
};

const write = async <T>(fn: (tx: ManagedTransaction) => Promise<T>): Promise<T> => {
    await ensureHcpV1Schema();
    const session = neogma.driver.session();
    try {
        return await session.executeWrite(fn);
    } finally {
        await session.close();
    }
};

const read = async <T>(fn: (tx: ManagedTransaction) => Promise<T>): Promise<T> => {
    await ensureHcpV1Schema();
    const session = neogma.driver.session();
    try {
        return await session.executeRead(fn);
    } finally {
        await session.close();
    }
};

type Props = Record<string, unknown>;

const props = (node: unknown): Props => (node as Node).properties as Props;
const json = (value: unknown): string => JSON.stringify(value);
const parse = <T>(value: unknown): T => JSON.parse(value as string) as T;
const str = (value: unknown): string => value as string;
const strOrNull = (value: unknown): string | null => (value as string | undefined) ?? null;
const num = (value: unknown): number =>
    typeof value === 'number' ? value : (value as { toNumber(): number }).toNumber();

const linkProps = (l: StoredCredentialLink): Props => ({ ...l });

const toLink = (p: Props): StoredCredentialLink => ({
    subjectDid: str(p.subjectDid),
    sourceKey: str(p.sourceKey),
    state: str(p.state) as StoredCredentialLink['state'],
    entryId: strOrNull(p.entryId),
    sourceUris: Array.isArray(p.sourceUris)
        ? p.sourceUris.map(String)
        : p.sourceUri
          ? [str(p.sourceUri)]
          : [],
    forgetUri: strOrNull(p.forgetUri),
    profileId: str(p.profileId),
    createdAt: str(p.createdAt),
    updatedAt: str(p.updatedAt),
});

const headerProps = (h: EntryHeader): Props => ({
    id: h.id,
    subjectDid: h.subjectDid,
    status: h.status,
    version: int(h.version),
    categories: h.categories,
    dimension: h.dimension,
    permittedPurposes: h.permittedPurposes === null ? null : json(h.permittedPurposes),
    createdAt: h.createdAt,
    updatedAt: h.updatedAt,
});

const toHeader = (p: Props): EntryHeader => ({
    id: str(p.id),
    subjectDid: str(p.subjectDid),
    status: str(p.status) as EntryHeader['status'],
    version: num(p.version),
    categories: p.categories as EntryHeader['categories'],
    dimension: strOrNull(p.dimension),
    permittedPurposes: p.permittedPurposes == null ? null : parse<string[]>(p.permittedPurposes),
    createdAt: str(p.createdAt),
    updatedAt: str(p.updatedAt),
});

const versionProps = (v: EntryVersion): Props => ({
    entryId: v.entryId,
    subjectDid: v.subjectDid,
    version: int(v.version),
    content: json(v.content),
    assertion: json(v.assertion),
    evidence: json(v.evidence),
    provenance: json(v.provenance),
});

const toVersion = (p: Props): EntryVersion => ({
    entryId: str(p.entryId),
    subjectDid: str(p.subjectDid),
    version: num(p.version),
    content: parse(p.content),
    assertion: parse(p.assertion),
    evidence: parse(p.evidence),
    provenance: parse(p.provenance),
});

const grantProps = (g: StoredGrant): Props => ({
    grantId: g.grantId,
    subjectDid: g.subjectDid,
    clientId: g.client.id,
    clientName: g.client.name,
    access: json(g.access),
    grantType: g.grantType,
    issuedAt: g.issuedAt,
    expiresAt: g.expiresAt,
    status: g.status,
    statusChangedAt: g.statusChangedAt,
    source: json(g.source),
    canWrite: g.canWrite === true,
    duration: g.duration ?? null,
});

const toGrant = (p: Props): StoredGrant => ({
    grantId: str(p.grantId),
    subjectDid: str(p.subjectDid),
    client: { id: str(p.clientId), name: str(p.clientName) },
    access: parse(p.access),
    grantType: str(p.grantType) as StoredGrant['grantType'],
    issuedAt: str(p.issuedAt),
    expiresAt: strOrNull(p.expiresAt),
    status: str(p.status) as StoredGrant['status'],
    statusChangedAt: strOrNull(p.statusChangedAt),
    source: parse(p.source),
    canWrite: p.canWrite === true,
    // Grants stored before LC-2462 have no duration property; none is backfilled.
    ...(p.duration != null ? { duration: str(p.duration) as StoredGrant['duration'] } : {}),
});

const eventProps = (e: StoredEvent): Props => ({
    eventId: e.eventId,
    eventType: e.eventType,
    timestamp: e.timestamp,
    subjectDid: e.subjectDid,
    providerId: e.providerId,
    initiatorRole: e.initiator.role,
    initiatorId: e.initiator.id,
    entryId: e.entryId,
    categories: e.categories,
    purpose: e.purpose,
    grantId: e.grantId,
    data: json(e.data),
    purposeDescription: e.purposeDescription ?? null,
    retrievalId: e.retrievalId ?? null,
    disclosed: e.disclosed === undefined ? null : json(e.disclosed),
});

const toEvent = (p: Props): StoredEvent => ({
    eventId: str(p.eventId),
    eventType: str(p.eventType) as StoredEvent['eventType'],
    timestamp: str(p.timestamp),
    subjectDid: str(p.subjectDid),
    providerId: str(p.providerId),
    initiator: {
        role: str(p.initiatorRole) as StoredEvent['initiator']['role'],
        id: str(p.initiatorId),
    },
    entryId: strOrNull(p.entryId),
    categories: (p.categories as string[] | undefined) ?? [],
    purpose: strOrNull(p.purpose),
    grantId: strOrNull(p.grantId),
    data: parse(p.data),
    ...(p.purposeDescription == null ? {} : { purposeDescription: str(p.purposeDescription) }),
    ...(p.retrievalId == null ? {} : { retrievalId: str(p.retrievalId) }),
    ...(p.disclosed == null ? {} : { disclosed: parse(p.disclosed) }),
});

const toRecord = (row: { get(key: string): unknown }): EntryRecord => ({
    header: toHeader(props(row.get('e'))),
    current: toVersion(props(row.get('v'))),
});

const CREATE_EVENT = `CREATE (n:HcpV1Event) SET n = $event`;

/** Writes the change's audit event inside the change's transaction (port contract). */
const recordIn = async (tx: ManagedTransaction, event: StoredEvent): Promise<void> => {
    await tx.run(CREATE_EVENT, { event: eventProps(event) });
};

/** Takes the node's write lock before reading it, so a check-then-set is serialized. */
const LOCK_ENTRY = `MATCH (e:HcpV1ContextEntry {id: $entryId})
    SET e._lock = coalesce(e._lock, 0) + 1
    RETURN e`;

export const createNeo4jHcpV1Store = (): HcpV1Store => ({
    async insertEntry({ header, current }, event): Promise<void> {
        await write(async tx => {
            await tx.run(
                `CREATE (e:HcpV1ContextEntry) SET e = $header
                CREATE (v:HcpV1EntryVersion) SET v = $version`,
                { header: headerProps(header), version: versionProps(current) }
            );
            await recordIn(tx, event);
        });
    },

    async getEntry(subjectDid, entryId): Promise<EntryRecord | null> {
        const result = await read(tx =>
            tx.run(
                `MATCH (e:HcpV1ContextEntry {id: $entryId, subjectDid: $subjectDid})
                MATCH (v:HcpV1EntryVersion {entryId: e.id, version: e.version})
                RETURN e, v`,
                { entryId, subjectDid }
            )
        );
        const row = result.records[0];
        return row ? toRecord(row) : null;
    },

    async getEntryVersion(entryId, version): Promise<EntryVersion | null> {
        const result = await read(tx =>
            tx.run(`MATCH (v:HcpV1EntryVersion {entryId: $entryId, version: $version}) RETURN v`, {
                entryId,
                version: int(version),
            })
        );
        const row = result.records[0];
        return row ? toVersion(props(row.get('v'))) : null;
    },

    async listEntries(subjectDid, filter): Promise<EntryRecord[]> {
        const result = await read(tx =>
            tx.run(
                `MATCH (e:HcpV1ContextEntry {subjectDid: $subjectDid})
                WHERE ($statuses IS NULL OR e.status IN $statuses)
                  AND ($categories IS NULL OR any(c IN e.categories WHERE c IN $categories))
                WITH e ORDER BY e.updatedAt DESC, e.id DESC LIMIT $limit
                MATCH (v:HcpV1EntryVersion {entryId: e.id, version: e.version})
                RETURN e, v ORDER BY e.updatedAt DESC, e.id DESC`,
                {
                    subjectDid,
                    statuses: filter.statuses ?? null,
                    categories: filter.categories ?? null,
                    limit: int(filter.limit),
                }
            )
        );
        return result.records.map(toRecord);
    },

    async listVersions(subjectDid): Promise<EntryVersion[]> {
        const result = await read(tx =>
            tx.run(
                `MATCH (v:HcpV1EntryVersion {subjectDid: $subjectDid})
                RETURN v ORDER BY v.entryId, v.version`,
                { subjectDid }
            )
        );
        return result.records.map(row => toVersion(props(row.get('v'))));
    },

    async appendVersion(entryId, expectedVersion, next, status, at, event, from): Promise<boolean> {
        return write(async tx => {
            const locked = await tx.run(LOCK_ENTRY, { entryId });
            const row = locked.records[0];
            if (!row) return false;
            const current = props(row.get('e'));
            // Checked under the entry lock: a concurrent accept or withdraw changes the status
            // without a new version, so the version alone does not prove the status held.
            if (num(current.version) !== expectedVersion) return false;
            if (!from.includes(str(current.status) as EntryStatus)) return false;
            await tx.run(
                `MATCH (e:HcpV1ContextEntry {id: $entryId})
                CREATE (v:HcpV1EntryVersion) SET v = $version
                SET e.version = $nextVersion, e.status = $status, e.updatedAt = $at`,
                {
                    entryId,
                    version: versionProps(next),
                    nextVersion: int(next.version),
                    status,
                    at,
                }
            );
            await recordIn(tx, event);
            return true;
        });
    },

    async transitionEntryStatus(entryId, from, to, at, event, expectedVersion): Promise<boolean> {
        return write(async tx => {
            const locked = await tx.run(LOCK_ENTRY, { entryId });
            const row = locked.records[0];
            if (!row || !from.includes(str(props(row.get('e')).status) as never)) return false;
            if (
                expectedVersion !== undefined &&
                num(props(row.get('e')).version) !== expectedVersion
            )
                return false;
            await tx.run(
                `MATCH (e:HcpV1ContextEntry {id: $entryId}) SET e.status = $to, e.updatedAt = $at`,
                { entryId, to, at }
            );
            await recordIn(tx, event);
            return true;
        });
    },

    async refFor(grantId, entryId, candidate): Promise<string> {
        const result = await write(tx =>
            tx.run(
                `MERGE (r:HcpV1EntryRef {grantId: $grantId, entryId: $entryId})
                ON CREATE SET r.ref = $candidate
                RETURN r.ref AS ref`,
                { grantId, entryId, candidate }
            )
        );
        return str(result.records[0]!.get('ref'));
    },

    async resolveRef(grantId, ref): Promise<string | null> {
        const result = await read(tx =>
            tx.run(
                `MATCH (r:HcpV1EntryRef {grantId: $grantId, ref: $ref}) RETURN r.entryId AS entryId`,
                { grantId, ref }
            )
        );
        return strOrNull(result.records[0]?.get('entryId'));
    },

    async insertGrant(grant, event): Promise<void> {
        await write(async tx => {
            await tx.run(`CREATE (g:HcpV1Grant) SET g = $grant`, { grant: grantProps(grant) });
            await recordIn(tx, event);
        });
    },

    async getGrant(grantId): Promise<StoredGrant | null> {
        const result = await read(tx =>
            tx.run(`MATCH (g:HcpV1Grant {grantId: $grantId}) RETURN g`, { grantId })
        );
        const row = result.records[0];
        return row ? toGrant(props(row.get('g'))) : null;
    },

    async listGrants(subjectDid, status): Promise<StoredGrant[]> {
        const result = await read(tx =>
            tx.run(
                `MATCH (g:HcpV1Grant {subjectDid: $subjectDid, status: $status})
                RETURN g ORDER BY g.issuedAt DESC, g.grantId DESC`,
                { subjectDid, status }
            )
        );
        return result.records.map(row => toGrant(props(row.get('g'))));
    },

    async transitionGrantStatus(grantId, to, at, event): Promise<boolean> {
        return write(async tx => {
            const locked = await tx.run(
                `MATCH (g:HcpV1Grant {grantId: $grantId})
                SET g._lock = coalesce(g._lock, 0) + 1
                RETURN g.status AS status`,
                { grantId }
            );
            if (locked.records[0]?.get('status') !== 'active') return false;
            await tx.run(
                `MATCH (g:HcpV1Grant {grantId: $grantId}) SET g.status = $to, g.statusChangedAt = $at`,
                { grantId, to, at }
            );
            await recordIn(tx, event);
            return true;
        });
    },

    async commitReissue(replacement, issued, predecessorId, at, superseded): Promise<boolean> {
        return write(async tx => {
            const locked = await tx.run(
                `MATCH (g:HcpV1Grant {grantId: $predecessorId})
                SET g._lock = coalesce(g._lock, 0) + 1
                RETURN g.status AS status`,
                { predecessorId }
            );
            if (locked.records[0]?.get('status') !== 'active') return false;
            await tx.run(`CREATE (g:HcpV1Grant) SET g = $grant`, {
                grant: grantProps(replacement),
            });
            await recordIn(tx, issued);
            const source = replacement.source;
            const active = await tx.run(
                `MATCH (g:HcpV1Grant {subjectDid: $subjectDid, status: 'active'}) RETURN g`,
                { subjectDid: replacement.subjectDid }
            );
            const earlier = active.records
                .map(row => toGrant(props(row.get('g'))))
                .filter(
                    g =>
                        g.grantId !== replacement.grantId &&
                        g.client.id === replacement.client.id &&
                        g.source.type === 'consentflow' &&
                        source.type === 'consentflow' &&
                        g.source.contractUri === source.contractUri
                );
            for (const g of earlier) {
                await tx.run(
                    `MATCH (g:HcpV1Grant {grantId: $grantId})
                    SET g.status = 'revoked', g.statusChangedAt = $at`,
                    { grantId: g.grantId, at }
                );
                await recordIn(tx, superseded(g));
            }
            return true;
        });
    },

    async appendEvent(event): Promise<void> {
        await write(tx => recordIn(tx, event));
    },

    async listEvents(subjectDid, filter, page): Promise<StoredEvent[]> {
        const result = await read(tx =>
            tx.run(
                `MATCH (n:HcpV1Event {subjectDid: $subjectDid})
                WHERE ($eventTypes IS NULL OR n.eventType IN $eventTypes)
                  AND ($entryId IS NULL OR n.entryId = $entryId)
                  AND ($grantId IS NULL OR n.grantId = $grantId)
                  AND ($since IS NULL OR n.timestamp >= $since)
                  AND ($until IS NULL OR n.timestamp < $until)
                  AND ($afterTimestamp IS NULL
                       OR n.timestamp < $afterTimestamp
                       OR (n.timestamp = $afterTimestamp AND n.eventId < $afterEventId))
                RETURN n ORDER BY n.timestamp DESC, n.eventId DESC LIMIT $limit`,
                {
                    subjectDid,
                    eventTypes: filter.eventTypes ?? null,
                    entryId: filter.entryId ?? null,
                    grantId: filter.grantId ?? null,
                    since: filter.since ?? null,
                    until: filter.until ?? null,
                    afterTimestamp: page.after?.timestamp ?? null,
                    afterEventId: page.after?.eventId ?? null,
                    limit: int(page.limit),
                }
            )
        );
        return result.records.map(row => toEvent(props(row.get('n'))));
    },

    async deleteSubjectData(subjectDid): Promise<void> {
        await write(async tx => {
            // Refs carry no subjectDid: reach them through the subject's grants and entries.
            await tx.run(
                `MATCH (g:HcpV1Grant {subjectDid: $subjectDid})
                MATCH (r:HcpV1EntryRef {grantId: g.grantId})
                DETACH DELETE r`,
                { subjectDid }
            );
            await tx.run(
                `MATCH (e:HcpV1ContextEntry {subjectDid: $subjectDid})
                MATCH (r:HcpV1EntryRef {entryId: e.id})
                DETACH DELETE r`,
                { subjectDid }
            );
            for (const label of [
                'HcpV1EntryVersion',
                'HcpV1ContextEntry',
                'HcpV1Grant',
                'HcpV1Event',
                'HcpV1CredentialLink',
                'HcpV1RefreshToken',
            ])
                await tx.run(`MATCH (n:${label} {subjectDid: $subjectDid}) DETACH DELETE n`, {
                    subjectDid,
                });
        });
    },

    async getCredentialLink(subjectDid, sourceKey): Promise<StoredCredentialLink | null> {
        const result = await read(tx =>
            tx.run(
                `MATCH (l:HcpV1CredentialLink {subjectDid: $subjectDid, sourceKey: $sourceKey}) RETURN l`,
                { subjectDid, sourceKey }
            )
        );
        const node = result.records[0]?.get('l');
        return node ? toLink(props(node)) : null;
    },

    async listCredentialLinks(subjectDid): Promise<StoredCredentialLink[]> {
        const result = await read(tx =>
            tx.run(`MATCH (l:HcpV1CredentialLink {subjectDid: $subjectDid}) RETURN l`, {
                subjectDid,
            })
        );
        return result.records.map(r => toLink(props(r.get('l'))));
    },

    async putCredentialLink(link, expected): Promise<boolean> {
        return write(tx => putLinkIn(tx, link, expected));
    },

    async insertEntryWithCredentialLink({ header, current }, event, link, expected) {
        return write(async tx => {
            // Link first: a lost compare-and-set stores nothing. A failure in any
            // later statement rolls the whole transaction back, link included.
            if (!(await putLinkIn(tx, link, expected))) return false;
            await tx.run(
                `CREATE (e:HcpV1ContextEntry) SET e = $header
                CREATE (v:HcpV1EntryVersion) SET v = $version`,
                { header: headerProps(header), version: versionProps(current) }
            );
            await recordIn(tx, event);
            return true;
        });
    },

    async saveOAuthClient(client): Promise<void> {
        await write(tx =>
            tx.run(
                `MERGE (c:HcpV1OAuthClient {clientId: $clientId})
                 SET c.metadata = $metadata, c.createdAt = $createdAt`,
                { clientId: client.client_id, metadata: json(client), createdAt: client.created_at }
            )
        );
    },

    async getOAuthClient(clientId): Promise<StoredOAuthClient | null> {
        const result = await read(tx =>
            tx.run(
                `MATCH (c:HcpV1OAuthClient {clientId: $clientId}) RETURN c.metadata AS metadata`,
                {
                    clientId,
                }
            )
        );
        const row = result.records[0];
        return row ? parse<StoredOAuthClient>(row.get('metadata')) : null;
    },

    async insertRefreshToken(token): Promise<void> {
        await write(tx =>
            tx.run(`CREATE (t:HcpV1RefreshToken) SET t = $props`, { props: refreshProps(token) })
        );
    },

    async getRefreshToken(tokenHash): Promise<StoredRefreshToken | null> {
        const result = await read(tx =>
            tx.run(`MATCH (t:HcpV1RefreshToken {tokenHash: $tokenHash}) RETURN t`, { tokenHash })
        );
        const row = result.records[0];
        return row ? toRefreshToken(props(row.get('t'))) : null;
    },

    async rotateRefreshToken(tokenHash, next, at): Promise<boolean> {
        return write(async tx => {
            // Lock the node first, then read its status (as transitionGrantStatus does):
            // a concurrent rotation waits on the lock and then sees `rotated`.
            const locked = await tx.run(
                `MATCH (t:HcpV1RefreshToken {tokenHash: $tokenHash})
                SET t._lock = coalesce(t._lock, 0) + 1
                RETURN t.status AS status`,
                { tokenHash }
            );
            if (locked.records[0]?.get('status') !== 'active') return false;
            const result = await tx.run(
                `MATCH (t:HcpV1RefreshToken {tokenHash: $tokenHash})
                SET t.status = 'rotated', t.replacedByHash = $nextHash, t.rotatedAt = $at
                RETURN t.tokenHash AS hash`,
                { tokenHash, nextHash: next.tokenHash, at }
            );
            if (result.records.length === 0) return false;
            await tx.run(`CREATE (t:HcpV1RefreshToken) SET t = $props`, {
                props: refreshProps(next),
            });
            return true;
        });
    },

    async revokeRefreshFamily(familyId, reason, at): Promise<number> {
        return write(async tx => {
            const result = await tx.run(
                `MATCH (t:HcpV1RefreshToken {familyId: $familyId})
                WHERE t.status <> 'revoked'
                SET t.status = 'revoked', t.revokedReason = $reason, t.revokedAt = $at
                RETURN count(t) AS changed`,
                { familyId, reason, at }
            );
            return num(result.records[0]?.get('changed') ?? 0);
        });
    },

    async revokeRefreshTokensForGrant(grantId, reason, at): Promise<number> {
        return write(async tx => {
            const result = await tx.run(
                `MATCH (t:HcpV1RefreshToken {grantId: $grantId})
                WHERE t.status <> 'revoked'
                SET t.status = 'revoked', t.revokedReason = $reason, t.revokedAt = $at
                RETURN count(t) AS changed`,
                { grantId, reason, at }
            );
            return num(result.records[0]?.get('changed') ?? 0);
        });
    },

    async setGrantDuration(grantId, change, event, limits, deadline): Promise<boolean> {
        return write(async tx => {
            // Lock, then read the status (as transitionGrantStatus does).
            const locked = await tx.run(
                `MATCH (g:HcpV1Grant {grantId: $grantId})
                SET g._lock = coalesce(g._lock, 0) + 1
                RETURN g.status AS status, g.expiresAt AS expiresAt`,
                { grantId }
            );
            const row = locked.records[0];
            if (row?.get('status') !== 'active') return false;
            // Expiry settles lazily, so a lapsed grant can still read active here.
            const at = deadline.now().getTime();
            const ends = [strOrNull(row.get('expiresAt')), deadline.notAfter];
            if (ends.some(end => end !== null && Date.parse(end) <= at)) return false;
            await tx.run(
                `MATCH (g:HcpV1Grant {grantId: $grantId})
                SET g.grantType = $grantType, g.expiresAt = $expiresAt, g.duration = $duration`,
                {
                    grantId,
                    grantType: change.grantType,
                    expiresAt: change.expiresAt,
                    duration: change.duration ?? null,
                }
            );
            await recordIn(tx, event);
            const tokens = await tx.run(
                `MATCH (t:HcpV1RefreshToken {grantId: $grantId, status: 'active'}) RETURN t`,
                { grantId }
            );
            for (const row of tokens.records) {
                const token = toRefreshToken(props(row.get('t')));
                const next = limits(token);
                await tx.run(
                    `MATCH (t:HcpV1RefreshToken {tokenHash: $tokenHash})
                    SET t.idleExpiresAt = $idleExpiresAt, t.absoluteExpiresAt = $absoluteExpiresAt`,
                    { tokenHash: token.tokenHash, ...next }
                );
            }
            return true;
        });
    },
});

const refreshProps = (token: StoredRefreshToken): Props => ({ ...token });

const toRefreshToken = (p: Props): StoredRefreshToken => ({
    tokenHash: str(p.tokenHash),
    familyId: str(p.familyId),
    grantId: str(p.grantId),
    subjectDid: str(p.subjectDid),
    clientId: str(p.clientId),
    resource: str(p.resource),
    scope: str(p.scope),
    status: str(p.status) as StoredRefreshToken['status'],
    issuedAt: str(p.issuedAt),
    idleExpiresAt: str(p.idleExpiresAt),
    absoluteExpiresAt: str(p.absoluteExpiresAt),
    replacedByHash: strOrNull(p.replacedByHash),
    revokedReason: strOrNull(p.revokedReason),
});

/**
 * Compare-and-set of a credential link inside `tx`. `expected` null means create only
 * if absent; otherwise update only when the stored entryId is `expected.entryId`.
 */
async function putLinkIn(
    tx: ManagedTransaction,
    link: StoredCredentialLink,
    expected: { entryId: string | null } | null
): Promise<boolean> {
    if (expected === null) {
        // MERGE under the unique constraint: of two racing creates, one writes.
        const result = await tx.run(
            `MERGE (l:HcpV1CredentialLink {subjectDid: $link.subjectDid, sourceKey: $link.sourceKey})
            ON CREATE SET l = $link, l.created = true
            WITH l, coalesce(l.created, false) AS created
            REMOVE l.created
            RETURN created`,
            { link: linkProps(link) }
        );
        return Boolean(result.records[0]?.get('created'));
    }
    // Lock the link first, then check its entryId (as rotateRefreshToken does): a
    // concurrent re-add waits on the lock and then sees the winner's entryId. Without
    // the lock both could pass the check before either wrote.
    const locked = await tx.run(
        `MATCH (l:HcpV1CredentialLink {subjectDid: $subjectDid, sourceKey: $sourceKey})
        SET l._lock = coalesce(l._lock, 0) + 1
        RETURN l.entryId AS entryId`,
        { subjectDid: link.subjectDid, sourceKey: link.sourceKey }
    );
    const row = locked.records[0];
    if (!row || (row.get('entryId') ?? null) !== expected.entryId) return false;
    await tx.run(
        `MATCH (l:HcpV1CredentialLink {subjectDid: $link.subjectDid, sourceKey: $link.sourceKey})
        SET l = $link`,
        { link: linkProps(link) }
    );
    return true;
}
