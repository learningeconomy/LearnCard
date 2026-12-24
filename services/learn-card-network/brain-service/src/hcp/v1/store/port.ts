/**
 * The persistence port for HCP v1. The service depends only on this interface;
 * `neo4j.ts` is the production adapter and `memory.ts` backs unit tests. Both
 * pass the shared contract in `store.contract.ts`.
 */
import type {
    AccessDetail,
    Assertion,
    Category,
    Content,
    EntryStatus,
    EvidenceItem,
    GrantSource,
    GrantStatus,
    AuditEventType,
    ContractGrantDuration,
    DisclosedEntry,
    InitiatorRole,
    Provenance,
} from '../schemas';

/** Mutable, unversioned state of an entry (Draft 3 §4.2.1: classification and record). */
export type EntryHeader = {
    id: string;
    subjectDid: string;
    status: EntryStatus;
    version: number;
    categories: Category[];
    dimension: string | null;
    /** `classification.permittedPurposes`; null means no limit. */
    permittedPurposes: string[] | null;
    createdAt: string;
    updatedAt: string;
};

/** One immutable version: content, assertion, evidence and its provenance. */
export type EntryVersion = {
    entryId: string;
    subjectDid: string;
    version: number;
    content: Content;
    assertion: Assertion;
    evidence: EvidenceItem[];
    provenance: Provenance;
};

export type EntryRecord = { header: EntryHeader; current: EntryVersion };

export type EntryFilter = {
    categories?: readonly Category[];
    statuses?: readonly EntryStatus[];
    limit: number;
};

export type StoredGrant = {
    grantId: string;
    subjectDid: string;
    client: { id: string; name: string };
    access: AccessDetail[];
    grantType: 'temporary' | 'persistent';
    issuedAt: string;
    expiresAt: string | null;
    status: GrantStatus;
    statusChangedAt: string | null;
    source: GrantSource;
    /** LC-2423: writes become active entries only when true. Grants stored before it read as false. */
    canWrite: boolean;
    /**
     * LC-2462: the contract grant's picked duration, carried by re-issues. Null or absent:
     * a direct grant, or one stored before the pick was kept (nothing backfills it).
     */
    duration?: ContractGrantDuration | null;
};

export type StoredEvent = {
    eventId: string;
    eventType: AuditEventType;
    timestamp: string;
    subjectDid: string;
    providerId: string;
    initiator: { role: InitiatorRole; id: string };
    entryId: string | null;
    categories: string[];
    purpose: string | null;
    grantId: string | null;
    data: Record<string, unknown>;
    /** Access-log members (Draft 3 §8.2); absent on lifecycle events. */
    purposeDescription?: string;
    retrievalId?: string;
    disclosed?: DisclosedEntry[];
};

export type EventFilter = {
    eventTypes?: readonly AuditEventType[];
    entryId?: string;
    grantId?: string;
    since?: string;
    until?: string;
};

/**
 * LearnCard addition: the internal link from an entry to the credential it was drawn
 * from. Never disclosed to clients (Draft 3 §7.4 withholds `source`). One per subject
 * and `sourceKey` (the credential id, or a hash of it), so a credential maps to at most
 * one live entry, and a dismissed one is not suggested again.
 */
export type CredentialLinkState = 'added' | 'dismissed';

export type StoredCredentialLink = {
    subjectDid: string;
    sourceKey: string;
    state: CredentialLinkState;
    /** The entry made from the credential; null while dismissed. */
    entryId: string | null;
    /**
     * Every network URI the profile held for this credential when it was added, for its
     * lifecycle status: revoking any of them withdraws the entry. Empty when LearnCard
     * can't track it (lc:cloud only, or stored encrypted).
     */
    sourceUris: string[];
    /**
     * The wallet URI the person sent (often their encrypted LearnCloud copy), used only
     * to match a delete from their wallet. Never used for lifecycle, never shown to clients.
     */
    forgetUri: string | null;
    /** The profile that holds the credential, for its lifecycle status. */
    profileId: string;
    createdAt: string;
    updatedAt: string;
};

/** Keyset position: events strictly older than this (timestamp, eventId) pair. */
export type EventPosition = { timestamp: string; eventId: string };

/** Every status but `deleted`: what a writer may change. */
export const NOT_DELETED: readonly EntryStatus[] = [
    'active',
    'suggested',
    'deprecated',
    'conflicted',
    'expired',
    'revoked',
    'suspended',
];

