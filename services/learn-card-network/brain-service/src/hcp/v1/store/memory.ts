/** In-memory HcpV1Store for unit tests. Values are cloned in and out, like a database. */
import type {
    EntryFilter,
    EntryHeader,
    EntryRecord,
    EntryVersion,
    EventFilter,
    EventPosition,
    HcpV1Store,
    StoredCredentialLink,
    StoredEvent,
    StoredGrant,
    StoredOAuthClient,
    StoredRefreshToken,
} from './port';
import type { EntryStatus, GrantStatus } from '../schemas';

const clone = <T>(value: T): T => structuredClone(value);

const newestFirst = (a: { timestamp: string; eventId: string }, b: typeof a): number =>
    a.timestamp === b.timestamp
        ? b.eventId.localeCompare(a.eventId)
        : b.timestamp.localeCompare(a.timestamp);

const isBefore = (event: StoredEvent, position: EventPosition): boolean =>
    event.timestamp < position.timestamp ||
    (event.timestamp === position.timestamp && event.eventId < position.eventId);

export const createMemoryHcpV1Store = (): HcpV1Store => {
    const headers = new Map<string, EntryHeader>();
    const versions = new Map<string, EntryVersion[]>();
    const refs = new Map<string, string>();
    const grants = new Map<string, StoredGrant>();
    const oauthClients = new Map<string, StoredOAuthClient>();
    const refreshTokens = new Map<string, StoredRefreshToken>();
    const events: StoredEvent[] = [];
    const links = new Map<string, StoredCredentialLink>();
    const linkKey = (subjectDid: string, sourceKey: string): string =>
        `${subjectDid}\u0000${sourceKey}`;

    /**
     * Mirrors the Neo4j unique constraint on eventId. Every lifecycle method checks
     * its event before changing anything, so a failure leaves the store untouched.
     */
    const checkEvent = (event: StoredEvent): void => {
        if (events.some(e => e.eventId === event.eventId)) throw new Error('duplicate event id');
    };

    const refKey = (grantId: string, entryId: string): string => `${grantId}\u0000${entryId}`;

    const record = (header: EntryHeader): EntryRecord => {
        const current = versions.get(header.id)?.find(v => v.version === header.version);
        if (!current)
            throw new Error(`HCP v1 memory store: entry ${header.id} has no current version`);
        return clone({ header, current });
    };

    return {
        async insertEntry({ header, current }, event): Promise<void> {
            if (headers.has(header.id)) throw new Error('duplicate entry id');
            checkEvent(event);
            headers.set(header.id, clone(header));
            versions.set(header.id, [clone(current)]);
            events.push(clone(event));
        },

        async getEntry(subjectDid, entryId): Promise<EntryRecord | null> {
            const header = headers.get(entryId);
            return header && header.subjectDid === subjectDid ? record(header) : null;
        },

        async getEntryVersion(entryId, version): Promise<EntryVersion | null> {
            const found = versions.get(entryId)?.find(v => v.version === version);
            return found ? clone(found) : null;
        },

        async listEntries(subjectDid, filter: EntryFilter): Promise<EntryRecord[]> {
            return [...headers.values()]
                .filter(h => h.subjectDid === subjectDid)
                .filter(h => !filter.statuses || filter.statuses.includes(h.status))
                .filter(
                    h =>
                        !filter.categories || h.categories.some(c => filter.categories!.includes(c))
                )
                .sort((a, b) =>
                    a.updatedAt === b.updatedAt
                        ? b.id.localeCompare(a.id)
                        : b.updatedAt.localeCompare(a.updatedAt)
                )
                .slice(0, filter.limit)
                .map(record);
        },

        async listVersions(subjectDid): Promise<EntryVersion[]> {
            return [...versions.values()]
                .flat()
                .filter(v => v.subjectDid === subjectDid)
                .sort((a, b) =>
                    a.entryId === b.entryId
                        ? a.version - b.version
                        : a.entryId.localeCompare(b.entryId)
                )
                .map(clone);
        },

        async appendVersion(
            entryId,
            expectedVersion,
            next,
            status,
            at,
            event,
            from
        ): Promise<boolean> {
            const header = headers.get(entryId);
            if (!header || header.version !== expectedVersion || !from.includes(header.status))
                return false;
            checkEvent(event);
            versions.get(entryId)!.push(clone(next));
            headers.set(entryId, { ...header, version: next.version, status, updatedAt: at });
            events.push(clone(event));
            return true;
        },

        async transitionEntryStatus(
            entryId,
            from: readonly EntryStatus[],
            to,
            at,
            event,
            expectedVersion?: number
        ): Promise<boolean> {
            const header = headers.get(entryId);
            if (!header || !from.includes(header.status)) return false;
            if (expectedVersion !== undefined && header.version !== expectedVersion) return false;
            checkEvent(event);
            headers.set(entryId, { ...header, status: to, updatedAt: at });
            events.push(clone(event));
            return true;
        },

        async refFor(grantId, entryId, candidate): Promise<string> {
            const key = refKey(grantId, entryId);
            const existing = refs.get(key);
            if (existing) return existing;
            refs.set(key, candidate);
            return candidate;
        },

        async resolveRef(grantId, ref): Promise<string | null> {
            for (const [key, value] of refs) {
                const [keyGrant, entryId] = key.split('\u0000');
                if (keyGrant === grantId && value === ref) return entryId ?? null;
            }
            return null;
        },

        async insertGrant(grant, event): Promise<void> {
            if (grants.has(grant.grantId)) throw new Error('duplicate grant id');
            checkEvent(event);
            grants.set(grant.grantId, clone(grant));
            events.push(clone(event));
        },

        async getGrant(grantId): Promise<StoredGrant | null> {
            const grant = grants.get(grantId);
            return grant ? clone(grant) : null;
        },

        async listGrants(subjectDid, status: GrantStatus): Promise<StoredGrant[]> {
            return [...grants.values()]
                .filter(g => g.subjectDid === subjectDid && g.status === status)
                .sort((a, b) =>
                    a.issuedAt === b.issuedAt
                        ? b.grantId.localeCompare(a.grantId)
                        : b.issuedAt.localeCompare(a.issuedAt)
                )
                .map(clone);
        },

        async transitionGrantStatus(grantId, to, at, event): Promise<boolean> {
            const grant = grants.get(grantId);
            if (!grant || grant.status !== 'active') return false;
            checkEvent(event);
            grants.set(grantId, { ...grant, status: to, statusChangedAt: at });
            events.push(clone(event));
            return true;
        },

        async commitReissue(replacement, issued, predecessorId, at, superseded): Promise<boolean> {
            const predecessor = grants.get(predecessorId);
            if (!predecessor || predecessor.status !== 'active') return false;
            if (grants.has(replacement.grantId)) throw new Error('duplicate grant id');
            checkEvent(issued);
            const source = replacement.source;
            const earlier = [...grants.values()].filter(
                g =>
                    g.grantId !== replacement.grantId &&
                    g.subjectDid === replacement.subjectDid &&
                    g.status === 'active' &&
                    g.client.id === replacement.client.id &&
                    g.source.type === 'consentflow' &&
                    source.type === 'consentflow' &&
                    g.source.contractUri === source.contractUri
            );
            const events = earlier.map(superseded);
            events.forEach(checkEvent);
            grants.set(replacement.grantId, clone(replacement));
            events.push(clone(issued));
            for (const [i, g] of earlier.entries()) {
                grants.set(g.grantId, { ...g, status: 'revoked', statusChangedAt: at });
                events.push(clone(events[i]!));
            }
            return true;
        },

        async appendEvent(event): Promise<void> {
            checkEvent(event);
            events.push(clone(event));
        },

        async listEvents(subjectDid, filter: EventFilter, page): Promise<StoredEvent[]> {
            return events
                .filter(e => e.subjectDid === subjectDid)
                .filter(e => !filter.eventTypes || filter.eventTypes.includes(e.eventType))
                .filter(e => !filter.entryId || e.entryId === filter.entryId)
                .filter(e => !filter.grantId || e.grantId === filter.grantId)
                .filter(e => !filter.since || e.timestamp >= filter.since)
                .filter(e => !filter.until || e.timestamp < filter.until)
                .filter(e => !page.after || isBefore(e, page.after))
                .sort(newestFirst)
                .slice(0, page.limit)
                .map(clone);
        },

        async deleteSubjectData(subjectDid): Promise<void> {
            const entryIds = new Set(
                [...headers.values()].filter(h => h.subjectDid === subjectDid).map(h => h.id)
            );
            const grantIds = new Set(
                [...grants.values()].filter(g => g.subjectDid === subjectDid).map(g => g.grantId)
            );
            for (const key of [...refs.keys()]) {
                const [grantId, entryId] = key.split('\u0000');
                if (grantIds.has(grantId!) || entryIds.has(entryId!)) refs.delete(key);
            }
            for (const id of entryIds) {
                headers.delete(id);
                versions.delete(id);
            }
            for (const id of grantIds) grants.delete(id);
            for (const [hash, token] of refreshTokens)
                if (token.subjectDid === subjectDid) refreshTokens.delete(hash);
            for (let i = events.length - 1; i >= 0; i -= 1)
                if (events[i]!.subjectDid === subjectDid) events.splice(i, 1);
            for (const [key, link] of [...links])
                if (link.subjectDid === subjectDid) links.delete(key);
        },

        async getCredentialLink(subjectDid, sourceKey): Promise<StoredCredentialLink | null> {
            const link = links.get(linkKey(subjectDid, sourceKey));
            return link ? clone(link) : null;
        },

        async listCredentialLinks(subjectDid): Promise<StoredCredentialLink[]> {
            return [...links.values()].filter(l => l.subjectDid === subjectDid).map(clone);
        },

        async putCredentialLink(link, expected): Promise<boolean> {
            return writeLink(link, expected);
        },

        async insertEntryWithCredentialLink(entry, event, link, expected): Promise<boolean> {
            // Check everything that can fail before changing anything, so a failure
            // leaves no entry without its link and no link without its entry.
            if (!linkMatches(link, expected)) return false;
            if (headers.has(entry.header.id)) throw new Error('duplicate entry id');
            checkEvent(event);
            writeLink(link, expected);
            headers.set(entry.header.id, clone(entry.header));
            versions.set(entry.header.id, [clone(entry.current)]);
            events.push(clone(event));
            return true;
        },

        async saveOAuthClient(client): Promise<void> {
            oauthClients.set(client.client_id, clone(client));
        },

        async getOAuthClient(clientId): Promise<StoredOAuthClient | null> {
            const client = oauthClients.get(clientId);
            return client ? clone(client) : null;
        },

        async insertRefreshToken(token): Promise<void> {
            if (refreshTokens.has(token.tokenHash)) throw new Error('duplicate refresh token');
            refreshTokens.set(token.tokenHash, clone(token));
        },

        async getRefreshToken(tokenHash): Promise<StoredRefreshToken | null> {
            const token = refreshTokens.get(tokenHash);
            return token ? clone(token) : null;
        },

        async rotateRefreshToken(tokenHash, next, _at): Promise<boolean> {
            const current = refreshTokens.get(tokenHash);
            if (!current || current.status !== 'active') return false;
            if (refreshTokens.has(next.tokenHash)) throw new Error('duplicate refresh token');
            refreshTokens.set(tokenHash, {
                ...current,
                status: 'rotated',
                replacedByHash: next.tokenHash,
            });
            refreshTokens.set(next.tokenHash, clone(next));
            return true;
        },

        async revokeRefreshFamily(familyId, reason, _at): Promise<number> {
            let changed = 0;
            for (const [hash, token] of refreshTokens)
                if (token.familyId === familyId && token.status !== 'revoked') {
                    refreshTokens.set(hash, { ...token, status: 'revoked', revokedReason: reason });
                    changed += 1;
                }
            return changed;
        },

        async revokeRefreshTokensForGrant(grantId, reason, _at): Promise<number> {
            let changed = 0;
            for (const [hash, token] of refreshTokens)
                if (token.grantId === grantId && token.status !== 'revoked') {
                    refreshTokens.set(hash, { ...token, status: 'revoked', revokedReason: reason });
                    changed += 1;
                }
            return changed;
        },

        async setGrantDuration(grantId, change, event, limits, deadline): Promise<boolean> {
            const grant = grants.get(grantId);
            if (!grant || grant.status !== 'active') return false;
            // Expiry settles lazily, so a lapsed grant can still read active here.
            const at = deadline.now().getTime();
            const ends = [grant.expiresAt, deadline.notAfter];
            if (ends.some(end => end !== null && Date.parse(end) <= at)) return false;
            checkEvent(event);
            grants.set(grantId, { ...grant, ...change });
            events.push(clone(event));
            for (const [hash, token] of refreshTokens)
                if (token.grantId === grantId && token.status === 'active')
                    refreshTokens.set(hash, { ...token, ...limits(clone(token)) });
            return true;
        },
    };

    function linkMatches(link: StoredCredentialLink, expected: { entryId: string | null } | null) {
        const stored = links.get(linkKey(link.subjectDid, link.sourceKey));
        return !(expected === null ? stored : !stored || stored.entryId !== expected.entryId);
    }

    function writeLink(
        link: StoredCredentialLink,
        expected: { entryId: string | null } | null
    ): boolean {
        if (!linkMatches(link, expected)) return false;
        links.set(linkKey(link.subjectDid, link.sourceKey), clone(link));
        return true;
    }
};