/**
 * An OAuth client the HCP authorization server registered (RFC 7591 dynamic client
 * registration). Public metadata only: clients are public (PKCE), with no secret.
 */
export type StoredOAuthClient = {
    client_id: string;
    client_name?: string;
    redirect_uris: string[];
    grant_types: string[];
    response_types: string[];
    token_endpoint_auth_method: string;
    /** Seconds since the epoch. */
    created_at: number;
};

/**
 * An OAuth refresh token (LC-2464). Opaque to the client; only its SHA-256 is stored.
 * Each use rotates it: the presented token becomes `rotated` and names its successor,
 * and every token minted from one login shares `familyId`. Presenting a token that is
 * no longer `active` is reuse (OAuth 2.1 §4.3.1) and revokes the family and the grant.
 */
export type StoredRefreshToken = {
    /** base64url SHA-256 of the token. */
    tokenHash: string;
    familyId: string;
    grantId: string;
    /** The grant's subject, so deleteSubjectData removes the family too. */
    subjectDid: string;
    /** OAuth client_id the token was issued to. */
    clientId: string;
    /** RFC 8707 resource (access token audience). */
    resource: string;
    scope: string;
    status: 'active' | 'rotated' | 'revoked';
    /** ISO 8601. */
    issuedAt: string;
    /** Unused for this long after issue and it is dead (sliding idle limit). */
    idleExpiresAt: string;
    /** The family's hard end, fixed at the first login. */
    absoluteExpiresAt: string;
    replacedByHash: string | null;
    revokedReason: string | null;
};

/**
 * Every lifecycle change takes the audit event that records it (Draft 3 §8.1). The
 * adapter writes change and event in one transaction: both commit or neither does,
 * and a change that does not happen (a `false` result) writes no event.
 */
export interface HcpV1Store {
    /** Inserts a new entry, its first version and `event`. */
    insertEntry(entry: EntryRecord, event: StoredEvent): Promise<void>;
    getEntry(subjectDid: string, entryId: string): Promise<EntryRecord | null>;
    getEntryVersion(entryId: string, version: number): Promise<EntryVersion | null>;
    /** Entries for one subject, newest `updatedAt` first, filtered before the limit. */
    listEntries(subjectDid: string, filter: EntryFilter): Promise<EntryRecord[]>;
    /** Every version of every entry the subject holds, oldest first per entry. */
    listVersions(subjectDid: string): Promise<EntryVersion[]>;
    /**
     * Appends `next` as the current version only when the entry's current version is
     * `expectedVersion`, and sets its status. Returns false, changing nothing, otherwise.
     */
    appendVersion(
        entryId: string,
        expectedVersion: number,
        next: EntryVersion,
        status: EntryStatus,
        at: string,
        event: StoredEvent,
        /** The entry's status must be one of these, checked with the version (LC-2423). */
        from: readonly EntryStatus[]
    ): Promise<boolean>;
    /**
     * Sets status only when the current status is in `from` and, when `expectedVersion` is
     * given, the entry is still at that version (one atomic check). Returns whether it changed.
     */
    transitionEntryStatus(
        entryId: string,
        from: readonly EntryStatus[],
        to: EntryStatus,
        at: string,
        event: StoredEvent,
        expectedVersion?: number
    ): Promise<boolean>;

    /** The grant-scoped ref for an entry: the existing one, or `candidate` stored as new. */
    refFor(grantId: string, entryId: string, candidate: string): Promise<string>;
    resolveRef(grantId: string, ref: string): Promise<string | null>;

    insertGrant(grant: StoredGrant, event: StoredEvent): Promise<void>;
    getGrant(grantId: string): Promise<StoredGrant | null>;
    /** Grants for one subject, newest first. */
    listGrants(subjectDid: string, status: GrantStatus): Promise<StoredGrant[]>;
    /** Moves an active grant to `to`. Returns false when it was not active. */
    transitionGrantStatus(
        grantId: string,
        to: Exclude<GrantStatus, 'active'>,
        at: string,
        event: StoredEvent
    ): Promise<boolean>;

    /**
     * LC-2462 review: commits a re-issue in one transaction. Locks the predecessor; only if
     * it is still active does it store the replacement (with its issued event) and revoke
     * the predecessor and every other active consentflow grant of the same subject to the
     * same client under the same contract (each with superseded(grant)). Otherwise it
     * stores nothing and returns false, so a predecessor revoked meanwhile leaves no live
     * replacement.
     */
    commitReissue(
        replacement: StoredGrant,
        issued: StoredEvent,
        predecessorId: string,
        at: string,
        superseded: (grant: StoredGrant) => StoredEvent
    ): Promise<boolean>;

    /** An event with no state change of its own (`context.exported`; LC-2422 reads). */
    appendEvent(event: StoredEvent): Promise<void>;
    /** Events for one subject, newest first, filtered before `limit` is applied. */
    listEvents(
        subjectDid: string,
        filter: EventFilter,
        page: { limit: number; after?: EventPosition }
    ): Promise<StoredEvent[]>;

    /**
     * Deletes everything v1 holds for a subject, in one transaction: entries, all
     * their versions, grants where they are the subject, refs under those grants or
     * to those entries, credential links, and their audit events. Idempotent. Used when the profile
     * is deleted; nothing of the subject remains, not even the audit log.
     */
    deleteSubjectData(subjectDid: string): Promise<void>;

    getCredentialLink(subjectDid: string, sourceKey: string): Promise<StoredCredentialLink | null>;
    /** Every credential link the subject holds, in no set order. */
    listCredentialLinks(subjectDid: string): Promise<StoredCredentialLink[]>;
    /**
     * Writes `link` only when the stored link's entryId is `expected.entryId`, or, when
     * `expected` is null, only when no link exists for its subject and sourceKey. One
     * atomic check; returns whether it wrote.
     */
    putCredentialLink(
        link: StoredCredentialLink,
        expected: { entryId: string | null } | null
    ): Promise<boolean>;

    /**
     * LC-2419: stores a new entry (with its first version and `event`) and its
     * credential `link` in one atomic write, with the same compare-and-set as
     * `putCredentialLink`. Returns false, storing nothing, when the link's
     * compare-and-set fails. If any write fails, nothing is stored.
     */
    insertEntryWithCredentialLink(
        entry: EntryRecord,
        event: StoredEvent,
        link: StoredCredentialLink,
        expected: { entryId: string | null } | null
    ): Promise<boolean>;

    /**
     * Saves a registered OAuth client so it outlives the process. Client ids are
     * fresh per registration; saving an existing id replaces its metadata.
     */
    saveOAuthClient(client: StoredOAuthClient): Promise<void>;
    getOAuthClient(clientId: string): Promise<StoredOAuthClient | null>;

    /** Stores a new refresh token (first of its family). */
    insertRefreshToken(token: StoredRefreshToken): Promise<void>;
    getRefreshToken(tokenHash: string): Promise<StoredRefreshToken | null>;
    /**
     * Marks `tokenHash` rotated (naming `next`) and stores `next`, only when `tokenHash`
     * is still active: one atomic check, so two concurrent uses cannot both rotate.
     * Returns false, changing nothing, when it was not active.
     */
    rotateRefreshToken(tokenHash: string, next: StoredRefreshToken, at: string): Promise<boolean>;
    /** Revokes every non-revoked token in a family. Returns how many changed. */
    revokeRefreshFamily(familyId: string, reason: string, at: string): Promise<number>;
    /** Revokes every non-revoked token bound to a grant. Returns how many changed. */
    revokeRefreshTokensForGrant(grantId: string, reason: string, at: string): Promise<number>;

    /**
     * LC-2462: changes how long an active grant lasts, in place (same grantId, so an OAuth
     * host's tokens keep working): sets `change` and records `event`, then gives each
     * active refresh token bound to the grant the limits `limits(token)` returns. One
     * transaction. Returns false, changing nothing, when the grant is not active.
     */
    setGrantDuration(
        grantId: string,
        change: Pick<StoredGrant, 'grantType' | 'expiresAt' | 'duration'>,
        event: StoredEvent,
        limits: (
            token: StoredRefreshToken
        ) => Pick<StoredRefreshToken, 'idleExpiresAt' | 'absoluteExpiresAt'>,
        /**
         * When the grant's access ends as it stands (its own end, pulled in by the
         * contract's duration or expiry, or the linked consent's end), or null if it
         * has none. The write reads now once it holds the grant, so a deadline that
         * passes while the write waits still refuses it.
         */
        deadline: { notAfter: string | null; now: () => Date }
    ): Promise<boolean>;
}
